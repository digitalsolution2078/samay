import { NextResponse, type NextRequest } from 'next/server';
import { apiBaseUrl, csrfViolation, deviceName, SESSION_COOKIE, sessionCookieOptions } from './bff';

export function errorJson(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export function checkCsrf(req: NextRequest): NextResponse | null {
  const v = csrfViolation(req.method, req.headers, req.headers.get('x-forwarded-host') ?? req.headers.get('host'));
  return v ? errorJson(403, 'csrf_rejected', 'Request blocked for security reasons. Reload the page and try again.') : null;
}

/**
 * Forward a sign-in style request to the API and move the returned session token into the httpOnly
 * cookie. The browser receives only the user object.
 */
export async function signIn(req: NextRequest, apiPath: string): Promise<NextResponse> {
  const blocked = checkCsrf(req);
  if (blocked) return blocked;
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorJson(400, 'validation', 'Invalid request');
  }
  body.device = { platform: 'web', name: deviceName(req.headers.get('user-agent')) };
  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl()}${apiPath}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': req.headers.get('x-forwarded-for') ?? '', 'user-agent': req.headers.get('user-agent') ?? '' },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    return errorJson(502, 'api_unreachable', 'SAMAY service is unreachable. Please try again shortly.');
  }
  const data = (await res.json().catch(() => ({}))) as { token?: string; expiresAt?: string; user?: unknown; error?: unknown };
  if (!res.ok || !data.token) return NextResponse.json(data.error ? { error: data.error } : { error: { code: 'unknown', message: 'Sign-in failed' } }, { status: res.status === 200 ? 502 : res.status });
  const out = NextResponse.json({ user: data.user }, { status: res.status });
  out.cookies.set(SESSION_COOKIE, data.token, sessionCookieOptions(data.expiresAt));
  return out;
}
