/**
 * The only place that talks to the server. Adds the login token, turns every
 * failure into an ApiError with a readable message, and reports when the
 * session has ended.
 */
import type { ApiErrorBody } from '@em/shared';

const TOKEN_KEY = 'shop-stock.token';
export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    /** Stable code from the server, e.g. INSUFFICIENT_STOCK; NETWORK if there was no answer. */
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let onSessionEnded: () => void = () => {};
export const setSessionEndedHandler = (handler: () => void) => {
  onSessionEnded = handler;
};

type Query = Record<string, string | number | boolean | undefined>;

interface Options {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Empty values are left out of the address. */
  query?: Query;
  /** For saves that must happen once (see use-save-key.ts). */
  idempotencyKey?: string;
}

/** When no answer arrives we do not know whether a save happened, so say what is safe to do. */
function noAnswerMessage(options: Options, signedIn: boolean): string {
  if (options.idempotencyKey) {
    return 'The server did not answer, so we cannot tell if this was saved. Save again without changing anything: it will never be saved twice.';
  }
  if (signedIn && (options.method ?? 'GET') !== 'GET') {
    return 'The server did not answer, so this may or may not have been saved. Check the list or the stock history before trying again.';
  }
  return 'The server cannot be reached. Check the connection and try again.';
}

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== '') params.set(name, String(value));
  }
  const token = tokenStore.get();
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

  const noAnswer = () => new ApiError(0, 'NETWORK', noAnswerMessage(options, token !== null));

  let res: Response;
  let json: unknown;
  try {
    res = await fetch(`/api/v1${path}${params.size > 0 ? `?${params}` : ''}`, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body !== undefined && { body: JSON.stringify(options.body) }),
    });
    const text = await res.text();
    json = text ? JSON.parse(text) : undefined;
  } catch {
    throw noAnswer();
  }
  if (res.ok) return json as T;

  const error = (json as Partial<ApiErrorBody> | undefined)?.error;
  // An error without our error body did not come from the API itself.
  if (!error) throw noAnswer();
  // Only if this token is still the current one: a late answer to an old
  // request must not end a new session.
  if (error.code === 'UNAUTHORIZED' && token !== null && token === tokenStore.get()) {
    onSessionEnded();
  }
  throw new ApiError(res.status, error.code, error.message, error.details);
}

/** A message for the user from anything that was thrown. */
export function errorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) return 'Something went wrong. Please try again.';
  if (err.code === 'VALIDATION_ERROR' && Array.isArray(err.details)) {
    const parts = err.details
      .map((d: { message?: unknown }) => d.message)
      .filter((m): m is string => typeof m === 'string');
    if (parts.length > 0) return [...new Set(parts)].join('. ');
  }
  return err.message;
}
