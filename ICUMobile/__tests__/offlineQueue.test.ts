/**
 * Offline write queue: entries charted without a connection must be sent once,
 * in order, by the right user — and never silently lost.
 */

jest.mock('../src/offline/secureStore', () => {
  const store: Record<string, string> = {};
  return {
    secureStoreAvailable: () => true,
    secureGet: jest.fn(async (k: string) => (k in store ? store[k] : null)),
    secureSet: jest.fn(async (k: string, v: string) => { store[k] = v; return true; }),
    secureRemove: jest.fn(async (k: string) => { delete store[k]; }),
    __store: store,
  };
});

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

type Queue = typeof import('../src/offline/queue');

function fresh(): { queue: Queue; apiFetch: jest.Mock; ApiError: any; store: Record<string, string> } {
  jest.resetModules();
  const client = require('../src/api/client');
  const secure = require('../src/offline/secureStore');
  Object.keys(secure.__store).forEach(k => delete secure.__store[k]);
  client.apiFetch.mockReset();
  return { queue: require('../src/offline/queue'), apiFetch: client.apiFetch, ApiError: client.ApiError, store: secure.__store };
}

const write = (label: string, userId = 'nurse-1') => ({
  kind: 'vitals' as const, path: '/vitals', body: { patientId: 'p1', heartRate: 80, label },
  label, patientId: 'p1', patientName: 'Test Patient', userId,
});

