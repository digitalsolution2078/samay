import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { createDb, type Db } from '../src/db/pool';
import { DevOutbox } from '../src/lib/messenger';
import type { PaymentProvider, PaymentProviders } from '../src/services/payments';

export const TEST_URLS = {
  owner: process.env.TEST_DATABASE_URL_OWNER ?? 'postgres://samay_owner:samay_owner_dev@localhost:5432/samay_test',
  app: process.env.TEST_DATABASE_URL_APP ?? 'postgres://samay_app:samay_app_dev@localhost:5432/samay_test',
  platform: process.env.TEST_DATABASE_URL_PLATFORM ?? 'postgres://samay_platform:samay_platform_dev@localhost:5432/samay_test',
};

/** Test-only payment provider. Lives in the test folder; production never registers it. */
export class FakeProvider implements PaymentProvider {
  readonly name = 'khalti' as const;
  nextStatus: 'completed' | 'pending' | 'failed' = 'completed';
  configured() {
    return true;
  }
  async initiate(i: { paymentId: string }) {
    return { providerRef: `fake-${i.paymentId}`, redirectUrl: 'https://payments.example.test/pay' };
  }
  async verify(p: { id: string; amountPaisa: number; providerRef: string | null }) {
    return { status: this.nextStatus, providerRef: p.providerRef ?? '', amountPaisa: p.amountPaisa, raw: { fake: true } };
  }
}

export interface Ctx {
  app: FastifyInstance;
  db: Db;
  outbox: DevOutbox;
  clock: { now: Date };
  fake: FakeProvider;
}

export async function makeApp(start = '2026-12-01T04:15:00Z', opts: { rateLimit?: boolean; messenger?: import('../src/lib/messenger').Messenger } = {}): Promise<Ctx> {
  const config = loadConfig({ ...process.env, NODE_ENV: 'test', DATABASE_URL_APP: TEST_URLS.app, DATABASE_URL_PLATFORM: TEST_URLS.platform, DATABASE_URL_OWNER: TEST_URLS.owner });
  const db = createDb({ app: TEST_URLS.app, platform: TEST_URLS.platform });
  const outbox = new DevOutbox();
  const clock = { now: new Date(start) };
  const fake = new FakeProvider();
  const payments: PaymentProviders = { khalti: fake };
  const app = await buildApp({ config, db, messenger: opts.messenger ?? outbox, payments, now: () => clock.now, rateLimit: opts.rateLimit ?? false, logger: process.env.DEBUG_LOG === '1' });
  await app.ready();
  return { app, db, outbox, clock, fake };
}

let counter = 0;
export const uniq = (p = 'u') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export async function register(ctx: Ctx, name = 'Test User'): Promise<{ token: string; userId: string; email: string }> {
  const email = `${uniq()}@example.test`;
  const r = await ctx.app.inject({ method: 'POST', url: '/v1/auth/register', payload: { email, password: 'correct horse battery', fullName: name } });
  if (r.statusCode !== 201) throw new Error(`register failed ${r.statusCode} ${r.body}`);
  const j = r.json();
  return { token: j.token, userId: j.user.id, email };
}

export function client(ctx: Ctx, token: string, orgId?: string) {
  const headers = (extra?: Record<string, string>) => ({ authorization: `Bearer ${token}`, ...(orgId ? { 'x-org-id': orgId } : {}), ...(extra ?? {}) });
  return {
    get: (url: string, extra?: Record<string, string>) => ctx.app.inject({ method: 'GET', url, headers: headers(extra) }),
    post: (url: string, payload?: unknown, extra?: Record<string, string>) => ctx.app.inject({ method: 'POST', url, payload: payload as object, headers: headers(extra) }),
    patch: (url: string, payload?: unknown) => ctx.app.inject({ method: 'PATCH', url, payload: payload as object, headers: headers() }),
    put: (url: string, payload?: unknown) => ctx.app.inject({ method: 'PUT', url, payload: payload as object, headers: headers() }),
    del: (url: string, payload?: unknown) => ctx.app.inject({ method: 'DELETE', url, payload: payload as object, headers: headers() }),
    withOrg: (id: string) => client(ctx, token, id),
  };
}

export const KTM = { lat: 27.7172, lng: 85.324 };
export const north = (m: number) => ({ lat: KTM.lat + m / 111_195, lng: KTM.lng });

/** Owner + org with a geofenced head office (radius 100 m at KTM). */
export async function setupOrg(ctx: Ctx, opts: { name?: string } = {}) {
  const owner = await register(ctx, 'Owner Person');
  const res = await client(ctx, owner.token).post('/v1/orgs', { name: opts.name ?? `Org ${uniq()}`, branch: { name: 'Head Office', lat: KTM.lat, lng: KTM.lng, radiusM: 100 } });
  if (res.statusCode !== 201) throw new Error(`org create failed ${res.body}`);
  const orgId = res.json().id as string;
  const api = client(ctx, owner.token, orgId);
  const org = (await api.get('/v1/org')).json();
  const branches = (await api.get('/v1/branches')).json().branches;
  return { owner, orgId, api, ownerEmployeeId: org.me.employeeId as string, branchId: branches[0].id as string, code: org.code as string };
}

/** Add an employee with a linked user account via invitation. */
export async function addEmployee(ctx: Ctx, org: Awaited<ReturnType<typeof setupOrg>>, fields: Record<string, unknown> = {}, roleKey = 'employee') {
  const emp = await org.api.post('/v1/employees', { employeeCode: uniq('E'), fullName: 'Employee Person', branchId: org.branchId, ...fields });
  if (emp.statusCode !== 201) throw new Error(`employee create failed ${emp.body}`);
  const employeeId = emp.json().id as string;
  const user = await register(ctx, 'Employee Person');
  const inv = await org.api.post('/v1/org/invitations', { employeeId, roleKey, send: false });
  if (inv.statusCode !== 201) throw new Error(`invite failed ${inv.body}`);
  const acc = await client(ctx, user.token).post('/v1/invitations/accept', { token: inv.json().token });
  if (acc.statusCode !== 200) throw new Error(`accept failed ${acc.body}`);
  return { employeeId, user, api: client(ctx, user.token, org.orgId) };
}

export const fix = (ctx: Ctx, p: { lat: number; lng: number }, accuracyM = 10, ageS = 2, isMocked?: boolean) => ({
  lat: p.lat,
  lng: p.lng,
  accuracyM,
  capturedAt: new Date(ctx.clock.now.getTime() - ageS * 1000).toISOString(),
  ...(isMocked !== undefined ? { isMocked } : {}),
});

export const ev = (type: string, extra: Record<string, unknown> = {}) => ({ clientEventId: randomUUID(), type, method: 'gps', ...extra });
export const at = (iso: string) => new Date(iso);
