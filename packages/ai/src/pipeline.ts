/**
 * The Envoy pipeline: detect → minimize → route on the device (guarded), mask, check, then
 * answer locally or ask the cloud with the approved excerpt only, and restore on the device.
 * Without the on-device model it runs in Basic protection: rules only, zero model calls.
 */
import { InferenceSource, type GenerativeModel } from 'firebase/ai';
import { citeReply, type Grounding } from './grounding';
import {
  assignTags,
  buildDetectPrompt,
  buildLocalAnswerPrompt,
  INLINE_QUESTION,
  buildMinimizePrompt,
  buildReceipt,
  buildRoutePrompt,
  checkOutbound,
  chunkDocument,
  CLOUD_EXPRESSION_INSTRUCTION,
  detectWithRules,
  flagNames,
  estimateTokens,
  maskText,
  mergeEntities,
  parseDetectResponse,
  parseMinimizeResponse,
  parseRouteResponse,
  guardRoute,
  restoreAnswer,
  splitChunk,
  type Chunk,
  type CustomRule,
  type Entity,
  type Leak,
  type Receipt,
  type ReceiptStep,
  type RestoredSpan,
  type Step,
  type TagMap,
} from '@envoy/core';
import {
  PrivacyViolationError,
  PrivateStepCancelledError,
  type DeviceStatus,
  type runPrivate as RunPrivate,
  inAiQueue,
} from './device-guard';
import { networkLog } from './network-log';

export interface Deps {
  runPrivate: typeof RunPrivate;
  models: Record<Step, GenerativeModel>;
  getDeviceStatus: () => Promise<DeviceStatus>;
  /**
   * Asked when the reasoning model fails (for example the capable model's free daily quota is used
   * up): the fast cloud model, which itself falls back to the device.
   */
  reasonFallback?: GenerativeModel;
  /** Cloud only, with Google Search: used for a turn only when the person turns web search on. */
  searchModel?: GenerativeModel;
}

export interface Analysis {
  question: string;
  chunks: Chunk[];
  entities: Entity[];
  tags: TagMap;
  selectedIds: number[];
  selectionReason: string;
  route: { local: boolean; reason: string };
  outbound: string;
  guard: { ok: boolean; leaks: Leak[] };
  receipt: Receipt;
  mode: 'private' | 'basic';
  flaggedForReview: Entity[];
  steps: ReceiptStep[];
  /** Why a run that wanted private mode fell back to Basic protection, if it did. */
  fallbackReason: string | null;
  /** The user's own rules this run used (kept so re-composing and the guard apply them too). */
  customRules?: readonly CustomRule[];
}

export class OutboundBlockedError extends Error {
  override name = 'OutboundBlockedError';
  constructor(public readonly leaks: Leak[]) {
    super(`Blocked: the excerpt still contains ${leaks.length} personal detail(s).`);
  }
}

const MAX_TOKENS = 6000;

/** Greedy batches of chunks whose prompt stays within the token budget. */
function batchChunks(
  chunks: Chunk[],
  build: (batch: Chunk[]) => string,
  maxTokens: number,
): Chunk[][] {
  const overhead = estimateTokens(build([]));
  const maxChars = Math.max(200, (maxTokens - overhead - 64) * 4);
  const fitted = chunks.flatMap((c) => splitChunk(c, maxChars));
  const batches: Chunk[][] = [];
  let current: Chunk[] = [];
  for (const c of fitted) {
    const next = [...current, c];
    if (current.length > 0 && estimateTokens(build(next)) > maxTokens) {
      batches.push(current);
      current = [c];
    } else {
      current = next;
    }
  }
  if (current.length) batches.push(current);
  return batches;
}

