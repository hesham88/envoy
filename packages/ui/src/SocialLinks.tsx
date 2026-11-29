/**
 * Envoy's social accounts, as line icons drawn in the same 24px, 1.75-stroke style as the rest of
 * the interface (lucide-react ships no brand icons).
 */
import type { ReactNode } from 'react';

export const DISCLAIMER = 'Envoy is AI and can make mistakes.';

export const SOCIAL_LINKS = [
  { id: 'discord', label: 'Discord', href: 'https://discord.gg/qfdqePCxVJ' },
  { id: 'instagram', label: 'Instagram', href: 'https://www.instagram.com/envoyhybrid.ai/' },
  { id: 'facebook', label: 'Facebook', href: 'https://www.facebook.com/envoyhybridai' },
  { id: 'linkedin', label: 'LinkedIn', href: 'https://www.linkedin.com/company/envoyhybridai' },
  { id: 'youtube', label: 'YouTube', href: 'https://www.youtube.com/@EnvoyHybridAI' },
  { id: 'x', label: 'X', href: 'https://x.com/envoyhybridai' },
  { id: 'email', label: 'Email', href: 'mailto:envoyhybridai@gmail.com' },
] as const;

export const CONTACT_EMAIL = 'envoyhybridai@gmail.com';

type SocialId = (typeof SOCIAL_LINKS)[number]['id'];

const GLYPH: Record<SocialId, ReactNode> = {
  discord: (
    <>
      <path d="M8.6 5.4 8.1 4.3c-1.6.3-3 .8-4.3 1.6C1.9 8.8 1.3 11.8 1.6 14.9c1.5 1.2 3.2 2 5 2.5l1.1-1.9" />
      <path d="m15.4 5.4.5-1.1c1.6.3 3 .8 4.3 1.6 1.9 2.9 2.5 5.9 2.2 9-1.5 1.2-3.2 2-5 2.5l-1.1-1.9" />
      <path d="M6.8 7.4c3.4-1.4 7-1.4 10.4 0M6.8 15.4c3.4 1.4 7 1.4 10.4 0" />
      <circle cx="9" cy="11.6" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="15" cy="11.6" r="1.25" fill="currentColor" stroke="none" />
    </>
  ),
  instagram: (
    <>
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.4" cy="6.6" r="1.05" fill="currentColor" stroke="none" />
    </>
  ),
  facebook: (
    <path d="M17.5 2.5h-3a4.5 4.5 0 0 0-4.5 4.5v3H7v4h3v7.5h4V14h3l.8-4H14V7.2c0-.6.5-1 1-1h2.5z" />
  ),
  linkedin: (
    <>
      <rect x="2.5" y="2.5" width="19" height="19" rx="3.5" />
      <path d="M7.5 10.5v6.5M7.5 7.2v.1M11.3 17v-6.5M11.3 13.4c0-1.7 1.2-2.9 2.7-2.9s2.6 1.1 2.6 2.9V17" />
    </>
  ),
  youtube: (
    <>
      <rect x="1.8" y="5" width="20.4" height="14" rx="4.2" />
      <path d="m10 9.2 5.2 2.8-5.2 2.8z" fill="currentColor" />
    </>
  ),
  x: (
    <>
      <path d="M4 4h4.6L20 20h-4.6z" />
      <path d="M19.6 4 13.3 11.1M4.4 20l6.3-7.1" />
    </>
  ),
  email: (
    <>
      <rect x="2.5" y="5" width="19" height="14" rx="3" />
      <path d="m3.5 6.5 8.5 6.5 8.5-6.5" />
    </>
  ),
};

export function SocialIcon({ id, size = 20 }: { id: SocialId; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {GLYPH[id]}
    </svg>
  );
}

/**
 * A row of round icon links. `className` styles each link (colours differ between pages);
 * `compact` fits all of them in one row of the narrow side panel.
 */
export function SocialLinks({
  className = '',
  size = 18,
  compact = false,
}: {
  className?: string;
  size?: number;
  compact?: boolean;
}) {
  return (
    <ul
      className={`m-0 flex list-none flex-wrap items-center p-0 ${compact ? 'gap-1' : 'gap-2'}`}
      aria-label="Envoy on social media"
    >
      {SOCIAL_LINKS.map((s) => (
        <li key={s.id}>
          <a
            href={s.href}
            {...(s.id === 'email'
              ? { 'aria-label': `Email Envoy at ${CONTACT_EMAIL}`, title: CONTACT_EMAIL }
              : {
                  target: '_blank',
                  rel: 'noopener noreferrer',
                  'aria-label': `Envoy on ${s.label} (opens in a new tab)`,
                  title: s.label,
                })}
            className={`grid ${compact ? 'size-7' : 'size-9'} place-items-center rounded-full border transition-colors ${className}`}
          >
            <SocialIcon id={s.id} size={size} />
          </a>
        </li>
      ))}
    </ul>
  );
}
