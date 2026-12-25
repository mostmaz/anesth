import { getBaseUrl } from './config';

let _token: string | null = null;

export function setToken(t: string | null) { _token = t; }
export function getToken(): string | null { return _token; }

// Called when the server rejects our session (expired, or the account was
// removed). The store registers a handler that returns the app to sign-in.
let _onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null) { _onUnauthorized = fn; }

// Told whether the last request reached the server (true) or failed on the
// network (false). The store uses it for the offline banner and to re-send
// queued entries once the connection is back.
let _onNetwork: ((online: boolean) => void) | null = null;
export function setNetworkListener(fn: ((online: boolean) => void) | null) { _onNetwork = fn; }

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  auth?: boolean;
  timeoutMs?: number;
  // Sent as the Idempotency-Key header: the server carries out a request with a
  // given key once, so re-sending it after a dropped connection is safe.
  idempotencyKey?: string;
  // Internal requests (error reports) must not flip the offline banner.
  silent?: boolean;
}

export class ApiError extends Error {
  status: number;
  payload: unknown;
  constructor(message: string, status: number, payload: unknown) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  { body, auth = true, timeoutMs = 15000, headers, idempotencyKey, silent, ...rest }: RequestOptions = {},
): Promise<T> {
  const finalHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...(headers as Record<string, string>),
  };
  if (body !== undefined) finalHeaders['Content-Type'] = 'application/json';
  if (auth && _token) finalHeaders.Authorization = `Bearer ${_token}`;
  if (idempotencyKey) finalHeaders['Idempotency-Key'] = idempotencyKey;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res: Response;
  try {
    res = await fetch(`${getBaseUrl()}${path}`, {
      ...rest,
      headers: finalHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (e: any) {
    clearTimeout(timer);
    if (!silent) _onNetwork?.(false);
    if (e?.name === 'AbortError') throw new ApiError('Request timed out', 0, null);
    throw new ApiError(e?.message || 'Network error', 0, null);
  }
  clearTimeout(timer);
  if (!silent) _onNetwork?.(true);

  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }

  if (res.status === 401 && auth && _token) _onUnauthorized?.();

  if (!res.ok) {
    const message =
      (json && typeof json === 'object' && 'error' in json && (json as any).error) ||
      `${res.status} ${res.statusText}`;
    throw new ApiError(String(message), res.status, json);
  }
  return json as T;
}

// True when a request failed without reaching the server (no connection, timeout).
export function isNetworkError(e: unknown): boolean {
  return e instanceof ApiError && e.status === 0;
}

// The machine-readable code some error responses carry ({ error, code }).
export function errorCode(e: unknown): string | undefined {
  const p = e instanceof ApiError ? e.payload : null;
  return p && typeof p === 'object' && 'code' in p ? String((p as any).code) : undefined;
}
