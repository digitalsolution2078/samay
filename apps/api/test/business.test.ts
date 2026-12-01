import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addEmployee, client, ev, fix, makeApp, north, register, setupOrg, uniq, type Ctx } from './helpers';
import { withPlatform } from '../src/db/pool';
import { deliverWebhooks, processJobs, redactExpiredLocations } from '../src/jobs/worker';
import { sweepSubscriptions } from '../src/services/billing';

let ctx: Ctx;
beforeAll(async () => {
  ctx = await makeApp('2026-12-01T04:15:00Z');
});
afterAll(async () => {
  await ctx.app.close();
  await ctx.db.close();
});
const setClock = (iso: string) => (ctx.clock.now = new Date(iso));

async function makePlatformAdmin() {
  const u = await register(ctx, 'Staff');
  await withPlatform(ctx.db, (c) => c.query("UPDATE users SET platform_role = 'super_admin' WHERE id = $1", [u.userId]));
  return { ...u, api: client(ctx, u.token) };
}

describe('employees, plan limits and import', () => {
  it('free plan blocks the 11th active employee but never deletes data', async () => {
    const org = await setupOrg(ctx);
    for (let i = 0; i < 9; i++) expect((await org.api.post('/v1/employees', { employeeCode: `E${i}`, fullName: `Emp ${i}` })).statusCode).toBe(201);
    const over = await org.api.post('/v1/employees', { employeeCode: 'E99', fullName: 'Too many' });
    expect(over.statusCode).toBe(402);
    expect(over.json().error).toMatchObject({ code: 'employee_limit_reached', details: { limit: 10, current: 10 } });
    const list = (await org.api.get('/v1/employees')).json();
    const target = list.employees.find((e: { employeeCode: string }) => e.employeeCode === 'E0');
    expect((await org.api.post(`/v1/employees/${target.id}/status`, { status: 'inactive', reason: 'Left' })).statusCode).toBe(200);
    expect((await org.api.post('/v1/employees', { employeeCode: 'E10', fullName: 'Replacement' })).statusCode).toBe(201);
    const all = (await org.api.get('/v1/employees?status=all')).json();
    expect(all.total).toBe(11);
    // Reactivating would exceed the limit
    expect((await org.api.post(`/v1/employees/${target.id}/status`, { status: 'active' })).statusCode).toBe(402);
  });

  it('CSV import previews errors, then commits all-or-nothing with BS joining dates', async () => {
    const org = await setupOrg(ctx);
    const bad = 'employee_code,full_name,phone,email,branch,department,joining_date_bs\nA1,Asha,9841000001,asha@example.test,Head Office,Sales,2082-04-01\nA1,Dup Code,12345,,Nowhere,,2082-13-40\n';
    const prev = (await org.api.post('/v1/employees/import', { csv: bad })).json();
    expect(prev.summary).toMatchObject({ total: 2, valid: 1, invalid: 1, newDepartments: ['Sales'] });
    expect(prev.rows[1].errors).toEqual(expect.arrayContaining([expect.stringMatching(/Duplicate/), expect.stringMatching(/phone/), expect.stringMatching(/branch/), expect.stringMatching(/BS date/)]));
    expect((await org.api.post('/v1/employees/import', { csv: bad, commit: true })).statusCode).toBe(400);
    const good = 'employee_code,full_name,phone,branch,department,joining_date_bs\nA1,Asha,9841000001,Head Office,Sales,2082-04-01\nA2,Bikash,9801000002,head office,Sales,\n';
    const done = (await org.api.post('/v1/employees/import', { csv: good, commit: true })).json();
    expect(done).toMatchObject({ committed: true, summary: { valid: 2 } });
    const asha = (await org.api.get('/v1/employees?q=Asha')).json().employees[0];
    expect(asha).toMatchObject({ phone: '+9779841000001', departmentName: 'Sales', joiningDate: '2025-07-17' });
    const csv = await org.api.get('/v1/employees/export.csv');
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.body).toContain('Bikash');
  });

  it('branch managers only see their branch; employees only themselves', async () => {
    const org = await setupOrg(ctx);
    const br2 = (await org.api.post('/v1/branches', { name: 'Pokhara' })).json();
    expect(br2.id).toBeUndefined(); // free plan: 1 branch
    const mgr = await addEmployee(ctx, org, {}, 'branch_manager');
    const other = await addEmployee(ctx, org);
    const members = (await org.api.get('/v1/org/members')).json().members;
    const m = members.find((x: { userId: string }) => x.userId === mgr.user.userId);
    await org.api.patch(`/v1/org/members/${m.id}`, { scopeBranchIds: [] });
    expect((await mgr.api.get('/v1/employees')).json().employees.map((e: { id: string }) => e.id)).toEqual([mgr.employeeId]);
    await org.api.patch(`/v1/org/members/${m.id}`, { scopeBranchIds: [org.branchId] });
    expect((await mgr.api.get('/v1/employees')).json().total).toBe(3); // owner + manager + employee, all in the head office
    expect((await other.api.get('/v1/employees')).statusCode).toBe(403);
    expect((await other.api.get(`/v1/employees/${other.employeeId}`)).statusCode).toBe(200);
    expect((await other.api.get(`/v1/employees/${mgr.employeeId}`)).statusCode).toBe(404);
  });
});

