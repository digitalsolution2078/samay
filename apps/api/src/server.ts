import { buildApp } from './app';
import { loadConfig } from './config';
import { createDb } from './db/pool';
import { DevOutbox, UnconfiguredMessenger } from './lib/messenger';
import { createPaymentProviders } from './services/payments';

const config = loadConfig();
const db = createDb({ app: config.DATABASE_URL_APP, platform: config.DATABASE_URL_PLATFORM });
const messenger = config.NODE_ENV === 'production' && !config.SMS_PROVIDER && !config.EMAIL_PROVIDER ? new UnconfiguredMessenger() : new DevOutbox();

const app = await buildApp({ config, db, messenger, payments: createPaymentProviders(config) });

const shutdown = async () => {
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ host: '0.0.0.0', port: config.PORT });
app.log.warn(`SAMAY API listening on :${config.PORT} (docs at /docs)`);
