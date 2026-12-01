/** Writes docs/openapi.json from the live route schemas. Needs a migrated database (uses the test DB URLs by default). */
import { writeFile } from 'node:fs/promises';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createDb } from '../src/db/pool';
import { DevOutbox } from '../src/lib/messenger';

const config = loadConfig({ ...process.env, NODE_ENV: 'development' });
const db = createDb({ app: config.DATABASE_URL_APP, platform: config.DATABASE_URL_PLATFORM });
const app = await buildApp({ config, db, messenger: new DevOutbox(), payments: {}, logger: false, rateLimit: false });
await app.ready();
const spec = app.swagger();
await writeFile(new URL('../../../docs/openapi.json', import.meta.url), JSON.stringify(spec, null, 2));
console.log(`openapi.json written: ${Object.keys(spec.paths ?? {}).length} paths`);
await app.close();
await db.close();
