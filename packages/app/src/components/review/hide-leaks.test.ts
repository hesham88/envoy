import { describe, expect, it } from 'vitest';
import { checkOutbound, type Entity } from '@envoy/core';
import { HIDDEN, hideLeaks, leakContext } from './hide-leaks';

const money: Entity = { type: 'MONEY', value: '$4,500', start: 0, end: 6, confidence: 1, source: 'rules' };

describe('hideLeaks', () => {
  it('hides every leak so the guard passes', () => {
    const text = 'Rent is 4,500 now, and 4500 next year. Call +20 100 555 0199.';
    const before = checkOutbound(text, [money]);
    expect(before.ok).toBe(false);
    const after = hideLeaks(text, before.leaks);
    expect(after).toContain(HIDDEN);
    expect(after).not.toMatch(/4,?500/);
    expect(checkOutbound(after, [money]).ok).toBe(true);
  });

  it('passes with known tags blanked, as the app checks it', () => {
    const text = 'Ask [LANDLORD]: rent is 4,500. Step 7 of 9.';
    const opts = { knownTags: ['[LANDLORD]'] };
    const before = checkOutbound(text, [money], opts);
    expect(before.leaks.map((l) => l.value)).toEqual(['4,500']);
    const after = hideLeaks(text, before.leaks);
    expect(after).toBe(`Ask [LANDLORD]: rent is ${HIDDEN}. Step 7 of 9.`);
    expect(checkOutbound(after, [money], opts).ok).toBe(true);
  });

  it('copes with overlapping spans', () => {
    expect(
      hideLeaks('abc 123456 def', [
        { value: '123456', type: 'ACCOUNT', index: 4 },
        { value: '3456', type: 'ACCOUNT', index: 6 },
      ]),
    ).toBe(`abc ${HIDDEN} def`);
  });
});

describe('leakContext', () => {
  it('shows the words around the value', () => {
    const c = leakContext('one two three 4500 four\nfive', { value: '4500', type: 'MONEY', index: 14 }, 8);
    expect(c).toEqual({ before: '…o three ', value: '4500', after: ' four fi…' });
  });
});
