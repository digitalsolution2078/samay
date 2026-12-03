import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addEmployee, makeApp, setupOrg, type Ctx } from './helpers';
import { withPlatform } from '../src/db/pool';

let ctx: Ctx;
beforeAll(async () => {
  ctx = await makeApp('2026-12-01T04:15:00Z');
});
afterAll(async () => {
  await ctx.app.close();
  await ctx.db.close();
});

// 1×1 transparent PNG
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

async function setPlan(orgId: string, code: 'free' | 'business') {
  await withPlatform(ctx.db, async (c) => {
    const plan = (await c.query('SELECT id FROM plans WHERE code = $1', [code])).rows[0].id;
    await c.query("UPDATE subscriptions SET plan_id = $2, status = 'active', current_period_end = now() + interval '30 days' WHERE org_id = $1", [orgId, plan]);
  });
}

describe('organization branding', () => {
  it('is a paid feature: free orgs get 402 and default card styling', async () => {
    const org = await setupOrg(ctx);
    const info = (await org.api.get('/v1/org')).json();
    expect(info.subscription.features).not.toContain('branding');
    expect(info.branding).toMatchObject({ enabled: false, brandColor: '#5B2CA0', idCardTemplate: 'classic', logoUrl: null });

    const color = await org.api.patch('/v1/org', { brandColor: '#0a7' });
    expect(color.statusCode).toBe(402);
    expect(color.json().error).toMatchObject({ code: 'feature_not_in_plan', details: { feature: 'branding' } });
    expect((await org.api.patch('/v1/org', { idCardTemplate: 'himalaya' })).statusCode).toBe(402);
    expect((await org.api.put('/v1/org/logo', { dataBase64: PNG })).statusCode).toBe(402);
    // Resetting to defaults never needs a paid plan.
    expect((await org.api.patch('/v1/org', { idCardTemplate: 'classic', brandColor: null })).statusCode).toBe(200);
    // External logo URLs are no longer accepted (uploads only).
    expect((await org.api.patch('/v1/org', { logoUrl: 'https://evil.example/pixel.png' })).statusCode).toBe(400);
  });

  it('business orgs set colour, template and logo; cards and verification use them', async () => {
    const org = await setupOrg(ctx);
    await setPlan(org.orgId, 'business');
    expect((await org.api.patch('/v1/org', { brandColor: 'blue' })).json().error.code).toBe('invalid_color');
    expect((await org.api.patch('/v1/org', { idCardTemplate: 'nope' })).statusCode).toBe(400);
    expect((await org.api.patch('/v1/org', { brandColor: '#0a7', idCardTemplate: 'himalaya' })).statusCode).toBe(200);

    const up = await org.api.put('/v1/org/logo', { dataBase64: `data:image/png;base64,${PNG}` });
    expect(up.statusCode).toBe(200);
    const logoUrl = up.json().logoUrl as string;
    expect(logoUrl).toMatch(new RegExp(`/v1/public/orgs/${org.orgId}/logo\\?v=[0-9a-f]{12}$`));

    const info = (await org.api.get('/v1/org')).json();
    expect(info.branding).toEqual({ enabled: true, brandColor: '#00AA77', idCardTemplate: 'himalaya', logoUrl });

    const img = await ctx.app.inject({ method: 'GET', url: new URL(logoUrl).pathname + new URL(logoUrl).search });
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    expect(img.headers['cache-control']).toContain('immutable');
    expect(img.rawPayload.equals(Buffer.from(PNG, 'base64'))).toBe(true);

    const e = await addEmployee(ctx, org);
    const card = (await org.api.post('/v1/id-cards', { employeeId: e.employeeId })).json();
    const mine = (await e.api.get('/v1/id-cards/me')).json();
    expect(mine.branding).toEqual({ enabled: true, brandColor: '#00AA77', idCardTemplate: 'himalaya', logoUrl });
    expect(mine.card.logoUrl).toBe(logoUrl);
    expect(mine.card.brandColor).toBeUndefined();
    const token = new URL(card.verifyUrl).pathname.split('/').pop();
    const pub = (await ctx.app.inject({ method: 'GET', url: `/v1/public/id-cards/${token}` })).json();
    expect(pub.card).toMatchObject({ logoUrl, brandColor: '#00AA77' });

    // Employees cannot change branding.
    expect((await e.api.patch('/v1/org', { brandColor: '#000000' })).statusCode).toBe(403);
    expect((await e.api.put('/v1/org/logo', { dataBase64: PNG })).statusCode).toBe(403);

    // A lapsed plan keeps the saved choices but cards fall back to defaults.
    await setPlan(org.orgId, 'free');
    expect((await e.api.get('/v1/id-cards/me')).json().branding).toEqual({ enabled: false, brandColor: '#5B2CA0', idCardTemplate: 'classic', logoUrl: null });
    await setPlan(org.orgId, 'business');
    expect((await e.api.get('/v1/id-cards/me')).json().branding.idCardTemplate).toBe('himalaya');

    expect((await org.api.del('/v1/org/logo')).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/public/orgs/${org.orgId}/logo` })).statusCode).toBe(404);
    expect((await org.api.get('/v1/org')).json().branding.logoUrl).toBeNull();
  });

  it('rejects files that are not small PNG/JPEG/WebP images', async () => {
    const org = await setupOrg(ctx);
    await setPlan(org.orgId, 'business');
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
    expect((await org.api.put('/v1/org/logo', { dataBase64: svg })).json().error.code).toBe('invalid_image');
    const html = Buffer.from('<html><body>hi</body></html>').toString('base64');
    expect((await org.api.put('/v1/org/logo', { dataBase64: html })).json().error.code).toBe('invalid_image');
    const big = Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.alloc(300 * 1024)]).toString('base64');
    expect((await org.api.put('/v1/org/logo', { dataBase64: big })).statusCode).toBe(400);
    expect((await org.api.put('/v1/org/logo', { dataBase64: 'not base64 at all!!' })).statusCode).toBe(400);
  });

  it('logos are isolated per organization', async () => {
    const a = await setupOrg(ctx);
    const b = await setupOrg(ctx);
    await setPlan(a.orgId, 'business');
    await a.api.put('/v1/org/logo', { dataBase64: PNG });
    // Org B's admin cannot remove org A's logo, and B's own delete does not touch A.
    await b.api.del('/v1/org/logo');
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/public/orgs/${a.orgId}/logo` })).statusCode).toBe(200);
    const rows = await withPlatform(ctx.db, (c) => c.query('SELECT org_id FROM org_logos WHERE org_id = ANY($1)', [[a.orgId, b.orgId]]));
    expect(rows.rows.map((r) => r.org_id)).toEqual([a.orgId]);
  });
});