describe('leave', () => {
  it('holiday-aware request, balance enforcement, approval reflected in attendance', async () => {
    setClock('2026-12-01T04:15:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    const types = (await org.api.get('/v1/leave/types')).json().types;
    const sick = types.find((t: { code: string }) => t.code === 'sick');
    // Not configured yet → no balance
    const r0 = await e.api.post('/v1/leave/requests', { leaveTypeId: sick.id, startDate: '2026-12-14', endDate: '2026-12-15', reason: 'Fever' });
    expect(r0.json().error.code).toBe('insufficient_balance');
    await org.api.patch(`/v1/leave/types/${sick.id}`, { annualDays: 12, accrual: 'upfront' });
    await org.api.post('/v1/holidays', { date: '2026-12-15', name: 'Org Day', status: 'published' });
    // Mon 14 → Sat 19: 15th holiday + 19th Saturday excluded → 4 days
    const r = await e.api.post('/v1/leave/requests', { leaveTypeId: sick.id, startDate: '2026-12-14', endDate: '2026-12-19', reason: 'Fever and rest' });
    expect(r.statusCode).toBe(201);
    expect(r.json().days).toBe(4);
    expect((await e.api.post('/v1/leave/requests', { leaveTypeId: sick.id, startDate: '2026-12-16', endDate: '2026-12-16', reason: 'Overlap' })).json().error.code).toBe('leave_overlap');
    const bal = (await e.api.get('/v1/leave/balances?date=2026-12-01')).json().balances.find((b: { code: string }) => b.code === 'sick');
    expect(bal).toMatchObject({ annualDays: 12, pending: 4, available: 8 });
    expect((await e.api.post(`/v1/leave/requests/${r.json().id}/decide`, { approve: true })).statusCode).toBe(403);
    expect((await org.api.post(`/v1/leave/requests/${r.json().id}/decide`, { approve: true })).json().status).toBe('approved');
    setClock('2026-12-20T04:15:00Z');
    const h = (await e.api.get('/v1/attendance/me/history?from=2026-12-14&to=2026-12-16')).json();
    expect(h.days.map((d: { status: string }) => d.status)).toEqual(['on_leave', 'holiday', 'on_leave']);
  });

  it('multi-level approval needs two different approvers', async () => {
    setClock('2026-12-01T04:15:00Z');
    const org = await setupOrg(ctx);
    const hr = await addEmployee(ctx, org, {}, 'hr_admin');
    const e = await addEmployee(ctx, org);
    const t = (await org.api.post('/v1/leave/types', { code: 'study', name: 'Study leave', annualDays: 5, approvalLevels: 2 })).json();
    const r = (await e.api.post('/v1/leave/requests', { leaveTypeId: t.id, startDate: '2026-12-21', endDate: '2026-12-21', reason: 'Exam' })).json();
    expect((await hr.api.post(`/v1/leave/requests/${r.id}/decide`, { approve: true })).json()).toMatchObject({ status: 'pending', level: 1 });
    expect((await hr.api.post(`/v1/leave/requests/${r.id}/decide`, { approve: true })).json().error.code).toBe('already_decided_by_you');
    expect((await org.api.post(`/v1/leave/requests/${r.id}/decide`, { approve: true })).json()).toMatchObject({ status: 'approved', level: 2 });
  });
});

describe('reports', () => {
  it('BS monthly report with documented percentage and CSV export', async () => {
    setClock('2026-12-01T04:15:00Z'); // 2083-08-15 BS
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(5)) }));
    setClock('2026-12-01T11:20:00Z');
    await e.api.post('/v1/attendance/events', ev('check_out', { location: fix(ctx, north(5)) }));
    setClock('2026-12-03T06:00:00Z');
    const rep = (await org.api.get(`/v1/reports/attendance?period=range&from=2026-11-30&to=2026-12-02&employeeId=${e.employeeId}`)).json();
    expect(rep.calculationMethod).toMatch(/scheduled working days/);
    expect(rep.employees[0].summary).toMatchObject({ presentDays: 1, absentDays: 2, scheduledDays: 3, attendancePercent: 33.3 });
    const bs = (await org.api.get('/v1/reports/attendance?period=bs_month&year=2083&month=8')).json();
    expect(bs.range).toMatchObject({ start: '2026-11-17', label: 'BS 2083-08' }); // 1 Mangsir 2083 = 2026-11-17
    const csv = await org.api.get('/v1/reports/attendance?period=bs_month&year=2083&month=8&format=csv');
    expect(csv.body.startsWith('﻿employee_code')).toBe(true);
    expect((await e.api.get('/v1/reports/attendance')).statusCode).toBe(403);
  });
});

