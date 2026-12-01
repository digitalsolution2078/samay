import { hostname } from 'node:os';
import { loadConfig } from './config';
import { createDb } from './db/pool';
import { dailyMaintenance, deliverWebhooks, processJobs } from './jobs/worker';

const config = loadConfig();
const db = createDb({ app: config.DATABASE_URL_APP, platform: config.DATABASE_URL_PLATFORM });
const opts = { db, workerId: `${hostname()}:${process.pid}` };

let stopping = false;
let lastDaily = 0;
process.on('SIGTERM', () => (stopping = true));
process.on('SIGINT', () => (stopping = true));

while (!stopping) {
  try {
    const n = (await processJobs(opts)) + (await deliverWebhooks(opts));
    if (Date.now() - lastDaily > 6 * 3600_000) {
      const r = await dailyMaintenance(opts);
      console.log(JSON.stringify({ msg: 'maintenance', ...r }));
      lastDaily = Date.now();
    }
    if (n === 0) await new Promise((r) => setTimeout(r, 2000));
  } catch (e) {
    console.error(JSON.stringify({ msg: 'worker error', error: (e as Error).message }));
    await new Promise((r) => setTimeout(r, 5000));
  }
}
await db.close();