export async function selectClausesBatched(
  chunks: Chunk[],
  question: string,
  run: (prompt: string) => Promise<string>,
  maxTokens = MAX_TOKENS,
): Promise<{ ids: number[]; reason: string }> {
  const ids = new Set<number>();
  const reasons: string[] = [];
  for (const batch of batchChunks(chunks, (b) => buildMinimizePrompt(b, question), maxTokens)) {
    const parsed = parseMinimizeResponse(
      await run(buildMinimizePrompt(batch, question)),
      batch.map((c) => c.id),
    );
    if (parsed) {
      parsed.ids.forEach((id) => ids.add(id));
      if (parsed.reason) reasons.push(parsed.reason);
    }
  }
  if (ids.size === 0)
    return {
      ids: chunks.map((c) => c.id),
      reason: 'No clause could be singled out, so every clause is included (masked).',
    };
  return { ids: [...ids].sort((a, b) => a - b), reason: reasons.join(' ') };
}

function maskChunk(c: Chunk, entities: Entity[], tags: TagMap): string {
  const inside = entities
    .filter((e) => e.start >= c.start && e.end <= c.end)
    .map((e) => ({ ...e, start: e.start - c.start, end: e.end - c.start }));
  return maskText(c.text, inside, tags);
}

function maskQuestion(
  question: string,
  docEntities: Entity[],
  tags: TagMap,
  custom?: readonly CustomRule[],
): string {
  const found = detectWithRules(question, { custom });
  for (const e of docEntities) {
    for (
      let i = question.indexOf(e.value);
      i !== -1;
      i = question.indexOf(e.value, i + e.value.length)
    ) {
      if (!found.some((f) => f.start < i + e.value.length && i < f.end))
        found.push({ ...e, start: i, end: i + e.value.length });
    }
  }
  // Names typed only in the question (not in the document) are masked too, the way Basic
  // protection masks names: flagged by the name rules, shown in the approval card.
  found.push(...flagNames(question, found));
  return maskText(question, found, tags);
}

export interface ReviewChoices {
  selectedIds: number[];
  /** Tags whose whole sentence the user removed from the excerpt. */
  hiddenTags: Set<string>;
  /** Tags whose real value the user chose to share. */
  sharedTags: Set<string>;
}

type ComposeInput = Pick<
  Analysis,
  'question' | 'chunks' | 'entities' | 'tags' | 'steps' | 'mode' | 'customRules'
>;

/** Replaces every sentence that mentions a hidden tag with "[…]". */
function dropHiddenSentences(text: string, hidden: Set<string>): string {
  if (![...hidden].some((t) => text.includes(t))) return text;
  const out: string[] = [];
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const hide = [...hidden].some((t) => sentence.includes(t));
    if (!hide) out.push(sentence);
    else if (out.at(-1) !== '[…]') out.push('[…]');
  }
  return out.join(' ');
}

/** Rebuilds the excerpt, guard result and receipt from the user's review choices. Pure. */
export function composeOutbound(
  a: ComposeInput,
  choices: ReviewChoices,
): { outbound: string; guard: { ok: boolean; leaks: Leak[] }; receipt: Receipt } {
  const isShared = (e: Entity) => choices.sharedTags.has(a.tags.tagOf(e));
  const masked = a.entities.filter((e) => !isShared(e));
  const allowed = a.entities.filter(isShared);
  const selected = a.chunks.filter((c) => choices.selectedIds.includes(c.id));
  const outbound = [
    `Question: ${maskQuestion(a.question, masked, a.tags, a.customRules)}`,
    ...selected.map(
      (c) => `${c.label}: ${dropHiddenSentences(maskChunk(c, masked, a.tags), choices.hiddenTags)}`,
    ),
  ].join('\n\n');
  const knownTags = a.tags.entries().map((t) => t.tag);
  const guard = checkOutbound(outbound, a.entities, { knownTags, allowed, custom: a.customRules });
  const sharedByUser = knownTags.filter((t) => choices.sharedTags.has(t)).length;
  const receipt = buildReceipt({
    entities: a.entities,
    outbound,
    chunksSent: selected,
    chunksAll: a.chunks,
    steps: [...a.steps],
    mode: a.mode,
    sharedByUser,
  });
  return { outbound, guard, receipt };
}

export interface AnalyzeProgress {
  step: 'rules' | Step;
  /** 1-based part of this step (on-device steps can run in several batches). */
  part: number;
  parts: number;
}

