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

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const cfg = schema.parse(env);
  if (cfg.NODE_ENV === 'production') {
    if (cfg.TOKEN_PEPPER.startsWith('change-me')) throw new Error('TOKEN_PEPPER must be set in production');
    if (cfg.DATABASE_URL_APP.includes('_dev@')) throw new Error('Production database credentials are not configured');
  }
  return cfg;
}
