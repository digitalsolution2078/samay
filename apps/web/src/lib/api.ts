'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Error shape returned by the SAMAY API: { error: { code, message, details } }. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

let activeOrgId: string | null = null;
export function setActiveOrgId(id: string | null) {
  activeOrgId = id;
}
export function getActiveOrgId() {
  return activeOrgId;
}

type Listener = () => void;
const unauthorizedListeners = new Set<Listener>();
export function onUnauthorized(l: Listener) {
  unauthorizedListeners.add(l);
  return () => {
    unauthorizedListeners.delete(l);
  };
}

export interface RequestOptions {
  body?: unknown;
  headers?: Record<string, string>;
  /** Skip the global 401 → sign-in redirect (e.g. on public pages). */
  allowAnonymous?: boolean;
  signal?: AbortSignal;
}

/** Build the same-origin proxy URL for an API path like "/v1/employees?q=x". */
export function proxyUrl(apiPath: string): string {
  return `/api/proxy${apiPath.startsWith('/') ? apiPath : `/${apiPath}`}`;
}

export async function request<T>(method: string, apiPath: string, opts: RequestOptions = {}, base = proxyUrl(apiPath)): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json', ...(opts.headers ?? {}) };
  if (method !== 'GET') headers['x-samay-csrf'] = '1';
  if (activeOrgId) headers['x-org-id'] = activeOrgId;
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(base, { method, headers, body, credentials: 'same-origin', signal: opts.signal, cache: 'no-store' });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'network', 'Could not reach SAMAY. Check your internet connection and try again.');
  }
  const text = await res.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
    const e = new ApiError(res.status, err?.code ?? 'http_' + res.status, err?.message ?? 'Something went wrong. Please try again.', err?.details);
    if (res.status === 401 && !opts.allowAnonymous) unauthorizedListeners.forEach((l) => l());
    throw e;
  }
  return data as T;
}

export const api = {
  get: <T>(p: string, o?: RequestOptions) => request<T>('GET', p, o),
  post: <T>(p: string, body?: unknown, o?: RequestOptions) => request<T>('POST', p, { ...o, body: body ?? {} }),
  put: <T>(p: string, body?: unknown, o?: RequestOptions) => request<T>('PUT', p, { ...o, body: body ?? {} }),
  patch: <T>(p: string, body?: unknown, o?: RequestOptions) => request<T>('PATCH', p, { ...o, body: body ?? {} }),
  del: <T>(p: string, body?: unknown, o?: RequestOptions) => request<T>('DELETE', p, { ...o, body }),
  /** BFF auth endpoints (/api/auth/*): token goes into an httpOnly cookie, never to JS. */
  auth: <T>(action: 'login' | 'register' | 'otp/verify' | 'logout' | `oauth/${string}`, body?: unknown) =>
    request<T>('POST', '', { body: body ?? {}, allowAnonymous: true }, `/api/auth/${action}`),
};

/** Build a query string from defined, non-empty values. */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : '';
}

export interface QueryState<T> {
  data: T | undefined;
  error: ApiError | null;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (d: T) => void;
}

/** Minimal data hook: fetches on mount and whenever `path` changes; `null` path disables. */
export function useApi<T>(path: string | null, opts: { pollMs?: number } = {}): QueryState<T> {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState<boolean>(!!path);
  const seq = useRef(0);

  const load = useCallback(
    async (silent = false) => {
      if (!path) return;
      const n = ++seq.current;
      if (!silent) setLoading(true);
      try {
        const d = await api.get<T>(path);
        if (n === seq.current) {
          setData(d);
          setError(null);
        }
      } catch (e) {
        if (n === seq.current) setError(e instanceof ApiError ? e : new ApiError(0, 'unknown', String(e)));
      } finally {
        if (n === seq.current) setLoading(false);
      }
    },
    [path],
  );

  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    void load();
    if (!opts.pollMs) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void load(true);
    }, opts.pollMs);
    return () => clearInterval(id);
  }, [path, load, opts.pollMs]);

  return { data, error, loading, reload: () => load(true), setData };
}