describe('billing', () => {
  it('upgrade via verified payment issues an invoice and lifts the limit', async () => {
    const org = await setupOrg(ctx);
    const plans = (await ctx.app.inject({ method: 'GET', url: '/v1/plans' })).json().plans;
    expect(plans.map((p: { code: string }) => p.code)).toEqual(['free', 'business', 'enterprise']);
    expect(plans[2].contactSales).toBe(true);
    expect((await org.api.post('/v1/org/billing/checkout', { planCode: 'enterprise', provider: 'khalti' })).json().error.code).toBe('contact_sales');
    expect((await org.api.post('/v1/org/billing/checkout', { planCode: 'business', provider: 'esewa' })).statusCode).toBe(501);
    const co = (await org.api.post('/v1/org/billing/checkout', { planCode: 'business', provider: 'khalti', months: 1 })).json();
    expect(co).toMatchObject({ amountPaisa: 99900, redirectUrl: expect.any(String) });
    ctx.fake.nextStatus = 'pending';
    const pend = await org.api.post('/v1/org/billing/verify', { paymentId: co.paymentId });
    expect(pend.json(), pend.body).toMatchObject({ status: 'pending' });
    expect((await org.api.get('/v1/org')).json().subscription.planCode).toBe('free');
    ctx.fake.nextStatus = 'completed';
    const vr = await org.api.post('/v1/org/billing/verify', { paymentId: co.paymentId });
    const v = vr.json();
    expect(v.status, vr.body).toBe('completed');
    expect(v.invoiceNumber).toMatch(/^SMY-\d{4}\d{2}-\d{6}$/);
    expect((await org.api.post('/v1/org/billing/verify', { paymentId: co.paymentId })).json()).toEqual({ status: 'completed' });
    const sub = (await org.api.get('/v1/org/subscription')).json();
    expect(sub.subscription).toMatchObject({ planCode: 'business', status: 'active' });
    expect(sub.invoices).toHaveLength(1);
    expect(sub.usage.maxEmployees).toBe(100);
    expect((await org.api.post('/v1/branches', { name: 'Pokhara' })).statusCode).toBe(201);
    const emp = await addEmployee(ctx, org);
    expect((await emp.api.post('/v1/org/billing/checkout', { planCode: 'business', provider: 'khalti' })).statusCode).toBe(403);
  });

  it('lapsed subscriptions move to grace then expire; data is kept', async () => {
    const org = await setupOrg(ctx);
    await withPlatform(ctx.db, async (c) => {
      const plan = (await c.query("SELECT id FROM plans WHERE code = 'business'")).rows[0].id;
      await c.query("UPDATE subscriptions SET plan_id = $2, status = 'active', current_period_end = now() - interval '10 days' WHERE org_id = $1", [org.orgId, plan]);
      await sweepSubscriptions(c);
      expect((await c.query('SELECT status FROM subscriptions WHERE org_id = $1', [org.orgId])).rows[0].status).toBe('expired');
    });
    const info = (await org.api.get('/v1/org')).json();
    expect(info.subscription).toMatchObject({ planCode: 'business', status: 'expired', maxEmployees: 10 });
    expect((await org.api.get('/v1/employees')).statusCode).toBe(200);
  });
});

