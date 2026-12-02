import { createHmac } from 'node:crypto';
import { z } from 'zod';

const csv = z
  .string()
  .optional()
  .transform((s) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : []));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  PUBLIC_WEB_URL: z.string().url().default('http://localhost:3000'),
  PUBLIC_API_URL: z.string().url().default('http://localhost:4000'),
  CORS_ORIGINS: csv,
  DATABASE_URL_OWNER: z.string().default('postgres://samay_owner:samay_owner_dev@localhost:5432/samay_dev'),
  DATABASE_URL_APP: z.string().default('postgres://samay_app:samay_app_dev@localhost:5432/samay_dev'),
  DATABASE_URL_PLATFORM: z.string().default('postgres://samay_platform:samay_platform_dev@localhost:5432/samay_dev'),
  TOKEN_PEPPER: z.string().min(16).default('change-me-dev-only-pepper-000000000000'),
  GOOGLE_CLIENT_IDS: csv,
  APPLE_CLIENT_IDS: csv,
  SMS_PROVIDER: z.string().optional(),
  SMS_API_TOKEN: z.string().optional(),
  EMAIL_PROVIDER: z.string().optional(),
  EMAIL_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('SAMAY <no-reply@example.com>'),
  KHALTI_SECRET_KEY: z.string().optional(),
  KHALTI_BASE_URL: z.string().default('https://dev.khalti.com/api/v2'),
  ESEWA_PRODUCT_CODE: z.string().optional(),
  ESEWA_SECRET_KEY: z.string().optional(),
  ESEWA_BASE_URL: z.string().default('https://rc-epay.esewa.com.np'),
  VAT_RATE_PERCENT: z.coerce.number().min(0).max(100).default(13),
  SELLER_PAN: z.string().optional(),
});

export type Config = z.infer<typeof schema>;

/**
 * Managed Postgres (Neon via the Vercel integration) provides one owner connection string (DATABASE_URL,
 * DATABASE_URL_UNPOOLED). SAMAY's two least-privilege runtime roles are derived from it: same host/database,
 * role passwords = HMAC(DB_ROLE_SECRET, role). Roles are created by `db/bootstrap` at deploy time.
 */
export function deriveManagedDbUrls(env: NodeJS.ProcessEnv): Record<string, string> {
  const owner = env.DATABASE_URL_UNPOOLED ?? env.DATABASE_URL;
  const pooled = env.DATABASE_URL ?? owner;
  if (!owner || !pooled || !env.DB_ROLE_SECRET || env.DATABASE_URL_APP) return {};
  const withRole = (base: string, role: string) => {
    const u = new URL(base);
    u.username = role;
    u.password = createHmac('sha256', env.DB_ROLE_SECRET!).update(role).digest('hex');
    return u.toString();
  };
  return { DATABASE_URL_OWNER: owner, DATABASE_URL_APP: withRole(pooled, 'samay_app'), DATABASE_URL_PLATFORM: withRole(pooled, 'samay_platform') };
}

export function rolePassword(secret: string, role: string): string {
  return createHmac('sha256', secret).update(role).digest('hex');
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cfg = schema.parse({ ...env, ...deriveManagedDbUrls(env) });
  if (cfg.NODE_ENV === 'production') {
    if (cfg.TOKEN_PEPPER.startsWith('change-me')) throw new Error('TOKEN_PEPPER must be set in production');
    if (cfg.DATABASE_URL_APP.includes('_dev@')) throw new Error('Production database credentials are not configured');
  }
  return cfg;
}
