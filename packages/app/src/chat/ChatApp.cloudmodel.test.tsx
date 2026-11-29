import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InferenceSource } from 'firebase/ai';
import { networkLog, type Deps } from '@envoy/ai';
import type { EnvoyRuntime } from '../app/useEnvoy';
import { ChatApp } from './ChatApp';

const Q = /Can my landlord raise the rent 20% this year\?/;

function setup() {
  const reason = vi.fn(async (_p: string) => ({
    response: { text: () => 'At most 10% a year.', inferenceSource: InferenceSource.IN_CLOUD },
  }));
  const search = vi.fn(async (_p: string) => ({
    response: {
      text: () => '[LANDLORD] may raise it by at most 10% a year.',
      inferenceSource: InferenceSource.IN_CLOUD,
      candidates: [
        {
          groundingMetadata: {
            webSearchQueries: ['rent increase cap'],
            groundingChunks: [{ web: { uri: 'https://example.org/rent', title: 'example.org' } }],
            groundingSupports: [
              {
                segment: {
                  partIndex: 0,
                  startIndex: 0,
                  endIndex: 0,
                  text: '[LANDLORD] may raise it by at most 10% a year.',
                },
                groundingChunkIndices: [0],
              },
            ],
          },
        },
      ],
    },
  }));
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
      models: { reason: { generateContent: reason } },
      searchModel: { generateContent: search },
      getDeviceStatus: async () => 'no-api',
    } as unknown as Deps,
    configError: null,
    enablePrivateMode: vi.fn(),
    refreshStatus: vi.fn(async () => undefined),
  };
  return { runtime, reason, search };
}

beforeEach(() => networkLog.clear());
afterEach(() => vi.restoreAllMocks());

describe('ChatApp cloud models', () => {
  it('has no Web search switch: the cloud answers from the approved excerpt alone', async () => {
    const user = userEvent.setup();
    const { runtime, reason, search } = setup();
    render(<ChatApp runtime={runtime} />);
    expect(screen.queryByRole('switch', { name: /Web search/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: Q }));
    await user.click(await screen.findByRole('button', { name: 'Approve and send' }));
    await screen.findByText('At most 10% a year.');
    expect(search).not.toHaveBeenCalled();
    expect(reason).toHaveBeenCalledTimes(1);
  });

  it('the capable model took too long: the fast model answers, and the answer says why', async () => {
    const user = userEvent.setup();
    const { runtime } = setup();
    let release: (v: unknown) => void = () => {};
    const reason = vi.fn(
      () =>
        new Promise((_, reject) => {
          release = () => reject(new DOMException('Timeout has expired.', 'AbortError'));
        }),
    );
    const fast = vi.fn(async (_p: string) => ({
      response: { text: () => 'At most 10% a year.', inferenceSource: InferenceSource.IN_CLOUD },
    }));
    const capable: EnvoyRuntime = {
      ...runtime,
      fastCloud: false,
      setFastCloud: vi.fn(),
      deps: {
        ...runtime.deps!,
        models: { reason: { generateContent: reason } },
        reasonFallback: { generateContent: fast },
      } as unknown as Deps,
    };
    render(<ChatApp runtime={capable} />);
    await user.click(screen.getByRole('button', { name: Q }));
    await user.click(await screen.findByRole('button', { name: 'Approve and send' }));
    expect(
      await screen.findByText(/gemini-3\.8-flash thinks carefully, so this can take up to a minute/),
    ).toBeInTheDocument();
    release(undefined);
    await screen.findByText('At most 10% a year.');
    expect(
      screen.getByText(
        'gemini-3.8-flash took too long, so gemini-3.5-flash-lite answered instead.',
        { exact: false },
      ),
    ).toBeInTheDocument();
  });
});
