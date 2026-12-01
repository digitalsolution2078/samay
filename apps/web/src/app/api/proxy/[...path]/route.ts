import { NextResponse, type NextRequest } from 'next/server';
import { apiBaseUrl, ORG_COOKIE, proxiedPath, SESSION_COOKIE, upstreamHeaders } from '@/lib/bff';
import { checkCsrf, errorJson } from '@/lib/bff-server';

export const dynamic = 'force-dynamic';

const PASS_RESPONSE_HEADERS = ['content-type', 'content-disposition', 'cache-control', 'retry-after'];

async function handle(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }): Promise<NextResponse> {
  const blocked = checkCsrf(req);
  if (blocked) return blocked;
  const { path: segments } = await ctx.params;
  const path = proxiedPath(segments);
  if (!path) return errorJson(404, 'not_found', 'Not found');

  const session = req.cookies.get(SESSION_COOKIE)?.value;
  const headers = upstreamHeaders(req.headers, session, req.cookies.get(ORG_COOKIE)?.value);
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) headers.set('x-forwarded-for', fwd);
  const ua = req.headers.get('user-agent');
  if (ua) headers.set('user-agent', ua);

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const body = hasBody ? await req.arrayBuffer() : undefined;
  let upstream: Response;
  try {
    upstream = await fetch(`${apiBaseUrl()}/${path}${req.nextUrl.search}`, {
      method: req.method,
      headers,
      body: body && body.byteLength ? body : undefined,
      cache: 'no-store',
      redirect: 'manual',
    });
  } catch {
    return errorJson(502, 'api_unreachable', 'SAMAY service is unreachable. Please try again shortly.');
  }

  const out = new NextResponse(upstream.status === 204 ? null : upstream.body, { status: upstream.status });
  for (const h of PASS_RESPONSE_HEADERS) {
    const v = upstream.headers.get(h);
    if (v) out.headers.set(h, v);
  }
  out.headers.set('cache-control', 'no-store');
  // A revoked or expired session: drop the stale cookie so the client is sent to sign in.
  if (upstream.status === 401 && session) out.cookies.delete(SESSION_COOKIE);
  return out;
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
