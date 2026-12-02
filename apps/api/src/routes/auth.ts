import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { withStatus } from '../lib/tx';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { normalizePhone } from '@samay/core';
import { hashPassword, hashToken, numericCode, randomToken, safeEqual, sha256, verifyPassword } from '../lib/crypto';
import { AppError, badRequest, unauthorized } from '../lib/errors';
import { requireUser } from '../lib/context';
import { issueSession } from '../services/sessions';

const strictLimit = { rateLimit: { max: 10, timeWindow: '1 minute' } };
const email = z.string().trim().toLowerCase().email().max(254);
const password = z.string().min(8, 'Password must be at least 8 characters').max(200);
const device = z.object({ name: z.string().max(100).optional(), platform: z.enum(['android', 'ios', 'web']).optional() }).optional();
const sessionOut = z.object({ token: z.string(), expiresAt: z.date(), user: z.object({ id: z.string(), fullName: z.string(), email: z.string().nullable(), phone: z.string().nullable(), emailVerified: z.boolean(), isNew: z.boolean() }) });

const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;
const OTP_TTL_MIN = 10;
const OTP_MAX_ATTEMPTS = 5;

const jwks = {
  google: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')),
  apple: createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys')),
};

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config, messenger } = app.deps;
  const pepper = config.TOKEN_PEPPER;

  const userOut = (u: Record<string, any>, isNew = false) => ({
    id: u.id,
    fullName: u.full_name,
    email: u.email,
    phone: u.phone,
    emailVerified: !!u.email_verified_at,
    isNew,
  });

  async function sendEmailToken(userId: string, to: string, purpose: 'verify_email' | 'reset_password') {
    const token = randomToken(32);
    await db.app.query(`INSERT INTO email_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1,$2,$3, now() + $4::interval)`, [
      userId,
      purpose,
      hashToken(token, pepper),
      purpose === 'verify_email' ? '3 days' : '1 hour',
    ]);
    const path = purpose === 'verify_email' ? 'verify-email' : 'reset-password';
    try {
      await messenger.send({ channel: 'email', to, template: purpose, vars: { link: `${config.PUBLIC_WEB_URL}/${path}?token=${token}` } });
      return true;
    } catch (e) {
      // Best effort: sign-up must not fail because email delivery is down; the user can request a resend.
      app.log.warn({ msg: 'email delivery failed', template: purpose, error: (e as Error).message });
      return false;
    }
  }

  app.post('/auth/register', {
    config: strictLimit,
    schema: { tags: ['auth'], security: [], body: z.object({ email, password, fullName: z.string().trim().min(1).max(120), device }), response: { 201: sessionOut } },
  }, async (req, reply) => {
    const { email: em, password: pw, fullName } = req.body;
    const exists = await db.app.query('SELECT 1 FROM users WHERE lower(email) = $1 AND deleted_at IS NULL', [em]);
    if (exists.rowCount) throw new AppError(409, 'email_taken', 'An account with this email already exists. Sign in instead.');
    const { rows } = await db.app.query('INSERT INTO users (email, password_hash, full_name) VALUES ($1,$2,$3) RETURNING *', [em, await hashPassword(pw), fullName]);
    const user = rows[0];
    await sendEmailToken(user.id, em, 'verify_email');
    const s = await issueSession(app, req, user.id, req.body.device);
    return withStatus(reply, 201, { token: s.token, expiresAt: s.expiresAt, user: userOut(user, true) });
  });

  app.post('/auth/login', {
    config: strictLimit,
    schema: { tags: ['auth'], security: [], body: z.object({ email, password: z.string().max(200), device }), response: { 200: sessionOut } },
  }, async (req) => {
    const { rows } = await db.app.query("SELECT * FROM users WHERE lower(email) = $1 AND deleted_at IS NULL", [req.body.email]);
    const user = rows[0];
    if (user?.locked_until && new Date(user.locked_until) > new Date()) throw new AppError(429, 'account_locked', 'Too many failed attempts. Try again in a few minutes.');
    const ok = await verifyPassword(req.body.password, user?.password_hash ?? null);
    if (!user || !ok) {
      if (user) {
        await db.app.query(
          `UPDATE users SET failed_login_count = failed_login_count + 1,
             locked_until = CASE WHEN failed_login_count + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE locked_until END WHERE id = $1`,
          [user.id, LOCK_AFTER, LOCK_MINUTES],
        );
      }
      throw unauthorized('Incorrect email or password');
    }
    if (user.status !== 'active') throw new AppError(403, 'account_suspended', 'This account is suspended');
    const s = await issueSession(app, req, user.id, req.body.device);
    return { token: s.token, expiresAt: s.expiresAt, user: userOut(user) };
  });

  app.post('/auth/logout', { schema: { tags: ['auth'] } }, async (req) => {
    const a = requireUser(req);
    await db.app.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [a.sessionId]);
    return { ok: true };
  });

  // ---- phone OTP (+977 default)
  app.post('/auth/otp/request', {
    config: { rateLimit: { max: 5, timeWindow: '10 minutes' } },
    schema: { tags: ['auth'], security: [], body: z.object({ phone: z.string().min(6).max(20) }) },
  }, async (req) => {
    const p = normalizePhone(req.body.phone);
    if (!p) throw badRequest('invalid_phone', 'Enter a valid mobile number');
    const recent = await db.app.query("SELECT count(*)::int AS n FROM otp_challenges WHERE destination = $1 AND created_at > now() - interval '10 minutes'", [p.e164]);
    if (recent.rows[0].n >= 3) throw new AppError(429, 'otp_rate_limited', 'Too many codes requested. Wait 10 minutes.');
    const code = numericCode(6);
    await db.app.query("INSERT INTO otp_challenges (purpose, destination, code_hash, expires_at) VALUES ('login', $1, $2, now() + make_interval(mins => $3))", [
      p.e164,
      hashToken(code, pepper),
      OTP_TTL_MIN,
    ]);
    try {
      await messenger.send({ channel: 'sms', to: p.e164, template: 'otp', vars: { code } });
    } catch (e) {
      await db.app.query('UPDATE otp_challenges SET consumed_at = now() WHERE destination = $1 AND consumed_at IS NULL', [p.e164]);
      app.log.warn({ msg: 'sms delivery failed', error: (e as Error).message });
      throw new AppError(503, 'sms_unavailable', 'SMS sign-in is temporarily unavailable. Sign in with email instead.');
    }
    return { ok: true, expiresInSeconds: OTP_TTL_MIN * 60 };
  });

  app.post('/auth/otp/verify', {
    config: strictLimit,
    schema: { tags: ['auth'], security: [], body: z.object({ phone: z.string().max(20), code: z.string().regex(/^\d{6}$/), fullName: z.string().trim().max(120).optional(), device }), response: { 200: sessionOut } },
  }, async (req) => {
    const p = normalizePhone(req.body.phone);
    if (!p) throw badRequest('invalid_phone', 'Enter a valid mobile number');
    const { rows } = await db.app.query(
      "SELECT * FROM otp_challenges WHERE destination = $1 AND consumed_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1",
      [p.e164],
    );
    const ch = rows[0];
    if (!ch || ch.attempts >= OTP_MAX_ATTEMPTS) throw unauthorized('Code expired. Request a new code.');
    if (!safeEqual(ch.code_hash, hashToken(req.body.code, pepper))) {
      await db.app.query('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = $1', [ch.id]);
      throw unauthorized('Incorrect code');
    }
    await db.app.query('UPDATE otp_challenges SET consumed_at = now() WHERE id = $1', [ch.id]);
    let isNew = false;
    let user = (await db.app.query('SELECT * FROM users WHERE phone = $1 AND deleted_at IS NULL', [p.e164])).rows[0];
    if (!user) {
      user = (await db.app.query('INSERT INTO users (phone, phone_verified_at, full_name) VALUES ($1, now(), $2) RETURNING *', [p.e164, req.body.fullName ?? ''])).rows[0];
      isNew = true;
    } else if (!user.phone_verified_at) {
      await db.app.query('UPDATE users SET phone_verified_at = now() WHERE id = $1', [user.id]);
    }
    if (user.status !== 'active') throw new AppError(403, 'account_suspended', 'This account is suspended');
    const s = await issueSession(app, req, user.id, req.body.device);
    return { token: s.token, expiresAt: s.expiresAt, user: userOut(user, isNew) };
  });

  // ---- email verification & password reset
  app.post('/auth/email/verify', { config: strictLimit, schema: { tags: ['auth'], security: [], body: z.object({ token: z.string().min(20).max(100) }) } }, async (req) => {
    const { rows } = await db.app.query(
      "UPDATE email_tokens SET used_at = now() WHERE token_hash = $1 AND purpose = 'verify_email' AND used_at IS NULL AND expires_at > now() RETURNING user_id",
      [hashToken(req.body.token, pepper)],
    );
    if (!rows[0]) throw badRequest('invalid_token', 'This verification link is invalid or has expired');
    await db.app.query('UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1', [rows[0].user_id]);
    return { ok: true };
  });

  app.post('/auth/email/resend', { config: strictLimit, schema: { tags: ['auth'] } }, async (req) => {
    const a = requireUser(req);
    const u = (await db.app.query('SELECT email, email_verified_at FROM users WHERE id = $1', [a.userId])).rows[0];
    if (u?.email && !u.email_verified_at) await sendEmailToken(a.userId, u.email, 'verify_email');
    return { ok: true };
  });

  app.post('/auth/password/forgot', { config: strictLimit, schema: { tags: ['auth'], security: [], body: z.object({ email }) } }, async (req) => {
    const u = (await db.app.query('SELECT id, email FROM users WHERE lower(email) = $1 AND deleted_at IS NULL AND status = $2', [req.body.email, 'active'])).rows[0];
    if (u) await sendEmailToken(u.id, u.email, 'reset_password');
    return { ok: true }; // same response whether or not the account exists
  });

  app.post('/auth/password/reset', { config: strictLimit, schema: { tags: ['auth'], security: [], body: z.object({ token: z.string().min(20).max(100), password }) } }, async (req) => {
    const { rows } = await db.app.query(
      "UPDATE email_tokens SET used_at = now() WHERE token_hash = $1 AND purpose = 'reset_password' AND used_at IS NULL AND expires_at > now() RETURNING user_id",
      [hashToken(req.body.token, pepper)],
    );
    if (!rows[0]) throw badRequest('invalid_token', 'This reset link is invalid or has expired');
    await db.app.query('UPDATE users SET password_hash = $2, failed_login_count = 0, locked_until = NULL, email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1', [
      rows[0].user_id,
      await hashPassword(req.body.password),
    ]);
    await db.app.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [rows[0].user_id]);
    return { ok: true };
  });

  app.post('/auth/password/change', { config: strictLimit, schema: { tags: ['auth'], body: z.object({ currentPassword: z.string().max(200).optional(), newPassword: password }) } }, async (req) => {
    const a = requireUser(req);
    const u = (await db.app.query('SELECT password_hash FROM users WHERE id = $1', [a.userId])).rows[0];
    if (u.password_hash && !(await verifyPassword(req.body.currentPassword ?? '', u.password_hash))) throw unauthorized('Current password is incorrect');
    await db.app.query('UPDATE users SET password_hash = $2 WHERE id = $1', [a.userId, await hashPassword(req.body.newPassword)]);
    await db.app.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL', [a.userId, a.sessionId]);
    return { ok: true };
  });

  // ---- Google / Apple ID tokens (verified against provider JWKS; audience must be one of our client IDs)
  app.post('/auth/oauth/:provider', {
    config: strictLimit,
    schema: { tags: ['auth'], security: [], params: z.object({ provider: z.enum(['google', 'apple']) }), body: z.object({ idToken: z.string().min(20).max(5000), fullName: z.string().max(120).optional(), nonce: z.string().max(200).optional(), device }), response: { 200: sessionOut } },
  }, async (req) => {
    const provider = req.params.provider;
    const audience = provider === 'google' ? config.GOOGLE_CLIENT_IDS : config.APPLE_CLIENT_IDS;
    if (!audience.length) throw new AppError(501, 'provider_not_configured', `${provider} sign-in is not configured on this server`);
    let payload: Record<string, unknown>;
    try {
      const r = await jwtVerify(req.body.idToken, jwks[provider], {
        audience,
        issuer: provider === 'google' ? ['https://accounts.google.com', 'accounts.google.com'] : 'https://appleid.apple.com',
      });
      payload = r.payload as Record<string, unknown>;
    } catch {
      throw unauthorized('Sign-in token could not be verified');
    }
    if (provider === 'apple' && req.body.nonce && payload.nonce !== sha256(req.body.nonce)) throw unauthorized('Sign-in nonce mismatch');
    const subject = String(payload.sub);
    const mail = typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
    const verified = payload.email_verified === true || payload.email_verified === 'true';
    let isNew = false;
    let user = (await db.app.query('SELECT u.* FROM auth_identities i JOIN users u ON u.id = i.user_id WHERE i.provider = $1 AND i.subject = $2', [provider, subject])).rows[0];
    if (!user) {
      // Link to an existing account ONLY when both sides have a verified email (prevents account takeover via unverified addresses).
      const existing = mail && verified ? (await db.app.query('SELECT * FROM users WHERE lower(email) = $1 AND deleted_at IS NULL AND email_verified_at IS NOT NULL', [mail])).rows[0] : undefined;
      if (existing) user = existing;
      else {
        const taken = mail ? (await db.app.query('SELECT 1 FROM users WHERE lower(email) = $1 AND deleted_at IS NULL', [mail])).rowCount : 0;
        user = (
          await db.app.query('INSERT INTO users (email, email_verified_at, full_name) VALUES ($1, $2, $3) RETURNING *', [
            taken ? null : mail,
            !taken && verified ? new Date() : null,
            req.body.fullName ?? (typeof payload.name === 'string' ? payload.name : ''),
          ])
        ).rows[0];
        isNew = true;
      }
      await db.app.query('INSERT INTO auth_identities (user_id, provider, subject, email) VALUES ($1,$2,$3,$4)', [user.id, provider, subject, mail]);
    }
    if (user.status !== 'active') throw new AppError(403, 'account_suspended', 'This account is suspended');
    const s = await issueSession(app, req, user.id, req.body.device);
    return { token: s.token, expiresAt: s.expiresAt, user: userOut(user, isNew) };
  });

  // ---- session & device management
  app.get('/auth/sessions', { schema: { tags: ['auth'] } }, async (req) => {
    const a = requireUser(req);
    const { rows } = await db.app.query(
      'SELECT id, device_name, platform, ip, user_agent, created_at, last_seen_at FROM sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() ORDER BY last_seen_at DESC',
      [a.userId],
    );
    return { sessions: rows.map((r) => ({ id: r.id, deviceName: r.device_name, platform: r.platform, ip: r.ip, userAgent: r.user_agent, createdAt: r.created_at, lastSeenAt: r.last_seen_at, current: r.id === a.sessionId })) };
  });

  app.delete('/auth/sessions/:id', { schema: { tags: ['auth'], params: z.object({ id: z.string().uuid() }) } }, async (req) => {
    const a = requireUser(req);
    const r = await db.app.query('UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL', [req.params.id, a.userId]);
    return { revoked: r.rowCount === 1 };
  });
};
