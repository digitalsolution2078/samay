/**
 * Deploy-time bootstrap for managed Postgres (e.g. Neon): creates/refreshes the least-privilege roles
 * samay_app and samay_platform (NOBYPASSRLS, passwords derived from DB_ROLE_SECRET), then applies migrations
 * as the owner. Idempotent; safe to run on every deploy.
 */
import pg from 'pg';
import { deriveManagedDbUrls, rolePassword } from '../config';
import { migrate } from './migrate';

export async function bootstrap(env: NodeJS.ProcessEnv = process.env, log: (m: string) => void = console.log): Promise<void> {
  const urls = deriveManagedDbUrls(env);
  if (!urls.DATABASE_URL_OWNER || !env.DB_ROLE_SECRET) throw new Error('DATABASE_URL (or DATABASE_URL_UNPOOLED) and DB_ROLE_SECRET are required');
  const c = new pg.Client({ connectionString: urls.DATABASE_URL_OWNER });
  await c.connect();
  try {
    for (const role of ['samay_app', 'samay_platform']) {
      const pw = rolePassword(env.DB_ROLE_SECRET, role);
      const exists = (await c.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role])).rowCount;
      // Identifiers are constants; the password is a hex digest (no quoting issues).
      // On re-runs only the password is refreshed: restating NOBYPASSRLS requires BYPASSRLS on PostgreSQL 16+.
      await c.query(exists ? `ALTER ROLE ${role} WITH LOGIN PASSWORD '${pw}'` : `CREATE ROLE ${role} WITH LOGIN NOBYPASSRLS PASSWORD '${pw}'`);
      const bypass = (await c.query('SELECT rolbypassrls FROM pg_roles WHERE rolname = $1', [role])).rows[0].rolbypassrls;
      if (bypass) throw new Error(`${role} has BYPASSRLS; tenant isolation would not be enforced`);
      log(`role ${role} ready`);
    }
  } finally {
    await c.end();
  }
  const applied = await migrate(urls.DATABASE_URL_OWNER, log);
  log(applied.length ? `${applied.length} migration(s) applied` : 'database up to date');
}

if (process.argv[1]?.endsWith('bootstrap.js') || process.argv[1]?.endsWith('bootstrap.ts')) {
  bootstrap().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
