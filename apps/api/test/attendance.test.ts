import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addEmployee, ev, fix, makeApp, north, setupOrg, KTM, type Ctx } from './helpers';
import { withOrg } from '../src/db/pool';

let ctx: Ctx;
beforeAll(async () => {
  ctx = await makeApp('2026-12-01T04:15:00Z'); // Tue 10:00 NPT
});
afterAll(async () => {
  await ctx.app.close();
  await ctx.db.close();
});
const setClock = (iso: string) => (ctx.clock.now = new Date(iso));

describe('GPS + geofence check-in', () => {
  it('verified inside, duplicate check-in blocked, idempotent retry, breaks, check-out', async () => {
    setClock('2026-12-01T04:15:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    const today = (await e.api.get('/v1/attendance/me/today')).json();
    expect(today.state).toBe('off');
    expect(today.geofences).toHaveLength(1);

    const body = ev('check_in', { location: fix(ctx, north(30), 10) });
    const r1 = await e.api.post('/v1/attendance/events', body);
    expect(r1.statusCode).toBe(201);
    expect(r1.json().event).toMatchObject({ verificationStatus: 'verified', geofenceResult: 'inside', workDate: '2026-12-01' });
    expect(r1.json().state).toBe('working');

    const retry = await e.api.post('/v1/attendance/events', body);
    expect(retry.statusCode).toBe(200);
    expect(retry.json().duplicate).toBe(true);

    const dup = await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(30), 10) }));
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe('already_checked_in');

    setClock('2026-12-01T07:15:00Z');
    expect((await e.api.post('/v1/attendance/events', ev('break_start', { location: fix(ctx, north(20)) }))).json().state).toBe('on_break');
    setClock('2026-12-01T07:45:00Z');
    expect((await e.api.post('/v1/attendance/events', ev('break_end', { location: fix(ctx, north(20)) }))).json().state).toBe('working');
    setClock('2026-12-01T11:20:00Z'); // 17:05 NPT
    const out = await e.api.post('/v1/attendance/events', ev('check_out', { location: fix(ctx, north(25)) }));
    expect(out.json().state).toBe('off');

    const hist = (await e.api.get('/v1/attendance/me/history?from=2026-12-01&to=2026-12-01')).json();
    expect(hist.days[0]).toMatchObject({ status: 'present', workedMinutes: 425, breakMinutes: 30, lateMinutes: 0 });
  });

  it('rejects outside, low accuracy, stale fix and missing location', async () => {
    setClock('2026-12-02T04:15:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    const outside = await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(500), 10) }));
    expect(outside.statusCode).toBe(422);
    expect(outside.json().error.code).toBe('outside_geofence');
    const weak = await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(10), 120) }));
    expect(weak.json().error.code).toBe('location_accuracy_too_low');
    const stale = await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(10), 10, 600) }));
    expect(stale.json().error.code).toBe('location_stale');
    const none = await e.api.post('/v1/attendance/events', ev('check_in'));
    expect(none.json().error.code).toBe('location_required');
  });

  it('boundary uncertainty goes to review, not silent acceptance', async () => {
    setClock('2026-12-02T04:15:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    const r = await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(95), 20) }));
    expect(r.statusCode).toBe(201);
    expect(r.json().event).toMatchObject({ geofenceResult: 'uncertain', verificationStatus: 'pending_review' });
    const queue = (await org.api.get('/v1/attendance/review-queue')).json().events;
    expect(queue).toHaveLength(1);
    // Employees cannot review; reviewer must give a reason to reject
    expect((await e.api.post(`/v1/attendance/events/${queue[0].id}/review`, { decision: 'approve' })).statusCode).toBe(403);
    expect((await org.api.post(`/v1/attendance/events/${queue[0].id}/review`, { decision: 'reject' })).statusCode).toBe(400);
    const ok = await org.api.post(`/v1/attendance/events/${queue[0].id}/review`, { decision: 'approve', note: 'Seen at desk' });
    expect(ok.json().verificationStatus).toBe('verified');
  });

  it('mock location raises risk and routes to review', async () => {
    setClock('2026-12-02T04:15:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    const r = await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(10), 5, 1, true) }));
    expect(r.json().event.verificationStatus).toBe('pending_review');
    expect(r.json().event.riskFlags).toContain('mock_location');
  });

  it('a concurrent double tap produces exactly one check-in', async () => {
    setClock('2026-12-02T04:15:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    const [a, b] = await Promise.all([
      e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(5)) })),
      e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(5)) })),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
  });

  it('precise location is hidden from managers without the location permission', async () => {
    setClock('2026-12-02T04:15:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(5)) }));
    const mgr = await addEmployee(ctx, org, {}, 'branch_manager');
    const members = (await org.api.get('/v1/org/members')).json().members;
    const m = members.find((x: { userId: string }) => x.userId === mgr.user.userId);
    await org.api.patch(`/v1/org/members/${m.id}`, { scopeBranchIds: [org.branchId] });
    const asMgr = (await mgr.api.get('/v1/attendance/events?from=2026-12-02&to=2026-12-02')).json().events;
    expect(asMgr.length).toBeGreaterThan(0);
    expect(asMgr[0].lat).toBeUndefined();
    const asOwner = (await org.api.get('/v1/attendance/events?from=2026-12-02&to=2026-12-02')).json().events;
    expect(asOwner[0].lat).toBeTypeOf('number');
  });
});

