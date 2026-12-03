import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addEmployee, client, makeApp, register, setupOrg, type Ctx } from './helpers';

let ctx: Ctx;
beforeAll(async () => {
  ctx = await makeApp();
});
afterAll(async () => {
  await ctx.app.close();
  await ctx.db.close();
});

describe('account deletion (Play Store requirement)', () => {
  it('deletes the account, revokes sessions, keeps employment records unlinked', async () => {
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    expect((await client(ctx, e.user.token).del('/v1/me', { confirm: 'nope' })).statusCode).toBe(400);
    const r = await client(ctx, e.user.token).del('/v1/me', { confirm: 'DELETE' });
    expect(r.statusCode, r.body).toBe(200);
    expect((await client(ctx, e.user.token).get('/v1/me')).statusCode).toBe(401);
    const login = await ctx.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: e.user.email, password: 'correct horse battery' } });
    expect(login.statusCode).toBe(401);
    const emp = (await org.api.get(`/v1/employees/${e.employeeId}`)).json().employee;
    expect(emp).toMatchObject({ id: e.employeeId, userId: null });
  });

  it('owners must transfer ownership first', async () => {
    const org = await setupOrg(ctx);
    const r = await client(ctx, org.owner.token).del('/v1/me', { confirm: 'DELETE' });
    expect(r.json().error.code).toBe('owner_cannot_delete');
  });

  it('a user with no organization can delete immediately', async () => {
    const u = await register(ctx);
    expect((await client(ctx, u.token).del('/v1/me', { confirm: 'DELETE' })).statusCode).toBe(200);
  });
});
