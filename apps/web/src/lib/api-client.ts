'use client';

/** RFC 9457 problem body returned by the API (see apps/api/src/common/problem.ts). */
export interface Problem {
  status: number;
  code: string;
  title?: string;
  errors?: { path: string; code: string; message: string }[];
}

export type ApiResult<T> =
  { ok: true; status: number; data: T } | { ok: false; status: number; problem: Problem };

/**
 * Browser-side API call through the web app's own origin (/api/* is proxied to the API),
 * so the HttpOnly session cookie travels automatically and never touches JavaScript.
 */
export async function api<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: init.body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? null : JSON.stringify(init.body),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return { ok: false, status: 0, problem: { status: 0, code: 'NETWORK' } };
  }
  const text = await response.text();
  const json = text ? (JSON.parse(text) as unknown) : undefined;
  if (response.ok) return { ok: true, status: response.status, data: json as T };
  const problem = (json ?? {}) as Partial<Problem>;
  return {
    ok: false,
    status: response.status,
    problem: { status: response.status, code: problem.code ?? 'UNKNOWN', ...problem },
  };
}