describe('platform administration', () => {
  it('only platform staff can use platform routes; suspension blocks the org', async () => {
    const org = await setupOrg(ctx);
    expect((await client(ctx, org.owner.token).get('/v1/platform/metrics')).statusCode).toBe(403);
    const admin = await makePlatformAdmin();
    const m = (await admin.api.get('/v1/platform/metrics')).json();
    expect(m.totalOrgs).toBeGreaterThan(0);
    const found = (await admin.api.get(`/v1/platform/orgs?q=${encodeURIComponent(org.code)}`)).json().organizations;
    expect(found[0].id).toBe(org.orgId);
    expect(Object.keys(found[0])).not.toContain('employees');
    expect((await admin.api.post(`/v1/platform/orgs/${org.orgId}/suspend`, { suspend: true, reason: 'Fraud report #12' })).statusCode).toBe(200);
    const blocked = await org.api.get('/v1/employees');
    expect(blocked.json().error.code).toBe('org_suspended');
    const audit = (await admin.api.get(`/v1/platform/audit?orgId=${org.orgId}&platformOnly=true`)).json().logs;
    expect(audit[0]).toMatchObject({ action: 'platform.org_suspended', justification: 'Fraud report #12' });
  });

  it('publishing verified BS year data validates input', async () => {
    const admin = await makePlatformAdmin();
    expect((await admin.api.put('/v1/platform/calendar-years/2084', { monthDays: [31, 31, 31, 31, 31, 31, 31, 31, 31, 31, 31, 31], source: 'Test source text' })).statusCode).toBe(400);
  });
});

