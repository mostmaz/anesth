/**
 * Second tap after a lost reply: the same entry must go out under the same
 * Idempotency-Key (so the server cannot save it twice), and a corrected or
 * refused entry under a new one.
 */

jest.mock('../src/offline/secureStore', () => ({
  secureStoreAvailable: () => true,
  secureGet: jest.fn(async () => null),
  secureSet: jest.fn(async () => true),
  secureRemove: jest.fn(async () => {}),
}));

jest.mock('../src/api/client', () => {
  class ApiError extends Error {
    status: number;
    payload: unknown;
    constructor(message: string, status: number, payload: unknown) {
      super(message);
      this.status = status;
      this.payload = payload;
    }
  }
  return {
    ApiError,
    apiFetch: jest.fn(),
    isNetworkError: (e: any) => e instanceof ApiError && e.status === 0,
    errorCode: (e: any) => (e instanceof ApiError && e.payload && typeof e.payload === 'object' ? (e.payload as any).code : undefined),
  };
});

// Makes this file a module, so its helpers do not clash with other test files.
export {};

type RetryKey = typeof import('../src/offline/retryKey');

function fresh(): { sendOnce: RetryKey['sendOnce']; ApiError: any } {
  jest.resetModules();
  const client = require('../src/api/client');
  return { sendOnce: require('../src/offline/retryKey').sendOnce, ApiError: client.ApiError };
}

// Runs one attempt and returns the key it went out under.
async function attempt(sendOnce: RetryKey['sendOnce'], fingerprint: string, outcome: unknown, now?: () => number): Promise<string> {
  let used = '';
  const send = async (key: string) => {
    used = key;
    if (outcome instanceof Error) throw outcome;
    return outcome;
  };
  await sendOnce(fingerprint, send, now).catch(() => {});
  return used;
}

describe('safe second tap (sendOnce)', () => {
  it('returns the result and uses a key the server accepts', async () => {
    const { sendOnce } = fresh();
    let used = '';
    const result = await sendOnce('order-a', async key => { used = key; return { id: 'm1' }; });
    expect(result).toEqual({ id: 'm1' });
    expect(used).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });

  it('re-sends the same entry under the same key when the reply was lost', async () => {
    const { sendOnce, ApiError } = fresh();
    const first = await attempt(sendOnce, 'order-a', new ApiError('Network error', 0, null));
    const second = await attempt(sendOnce, 'order-a', new ApiError('Network error', 0, null));
    const third = await attempt(sendOnce, 'order-a', { id: 'm1' });
    expect(second).toBe(first);
    expect(third).toBe(first);
  });

  it('also keeps the key after a server fault or while the first attempt is still being saved', async () => {
    const { sendOnce, ApiError } = fresh();
    const first = await attempt(sendOnce, 'order-a', new ApiError('Server error', 500, null));
    const second = await attempt(sendOnce, 'order-a', new ApiError('Still being saved', 409, { code: 'IN_PROGRESS' }));
    const third = await attempt(sendOnce, 'order-a', { id: 'm1' });
    expect(second).toBe(first);
    expect(third).toBe(first);
  });

  it('uses a new key once the entry was saved', async () => {
    const { sendOnce } = fresh();
    const first = await attempt(sendOnce, 'order-a', { id: 'm1' });
    const second = await attempt(sendOnce, 'order-a', { id: 'm2' });
    expect(second).not.toBe(first);
  });

  it('uses a new key after the server refused the entry', async () => {
    const { sendOnce, ApiError } = fresh();
    const lost = await attempt(sendOnce, 'order-a', new ApiError('Network error', 0, null));
    const refused = await attempt(sendOnce, 'order-a', new ApiError('Dose is too long', 400, null));
    const corrected = await attempt(sendOnce, 'order-a', { id: 'm1' });
    expect(refused).toBe(lost);
    expect(corrected).not.toBe(refused);
  });

  it('gives a changed entry its own key', async () => {
    const { sendOnce, ApiError } = fresh();
    const first = await attempt(sendOnce, 'order-a', new ApiError('Network error', 0, null));
    const changed = await attempt(sendOnce, 'order-b', new ApiError('Network error', 0, null));
    expect(changed).not.toBe(first);
  });

  it('forgets an unanswered entry after ten minutes', async () => {
    const { sendOnce, ApiError } = fresh();
    let clock = 1_000_000;
    const now = () => clock;
    const first = await attempt(sendOnce, 'order-a', new ApiError('Network error', 0, null), now);
    clock += 9 * 60_000;
    const soon = await attempt(sendOnce, 'order-a', new ApiError('Network error', 0, null), now);
    clock += 2 * 60_000; // 11 minutes after the first attempt
    const later = await attempt(sendOnce, 'order-a', { id: 'm1' }, now);
    expect(soon).toBe(first);
    expect(later).not.toBe(first);
  });

  it('passes the failure on to the caller', async () => {
    const { sendOnce, ApiError } = fresh();
    await expect(sendOnce('order-a', async () => { throw new ApiError('Network error', 0, null); })).rejects.toThrow('Network error');
  });
});
