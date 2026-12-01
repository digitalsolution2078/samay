import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';
import { loadConfig } from '../config';

// Works from source (src/db) and from the bundled build (dist/); override with MIGRATIONS_DIR.
const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR =
  process.env.MIGRATIONS_DIR ?? [path.resolve(here, '../../migrations'), path.resolve(here, '../migrations')].find((d) => existsSync(d)) ?? path.resolve(here, '../../migrations');

/** Applies pending *.sql migrations in order, each in its own transaction, as the schema owner. */
export async function migrate(ownerUrl: string, log: (m: string) => void = console.log): Promise<string[]> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    await client.query('SELECT pg_advisory_lock(727_001)');
    const done = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
    const applied: string[] = [];
    for (const f of files) {
      if (done.has(f)) continue;
      const sql = await readFile(path.join(MIGRATIONS_DIR, f), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
        await client.query('COMMIT');
        applied.push(f);
        log(`applied ${f}`);
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${f} failed: ${(e as Error).message}`);
      }
    }
    await client.query('SELECT pg_advisory_unlock(727_001)');
    return applied;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const cfg = loadConfig();
  migrate(cfg.DATABASE_URL_OWNER)
    .then((a) => console.log(a.length ? `${a.length} migration(s) applied` : 'database up to date'))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
