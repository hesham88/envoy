/**
 * Runtime hook: starts Firebase once, loads Remote Config, tracks the on-device model,
 * and builds the per-step models the pipeline needs.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PREF_KEYS, usePref } from '../lib/prefs';
import { DETECT_SCHEMA, MINIMIZE_SCHEMA, ROUTE_SCHEMA, type Step } from '@envoy/core';
import {
  diagnoseCloud,
  type AppCheckMode,
  type CloudProblem,
  createSearchModel,
  createStepModel,
  DEFAULT_SETTINGS,
  getDeviceStatus,
  initEnvoy,
  loadRemoteSettings,
  runPrivate,
  cancelPrivateSteps,
  type Deps,
  type FirebaseEnv,
  type DeviceStatus,
  type JsonSchema,
  type RemoteSettings,
} from '@envoy/ai';

const CLOUD_CHOICES = ['fast', 'capable'] as const;

const SCHEMAS: Partial<Record<Step, JsonSchema>> = {
  detect: DETECT_SCHEMA as unknown as JsonSchema,
  minimize: MINIMIZE_SCHEMA as unknown as JsonSchema,
  route: ROUTE_SCHEMA as unknown as JsonSchema,
};
const STEPS: Step[] = ['detect', 'minimize', 'route', 'answerLocal', 'reason'];

/** The models each step uses. Web search is available with either cloud model. */
export function buildDeps(
  ai: Parameters<typeof createStepModel>[0],
  settings: RemoteSettings,
  fastCloud: boolean,
  fastCloudModel: string,
): Deps {
  const models = Object.fromEntries(
    STEPS.map((s) => [s, createStepModel(ai, s, settings, SCHEMAS[s])]),
  ) as Deps['models'];
  // Web search (off unless the person turns it on per question): cloud only, Gemini 2.5 Flash-Lite.
  const searchModel = createSearchModel(ai);
  if (fastCloud || settings.cloudModel === fastCloudModel)
    return { runPrivate, models, getDeviceStatus, searchModel };
  // The capable model (Gemini 4 Hydrogen) runs cloud-only: if it can't answer (its free daily
  // quota is small), the fast model answers instead, and only then the device.
  models.reason = createStepModel(ai, 'reason', settings, undefined, true);
  const reasonFallback = createStepModel(ai, 'reason', { ...settings, cloudModel: fastCloudModel });
  return { runPrivate, models, getDeviceStatus, reasonFallback, searchModel };
}

export type EnvoyStatus = DeviceStatus | 'checking';

export interface EnvoyRuntime {
  status: EnvoyStatus;
  progress: number | null;
  settings: RemoteSettings;
  deps: Deps | null;
  configError: string | null;
  /** Must be called from a click handler: Chrome needs a user gesture to download the model. */
  enablePrivateMode: () => void;
  refreshStatus: () => Promise<void>;
  /**
   * Loads the on-device model ahead of the first real step (the first call is the slow one). Safe to call
   * often: it runs once, and only when the model is available. Await it before a run so the two never
   * hold sessions at the same time.
   */
  warmUp?: () => Promise<void>;
  /** Stops the on-device step that is running; the run then finishes in Basic protection. */
  cancelPrivate?: () => void;
  /** The faster cloud model instead of the default (Gemini 4 Hydrogen). */
  fastCloud?: boolean;
  setFastCloud?: (fast: boolean) => void;
  /** After the cloud step fell back to the device: why (App Check, offline, or the model). */
  diagnoseCloud?: () => Promise<CloudProblem>;
  /** What the Firebase stack is doing right now, shown in About (FS-T14). */
  firebase?: { remoteConfigAt: number | null; appCheck: 'recaptcha' | 'no-script' | 'none' };
}

/** Where the Firebase settings come from: each app reads its own build environment. */
export interface EnvoyConfig {
  readEnv: () => FirebaseEnv;
  cloudModelOverride?: () => string | undefined;
  /** Development build: allows the App Check debug token. */
  dev: boolean;
  /** How App Check is set up; extension pages can't load the reCAPTCHA script. */
  appCheck?: AppCheckMode;
}

