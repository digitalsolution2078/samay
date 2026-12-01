import pg from 'pg';
import { migrate } from '../src/db/migrate';

/**
 * Integration tests run against a real PostgreSQL database (RLS cannot be tested otherwise).
 * TEST_DATABASE_URL_OWNER must point at a disposable database; all tables are dropped first.
 */
export default async function setup() {
  const owner = process.env.TEST_DATABASE_URL_OWNER ?? 'postgres://samay_owner:samay_owner_dev@localhost:5432/samay_test';
  if (!/test/.test(owner)) throw new Error('Refusing to reset a database whose name does not contain "test"');
  const c = new pg.Client({ connectionString: owner });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.end();
  await migrate(owner, () => undefined);
}
