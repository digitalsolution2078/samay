import { NextResponse, type NextRequest } from 'next/server';
import { apiBaseUrl, ORG_COOKIE, SESSION_COOKIE } from '@/lib/bff';
import { checkCsrf } from '@/lib/bff-server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const blocked = checkCsrf(req);
  if (blocked) return blocked;
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token) {
    // Revoke server-side; clear the cookie regardless of the outcome.
    await fetch(`${apiBaseUrl()}/v1/auth/logout`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, cache: 'no-store' }).catch(() => undefined);
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  res.cookies.delete(ORG_COOKIE);
  return res;
}