export async function analyze(
  doc: string,
  question: string,
  deps: Deps,
  opts: {
    onProgress?: (p: AnalyzeProgress) => void;
    detectScope?: 'all' | 'selected';
    customRules?: readonly CustomRule[];
  } = {},
): Promise<Analysis> {
  const progress = opts.onProgress ?? (() => undefined);
  // 'selected' (the measured configuration): detect only in the clauses the question needs, plus the parties.
  const detectScope = opts.detectScope ?? 'selected';
  progress({ step: 'rules', part: 1, parts: 1 });
  const chunks = chunkDocument(doc);
  const customRules = opts.customRules?.length ? opts.customRules : undefined;
  const rules = detectWithRules(doc, { custom: customRules });
  const steps: ReceiptStep[] = [];
  let mode: 'private' | 'basic' =
    (await deps.getDeviceStatus()) === 'available' ? 'private' : 'basic';
  let entities = rules;
  let flagged: Entity[] = [];
  let selection = {
    ids: chunks.map((c) => c.id),
    reason: 'Basic protection: every clause is included, masked.',
  };
  let route = {
    local: false,
    reason: 'Basic protection: questions go to the reasoning step, masked.',
  };

  let fallbackReason: string | null = null;
  if (mode === 'private') {
    const blockedBefore = networkLog.entries.filter((x) => x.blocked).length;
    try {
      const totals: Partial<Record<Step, number>> = {
        detect: batchChunks(
          chunks,
          (b) => buildDetectPrompt(b.map((c) => c.text).join('\n\n'), question),
          MAX_TOKENS,
        ).length,
        minimize: batchChunks(chunks, (b) => buildMinimizePrompt(b, question), MAX_TOKENS).length,
        route: 1,
      };
      const done: Partial<Record<Step, number>> = {};
      const run = async (step: Step, prompt: string) => {
        done[step] = (done[step] ?? 0) + 1;
        progress({ step, part: done[step]!, parts: Math.max(totals[step] ?? 1, done[step]!) });
        const r = await deps.runPrivate(deps.models[step], prompt, step);
        const prev = steps.find((s) => s.step === step);
        if (prev) prev.ms += r.ms;
        else steps.push({ step, source: 'on_device', ms: r.ms });
        return r.text;
      };

      const nano: Entity[] = [];
      if (detectScope === 'selected') {
        selection = await selectClausesBatched(chunks, question, (p) => run('minimize', p));
        const selected = chunks.filter((c) => selection.ids.includes(c.id));
        const detectChunks = chunks.filter(
          (c) => selection.ids.includes(c.id) || c.id === 0 || c.id === 1,
        );
        const detectBatches = batchChunks(
          detectChunks,
          (b) => buildDetectPrompt(b.map((c) => c.text).join('\n\n'), question),
          MAX_TOKENS,
        );
        totals.detect = detectBatches.length;
        for (const batch of detectBatches) {
          nano.push(
            ...parseDetectResponse(
              await run(
                'detect',
                buildDetectPrompt(batch.map((c) => c.text).join('\n\n'), question),
              ),
              doc,
            ),
          );
        }
        const merged = mergeEntities(rules, nano);
        const unselectedNames = flagNames(doc, merged, question);
        entities = mergeEntities(merged, unselectedNames);
        const routePrompt = buildRoutePrompt(question, selected);
        route =
          estimateTokens(routePrompt) > MAX_TOKENS
            ? {
                local: false,
                reason:
                  'Too much text for an on-device check, so it goes to the reasoning step, masked.',
              }
            : (parseRouteResponse(await run('route', routePrompt)) ?? {
                local: false,
                reason: 'Unclear, so it goes to the reasoning step.',
              });
      } else {
        const detectBatches = batchChunks(
          chunks,
          (b) => buildDetectPrompt(b.map((c) => c.text).join('\n\n'), question),
          MAX_TOKENS,
        );
        for (const batch of detectBatches) {
          nano.push(
            ...parseDetectResponse(
              await run(
                'detect',
                buildDetectPrompt(batch.map((c) => c.text).join('\n\n'), question),
              ),
              doc,
            ),
          );
        }
        entities = mergeEntities(rules, nano);
        selection = await selectClausesBatched(chunks, question, (p) => run('minimize', p));
        const selected = chunks.filter((c) => selection.ids.includes(c.id));
        const routePrompt = buildRoutePrompt(question, selected);
        route =
          estimateTokens(routePrompt) > MAX_TOKENS
            ? {
                local: false,
                reason:
                  'Too much text for an on-device check, so it goes to the reasoning step, masked.',
              }
            : (parseRouteResponse(await run('route', routePrompt)) ?? {
                local: false,
                reason: 'Unclear, so it goes to the reasoning step.',
              });
      }
      // A figure that must be worked out goes to the reasoning step whatever the model said.
      route = guardRoute(question, route);
    } catch (e) {
      // A blocked cloud request is fatal however the SDK wraps the error (it rewraps fetch failures).
      const blockedNow = networkLog.entries.filter((x) => x.blocked).length;
      if (e instanceof PrivacyViolationError || blockedNow > blockedBefore) {
        throw new PrivacyViolationError(
          'A private step tried to reach the cloud. Nothing was sent; the analysis stopped.',
        );
      }
      fallbackReason =
        e instanceof PrivateStepCancelledError
          ? 'You chose Basic protection instead of waiting for the on-device model, so this run uses local rules.'
          : `The on-device model stopped (${(e as Error).message}), so this run uses Basic protection.`;
      mode = 'basic';
      steps.length = 0;
      entities = rules;
      selection = {
        ids: chunks.map((c) => c.id),
        reason: 'Basic protection: every clause is included, masked.',
      };
      route = {
        local: false,
        reason: 'Basic protection: questions go to the reasoning step, masked.',
      };
    }
  }

  if (mode === 'basic') {
    flagged = flagNames(doc, rules, question);
    entities = mergeEntities(rules, flagged);
    steps.push({ step: 'detect', source: 'rules', ms: 0 });
  }

  const tags = assignTags(entities);
  const { outbound, guard, receipt } = composeOutbound(
    { question, chunks, entities, tags, steps, mode, customRules },
    { selectedIds: selection.ids, hiddenTags: new Set(), sharedTags: new Set() },
  );

  return {
    question,
    chunks,
    entities,
    tags,
    selectedIds: selection.ids,
    selectionReason: selection.reason,
    route,
    outbound,
    guard,
    receipt,
    mode,
    flaggedForReview: flagged,
    steps,
    fallbackReason,
    ...(customRules ? { customRules } : {}),
  };
}

