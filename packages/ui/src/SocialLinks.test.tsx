import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SocialLinks } from './SocialLinks';

describe('SocialLinks', () => {
  it('links every account in a new tab, safely, with a name', () => {
    render(<SocialLinks />);
    const links = screen.getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      'https://discord.gg/qfdqePCxVJ',
      'https://www.instagram.com/envoyhybrid.ai/',
      'https://www.facebook.com/envoyhybridai',
      'https://www.linkedin.com/company/envoyhybridai',
    ]);
    for (const a of links) {
      expect(a).toHaveAttribute('target', '_blank');
      expect(a).toHaveAttribute('rel', 'noopener noreferrer');
      expect(a.getAttribute('aria-label')).toMatch(/^Envoy on \w+ \(opens in a new tab\)$/);
    }
  });
});
