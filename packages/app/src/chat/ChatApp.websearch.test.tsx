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

describe('ChatApp web search', () => {
  it('is off by default: the answer comes from the attachment only', async () => {
    const user = userEvent.setup();
    const { runtime, reason, search } = setup();
    render(<ChatApp runtime={runtime} />);
    expect(screen.getByRole('switch', { name: /Web search/ })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await user.click(screen.getByRole('button', { name: Q }));
    await user.click(await screen.findByRole('button', { name: 'Approve and send' }));
    await screen.findByText('At most 10% a year.');
    expect(search).not.toHaveBeenCalled();
    expect(reason).toHaveBeenCalledTimes(1);
  });

  it('on: says so before approval, then shows the cited sources', async () => {
    const user = userEvent.setup();
    const { runtime, reason, search } = setup();
    render(<ChatApp runtime={runtime} />);
    await user.click(screen.getByRole('switch', { name: /Web search/ }));
    await user.click(screen.getByRole('button', { name: Q }));
    expect(await screen.findByText(/Web search is on\./)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approve and send' }));
    expect(await screen.findByRole('link', { name: 'example.org' })).toHaveAttribute(
      'href',
      'https://example.org/rent',
    );
    expect(screen.getByText(/"rent increase cap"/)).toBeInTheDocument();
    expect(search).toHaveBeenCalledTimes(1);
    expect(reason).not.toHaveBeenCalled();
  });

  it('is off and disabled while Local only is on', async () => {
    const user = userEvent.setup();
    const { runtime } = setup();
    render(<ChatApp runtime={runtime} />);
    await user.click(screen.getByRole('switch', { name: /Web search/ }));
    await user.click(screen.getByRole('switch', { name: /Local only/ }));
    const web = screen.getByRole('switch', { name: /Web search/ });
    expect(web).toBeDisabled();
    expect(web).toHaveAttribute('aria-checked', 'false');
  });
});
