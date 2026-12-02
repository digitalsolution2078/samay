import Fastify, { type FastifyInstance, type FastifyError } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler, hasZodFastifySchemaValidationErrors, type ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Config } from './config';
import type { Db } from './db/pool';
import { AppError } from './lib/errors';
import type { Messenger } from './lib/messenger';
import { hashToken, safeEqual, sha256 } from './lib/crypto';
import { dailyMaintenance, deliverWebhooks, processJobs } from './jobs/worker';
import type { Auth } from './lib/context';
import { authRoutes } from './routes/auth';
import { meRoutes } from './routes/me';
import { orgRoutes } from './routes/orgs';
import { structureRoutes } from './routes/structure';
import { employeeRoutes } from './routes/employees';
import { shiftRoutes } from './routes/shifts';
import { attendanceRoutes } from './routes/attendance';
import { correctionRoutes } from './routes/corrections';
import { leaveRoutes } from './routes/leave';
import { holidayRoutes } from './routes/holidays';
import { reportRoutes } from './routes/reports';
import { billingRoutes } from './routes/billing';
import { platformRoutes } from './routes/platform';
import { publicRoutes } from './routes/public';
import { advancedRoutes } from './routes/advanced';
import type { PaymentProviders } from './services/payments';
import { loadCalendarOverrides } from './services/calendar';

export interface AppDeps {
  config: Config;
  db: Db;
  messenger: Messenger;
  payments: PaymentProviders;
  /** Injectable clock (tests). */
  now?: () => Date;
  rateLimit?: boolean;
  logger?: boolean;
  /** Enables GET /v1/internal/cron (serverless replacement for the worker). Called with `Authorization: Bearer <secret>`. */
  cronSecret?: string;
}

declare module 'fastify' {
  interface FastifyInstance {
    deps: Required<Pick<AppDeps, 'config' | 'db' | 'messenger' | 'payments'>> & { now: () => Date };
  }
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger === false ? false : {
      level: deps.config.NODE_ENV === 'production' ? 'info' : 'warn',
      // Never log credentials, tokens or OTPs.
      redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-api-key"]', 'req.headers["x-device-key"]'],
    },
    trustProxy: true,
    bodyLimit: 2 * 1024 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('deps', { config: deps.config, db: deps.db, messenger: deps.messenger, payments: deps.payments, now: deps.now ?? (() => new Date()) });
  app.decorateRequest('auth', null);

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: deps.config.CORS_ORIGINS.length ? deps.config.CORS_ORIGINS : deps.config.NODE_ENV !== 'production',
    credentials: false,
    allowedHeaders: ['authorization', 'content-type', 'x-org-id', 'x-api-key', 'x-device-key', 'idempotency-key', 'x-device-id', 'x-app-version', 'x-device-time'],
  });
  if (deps.rateLimit !== false) {
    await app.register(rateLimit, {
      global: true,
      max: 300,
      timeWindow: '1 minute',
      // Offices in Nepal commonly share one NAT IP: key authenticated traffic per credential, anonymous traffic per IP.
      keyGenerator: (req) => {
        const cred = req.headers.authorization ?? (req.headers['x-api-key'] as string | undefined) ?? (req.headers['x-device-key'] as string | undefined);
        return cred ? `cred:${sha256(cred).slice(0, 24)}` : `ip:${req.ip}`;
      },
    });
  }

  await app.register(swagger, {
    openapi: {
      info: { title: 'SAMAY API', version: '1.0.0', description: 'SAMAY — A Hajiri App. Attendance & employee management API by Digital Solution Pvt. Ltd.' },
      servers: [{ url: deps.config.PUBLIC_API_URL }],
      components: {
        securitySchemes: {
          bearer: { type: 'http', scheme: 'bearer', description: 'Session token from /v1/auth/*' },
          apiKey: { type: 'apiKey', in: 'header', name: 'x-api-key', description: 'Organization API key (integrations)' },
        },
      },
      security: [{ bearer: [] }],
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: '/docs' });

  // ---- authentication: Bearer session or X-Api-Key
  app.addHook('onRequest', async (req) => {
    if (req.url.startsWith('/v1/internal/cron')) return; // authenticated by its own shared secret
    req.auth = await resolveAuth(app, req.headers.authorization, req.headers['x-api-key']);
  });

  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.status(400).send({ error: { code: 'validation', message: 'Invalid request', details: err.validation } });
    }
    if (err instanceof AppError) {
      return reply.status(err.statusCode).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    const pg = err as unknown as { code?: string; constraint?: string };
    if (pg.code === '23505') return reply.status(409).send({ error: { code: 'duplicate', message: 'A record with these details already exists', details: { constraint: pg.constraint } } });
    if (pg.code === '23503') return reply.status(400).send({ error: { code: 'invalid_reference', message: 'Referenced record does not exist in this organization', details: { constraint: pg.constraint } } });
    if (pg.code === '22P02') return reply.status(400).send({ error: { code: 'validation', message: 'Malformed identifier or value' } });
    if (err.statusCode === 429) return reply.status(429).send({ error: { code: 'rate_limited', message: 'Too many requests' } });
    if (err.statusCode && err.statusCode < 500) return reply.status(err.statusCode).send({ error: { code: err.code ?? 'bad_request', message: err.message } });
    req.log.error(err);
    return reply.status(500).send({ error: { code: 'internal', message: 'Internal server error' } });
  });

  if (deps.cronSecret && deps.cronSecret.length >= 16) {
    const secret = deps.cronSecret;
    app.get('/v1/internal/cron', { schema: { hide: true } }, async (req, reply) => {
      const auth = req.headers.authorization ?? '';
      if (!safeEqual(auth, `Bearer ${secret}`)) return reply.status(401).send({ error: { code: 'unauthorized', message: 'Invalid cron secret' } });
      const opts = { db: deps.db, workerId: 'cron' };
      const jobs = await processJobs(opts, 200);
      const webhooks = await deliverWebhooks(opts, 100);
      const maintenance = await dailyMaintenance(opts);
      return { jobs, webhooks, maintenance };
    });
  }

  app.get('/health', { schema: { hide: true } }, async () => {
    await deps.db.app.query('SELECT 1');
    return { ok: true, time: app.deps.now().toISOString() };
  });

  await loadCalendarOverrides(deps.db);

  await app.register(
    async (v1) => {
      await v1.register(authRoutes);
      await v1.register(meRoutes);
      await v1.register(orgRoutes);
      await v1.register(structureRoutes);
      await v1.register(employeeRoutes);
      await v1.register(shiftRoutes);
      await v1.register(attendanceRoutes);
      await v1.register(correctionRoutes);
      await v1.register(leaveRoutes);
      await v1.register(holidayRoutes);
      await v1.register(reportRoutes);
      await v1.register(billingRoutes);
      await v1.register(platformRoutes);
      await v1.register(publicRoutes);
      await v1.register(advancedRoutes);
    },
    { prefix: '/v1' },
  );

  return app;
}