export function useEnvoy(config: EnvoyConfig): EnvoyRuntime {
  const boot = useMemo(() => {
    try {
      return {
        ...initEnvoy(config.readEnv(), {
          dev: config.dev,
          ...(config.appCheck ? { appCheck: config.appCheck } : {}),
        }),
        error: null as string | null,
      };
    } catch (e) {
      return { app: null, ai: null, appCheck: null, error: (e as Error).message };
    }
  }, []);
  const [status, setStatus] = useState<EnvoyStatus>('checking');
  const [progress, setProgress] = useState<number | null>(null);
  const [remote, setSettings] = useState<RemoteSettings>(DEFAULT_SETTINGS);
  const [remoteConfigAt, setRemoteConfigAt] = useState<number | null>(null);
  // The cloud model: the person's saved choice, else Remote Config's default (fast unless changed).
  const [cloudChoice, setCloudChoice] = usePref(PREF_KEYS.cloudModel, CLOUD_CHOICES);
  const fastCloud = (cloudChoice ?? remote.cloudDefault) === 'fast';
  const setFastCloud = useCallback(
    (fast: boolean) => setCloudChoice(fast ? 'fast' : 'capable'),
    [setCloudChoice],
  );
  const settings = useMemo<RemoteSettings>(
    () => ({ ...remote, cloudModel: fastCloud ? remote.fastCloudModel : remote.cloudModel }),
    [remote, fastCloud],
  );
  const polling = useRef<number | null>(null);

  const refreshStatus = useCallback(async () => setStatus(await getDeviceStatus()), []);

  useEffect(() => {
    void refreshStatus();
    if (boot.app) {
      void loadRemoteSettings(boot.app).then((s) => {
        setSettings({ ...s, cloudModel: config.cloudModelOverride?.() ?? s.cloudModel });
        setRemoteConfigAt(Date.now());
      });
    }
    return () => {
      if (polling.current) window.clearInterval(polling.current);
    };
  }, [boot.app, refreshStatus]);

  const deps = useMemo<Deps | null>(
    () => (boot.ai ? buildDeps(boot.ai, settings, fastCloud, remote.fastCloudModel) : null),
    [boot.ai, settings, fastCloud, remote.fastCloudModel],
  );

  // Chrome may be downloading its model on its own (or stuck, e.g. without 22 GB free): keep
  // checking, so the app switches to Private mode when it's ready, without a reload.
  useEffect(() => {
    if (status !== 'downloading' || polling.current) return;
    const id = window.setInterval(() => void refreshStatus(), 15000);
    return () => window.clearInterval(id);
  }, [status, refreshStatus]);

  const enablePrivateMode = useCallback(() => {
    if (!deps) return;
    setProgress(0);
    setStatus('downloading');
    if (!polling.current) polling.current = window.setInterval(() => void refreshStatus(), 2000);
    deps.models.route
      .initializeDeviceModel((p) => setProgress(p))
      .then(refreshStatus)
      .catch(refreshStatus)
      .finally(() => {
        setProgress(null);
        if (polling.current) window.clearInterval(polling.current);
        polling.current = null;
      });
  }, [deps, refreshStatus]);

  const warm = useRef<Promise<void> | null>(null);
  const warmUp = useCallback(() => {
    if (!deps || status !== 'available') return Promise.resolve();
    // A tiny guarded on-device call (it appears in the network ledger as a device call, like any other).
    warm.current ??= deps
      .runPrivate(deps.models.answerLocal, 'Reply with the single word: ready', 'answerLocal')
      .then(
        () => undefined,
        () => undefined,
      );
    return warm.current;
  }, [deps, status]);

  return {
    status,
    progress,
    settings,
    deps,
    configError: boot.error,
    enablePrivateMode,
    refreshStatus,
    warmUp,
    diagnoseCloud: () => diagnoseCloud(boot.appCheck ?? null),
    firebase: {
      remoteConfigAt,
      appCheck: boot.appCheck ? (config.appCheck ?? 'recaptcha') : 'none',
    },
    cancelPrivate: cancelPrivateSteps,
    fastCloud,
    setFastCloud,
  };
}
