import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { networkLog, type Deps } from '@envoy/ai';
import type { EnvoyRuntime } from '../app/useEnvoy';
import { ChatApp } from './ChatApp';

const Q = /Can my landlord raise the rent 20% this year\?/;

function setup() {
  // The cloud never answers until it is aborted, like a slow request in flight.
  const generateContent = vi.fn(
    (_p: string, o?: { signal?: AbortSignal }) =>
      new Promise((_, reject) =>
        o?.signal?.addEventListener('abort', () =>
          reject(new DOMException('The operation was aborted.', 'AbortError')),
        ),
      ),
  );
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
      models: { reason: { generateContent } },
      getDeviceStatus: async () => 'no-api',
    } as unknown as Deps,
    configError: null,
    enablePrivateMode: vi.fn(),
    refreshStatus: vi.fn(async () => undefined),
  };
  return { runtime, generateContent };
}

beforeEach(() => networkLog.clear());
afterEach(() => vi.restoreAllMocks());

describe('ChatApp Stop', () => {
  it('stops a request in flight: it is aborted, the ledger shows it left, and nothing else happens', async () => {
    const user = userEvent.setup();
    const { runtime, generateContent } = setup();
    render(<ChatApp runtime={runtime} />);
    await user.click(screen.getByRole('button', { name: Q }));
    await user.click(await screen.findByRole('button', { name: 'Approve and send' }));
    await user.click(await screen.findByRole('button', { name: 'Stop' }));

    expect(
      await screen.findByText(/Stopped\. The masked excerpt you approved had already left/),
    ).toBeInTheDocument();
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull(); // no error, no diagnosis
    expect(networkLog.entries.filter((e) => e.stopped)).toHaveLength(1);
  });
});
