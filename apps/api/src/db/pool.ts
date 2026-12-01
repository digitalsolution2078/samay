import pg from 'pg';

// Return DATE columns as 'YYYY-MM-DD' strings (calendar dates, not instants).
pg.types.setTypeParser(1082, (v) => v);
// NUMERIC → number (leave days etc. are small decimals).
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
// INT8 → number (counts, paisa amounts stay < 2^53).
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

export type Queryable = Pick<pg.PoolClient, 'query'>;

export interface Db {
  app: pg.Pool;
  platform: pg.Pool;
  close(): Promise<void>;
}

export function createDb(urls: { app: string; platform: string }): Db {
  const app = new pg.Pool({ connectionString: urls.app, max: 20, idleTimeoutMillis: 30_000 });
  const platform = new pg.Pool({ connectionString: urls.platform, max: 5, idleTimeoutMillis: 30_000 });
  return {
    app,
    platform,
    async close() {
      await Promise.all([app.end(), platform.end()]);
    },
  };
}

async function tx<T>(pool: pg.Pool, setup: (c: pg.PoolClient) => Promise<void>, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await setup(client);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Run `fn` inside a transaction scoped to one tenant. RLS policies read app.org_id / app.user_id,
 * so every query in `fn` can only see and write rows of `orgId`.
 */
export function withOrg<T>(db: Db, ctx: { orgId: string | null; userId: string | null }, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  return tx(
    db.app,
    async (c) => {
      await c.query("SELECT set_config('app.org_id', $1, true), set_config('app.user_id', $2, true)", [ctx.orgId ?? '', ctx.userId ?? '']);
    },
    fn,
  );
}

/** Privileged cross-tenant transaction. Callers MUST be narrow, purpose-specific and audited. */
export function withPlatform<T>(db: Db, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  return tx(db.platform, async () => undefined, fn);
}

/** snake_case row → camelCase object */
export function camel<T = Record<string, unknown>>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())] = v;
  return out as T;
}
export const camelAll = <T = Record<string, unknown>>(rows: Record<string, unknown>[]) => rows.map((r) => camel<T>(r));