export function buildReasonPrompt(
  approvedOutbound: string,
  webSearch = false,
  /** Nothing was attached: the excerpt is the person's own message, not a document. */
  inline = false,
): string {
  const search =
    'Google Search only for general facts (laws, rates, definitions). Never search for a tag in square brackets';
  const task = inline
    ? `The excerpt is the user's own message, with private details masked as tags. Do what it asks, using your general knowledge${webSearch ? ` and ${search}` : ''}. Don't call it an excerpt or a paragraph.`
    : `Do what the user asks, ${webSearch ? `using the excerpt, and ${search}` : 'using only the excerpt'}.`;
  return `## Instructions
${task}
- If they ask a question, start with a one-sentence answer, then explain briefly.
- If they ask you to write something (a reply, an email, a summary), write it in full, ready to send.
Keep every tag in square brackets exactly as written. ${CLOUD_EXPRESSION_INSTRUCTION}
Explain what the text says; don't give legal or financial advice.

## Excerpt
${approvedOutbound}`;
}

export type FallbackCause = 'quota' | 'busy' | 'slow' | 'other';

/**
 * How long one cloud request may take. Without a limit the SDK waits 180 s, and the capable model
 * (Gemini 4 Hydrogen, usually 10 to 50 s) once took 183 s before the fast model answered. It runs
 * in the same queue as every other step, so a stuck request also held up the turns after it.
 */
export const CLOUD_TIMEOUT_MS = 30_000;
export const CAPABLE_TIMEOUT_MS = 70_000;

/**
 * Reads a Firebase AI Logic error: 429 / RESOURCE_EXHAUSTED is the quota; 500/503 or "high demand"
 * is busy; the SDK's own timeout (an AbortError the person didn't cause) is slow.
 */
