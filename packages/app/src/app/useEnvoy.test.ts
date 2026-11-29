import { describe, expect, it, vi } from 'vitest';

vi.mock('@envoy/ai', async (orig) => ({
  ...(await orig<typeof import('@envoy/ai')>()),
  createStepModel: vi.fn(
    (_ai, step: string, settings: { cloudModel: string }, _s, cloudOnly?: boolean) => ({
      step,
      model: settings.cloudModel,
      cloudOnly: !!cloudOnly,
    }),
  ),
}));

const { buildDeps } = await import('./useEnvoy');
const settings = {
  cloudModel: 'gemini-4-hydrogen',
  fastCloudModel: 'gemini-3.5-flash-lite',
  cloudDefault: 'fast' as const,
  promptVersion: 'v1',
};
const ai = {} as Parameters<typeof buildDeps>[0];

describe('buildDeps', () => {
  it('the fast cloud model (the default): no fallback and no web search', () => {
    const d = buildDeps(
      ai,
      { ...settings, cloudModel: settings.fastCloudModel },
      true,
      settings.fastCloudModel,
    );
    expect(d.searchModel).toBeUndefined();
    expect(d.reasonFallback).toBeUndefined();
  });

  it('the capable model runs cloud-only, with the fast model behind it, and no web search', () => {
    const d = buildDeps(ai, settings, false, settings.fastCloudModel);
    expect(d.searchModel).toBeUndefined();
    expect(d.models.reason).toMatchObject({ model: 'gemini-4-hydrogen', cloudOnly: true });
    expect(d.reasonFallback).toMatchObject({ model: 'gemini-3.5-flash-lite' });
  });
});
