/**
 * Signed attendance QR tokens.
 *
 * Dynamic:  SMY1.d.<branchId>.<window>.<nonce>.<sig>
 * Static:   SMY1.s.<branchId>.<keyVersion>.<nonce>.<sig>
 *
 * sig = base64url(HMAC-SHA256(secret, "<prefix>.<kind>.<branchId>.<window|keyVersion>.<nonce>")), truncated to 22 chars (~128 bits).
 * The HMAC function is injected so this module stays runtime-agnostic; the server uses node:crypto.
 * Tokens are generated and verified ONLY on the server; clients merely relay the scanned string.
 */
export type HmacFn = (secret: string, message: string) => string;

export const QR_PREFIX = 'SMY1';

export interface DynamicQrOptions {
  rotationSeconds: number;
  /** How many previous windows are still accepted (default 1, i.e. current + previous). */
  acceptPreviousWindows?: number;
}

export interface ParsedQr {
  kind: 'dynamic' | 'static';
  branchId: string;
  /** window number for dynamic, key version for static */
  counter: number;
  nonce: string;
  sig: string;
  signedPart: string;
}

export function qrWindow(now: Date, rotationSeconds: number): number {
  return Math.floor(now.getTime() / 1000 / rotationSeconds);
}

export function createDynamicQr(hmac: HmacFn, secret: string, branchId: string, now: Date, opts: DynamicQrOptions, nonce: string): { token: string; expiresAt: Date } {
  const w = qrWindow(now, opts.rotationSeconds);
  const signed = `${QR_PREFIX}.d.${branchId}.${w}.${nonce}`;
  return {
    token: `${signed}.${hmac(secret, signed).slice(0, 22)}`,
    expiresAt: new Date((w + 1) * opts.rotationSeconds * 1000),
  };
}

export function createStaticQr(hmac: HmacFn, secret: string, branchId: string, keyVersion: number, nonce: string): string {
  const signed = `${QR_PREFIX}.s.${branchId}.${keyVersion}.${nonce}`;
  return `${signed}.${hmac(secret, signed).slice(0, 22)}`;
}

const ID_RE = /^[0-9a-fA-F-]{36}$/;
const NONCE_RE = /^[A-Za-z0-9_-]{8,32}$/;

export function parseQr(token: string): ParsedQr | null {
  if (typeof token !== 'string' || token.length > 200) return null;
  const parts = token.trim().split('.');
  if (parts.length !== 6 || parts[0] !== QR_PREFIX) return null;
  const [, k, branchId, counter, nonce, sig] = parts as [string, string, string, string, string, string];
  if ((k !== 'd' && k !== 's') || !ID_RE.test(branchId) || !/^\d{1,12}$/.test(counter) || !NONCE_RE.test(nonce) || !/^[A-Za-z0-9_-]{22}$/.test(sig)) {
    return null;
  }
  return { kind: k === 'd' ? 'dynamic' : 'static', branchId, counter: Number(counter), nonce, sig, signedPart: parts.slice(0, 5).join('.') };
}

export type QrVerifyError = 'malformed' | 'bad_signature' | 'expired' | 'wrong_branch' | 'not_yet_valid' | 'revoked';

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function verifyQr(
  hmac: HmacFn,
  token: string,
  ctx: { secret: string; now: Date; expectedBranchIds?: string[]; dynamic: DynamicQrOptions; staticKeyVersion?: number },
): { ok: true; qr: ParsedQr } | { ok: false; error: QrVerifyError } {
  const qr = parseQr(token);
  if (!qr) return { ok: false, error: 'malformed' };
  const expected = hmac(ctx.secret, qr.signedPart).slice(0, 22);
  if (!constantTimeEqual(expected, qr.sig)) return { ok: false, error: 'bad_signature' };
  if (ctx.expectedBranchIds && !ctx.expectedBranchIds.includes(qr.branchId)) return { ok: false, error: 'wrong_branch' };
  if (qr.kind === 'dynamic') {
    const current = qrWindow(ctx.now, ctx.dynamic.rotationSeconds);
    const back = ctx.dynamic.acceptPreviousWindows ?? 1;
    if (qr.counter > current) return { ok: false, error: 'not_yet_valid' };
    if (qr.counter < current - back) return { ok: false, error: 'expired' };
  } else if (ctx.staticKeyVersion !== undefined && qr.counter !== ctx.staticKeyVersion) {
    return { ok: false, error: 'revoked' };
  }
  return { ok: true, qr };
}
