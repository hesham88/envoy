/**
 * Optional web search for the cloud step (Grounding with Google Search, Firebase AI Logic).
 * Off by default: the cloud answers from the approved excerpt only. When the person turns it on,
 * the same masked, guard-checked excerpt goes to a model that may also search Google.
 * Gemini 3.x has no free-tier grounding, so search uses Gemini 2.5 Flash-Lite (free, 500/day).
 */
import {
  getGenerativeModel,
  InferenceMode,
  type AI,
  type GenerativeModel,
  type GroundingMetadata,
} from 'firebase/ai';

export const SEARCH_MODEL = 'gemini-2.5-flash-lite';

/** Cloud only, never on the device: an on-device model can't search. */
export function createSearchModel(ai: AI): GenerativeModel {
  return getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_IN_CLOUD,
    inCloudParams: { model: SEARCH_MODEL, tools: [{ googleSearch: {} }] },
  });
}

export interface WebSource {
  n: number;
  title: string;
  uri: string;
}

export interface Grounding {
  /** What the model searched Google for (built from the masked excerpt, so tags at most). */
  queries: string[];
  sources: WebSource[];
  /** Google's Search Suggestions (HTML and CSS), which must be shown with the answer. */
  suggestionsHtml?: string;
}

/**
 * Adds [n] after each sentence the sources support, numbered like `sources`. Segments are found by
 * their text (the API's offsets may be bytes), from the end so earlier positions stay true.
 */
export function citeReply(
  reply: string,
  meta: GroundingMetadata | undefined,
): { text: string; grounding: Grounding } {
  const chunks = meta?.groundingChunks ?? [];
  const sources: WebSource[] = [];
  const numberOf = new Map<number, number>();
  chunks.forEach((c, i) => {
    if (!c.web?.uri) return;
    numberOf.set(i, sources.length + 1);
    sources.push({
      n: sources.length + 1,
      title: c.web.title || c.web.domain || c.web.uri,
      uri: c.web.uri,
    });
  });
  const marks: { at: number; label: string }[] = [];
  let from = 0;
  for (const s of meta?.groundingSupports ?? []) {
    const seg = s.segment?.text;
    if (!seg) continue;
    let at = reply.indexOf(seg, from);
    if (at < 0) at = reply.indexOf(seg);
    if (at < 0) continue;
    from = at;
    const ns = [
      ...new Set(
        (s.groundingChunkIndices ?? []).map((i) => numberOf.get(i)).filter((n): n is number => !!n),
      ),
    ];
    if (ns.length) marks.push({ at: at + seg.length, label: ns.map((n) => `[${n}]`).join('') });
  }
  let text = reply;
  for (const m of marks.sort((a, b) => b.at - a.at)) {
    if (text.slice(m.at, m.at + m.label.length) === m.label) continue;
    text = text.slice(0, m.at) + m.label + text.slice(m.at);
  }
  const html = meta?.searchEntryPoint?.renderedContent;
  return {
    text,
    grounding: {
      queries: meta?.webSearchQueries ?? [],
      sources,
      ...(html ? { suggestionsHtml: html } : {}),
    },
  };
}
