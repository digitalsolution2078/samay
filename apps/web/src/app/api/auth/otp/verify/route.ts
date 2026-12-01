import type { NextRequest } from 'next/server';
import { signIn } from '@/lib/bff-server';

export const dynamic = 'force-dynamic';

export function POST(req: NextRequest) {
  return signIn(req, '/v1/auth/otp/verify');
}