export function fallbackCauseOf(e: unknown): FallbackCause {
  const text =
    e instanceof Error
      ? `${e.message} ${String((e as { customErrorData?: unknown }).customErrorData ?? '')}`
      : String(e);
  if ((e instanceof Error && e.name === 'AbortError') || /Timeout has expired/i.test(text))
    return 'slow';
  if (/\b429\b|RESOURCE_EXHAUSTED|quota/i.test(text)) return 'quota';
  if (/\b50[03]\b|UNAVAILABLE|INTERNAL|high demand|overloaded/i.test(text)) return 'busy';
  return 'other';
}

/** Thrown by `answer` when the person pressed Stop. */
export class StoppedError extends Error {
  constructor() {
    super('Stopped by the person.');
    this.name = 'StoppedError';
  }
}
const stoppedError = () => new StoppedError();

export async function answer(
  analysis: Analysis,
  approvedOutbound: string,
  deps: Deps,
  /** The clauses the user approved in review (they may differ from the model's selection). */
  opts: {
    sharedTags?: string[];
    selectedIds?: number[];
    /** Stop: aborts the cloud request. Nothing is sent if it fires before the request starts. */
    signal?: AbortSignal;
    /** Called the moment the approved excerpt is handed to the network. */
    onRequest?: () => void;
    /** The person turned on web search: the cloud may also search Google (deps.searchModel). */
    webSearch?: boolean;
  } = {},
): Promise<{
  text: string;
  spans: RestoredSpan[];
  /** Tags left masked because they appeared inside a link in the answer. */
  withheld?: string[];
  source: 'on_device' | 'in_cloud';
  lighter: boolean;
  /** The chosen cloud model failed and the fast model (deps.reasonFallback) answered instead. */
  usedFallbackModel?: boolean;
  /** Why the chosen model didn't answer: its daily quota, it was busy, or something else. */
  fallbackCause?: FallbackCause;
  /** Web search was used: what was searched, the sources cited, and Google's Search Suggestions. */
  grounding?: Grounding;
  /** Web search was asked for but refused (quota, busy, not allowed), so the excerpt alone answered. */
  webSearchProblem?: FallbackCause;
  receipt: Receipt;
}> {
  const shared = new Set(opts.sharedTags ?? []);
  const allowed = analysis.entities.filter((e) => shared.has(analysis.tags.tagOf(e)));
  const knownTags = analysis.tags.entries().map((t) => t.tag);
  const sharedByUser = knownTags.filter((t) => shared.has(t)).length;
  const check = checkOutbound(approvedOutbound, analysis.entities, {
    knownTags,
    allowed,
    custom: analysis.customRules,
  });
  if (!check.ok) throw new OutboundBlockedError(check.leaks);

  const ids = opts.selectedIds ?? analysis.selectedIds;
  const selected = analysis.chunks.filter((c) => ids.includes(c.id));
  const steps = [...analysis.steps];

  if (analysis.mode === 'private' && analysis.route.local) {
    const r = await deps.runPrivate(
      deps.models.answerLocal,
      buildLocalAnswerPrompt(analysis.question, selected),
      'answerLocal',
    );
    steps.push({ step: 'answerLocal', source: 'on_device', ms: r.ms });
    const receipt = buildReceipt({
      entities: analysis.entities,
      outbound: null,
      chunksSent: [],
      chunksAll: analysis.chunks,
      steps,
      mode: analysis.mode,
    });
    return { text: r.text, spans: [], source: 'on_device', lighter: false, receipt };
  }

  const inline = analysis.question === INLINE_QUESTION;
  let prompt = buildReasonPrompt(approvedOutbound, false, inline);
  const started = performance.now();
  // In the same queue as private steps, so it never runs while a private step's tripwire is up.
  let res;
  let usedFallbackModel = false;
  let fallbackCause: FallbackCause | undefined;
  let requestLeft = false;
  // Every cloud request has a time limit (see CLOUD_TIMEOUT_MS); the capable model gets longer.
  const ask = (model: GenerativeModel, p = prompt, timeout = CLOUD_TIMEOUT_MS) =>
    inAiQueue(() => {
      if (opts.signal?.aborted) throw stoppedError();
      requestLeft = true;
      opts.onRequest?.();
      return model.generateContent(p, {
        timeout,
        ...(opts.signal ? { signal: opts.signal } : {}),
      });
    });
  // Web search, when the person asked for it. Refused: the excerpt alone answers, and it says so.
  let searched = false;
  let webSearchProblem: FallbackCause | undefined;
  if (opts.webSearch && deps.searchModel) {
    const webPrompt = buildReasonPrompt(approvedOutbound, true, inline);
    try {
      res = await ask(deps.searchModel, webPrompt);
      prompt = webPrompt;
      searched = true;
    } catch (e) {
      networkLog.record({
        at: Date.now(),
        step: 'reason',
        target: 'cloud',
        blocked: false,
        payload: webPrompt,
        ...(opts.signal?.aborted ? { stopped: true } : { refused: true }),
      });
      if (opts.signal?.aborted) throw stoppedError();
      webSearchProblem = fallbackCauseOf(e);
    }
  }
  if (!res)
    try {
      // With a fallback behind it, the reasoning model is the capable one: it may think longer.
      res = await ask(
        deps.models.reason,
        prompt,
        deps.reasonFallback ? CAPABLE_TIMEOUT_MS : CLOUD_TIMEOUT_MS,
      );
    } catch (e) {
      if (opts.signal?.aborted) {
        // Stopped mid-flight: the excerpt had left, so the ledger shows it; the reply is discarded.
        if (requestLeft)
          networkLog.record({
            at: Date.now(),
            step: 'reason',
            target: 'cloud',
            blocked: false,
            payload: prompt,
            stopped: true,
          });
        throw stoppedError();
      }
      if (!deps.reasonFallback) throw e;
      fallbackCause = fallbackCauseOf(e);
      // The refused request still left the device (masked, guard-checked): the ledger shows it.
      networkLog.record({
        at: Date.now(),
        step: 'reason',
        target: 'cloud',
        blocked: false,
        payload: prompt,
        refused: true,
      });
      try {
        res = await ask(deps.reasonFallback);
      } catch (e2) {
        if (opts.signal?.aborted) {
          networkLog.record({
            at: Date.now(),
            step: 'reason',
            target: 'cloud',
            blocked: false,
            payload: prompt,
            stopped: true,
          });
          throw stoppedError();
        }
        throw e2;
      }
      usedFallbackModel = true;
    }
  const ms = Math.round(performance.now() - started);
  const source =
    res.response.inferenceSource === InferenceSource.ON_DEVICE ? 'on_device' : 'in_cloud';
  networkLog.record({
    at: Date.now(),
    step: 'reason',
    target: source === 'in_cloud' ? 'cloud' : 'device',
    blocked: false,
    payload: prompt,
  });
  const raw = res.response.text();
  const cited = searched
    ? citeReply(raw, res.response.candidates?.[0]?.groundingMetadata)
    : { text: raw, grounding: undefined };
  const reply = raw;
  // What came back over the wire: masked text and {{EXPR}}s, before anything is restored.
  if (source === 'in_cloud')
    networkLog.record({
      at: Date.now(),
      step: 'reason',
      target: 'cloud',
      blocked: false,
      payload: reply,
      direction: 'in',
    });
  steps.push({ step: 'reason', source, ms });
  const restored = restoreAnswer(cited.text, analysis.tags);
  const receipt = buildReceipt({
    entities: analysis.entities,
    outbound: source === 'in_cloud' ? approvedOutbound : null,
    chunksSent: source === 'in_cloud' ? selected : [],
    chunksAll: analysis.chunks,
    steps,
    mode: analysis.mode,
    sharedByUser: source === 'in_cloud' ? sharedByUser : 0,
  });
  return {
    text: restored.text,
    spans: restored.spans,
    ...(restored.withheld.length ? { withheld: restored.withheld } : {}),
    source,
    lighter: source === 'on_device',
    ...(usedFallbackModel ? { usedFallbackModel: true, fallbackCause } : {}),
    ...(cited.grounding ? { grounding: cited.grounding } : {}),
    ...(webSearchProblem ? { webSearchProblem } : {}),
    receipt,
  };
}
