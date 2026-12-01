import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { client, makeApp, setupOrg, addEmployee, TEST_URLS, type Ctx } from './helpers';
import { withOrg } from '../src/db/pool';

let ctx: Ctx;
beforeAll(async () => {
  ctx = await makeApp();
});
afterAll(async () => {
  await ctx.app.close();
  await ctx.db.close();
});

describe('tenant isolation (API layer)', () => {
  it('a member of org B cannot use org A by sending its id', async () => {
    const a = await setupOrg(ctx, { name: 'Alpha' });
    const b = await setupOrg(ctx, { name: 'Bravo' });
    const asB = client(ctx, b.owner.token, a.orgId);
    for (const url of ['/v1/org', '/v1/employees', '/v1/branches', '/v1/attendance/live', `/v1/employees/${a.ownerEmployeeId}`, '/v1/reports/attendance']) {
      const r = await asB.get(url);
      expect(r.statusCode, url).toBe(403);
    }
  });

  it('ids from another org are not found even with a valid membership elsewhere', async () => {
    const a = await setupOrg(ctx);
    const b = await setupOrg(ctx);
    expect((await b.api.get(`/v1/employees/${a.ownerEmployeeId}`)).statusCode).toBe(404);
    expect((await b.api.patch(`/v1/employees/${a.ownerEmployeeId}`, { fullName: 'pwned' })).statusCode).toBe(404);
    expect((await b.api.patch(`/v1/branches/${a.branchId}`, { name: 'pwned' })).statusCode).toBe(404);
    expect((await b.api.get(`/v1/branches/${a.branchId}/qr`)).statusCode).toBe(404);
    // Referencing another org's branch in a create is rejected by composite FKs.
    const r = await b.api.post('/v1/employees', { employeeCode: 'X1', fullName: 'Cross', branchId: a.branchId });
    expect(r.statusCode).toBe(400);
    const listA = (await a.api.get('/v1/employees')).json().employees;
    expect(listA.find((e: { fullName: string }) => e.fullName === 'pwned')).toBeUndefined();
  });

  it('a user in two orgs only sees the active org data', async () => {
    const a = await setupOrg(ctx);
    const b = await setupOrg(ctx);
    const emp = await addEmployee(ctx, a, {}, 'hr_admin');
    // Make the same user a member of B as well
    const inv = await b.api.post('/v1/org/invitations', { send: false, roleKey: 'hr_admin' });
    await client(ctx, emp.user.token).post('/v1/invitations/accept', { token: inv.json().token });
    const inA = (await client(ctx, emp.user.token, a.orgId).get('/v1/org/members')).json().members;
    const inB = (await client(ctx, emp.user.token, b.orgId).get('/v1/org/members')).json().members;
    expect(inA.every((m: { userId: string }) => m.userId !== b.owner.userId)).toBe(true);
    expect(inB.every((m: { userId: string }) => m.userId !== a.owner.userId)).toBe(true);
    const rolesA = (await client(ctx, emp.user.token, a.orgId).get('/v1/org/roles')).json().roles;
    const rolesB = (await client(ctx, emp.user.token, b.orgId).get('/v1/org/roles')).json().roles;
    expect(new Set(rolesA.map((r: { id: string }) => r.id)).size).toBe(rolesA.length);
    expect(rolesA.some((r: { id: string }) => rolesB.map((x: { id: string }) => x.id).includes(r.id))).toBe(false);
    const me = (await client(ctx, emp.user.token).get('/v1/me')).json();
    expect(me.organizations.map((o: { id: string }) => o.id).sort()).toEqual([a.orgId, b.orgId].sort());
  });
});

describe('tenant isolation (database RLS layer)', () => {
  it('the app role cannot read or write another org even with hand-written SQL', async () => {
    const a = await setupOrg(ctx);
    const b = await setupOrg(ctx);
    const seen = await withOrg(ctx.db, { orgId: b.orgId, userId: b.owner.userId }, async (c) => (await c.query('SELECT id FROM employees')).rows.map((r) => r.id));
    expect(seen).not.toContain(a.ownerEmployeeId);
    const noOrg = await withOrg(ctx.db, { orgId: null, userId: null }, async (c) => (await c.query('SELECT count(*)::int AS n FROM employees')).rows[0].n);
    expect(noOrg).toBe(0);
    await expect(
      withOrg(ctx.db, { orgId: b.orgId, userId: b.owner.userId }, (c) => c.query("INSERT INTO departments (org_id, name) VALUES ($1, 'Injected')", [a.orgId])),
    ).rejects.toThrow(/row-level security/);
    const upd = await withOrg(ctx.db, { orgId: b.orgId, userId: b.owner.userId }, (c) => c.query("UPDATE employees SET full_name = 'x' WHERE id = $1", [a.ownerEmployeeId]));
    expect(upd.rowCount).toBe(0);
  });

  it('the app role has no BYPASSRLS and cannot change the platform catalogue', async () => {
    const c = new pg.Client({ connectionString: TEST_URLS.app });
    await c.connect();
    try {
      const r = await c.query("SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user");
      expect(r.rows[0].rolbypassrls).toBe(false);
      await expect(c.query("UPDATE plans SET monthly_price_paisa = 0 WHERE code = 'business'")).rejects.toThrow(/permission denied/);
    } finally {
      await c.end();
    }
  });
});
