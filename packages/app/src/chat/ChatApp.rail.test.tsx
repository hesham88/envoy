import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Deps } from '@envoy/ai';
import type { EnvoyRuntime } from '../app/useEnvoy';
import { PREF_KEYS } from '../lib/prefs';
import { ChatApp } from './ChatApp';

const runtime: EnvoyRuntime = {
  status: 'no-api',
  progress: null,
  settings: {
    cloudModel: 'gemini-3.8-flash',
    fastCloudModel: 'gemini-3.5-flash-lite',
    cloudDefault: 'fast',
    promptVersion: 'v1',
  },
  deps: {
    runPrivate: vi.fn(),
    models: {},
    getDeviceStatus: async () => 'no-api',
  } as unknown as Deps,
  configError: null,
  enablePrivateMode: vi.fn(),
  refreshStatus: vi.fn(async () => undefined),
};

afterEach(() => localStorage.clear());

describe('side panel drawer', () => {
  it('folds and opens, keeps every action reachable, and remembers the choice', async () => {
    const user = userEvent.setup();
    localStorage.setItem(PREF_KEYS.rail, 'open');
    const { unmount } = render(<ChatApp runtime={runtime} />);
    const fold = screen.getByRole('button', { name: 'Fold the side panel' });
    expect(fold).toHaveAttribute('aria-expanded', 'true');
    await user.click(fold);
    const open = screen.getByRole('button', { name: 'Open the side panel' });
    expect(open).toHaveAttribute('aria-expanded', 'false');
    // Folded, the actions are icons that still carry their names.
    const rail = screen.getByRole('complementary', { name: 'Envoy' });
    for (const name of [/^New chat$/, /^Your rules/, /^What leaves$/, /^History/])
      expect(
        Array.from(rail.querySelectorAll('button')).some((b) => name.test(b.textContent ?? '')),
      ).toBe(true);
    expect(localStorage.getItem(PREF_KEYS.rail)).toBe('closed');
    unmount();
    render(<ChatApp runtime={runtime} />);
    expect(screen.getByRole('button', { name: 'Open the side panel' })).toBeInTheDocument();
  });

  it('shows the disclaimer under the message box', () => {
    render(<ChatApp runtime={runtime} />);
    expect(screen.getByText(/Envoy is AI and can make mistakes\./)).toBeInTheDocument();
  });
});