const SESSION_IDLE_MS = 30 * 24 * 3600 * 1000;

async function resolveAuth(app: FastifyInstance, authorization: string | undefined, apiKey: string | string[] | undefined): Promise<Auth | null> {
  const { db, config } = app.deps;
  if (typeof apiKey === 'string' && apiKey.startsWith('smy_')) {
    const prefix = apiKey.slice(0, 16);
    const r = await db.platform.query(
      `SELECT id, org_id, scopes, created_by, key_hash FROM api_keys WHERE prefix = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`,
      [prefix],
    );
    const row = r.rows[0];
    if (!row || row.key_hash !== hashToken(apiKey, config.TOKEN_PEPPER)) throw new AppError(401, 'invalid_api_key', 'Invalid API key');
    void db.platform.query('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [row.id]);
    return { kind: 'api_key', keyId: row.id, orgId: row.org_id, scopes: row.scopes, createdBy: row.created_by };
  }
  if (!authorization?.startsWith('Bearer ')) return null;
  const token = authorization.slice(7).trim();
  if (token.length < 20 || token.length > 200) throw new AppError(401, 'invalid_session', 'Invalid session');
  const r = await db.app.query(
    `SELECT s.id, s.user_id, s.last_seen_at, u.platform_role, u.status
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()`,
    [hashToken(token, config.TOKEN_PEPPER)],
  );
  const row = r.rows[0];
  if (!row || row.status !== 'active') throw new AppError(401, 'invalid_session', 'Session expired or revoked');
  const now = app.deps.now();
  if (now.getTime() - new Date(row.last_seen_at).getTime() > 5 * 60_000) {
    void db.app.query('UPDATE sessions SET last_seen_at = now(), expires_at = greatest(expires_at, now() + make_interval(secs => $2)) WHERE id = $1', [row.id, SESSION_IDLE_MS / 1000 / 4]);
  }
  return { kind: 'user', userId: row.user_id, sessionId: row.id, platformRole: row.platform_role };
}
