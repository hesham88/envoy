import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { safeSuggestions, WebSources } from './WebSources';

describe('WebSources', () => {
  it('lists the cited sources as new-tab links and shows what was searched', () => {
    render(
      <WebSources
        grounding={{
          queries: ['rent cap civil code'],
          sources: [{ n: 1, title: 'example.org', uri: 'https://example.org/law' }],
          suggestionsHtml:
            '<style>.c{color:red}</style><div class="c"><a href="https://www.google.com/search?q=x">x</a></div>',
        }}
      />,
    );
    const link = screen.getByRole('link', { name: 'example.org' });
    expect(link).toHaveAttribute('href', 'https://example.org/law');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/"rent cap civil code"/)).toBeInTheDocument();
    const host = screen.getByTestId('search-suggestions');
    expect(host.shadowRoot?.querySelector('a')?.getAttribute('target')).toBe('_blank');
  });

  it('removes anything that could run from the suggestions', () => {
    const out = safeSuggestions(
      '<div onclick="x()"><script>alert(1)</script><a href="javascript:alert(1)">a</a><img src=x onerror="y()"></div>',
    );
    expect(out).not.toMatch(/script|onclick|onerror|javascript:/i);
  });
});
