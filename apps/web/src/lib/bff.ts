/**
 * Backend-for-frontend helpers (server only). The browser never sees the API bearer token:
 * it lives in the httpOnly `samay_session` cookie and is attached here when forwarding.
 * These functions are pure so they can be unit-tested without Next.js.
 */
export const SESSION_COOKIE = 'samay_session';
/** Active organization id. Not a secret (the API verifies membership on every request). */
export const ORG_COOKIE = 'samay_org';
export const LOCALE_COOKIE = 'samay_locale';
export const CSRF_HEADER = 'x-samay-csrf';

export function apiBaseUrl(): string {
  return (process.env.API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export function isMutating(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase());
}

interface HeaderLike {
  get(name: string): string | null;
}

/**
 * CSRF defence for cookie-authenticated requests. Mutating requests must carry the custom
 * header (which a cross-site form or simple request cannot set without a CORS preflight we never
 * allow) and, when the browser sends Origin, it must match our own host.
 */
export function csrfViolation(method: string, headers: HeaderLike, ownHost: string | null): string | null {
  if (!isMutating(method)) return null;
  if (headers.get(CSRF_HEADER) !== '1') return 'missing_csrf_header';
  const origin = headers.get('origin');
  if (origin && ownHost) {
    let host: string;
    try {
      host = new URL(origin).host;
    } catch {
      return 'bad_origin';
    }
    if (host !== ownHost) return 'cross_origin';
  }
  return null;
}

/**
 * API paths that return a session token in the body. They must only be reached through the
 * dedicated /api/auth/* handlers, which move the token into the httpOnly cookie.
 */
const TOKEN_ISSUING = [/^v1\/auth\/login$/, /^v1\/auth\/register$/, /^v1\/auth\/otp\/verify$/, /^v1\/auth\/oauth\/[^/]+$/, /^v1\/auth\/logout$/];

/** Validate and normalise a proxied path. Returns null if it must not be forwarded. */
export function proxiedPath(segments: string[]): string | null {
  if (!segments.length || segments[0] !== 'v1') return null;
  for (const s of segments) {
    if (!s || s === '.' || s === '..' || s.includes('\\') || /[\u0000-\u001f]/.test(s)) return null;
  }
  const path = segments.map((s) => encodeURIComponent(decodeURIComponentSafe(s))).join('/');
  if (TOKEN_ISSUING.some((re) => re.test(path))) return null;
  return path;
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID_RE.test(s);

/** Request headers forwarded upstream (allowlist). Authorization always comes from the cookie, never the browser. */
const FORWARD = ['content-type', 'accept', 'x-device-time', 'idempotency-key', 'accept-language'];

export function upstreamHeaders(incoming: HeaderLike, session: string | undefined, orgCookie: string | undefined): Headers {
  const h = new Headers();
  for (const name of FORWARD) {
    const v = incoming.get(name);
    if (v) h.set(name, v);
  }
  const org = incoming.get('x-org-id') ?? orgCookie;
  if (isUuid(org)) h.set('x-org-id', org);
  if (session) h.set('authorization', `Bearer ${session}`);
  h.set('x-app-version', 'web');
  return h;
}

export function sessionCookieOptions(expiresAt: string | Date | undefined) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    expires: expiresAt ? new Date(expiresAt) : undefined,
  };
}

/** Device label sent with sign-in so users can recognise sessions later. */
export function deviceName(userAgent: string | null): string {
  const ua = userAgent ?? '';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `${browser}${os ? ` on ${os}` : ''}`.slice(0, 100);
}
