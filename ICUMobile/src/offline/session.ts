// "Keep me signed in on this device": the session is kept in the device
// keystore (see secureStore.ts), never in plain storage, and only when the
// person ticked the box at sign-in. It is removed on sign-out and whenever the
// server stops accepting it.
import type { RealUser } from '../api/endpoints';
import { secureGet, secureRemove, secureSet } from './secureStore';

const KEY = 'session';

export interface SavedSession {
  token: string;
  fileToken: string | null;
  user: RealUser;
  mustChangePassword: boolean;
  savedAt: number;
}

// Expiry time (ms) from a JWT's payload, or null if it cannot be read.
function tokenExpiry(token: string): number | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const b64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeBase64(b64);
    const exp = JSON.parse(json)?.exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

// Minimal base64 decoder (ASCII output is all a JWT payload's `exp` needs),
// so this does not depend on atob being present in the JS engine.
function decodeBase64(input: string): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const ch of input.replace(/=+$/, '')) {
    const v = chars.indexOf(ch);
    if (v < 0) continue;
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((buffer >> bits) & 0xff);
    }
  }
  return out;
}

export async function saveSession(session: Omit<SavedSession, 'savedAt'>): Promise<boolean> {
  return secureSet(KEY, JSON.stringify({ ...session, savedAt: Date.now() }));
}

// The remembered session, or null when there is none or it has expired.
export async function loadSession(): Promise<SavedSession | null> {
  const raw = await secureGet(KEY);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as SavedSession;
    if (!s?.token || !s?.user?.id) { await clearSession(); return null; }
    const exp = tokenExpiry(s.token);
    if (exp !== null && exp <= Date.now() + 60_000) { await clearSession(); return null; }
    return s;
  } catch {
    await clearSession();
    return null;
  }
}

export async function hasSavedSession(): Promise<boolean> {
  return (await secureGet(KEY)) !== null;
}

export async function clearSession(): Promise<void> {
  await secureRemove(KEY);
}
