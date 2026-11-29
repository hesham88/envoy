import type { Leak } from '@envoy/core';

/** What replaces a value the person hides by hand. It reads as a tag and carries nothing. */
export const HIDDEN = '[HIDDEN]';

/** Replaces every leak in the excerpt with [HIDDEN]. Leak offsets are offsets in `outbound`. */
export function hideLeaks(outbound: string, leaks: readonly Leak[]): string {
  // Merge overlapping spans, then replace from the end so earlier offsets stay true.
  const spans: [number, number][] = [];
  for (const l of [...leaks].sort((a, b) => a.index - b.index)) {
    const start = Math.max(0, l.index);
    const end = Math.min(outbound.length, l.index + l.value.length);
    if (end <= start) continue;
    const last = spans.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else spans.push([start, end]);
  }
  let out = outbound;
  for (const [start, end] of spans.reverse()) out = out.slice(0, start) + HIDDEN + out.slice(end);
  return out;
}

/** A short piece of the excerpt around a leak, so the person can see where it is. */
export function leakContext(outbound: string, l: Leak, around = 24) {
  const start = Math.max(0, l.index - around);
  const end = Math.min(outbound.length, l.index + l.value.length + around);
  const clean = (s: string) => s.replace(/\s+/g, ' ');
  return {
    before: (start > 0 ? '…' : '') + clean(outbound.slice(start, l.index)),
    value: outbound.slice(l.index, l.index + l.value.length),
    after: clean(outbound.slice(l.index + l.value.length, end)) + (end < outbound.length ? '…' : ''),
  };
}
