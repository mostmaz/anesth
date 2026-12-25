// Entries charted while the connection is down.
//
// A write that cannot reach the server is kept here (encrypted, in the device
// keystore) and sent again when the connection returns. Every entry carries a
// key the server remembers (Idempotency-Key), so an entry whose first attempt
// did reach the server is not saved twice when it is re-sent.
import { ApiError, apiFetch, errorCode, isNetworkError } from '../api/client';
import { secureGet, secureSet } from './secureStore';

export type QueuedKind = 'vitals' | 'io' | 'administer' | 'lineCheck';

export interface QueuedWrite {
  // Also the Idempotency-Key.
  id: string;
  kind: QueuedKind;
  path: string;
  body: Record<string, any>;
  // Short description shown to the user ("Vitals", "Meropenem 1 g", …).
  label: string;
  patientId: string;
  patientName: string;
  // The entry is only ever sent while this user is signed in.
  userId: string;
  createdAt: number;
  attempts: number;
}

export interface FlushResult {
  sent: QueuedWrite[];
  // Entries the server refused; they are removed from the queue.
  dropped: Array<{ item: QueuedWrite; message: string }>;
  remaining: number;
}

const KEY = 'queue';
const MAX_ENTRIES = 200;

let items: QueuedWrite[] = [];
let loaded = false;
let flushing: Promise<FlushResult> | null = null;
const listeners = new Set<() => void>();

function notify() { listeners.forEach(fn => { try { fn(); } catch { /* ignore */ } }); }

export function subscribeQueue(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

async function persist() {
  await secureSet(KEY, JSON.stringify(items));
}

// Reads the queue saved by an earlier run of the app. Safe to call repeatedly.
export async function loadQueue(): Promise<void> {
  if (loaded) return;
  loaded = true;
  const raw = await secureGet(KEY);
  if (!raw) return;
  try {
    const saved = JSON.parse(raw);
    if (Array.isArray(saved)) {
      // Entries added before the saved queue finished loading go after it.
      items = [...saved.filter(x => x && x.id && x.path), ...items];
      notify();
    }
  } catch {
    // unreadable — start empty
  }
}

export function pendingFor(userId: string | null | undefined): QueuedWrite[] {
  if (!userId) return [];
  return items.filter(i => i.userId === userId);
}

export function pendingCount(userId: string | null | undefined): number {
  return pendingFor(userId).length;
}

// A key that is unique per entry. Uniqueness is what matters here (the server
// ties the key to the signed-in user), not unpredictability.
export function newKey(): string {
  const part = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');
  return `m${Date.now().toString(36)}-${part()}-${part()}`;
}

export async function enqueue(item: QueuedWrite): Promise<void> {
  if (items.length >= MAX_ENTRIES) {
    throw new Error('Too many unsent entries on this phone. Reconnect before charting more.');
  }
  items.push(item);
  notify();
  await persist();
}

export interface WriteRequest {
  kind: QueuedKind;
  path: string;
  body: Record<string, any>;
  label: string;
  patientId: string;
  patientName: string;
  userId: string;
}

// Sends a write now, or queues it when the server cannot be reached.
// Validation and permission errors are thrown as usual.
export async function sendOrQueue<T = unknown>(req: WriteRequest): Promise<{ queued: boolean; result?: T }> {
  const entry: QueuedWrite = { ...req, id: newKey(), createdAt: Date.now(), attempts: 0 };

  // Older unsent entries go first, so the chart keeps its order.
  if (pendingCount(req.userId) > 0) {
    await flushQueue(req.userId);
    if (pendingCount(req.userId) > 0) {
      await enqueue(entry);
      return { queued: true };
    }
  }

  try {
    const result = await apiFetch<T>(req.path, { method: 'POST', body: req.body, idempotencyKey: entry.id });
    return { queued: false, result };
  } catch (e) {
    if (isNetworkError(e)) {
      await enqueue({ ...entry, attempts: 1 });
      return { queued: true };
    }
    throw e;
  }
}

async function runFlush(userId: string): Promise<FlushResult> {
  const result: FlushResult = { sent: [], dropped: [], remaining: 0 };
  // Oldest first; stop at the first entry that cannot be sent yet.
  for (const item of pendingFor(userId)) {
    try {
      await apiFetch(item.path, { method: 'POST', body: item.body, idempotencyKey: item.id });
      items = items.filter(i => i.id !== item.id);
      result.sent.push(item);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      const stillSaving = status === 409 && errorCode(e) === 'IN_PROGRESS';
      if (status === 0 || status === 401 || status >= 500 || stillSaving) {
        // No connection, session ended, server fault, or the first attempt is
        // still being saved: keep everything and try again later.
        item.attempts += 1;
        break;
      }
      // The server refused this entry (it would refuse it every time).
      items = items.filter(i => i.id !== item.id);
      result.dropped.push({ item, message: (e as Error)?.message || 'Rejected by the server' });
    }
  }
  result.remaining = pendingCount(userId);
  notify();
  await persist();
  return result;
}

// Sends everything waiting for this user. Concurrent calls share one run.
export function flushQueue(userId: string): Promise<FlushResult> {
  if (!flushing) {
    flushing = runFlush(userId).finally(() => { flushing = null; });
  }
  return flushing;
}