describe('offline write queue', () => {
  it('sends straight away when online, with an idempotency key', async () => {
    const { queue, apiFetch } = fresh();
    apiFetch.mockResolvedValue({ id: 'v1' });
    const res = await queue.sendOrQueue(write('a'));
    expect(res).toEqual({ queued: false, result: { id: 'v1' } });
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch.mock.calls[0][1].idempotencyKey).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(queue.pendingCount('nurse-1')).toBe(0);
  });

  it('keeps an entry when the server cannot be reached and re-sends it with the same key', async () => {
    const { queue, apiFetch, ApiError, store } = fresh();
    apiFetch.mockRejectedValueOnce(new ApiError('Network error', 0, null));
    const res = await queue.sendOrQueue(write('a'));
    expect(res.queued).toBe(true);
    expect(queue.pendingCount('nurse-1')).toBe(1);
    expect(JSON.parse(store.queue)).toHaveLength(1);
    const firstKey = apiFetch.mock.calls[0][1].idempotencyKey;

    apiFetch.mockResolvedValue({ ok: true });
    const flushed = await queue.flushQueue('nurse-1');
    expect(flushed.sent).toHaveLength(1);
    expect(flushed.remaining).toBe(0);
    expect(apiFetch.mock.calls[1][1].idempotencyKey).toBe(firstKey);
    expect(JSON.parse(store.queue)).toHaveLength(0);
  });

  it('validation errors are not queued', async () => {
    const { queue, apiFetch, ApiError } = fresh();
    apiFetch.mockRejectedValueOnce(new ApiError('Heart rate must be between 0 and 350 bpm', 400, {}));
    await expect(queue.sendOrQueue(write('a'))).rejects.toThrow('Heart rate');
    expect(queue.pendingCount('nurse-1')).toBe(0);
  });

  it('sends in the order charted and stops at the first entry that cannot go yet', async () => {
    const { queue, apiFetch, ApiError } = fresh();
    apiFetch.mockRejectedValue(new ApiError('Network error', 0, null));
    await queue.sendOrQueue(write('first'));
    await queue.sendOrQueue(write('second'));
    await queue.sendOrQueue(write('third'));
    expect(queue.pendingFor('nurse-1').map(i => i.label)).toEqual(['first', 'second', 'third']);

    apiFetch.mockReset();
    apiFetch
      .mockResolvedValueOnce({})                                        // first goes
      .mockRejectedValueOnce(new ApiError('Network error', 0, null));   // second: connection lost again
    const flushed = await queue.flushQueue('nurse-1');
    expect(flushed.sent.map(i => i.label)).toEqual(['first']);
    expect(queue.pendingFor('nurse-1').map(i => i.label)).toEqual(['second', 'third']);
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });

  it('a new entry waits behind older unsent ones', async () => {
    const { queue, apiFetch, ApiError } = fresh();
    apiFetch.mockRejectedValue(new ApiError('Network error', 0, null));
    await queue.sendOrQueue(write('old'));
    apiFetch.mockClear();
    const res = await queue.sendOrQueue(write('new'));
    expect(res.queued).toBe(true);
    // Only the older entry was attempted; the new one was not sent ahead of it.
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch.mock.calls[0][1].body.label).toBe('old');
    expect(queue.pendingFor('nurse-1').map(i => i.label)).toEqual(['old', 'new']);
  });

  it('drops an entry the server refuses and carries on with the rest', async () => {
    const { queue, apiFetch, ApiError } = fresh();
    apiFetch.mockRejectedValue(new ApiError('Network error', 0, null));
    await queue.sendOrQueue(write('bad'));
    await queue.sendOrQueue(write('good'));
    apiFetch.mockReset();
    apiFetch
      .mockRejectedValueOnce(new ApiError('Record not found', 404, { error: 'Record not found' }))
      .mockResolvedValueOnce({});
    const flushed = await queue.flushQueue('nurse-1');
    expect(flushed.dropped.map(d => [d.item.label, d.message])).toEqual([['bad', 'Record not found']]);
    expect(flushed.sent.map(i => i.label)).toEqual(['good']);
    expect(flushed.remaining).toBe(0);
  });

  it('keeps an entry whose first attempt is still being saved, or when the session ended', async () => {
    const { queue, apiFetch, ApiError } = fresh();
    apiFetch.mockRejectedValue(new ApiError('Network error', 0, null));
    await queue.sendOrQueue(write('a'));

    apiFetch.mockReset();
    apiFetch.mockRejectedValueOnce(new ApiError('still saving', 409, { code: 'IN_PROGRESS' }));
    expect((await queue.flushQueue('nurse-1')).remaining).toBe(1);

    apiFetch.mockRejectedValueOnce(new ApiError('Session expired', 401, {}));
    expect((await queue.flushQueue('nurse-1')).remaining).toBe(1);

    apiFetch.mockRejectedValueOnce(new ApiError('Internal Server Error', 500, {}));
    expect((await queue.flushQueue('nurse-1')).remaining).toBe(1);
  });

  it("never sends another user's entries", async () => {
    const { queue, apiFetch, ApiError } = fresh();
    apiFetch.mockRejectedValue(new ApiError('Network error', 0, null));
    await queue.sendOrQueue(write('mine', 'nurse-1'));
    await queue.sendOrQueue(write('theirs', 'nurse-2'));
    apiFetch.mockReset();
    apiFetch.mockResolvedValue({});
    const flushed = await queue.flushQueue('nurse-2');
    expect(flushed.sent.map(i => i.label)).toEqual(['theirs']);
    expect(queue.pendingCount('nurse-1')).toBe(1);
    expect(queue.pendingCount('nurse-2')).toBe(0);
  });

  it('reloads the queue saved by an earlier run of the app', async () => {
    const first = fresh();
    first.apiFetch.mockRejectedValue(new first.ApiError('Network error', 0, null));
    await first.queue.sendOrQueue(write('survives'));
    const saved = first.store.queue;

    // "Restart": new module state, same keystore contents.
    jest.resetModules();
    const secure = require('../src/offline/secureStore');
    secure.__store.queue = saved;
    const queue: Queue = require('../src/offline/queue');
    expect(queue.pendingCount('nurse-1')).toBe(0);
    await queue.loadQueue();
    expect(queue.pendingFor('nurse-1').map(i => i.label)).toEqual(['survives']);
  });
});
