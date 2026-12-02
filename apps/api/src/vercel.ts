/** Serverless entry (Vercel): one Fastify instance per warm function, requests passed to its Node server. */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app';
import { loadConfig } from './config';
import { createDb } from './db/pool';
import { createMessenger } from './lib/providers';
import { createPaymentProviders } from './services/payments';

let appPromise: Promise<FastifyInstance> | null = null;

function getApp(): Promise<FastifyInstance> {
  if (!appPromise) {
    appPromise = (async () => {
      const config = loadConfig();
      const db = createDb({ app: config.DATABASE_URL_APP, platform: config.DATABASE_URL_PLATFORM });
      const app = await buildApp({ config, db, messenger: createMessenger(config), payments: createPaymentProviders(config), cronSecret: process.env.CRON_SECRET });
      await app.ready();
      return app;
    })().catch((e) => {
      appPromise = null;
      throw e;
    });
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getApp();
  app.server.emit('request', req, res);
}
