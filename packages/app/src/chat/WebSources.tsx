/**
 * What web search added to an answer: the sources it cited ([n] in the answer), what it searched
 * for, and Google's Search Suggestions, which the Grounding with Google Search terms require to be
 * shown with the answer. The suggestions are Google's own HTML and CSS, kept in a shadow root.
 */
import { useEffect, useRef } from 'react';
import { Globe } from 'lucide-react';
import type { Grounding } from '@envoy/ai';

/** Google's HTML, without anything that could run: scripts, inline handlers, javascript: links. */
export function safeSuggestions(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, iframe, object, embed').forEach((n) => n.remove());
  for (const el of doc.querySelectorAll('*')) {
    for (const a of [...el.attributes]) {
      if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value)))
        el.removeAttribute(a.name);
    }
    // A suggestion opens Google in a new tab, so the chat (in memory only) isn't lost.
    if (el.tagName === 'A') {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
  }
  return doc.head.innerHTML + doc.body.innerHTML;
}

function Suggestions({ html }: { html: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    root.innerHTML = safeSuggestions(html);
  }, [html]);
  return <div ref={host} data-testid="search-suggestions" />;
}

export function WebSources({ grounding }: { grounding: Grounding }) {
  return (
    <section
      aria-label="Web sources"
      className="flex flex-col gap-2.5 rounded-[12px] border border-cloud/40 bg-cloud-tint/20 px-4 py-3 text-[13.5px] text-ink"
    >
      <p className="m-0 flex items-center gap-2 font-semibold text-cloud-on-tint">
        <Globe size={15} aria-hidden="true" /> Searched the web
        {grounding.queries.length > 0 && (
          <span className="font-normal text-muted">
            for {grounding.queries.map((q) => `"${q}"`).join(', ')}
          </span>
        )}
      </p>
      {grounding.sources.length > 0 ? (
        <ol className="m-0 flex list-none flex-col gap-1 p-0">
          {grounding.sources.map((s) => (
            <li key={s.n} className="flex gap-2">
              <span className="font-mono text-muted">[{s.n}]</span>
              <a
                href={s.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all text-cloud-on-tint underline underline-offset-4"
              >
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      ) : (
        <p className="m-0 text-muted">The answer didn't cite a web page.</p>
      )}
      {grounding.suggestionsHtml && <Suggestions html={grounding.suggestionsHtml} />}
      <p className="m-0 text-[12px] text-muted">
        Only the masked excerpt you approved was sent. Searches are written by the cloud model from
        it, so they carry tags at most, never your details.
      </p>
    </section>
  );
}
