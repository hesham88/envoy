import { describe, expect, it } from 'vitest';
import { citeReply } from './grounding';

const meta = {
  webSearchQueries: ['Egypt rent increase limit law'],
  searchEntryPoint: { renderedContent: '<div class="chip">Egypt rent increase limit law</div>' },
  groundingChunks: [
    { web: { uri: 'https://example.org/a', title: 'example.org' } },
    { web: { uri: 'https://example.net/b', title: 'example.net' } },
  ],
  groundingSupports: [
    {
      segment: {
        partIndex: 0,
        startIndex: 0,
        endIndex: 99,
        text: '[LANDLORD] may raise it by 10%.',
      },
      groundingChunkIndices: [0],
    },
    {
      segment: { partIndex: 0, startIndex: 0, endIndex: 99, text: 'The law caps it.' },
      groundingChunkIndices: [0, 1],
    },
  ],
};

describe('citeReply', () => {
  it('adds numbered citations after the supported sentences and lists the sources', () => {
    const r = citeReply('[LANDLORD] may raise it by 10%. The law caps it. Ask a lawyer.', meta);
    expect(r.text).toBe('[LANDLORD] may raise it by 10%.[1] The law caps it.[1][2] Ask a lawyer.');
    expect(r.grounding.sources).toEqual([
      { n: 1, title: 'example.org', uri: 'https://example.org/a' },
      { n: 2, title: 'example.net', uri: 'https://example.net/b' },
    ]);
    expect(r.grounding.queries).toEqual(['Egypt rent increase limit law']);
    expect(r.grounding.suggestionsHtml).toContain('chip');
  });

  it('leaves the reply alone without metadata, or when a segment is not in it', () => {
    expect(citeReply('Plain.', undefined)).toEqual({
      text: 'Plain.',
      grounding: { queries: [], sources: [] },
    });
    expect(citeReply('Something else.', meta).text).toBe('Something else.');
  });

  it('keeps tags intact, so they can be restored on the device', () => {
    expect(citeReply('[LANDLORD] may raise it by 10%.', meta).text).toMatch(/^\[LANDLORD\]/);
  });
});

describe('the cloud prompt for a typed message (nothing attached)', async () => {
  const { buildReasonPrompt } = await import('./pipeline');
  const excerpt = 'Question: Do what this message asks.\n\nParagraph 1: what is freediving?';
  it('answers the message with general knowledge, not "only the excerpt"', () => {
    const p = buildReasonPrompt(excerpt, false, true);
    expect(p).toContain("The excerpt is the user's own message");
    expect(p).toContain('general knowledge');
    expect(p).not.toContain('using only the excerpt');
  });
  it('may also search when web search is on', () => {
    expect(buildReasonPrompt(excerpt, true, true)).toContain(
      'Google Search only for general facts',
    );
  });
  it('a document still answers from the excerpt only', () => {
    expect(buildReasonPrompt('Question: Q?\n\nClause 7: rent', false, false)).toContain(
      'using only the excerpt',
    );
  });
});
