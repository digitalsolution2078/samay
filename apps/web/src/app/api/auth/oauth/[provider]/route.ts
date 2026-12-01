import type { NextRequest } from 'next/server';
import { errorJson, signIn } from '@/lib/bff-server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  if (provider !== 'google' && provider !== 'apple') return errorJson(404, 'not_found', 'Unknown provider');
  return signIn(req, `/v1/auth/oauth/${provider}`);
}