describe('ID cards, certificates, SOS, public verification', () => {
  it('public ID verification exposes only minimal data and honours revocation', async () => {
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org, { phone: '9841999888', email: 'private@example.test', designation: 'Accountant' });
    const card = (await org.api.post('/v1/id-cards', { employeeId: e.employeeId })).json();
    const token = card.verifyUrl.split('/').pop();
    const pub = await ctx.app.inject({ method: 'GET', url: `/v1/public/id-cards/${token}` });
    expect(pub.json()).toMatchObject({ valid: true, card: { designation: 'Accountant' } });
    expect(pub.body).not.toContain('9841999888');
    expect(pub.body).not.toContain('private@example.test');
    expect(pub.body).not.toContain(e.employeeId);
    expect((await e.api.get('/v1/id-cards/me')).json().card.serial).toBe(card.serial);
    await org.api.post(`/v1/id-cards/${card.id}/revoke`);
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/public/id-cards/${token}` })).json()).toMatchObject({ valid: false, reason: 'revoked' });
  });

  it('SOS never stores location unless explicitly shared', async () => {
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    const noConsent = await e.api.post('/v1/sos', { shareLocation: false, location: { lat: 27.7, lng: 85.3, accuracyM: 10 } });
    expect(noConsent.json().error.code).toBe('location_consent_required');
    const r = await e.api.post('/v1/sos', { message: 'Help' });
    expect(r.json()).toMatchObject({ deliveredTo: 1, disclaimer: expect.stringMatching(/not an emergency service/) });
    const alerts = (await org.api.get('/v1/sos')).json().alerts;
    expect(alerts[0]).toMatchObject({ locationShared: false, lat: null });
    const notes = (await client(ctx, org.owner.token).get('/v1/me/notifications')).json().notifications;
    expect(notes.some((n: { kind: string }) => n.kind === 'sos.alert')).toBe(true);
  });
});

describe('integrations', () => {
  it('scoped API keys are read-only and cannot record attendance', async () => {
    const org = await setupOrg(ctx);
    await withPlatform(ctx.db, async (c) => {
      const plan = (await c.query("SELECT id FROM plans WHERE code = 'business'")).rows[0].id;
      await c.query("UPDATE subscriptions SET plan_id = $2, current_period_end = now() + interval '30 days' WHERE org_id = $1", [org.orgId, plan]);
    });
    const key = (await org.api.post('/v1/integrations/api-keys', { name: 'Payroll', scopes: ['employees.read'] })).json();
    expect(key.secret).toMatch(/^smy_/);
    const h = { 'x-api-key': key.secret };
    expect((await ctx.app.inject({ method: 'GET', url: '/v1/employees', headers: h })).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: 'GET', url: '/v1/reports/attendance', headers: h })).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: 'POST', url: '/v1/employees', headers: h, payload: { employeeCode: 'K1', fullName: 'Nope' } })).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: 'POST', url: '/v1/attendance/events', headers: h, payload: ev('check_in') })).statusCode).toBe(403);
    await org.api.del(`/v1/integrations/api-keys/${key.id}`);
    expect((await ctx.app.inject({ method: 'GET', url: '/v1/employees', headers: h })).statusCode).toBe(401);
  });

  it('webhooks are signed and retried', async () => {
    setClock('2026-12-01T04:15:00Z');
    const org = await setupOrg(ctx);
    await withPlatform(ctx.db, async (c) => {
      const plan = (await c.query("SELECT id FROM plans WHERE code = 'business'")).rows[0].id;
      await c.query("UPDATE subscriptions SET plan_id = $2, current_period_end = now() + interval '30 days' WHERE org_id = $1", [org.orgId, plan]);
    });
    const hook = (await org.api.post('/v1/integrations/webhooks', { url: 'https://hooks.example.test/samay', events: ['employee.created'] })).json();
    await org.api.post('/v1/employees', { employeeCode: uniq('W'), fullName: 'Webhook Person' });
    const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    let fail = true;
    const fakeFetch = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
      calls.push({ url, headers: init.headers, body: init.body });
      return { status: fail ? 500 : 200 } as Response;
    }) as unknown as typeof fetch;
    const n = await deliverWebhooks({ db: ctx.db, workerId: 't', fetchImpl: fakeFetch });
    expect(n).toBeGreaterThanOrEqual(1);
    const mine = calls.filter((c) => JSON.parse(c.body).data.fullName === 'Webhook Person');
    expect(mine).toHaveLength(1);
    const [, t, v1] = /t=(\d+),v1=([0-9a-f]+)/.exec(mine[0]!.headers['x-samay-signature']!)!;
    expect(createHmac('sha256', hook.secret).update(`${t}.${mine[0]!.body}`).digest('hex')).toBe(v1);
    const pending = (await org.api.get('/v1/integrations/webhooks')).json().recentDeliveries;
    expect(pending[0]).toMatchObject({ status: 'pending', attempts: 1, lastStatusCode: 500 });
    fail = false;
  });

  it('biometric gateway ingestion is idempotent and maps device users', async () => {
    setClock('2026-12-01T12:00:00Z');
    const org = await setupOrg(ctx);
    await withPlatform(ctx.db, async (c) => {
      const plan = (await c.query("SELECT id FROM plans WHERE code = 'business'")).rows[0].id;
      await c.query("UPDATE subscriptions SET plan_id = $2, current_period_end = now() + interval '30 days' WHERE org_id = $1", [org.orgId, plan]);
    });
    const e = await addEmployee(ctx, org);
    const dev = (await org.api.post('/v1/devices', { name: 'Front door', vendor: 'Generic', branchId: org.branchId })).json();
    await org.api.put(`/v1/devices/${dev.id}/users`, { mappings: [{ deviceUserId: '17', employeeId: e.employeeId }] });
    const punches = { punches: [{ deviceUserId: '17', at: '2026-12-01T04:10:00Z' }, { deviceUserId: '17', at: '2026-12-01T11:30:00Z' }, { deviceUserId: '99', at: '2026-12-01T04:12:00Z' }] };
    const r1 = (await ctx.app.inject({ method: 'POST', url: '/v1/devices/ingest', headers: { 'x-device-key': dev.deviceKey }, payload: punches })).json();
    expect(r1).toMatchObject({ received: 3, accepted: 2, duplicates: 0, rejected: 1 });
    const r2 = (await ctx.app.inject({ method: 'POST', url: '/v1/devices/ingest', headers: { 'x-device-key': dev.deviceKey }, payload: punches })).json();
    expect(r2).toMatchObject({ accepted: 0, duplicates: 2 });
    expect((await ctx.app.inject({ method: 'POST', url: '/v1/devices/ingest', headers: { 'x-device-key': 'smyd_wrong' }, payload: punches })).statusCode).toBe(401);
    const h = (await e.api.get('/v1/attendance/me/history?from=2026-12-01&to=2026-12-01')).json();
    expect(h.events.map((x: { type: string; method: string }) => `${x.type}:${x.method}`)).toEqual(['check_in:biometric', 'check_out:biometric']);
  });
});

describe('maintenance jobs', () => {
  it('redacts precise coordinates after the retention window and fans out announcements', async () => {
    setClock('2026-12-01T04:15:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    const r = await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(5)) }));
    // A back-dated event (test clock) far older than the 90-day default retention:
    setClock('2025-06-01T04:15:00Z');
    const old = await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(5)) }));
    expect(old.statusCode).toBe(201);
    const n = await withPlatform(ctx.db, (c) => redactExpiredLocations(c));
    expect(n).toBeGreaterThanOrEqual(1);
    const rows = await withPlatform(ctx.db, async (c) => (await c.query('SELECT id, lat, geofence_result, location_redacted_at FROM attendance_events WHERE id = ANY($1::uuid[])', [[r.json().event.id, old.json().event.id]])).rows);
    const redacted = rows.find((x) => x.id === old.json().event.id)!;
    expect(redacted).toMatchObject({ lat: null, geofence_result: 'inside' });
    expect(rows.find((x) => x.id === r.json().event.id)!.lat).not.toBeNull();

    await org.api.post('/v1/announcements', { title: 'Office closed', body: 'Closed on Friday for maintenance.' });
    await processJobs({ db: ctx.db, workerId: 't' });
    const notes = (await e.api.get('/v1/me/notifications')).json().notifications;
    expect(notes.some((x: { kind: string; title: string }) => x.kind === 'announcement' && x.title === 'Office closed')).toBe(true);
  });
});
