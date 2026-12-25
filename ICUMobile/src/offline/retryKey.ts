// A safe second tap for entries that are not queued because they need the
// server's answer (a new prescription, for example).
//
// When the connection drops in the middle of a save, the app cannot tell
// whether the entry reached the server. If the very same entry is sent again
// within a few minutes it goes out under the same Idempotency-Key, so the
// server answers with the first result instead of saving it twice.
import { ApiError, errorCode } from '../api/client';
import { newKey } from './queue';

const KEEP_MS = 10 * 60_000;

// Entries whose last attempt ended without a clear answer: fingerprint → key.
const unanswered = new Map<string, { key: string; at: number }>();

// No answer, a server fault, or "the first attempt is still being saved".
function outcomeUnknown(e: unknown): boolean {
  const status = e instanceof ApiError ? e.status : 0;
  return status === 0 || status >= 500 || (status === 409 && errorCode(e) === 'IN_PROGRESS');
}

// `fingerprint` identifies the entry by its content (leave out anything that
// changes between attempts, such as "now"). A changed entry gets a new key.
export async function sendOnce<T>(
  fingerprint: string,
  send: (idempotencyKey: string) => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  const earlier = unanswered.get(fingerprint);
  const reuse = earlier && now() - earlier.at < KEEP_MS ? earlier : null;
  const key = reuse ? reuse.key : newKey();
  try {
    const result = await send(key);
    unanswered.delete(fingerprint);
    return result;
  } catch (e) {
    // The server remembers a refusal under the key too, so after a clear "no"
    // the corrected entry must go out under a new one.
    if (outcomeUnknown(e)) unanswered.set(fingerprint, { key, at: reuse ? reuse.at : now() });
    else unanswered.delete(fingerprint);
    throw e;
  }
}
