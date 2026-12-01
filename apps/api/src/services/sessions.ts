import type { FastifyInstance, FastifyRequest } from 'fastify';
import { hashToken, randomToken } from '../lib/crypto';

const SESSION_TTL_DAYS = 30;

export async function issueSession(app: FastifyInstance, req: FastifyRequest, userId: string, device?: { name?: string; platform?: string }) {
  const token = randomToken(32);
  const { rows } = await app.deps.db.app.query(
    `INSERT INTO sessions (user_id, token_hash, device_name, platform, ip, user_agent, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7)) RETURNING id, expires_at`,
    [userId, hashToken(token, app.deps.config.TOKEN_PEPPER), device?.name ?? null, device?.platform ?? null, req.ip, req.headers['user-agent']?.slice(0, 300) ?? null, SESSION_TTL_DAYS],
  );
  await app.deps.db.app.query('UPDATE users SET last_login_at = now(), failed_login_count = 0, locked_until = NULL WHERE id = $1', [userId]);
  await app.deps.db.app.query('INSERT INTO user_preferences (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
  return { token, sessionId: rows[0].id as string, expiresAt: rows[0].expires_at as Date };
}