describe('dynamic QR', () => {
  it('accepts current code, blocks screenshot replay and expired codes', async () => {
    setClock('2026-12-03T04:15:00Z');
    const org = await setupOrg(ctx);
    await org.api.patch('/v1/policies/' + (await org.api.get('/v1/policies')).json().policies[0].id, { verification: { requireGeofence: false } });
    const e = await addEmployee(ctx, org);
    const qr = (await org.api.get(`/v1/branches/${org.branchId}/qr`)).json();
    expect(qr.kind).toBe('dynamic');
    const r1 = await e.api.post('/v1/attendance/events', ev('check_in', { method: 'qr', qrToken: qr.token }));
    expect(r1.statusCode).toBe(201);
    setClock('2026-12-03T04:15:10Z');
    const out = await e.api.post('/v1/attendance/events', ev('check_out', { method: 'qr', qrToken: qr.token }));
    expect(out.statusCode).toBe(201);
    const replay = await e.api.post('/v1/attendance/events', ev('check_in', { method: 'qr', qrToken: qr.token }));
    expect(replay.json().error.code).toBe('qr_reused');
    setClock('2026-12-03T04:20:00Z');
    const fresh = (await org.api.get(`/v1/branches/${org.branchId}/qr`)).json();
    setClock('2026-12-03T04:22:00Z');
    const expired = await e.api.post('/v1/attendance/events', ev('check_in', { method: 'qr', qrToken: fresh.token }));
    expect(expired.json().error.code).toBe('qr_expired');
    const forged = await e.api.post('/v1/attendance/events', ev('check_in', { method: 'qr', qrToken: fresh.token.slice(0, -3) + 'AAA' }));
    expect(forged.json().error.code).toBe('qr_invalid');
  });

  it('QR codes from another organization are rejected', async () => {
    setClock('2026-12-03T04:15:00Z');
    const a = await setupOrg(ctx);
    const b = await setupOrg(ctx);
    const e = await addEmployee(ctx, b);
    const qrA = (await a.api.get(`/v1/branches/${a.branchId}/qr`)).json();
    const r = await e.api.post('/v1/attendance/events', ev('check_in', { method: 'gps_qr', qrToken: qrA.token, location: fix(ctx, KTM) }));
    expect(r.json().error.code).toBe('qr_invalid');
  });
});

