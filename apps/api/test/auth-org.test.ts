import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { client, makeApp, register, setupOrg, addEmployee, uniq, type Ctx } from './helpers';

let ctx: Ctx;
beforeAll(async () => {
  ctx = await makeApp();
});
afterAll(async () => {
  await ctx.app.close();
  await ctx.db.close();
});

describe('authentication', () => {
  it('registers, logs in, rejects bad password and locks after repeated failures', async () => {
    const u = await register(ctx);
    const ok = await ctx.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: 'correct horse battery' } });
    expect(ok.statusCode).toBe(200);
    for (let i = 0; i < 5; i++) {
      const bad = await ctx.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: 'wrong-password' } });
      expect(bad.statusCode).toBe(401);
    }
    const locked = await ctx.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: 'correct horse battery' } });
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error.code).toBe('account_locked');
  });

  it('rejects duplicate registration', async () => {
    const u = await register(ctx);
    const r = await ctx.app.inject({ method: 'POST', url: '/v1/auth/register', payload: { email: u.email.toUpperCase(), password: 'another password', fullName: 'X' } });
    expect(r.statusCode).toBe(409);
  });

  it('phone OTP login with +977 default, wrong code counted', async () => {
    const phone = `98${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    const req = await ctx.app.inject({ method: 'POST', url: '/v1/auth/otp/request', payload: { phone } });
    expect(req.statusCode).toBe(200);
    const msg = ctx.outbox.last(`+977${phone}`, 'otp')!;
    expect(msg.vars.code).toMatch(/^\d{6}$/);
    const wrong = await ctx.app.inject({ method: 'POST', url: '/v1/auth/otp/verify', payload: { phone, code: msg.vars.code === '000000' ? '111111' : '000000' } });
    expect(wrong.statusCode).toBe(401);
    const ok = await ctx.app.inject({ method: 'POST', url: '/v1/auth/otp/verify', payload: { phone, code: msg.vars.code, fullName: 'Phone User' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.phone).toBe(`+977${phone}`);
    expect(ok.json().user.isNew).toBe(true);
    const reuse = await ctx.app.inject({ method: 'POST', url: '/v1/auth/otp/verify', payload: { phone, code: msg.vars.code } });
    expect(reuse.statusCode).toBe(401);
  });

  it('password reset revokes sessions; email verification works', async () => {
    const u = await register(ctx);
    const verify = ctx.outbox.last(u.email, 'verify_email')!;
    const token = new URL(verify.vars.link!).searchParams.get('token')!;
    expect((await ctx.app.inject({ method: 'POST', url: '/v1/auth/email/verify', payload: { token } })).statusCode).toBe(200);
    await ctx.app.inject({ method: 'POST', url: '/v1/auth/password/forgot', payload: { email: u.email } });
    const reset = new URL(ctx.outbox.last(u.email, 'reset_password')!.vars.link!).searchParams.get('token')!;
    expect((await ctx.app.inject({ method: 'POST', url: '/v1/auth/password/reset', payload: { token: reset, password: 'brand new password' } })).statusCode).toBe(200);
    const me = await client(ctx, u.token).get('/v1/me');
    expect(me.statusCode).toBe(401);
    // unknown email gets the same response (no account enumeration)
    expect((await ctx.app.inject({ method: 'POST', url: '/v1/auth/password/forgot', payload: { email: 'nobody@example.test' } })).statusCode).toBe(200);
  });

  it('lists and revokes sessions', async () => {
    const u = await register(ctx);
    const login = await ctx.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: u.email, password: 'correct horse battery', device: { name: 'Phone', platform: 'android' } } });
    const second = login.json().token;
    const list = (await client(ctx, u.token).get('/v1/auth/sessions')).json().sessions;
    expect(list.length).toBe(2);
    const other = list.find((s: { current: boolean }) => !s.current);
    await client(ctx, u.token).del(`/v1/auth/sessions/${other.id}`);
    expect((await client(ctx, second).get('/v1/me')).statusCode).toBe(401);
  });

  it('google sign-in is refused when not configured', async () => {
    const r = await ctx.app.inject({ method: 'POST', url: '/v1/auth/oauth/google', payload: { idToken: 'x'.repeat(40) } });
    expect(r.statusCode).toBe(501);
  });
});

describe('onboarding and organizations', () => {
  it('creates an org with defaults, preferences and free plan', async () => {
    const org = await setupOrg(ctx);
    const info = (await org.api.get('/v1/org')).json();
    expect(info.subscription.planCode).toBe('free');
    expect(info.subscription.maxEmployees).toBe(10);
    expect(info.counts.employees).toBe(1);
    expect(info.me.role).toBe('owner');
    const prefs = await client(ctx, org.owner.token).patch('/v1/me/preferences', { locale: 'ne', calendar: 'BS', timeFormat: '24h', onboardingCompleted: true });
    expect(prefs.json()).toMatchObject({ locale: 'ne', calendar: 'BS', timeFormat: '24h' });
    const me = (await client(ctx, org.owner.token).get('/v1/me')).json();
    expect(me.organizations.map((o: { id: string }) => o.id)).toContain(org.orgId);
    const types = (await org.api.get('/v1/leave/types')).json().types;
    expect(types.every((t: { annualDays: number }) => t.annualDays === 0)).toBe(true); // statutory values are never assumed
  });

  it('join by code needs approval; invitation targeted to an email cannot be used by someone else', async () => {
    const org = await setupOrg(ctx);
    const joiner = await register(ctx);
    const j = await client(ctx, joiner.token).post('/v1/orgs/join', { code: org.code });
    expect(j.statusCode).toBe(202);
    expect((await client(ctx, joiner.token, org.orgId).get('/v1/org')).statusCode).toBe(403);
    const reqs = (await org.api.get('/v1/org/join-requests')).json().requests;
    expect(reqs).toHaveLength(1);
    const dec = await org.api.post(`/v1/org/join-requests/${reqs[0].id}/decide`, { approve: true, createEmployee: { employeeCode: uniq('J') } });
    expect(dec.statusCode).toBe(200);
    expect((await client(ctx, joiner.token, org.orgId).get('/v1/org')).statusCode).toBe(200);

    const bad = await client(ctx, joiner.token).post('/v1/orgs/join', { code: 'ZZZZZZZZ' });
    expect(bad.statusCode).toBe(404);

    const inv = await org.api.post('/v1/org/invitations', { email: 'specific@example.test', send: false });
    const stranger = await register(ctx);
    const acc = await client(ctx, stranger.token).post('/v1/invitations/accept', { token: inv.json().token });
    expect(acc.statusCode).toBe(403);
  });

  it('employees cannot invite managers or escalate their own role', async () => {
    const org = await setupOrg(ctx);
    const emp = await addEmployee(ctx, org);
    expect((await emp.api.post('/v1/org/invitations', { roleKey: 'hr_admin' })).statusCode).toBe(403);
    expect((await emp.api.post('/v1/org/roles', { name: 'Hacker', scope: 'organization', permissions: ['employees.read'] })).statusCode).toBe(403);
    // Owner creating a custom role cannot grant owner-reserved permissions
    expect((await org.api.post('/v1/org/roles', { name: 'Billing clerk', scope: 'organization', permissions: ['billing.manage'] })).statusCode).toBe(403);
    expect((await org.api.post('/v1/org/roles', { name: 'Viewer', scope: 'organization', permissions: ['employees.read', 'reports.read'] })).statusCode).toBe(201);
  });
});
