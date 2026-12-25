// Reports unexpected JavaScript errors to our own server (POST /client-errors)
// so problems in the field can be found. Only the error text, its stack, the
// app version and the platform are sent — never patient data. Nothing is sent
// while signed out.
import { Platform } from 'react-native';
import { getToken } from '../api/client';
import * as api from '../api/endpoints';
import { APP_VERSION } from '../appInfo';

const MIN_GAP_MS = 10_000;
const MAX_PER_RUN = 10;

let lastSentAt = 0;
let sentThisRun = 0;
const seen = new Set<string>();

export function reportError(error: unknown, context: { fatal?: boolean; screen?: string } = {}) {
  try {
    if (!getToken()) return;
    const e = error as { message?: unknown; stack?: unknown };
    const message = String(e?.message ?? error ?? 'Unknown error').slice(0, 500);
    const now = Date.now();
    if (seen.has(message) || sentThisRun >= MAX_PER_RUN || now - lastSentAt < MIN_GAP_MS) return;
    seen.add(message);
    lastSentAt = now;
    sentThisRun += 1;
    api.reportClientError({
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      appVersion: APP_VERSION,
      message,
      stack: typeof e?.stack === 'string' ? e.stack.slice(0, 6000) : undefined,
      context: {
        fatal: !!context.fatal,
        os: `${Platform.OS} ${String(Platform.Version)}`,
        ...(context.screen ? { screen: context.screen } : {}),
      },
    }).catch(() => { /* reporting must never cause another error */ });
  } catch {
    // never throw from the reporter
  }
}

let installed = false;

// Wraps React Native's global handler: report, then let the normal handling
// (red box in development, crash in release) carry on.
export function installErrorReporter() {
  if (installed) return;
  installed = true;
  const g = globalThis as any;
  const utils = g?.ErrorUtils;
  if (!utils?.setGlobalHandler) return;
  const previous = typeof utils.getGlobalHandler === 'function' ? utils.getGlobalHandler() : null;
  utils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
    reportError(error, { fatal: !!isFatal });
    if (previous) previous(error, isFatal);
  });
}