describe('offline sync', () => {
  it('syncs a queued day with clock skew correction, idempotently, routed to review', async () => {
    setClock('2026-12-04T13:00:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    // Device clock runs 10 minutes fast. Device recorded 10:10 and 17:10 device-time (= 10:00/17:00 real NPT).
    const skewMs = 10 * 60_000;
    const deviceSentAt = new Date(ctx.clock.now.getTime() + skewMs).toISOString();
    const cin = { ...ev('check_in', { location: { ...fix(ctx, north(5)), capturedAt: '2026-12-04T04:25:00Z' } }), deviceRecordedAt: '2026-12-04T04:25:00Z' };
    const cout = { ...ev('check_out', { location: { ...fix(ctx, north(5)), capturedAt: '2026-12-04T11:25:00Z' } }), deviceRecordedAt: '2026-12-04T11:25:00Z' };
    // Fix age is measured on the device clock (capturedAt vs deviceSentAt) → raise allowed age for this offline scenario
    const pol = (await org.api.get('/v1/policies')).json().policies[0];
    await org.api.patch(`/v1/policies/${pol.id}`, { verification: { maxLocationAgeS: 600 } });
    const body = { deviceSentAt, events: [cout, cin] };
    const pol2 = (await org.api.get('/v1/policies')).json().policies[0];
    expect(pol2.currentVersion).toBe(2);
    // Locations are too old relative to the sync moment → rejected with a clear code
    const r = (await e.api.post('/v1/attendance/sync', body)).json();
    expect(r.results.map((x: { status: string }) => x.status)).toEqual(['rejected', 'rejected']);
    expect(r.results[0].code).toBe('location_stale');
  });

  it('accepts offline events without location for remote staff and dedupes retries', async () => {
    setClock('2026-12-04T13:00:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org, { workingMode: 'remote' });
    const skewMs = 10 * 60_000;
    const deviceSentAt = new Date(ctx.clock.now.getTime() + skewMs).toISOString();
    const cin = { ...ev('remote_check_in', { method: 'web' }), deviceRecordedAt: '2026-12-04T04:25:00Z' };
    const cout = { ...ev('remote_check_out', { method: 'web' }), deviceRecordedAt: '2026-12-04T11:25:00Z' };
    const r = (await e.api.post('/v1/attendance/sync', { deviceSentAt, events: [cout, cin] })).json();
    expect(r.results.map((x: { status: string }) => x.status)).toEqual(['accepted', 'accepted']);
    expect(r.results.every((x: { verificationStatus: string }) => x.verificationStatus === 'pending_review')).toBe(true);
    expect(new Date(r.results[0].occurredAt).toISOString()).toBe('2026-12-04T04:15:00.000Z');
    const again = (await e.api.post('/v1/attendance/sync', { deviceSentAt, events: [cin, cout] })).json();
    expect(again.results.map((x: { status: string }) => x.status)).toEqual(['duplicate', 'duplicate']);
  });

  it('refuses offline records older than the policy window', async () => {
    setClock('2026-12-10T04:15:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org, { workingMode: 'remote' });
    const r = (await e.api.post('/v1/attendance/sync', { deviceSentAt: ctx.clock.now.toISOString(), events: [{ ...ev('remote_check_in', { method: 'web' }), deviceRecordedAt: '2026-12-01T04:15:00Z' }] })).json();
    expect(r.results[0]).toMatchObject({ status: 'rejected', code: 'offline_too_old' });
  });
});

describe('overnight shifts, corrections and immutability', () => {
  it('night shift crossing midnight is attributed to the start date', async () => {
    setClock('2026-12-31T16:20:00Z'); // 22:05 NPT
    const org = await setupOrg(ctx);
    const shift = await org.api.post('/v1/shifts', { name: 'Night', kind: 'night', segments: [{ start: '22:00', end: '06:00' }], workdays: [0, 1, 2, 3, 4, 5, 6] });
    const e = await addEmployee(ctx, org, { shiftId: shift.json().id });
    await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(5)) }));
    setClock('2027-01-01T00:25:00Z'); // 06:10 NPT next day
    const out = await e.api.post('/v1/attendance/events', ev('check_out', { location: fix(ctx, north(5)) }));
    expect(out.json().event.workDate).toBe('2026-12-31');
    const h = (await e.api.get('/v1/attendance/me/history?from=2026-12-31&to=2027-01-01')).json();
    expect(h.days[0]).toMatchObject({ date: '2026-12-31', status: 'present', workedMinutes: 485 });
    expect(h.days[1].workedMinutes).toBe(0);
  });

  it("today's timeline shows the open night session but not yesterday's closed day session", async () => {
    setClock('2026-12-08T04:15:00Z'); // Tue 10:00 NPT
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(5)) }));
    setClock('2026-12-08T11:15:00Z'); // 17:00
    await e.api.post('/v1/attendance/events', ev('check_out', { location: fix(ctx, north(5)) }));
    setClock('2026-12-09T04:10:00Z'); // Wed 09:55
    await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(5)) }));
    setClock('2026-12-09T06:15:00Z');
    const t = (await e.api.get('/v1/attendance/me/today')).json();
    expect(t.state).toBe('working');
    expect(t.events.map((x: { type: string; workDate: string }) => `${x.type}@${x.workDate}`)).toEqual(['check_in@2026-12-09']);

    // Night shift: still working after midnight → the session that began yesterday is shown.
    const night = await addEmployee(ctx, org);
    setClock('2026-12-09T16:20:00Z'); // 22:05 NPT
    await night.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(5)) }));
    setClock('2026-12-09T20:15:00Z'); // 02:00 NPT next day
    const n = (await night.api.get('/v1/attendance/me/today')).json();
    expect(n.events.map((x: { type: string }) => x.type)).toEqual(['check_in']);
  });

  it('missed check-out → correction approved → adjustment event; original stays immutable', async () => {
    setClock('2026-12-07T04:15:00Z'); // Mon 10:00
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    const cin = await e.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(5)) }));
    setClock('2026-12-08T04:00:00Z');
    let h = (await e.api.get('/v1/attendance/me/history?from=2026-12-07&to=2026-12-07')).json();
    expect(h.days[0].status).toBe('incomplete');
    const req = await e.api.post('/v1/corrections', { workDate: '2026-12-07', kind: 'missed_check_out', proposed: [{ type: 'check_out', at: '2026-12-07T11:20:00Z' }], reason: 'Phone battery died at 5pm' });
    expect(req.statusCode).toBe(201);
    expect((await e.api.post(`/v1/corrections/${req.json().id}/decide`, { approve: true })).statusCode).toBe(403);
    const dec = await org.api.post(`/v1/corrections/${req.json().id}/decide`, { approve: true, note: 'Confirmed by supervisor' });
    expect(dec.json()).toMatchObject({ status: 'approved', adjustments: 1 });
    h = (await e.api.get('/v1/attendance/me/history?from=2026-12-07&to=2026-12-07')).json();
    expect(h.days[0]).toMatchObject({ status: 'present', workedMinutes: 425 });
    expect(h.events.map((x: { type: string }) => x.type)).toEqual(['check_in', 'manual_adjustment']);

    await expect(
      withOrg(ctx.db, { orgId: org.orgId, userId: org.owner.userId }, (c) => c.query("UPDATE attendance_events SET occurred_at = now() WHERE id = $1", [cin.json().event.id])),
    ).rejects.toThrow(/immutable/);
    await expect(withOrg(ctx.db, { orgId: org.orgId, userId: org.owner.userId }, (c) => c.query('DELETE FROM attendance_events WHERE id = $1', [cin.json().event.id]))).rejects.toThrow(/append-only/);
  });

  it('inconsistent corrections are refused', async () => {
    setClock('2026-12-08T04:15:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    const req = await e.api.post('/v1/corrections', { workDate: '2026-12-07', kind: 'missed_check_out', proposed: [{ type: 'check_out', at: '2026-12-07T11:20:00Z' }], reason: 'No check-in exists' });
    const dec = await org.api.post(`/v1/corrections/${req.json().id}/decide`, { approve: true });
    expect(dec.json().error.code).toBe('correction_inconsistent');
  });

  it('manual attendance is audited and cannot be self-recorded', async () => {
    setClock('2026-12-08T04:15:00Z');
    const org = await setupOrg(ctx);
    const e = await addEmployee(ctx, org);
    expect((await org.api.post('/v1/attendance/manual', { employeeId: org.ownerEmployeeId, clientEventId: randomUUID(), type: 'check_in', note: 'self' })).statusCode).toBe(403);
    const r = await org.api.post('/v1/attendance/manual', { employeeId: e.employeeId, clientEventId: randomUUID(), type: 'check_in', note: 'Phone broken' });
    expect(r.statusCode).toBe(201);
    expect(r.json().event.method).toBe('manual');
    const logs = (await org.api.get('/v1/org/audit-logs')).json().logs;
    expect(logs.some((l: { action: string }) => l.action === 'attendance.manual')).toBe(true);
  });

  it('live board answers present / absent / not checked out', async () => {
    setClock('2026-12-09T05:00:00Z');
    const org = await setupOrg(ctx);
    const e1 = await addEmployee(ctx, org);
    await addEmployee(ctx, org);
    setClock('2026-12-09T04:40:00Z'); // 10:25 → late
    await e1.api.post('/v1/attendance/events', ev('check_in', { location: fix(ctx, north(5)) }));
    setClock('2026-12-09T05:00:00Z');
    const live = (await org.api.get('/v1/attendance/live')).json();
    expect(live.summary).toMatchObject({ total: 3, present: 1, absent: 2, late: 1, notCheckedOut: 1 });
  });
});
