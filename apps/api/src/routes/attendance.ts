import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ATTENDANCE_METHODS, allowedActions, currentState, localDateKey, addDaysToKey } from '@samay/core';
import { camel, withOrg } from '../db/pool';
import { orgTx, selfTx, pageParams, withStatus } from '../lib/tx';
import { can, employeeInScope, employeeScope, orgContext } from '../lib/context';
import { audit, notify } from '../lib/audit';
import { AppError, badRequest, forbidden, notFound } from '../lib/errors';
import { loadPolicy, loadShift, recordAttendance, rowToEngine, type RecordInput } from '../services/attendance';
import { computeDays } from '../services/days';

const eventType = z.enum(['check_in', 'check_out', 'break_start', 'break_end', 'field_check_in', 'field_check_out', 'remote_check_in', 'remote_check_out']);
const locationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(100_000),
  capturedAt: z.coerce.date(),
  isMocked: z.boolean().optional(),
});
const eventBody = z.object({
  clientEventId: z.string().uuid(),
  type: eventType,
  method: z.enum(ATTENDANCE_METHODS),
  location: locationSchema.optional(),
  qrToken: z.string().max(200).optional(),
  note: z.string().max(500).optional(),
  visitReference: z.string().max(120).optional(),
  deviceId: z.string().max(100).optional(),
  appVersion: z.string().max(30).optional(),
});
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const LOCATION_COLS = ['lat', 'lng', 'accuracy_m', 'location_captured_at', 'distance_m'];

export const attendanceRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;

  const publicEvent = (r: Record<string, any>, withLocation: boolean) => {
    const out: Record<string, unknown> = { ...r };
    for (const k of ['ip', 'user_agent', 'auth_session_id', 'qr_nonce']) delete out[k];
    if (!withLocation) for (const k of LOCATION_COLS) delete out[k];
    return camel(out);
  };

  // ---------------------------------------------------------------- employee self-service
  app.get('/attendance/me/today', { schema: { tags: ['attendance'] } }, async (req) =>
    selfTx(app, req, async (c, ctx) => {
      const now = app.deps.now();
      const tz = ctx.org.timezone;
      const today = localDateKey(now, tz);
      const emp = (
        await c.query(
          `SELECT e.id, e.full_name, e.employee_code, e.designation, e.photo_url, e.branch_id, e.shift_id, e.working_mode, e.attendance_policy_id, e.status, b.name AS branch_name
             FROM employees e LEFT JOIN branches b ON b.id = e.branch_id WHERE e.org_id = $1 AND e.id = $2`,
          [ctx.orgId, ctx.employeeId],
        )
      ).rows[0];
      if (!emp) throw notFound('Employee');
      const { rows: events } = await c.query(
        `SELECT * FROM attendance_events WHERE org_id = $1 AND employee_id = $2 AND (work_date >= $3::date OR occurred_at >= now() - interval '2 days') ORDER BY occurred_at`,
        [ctx.orgId, ctx.employeeId, addDaysToKey(today, -1)],
      );
      const engineEvents = events.map(rowToEngine);
      const state = currentState(engineEvents);
      const openFrom = state === 'off' ? -1 : events.map((e) => e.type).lastIndexOf('check_in');
      const policy = await loadPolicy(c, ctx.orgId, emp.attendance_policy_id);
      const shift = await loadShift(c, ctx.orgId, emp, today);
      const fences = emp.branch_id
        ? (await c.query('SELECT id, name, lat, lng, radius_m FROM branch_locations WHERE org_id = $1 AND branch_id = $2', [ctx.orgId, emp.branch_id])).rows
        : [];
      const [day] = (await computeDays(c, { orgId: ctx.orgId, tz, weeklyOff: ctx.org.weeklyOff, employeeIds: [emp.id], start: today, end: today, now }))[0]?.days ?? [];
      const holiday = (await c.query("SELECT name, name_ne FROM holidays WHERE org_id = $1 AND date = $2 AND status = 'published' AND NOT is_working_day AND (branch_id IS NULL OR branch_id = $3) LIMIT 1", [ctx.orgId, today, emp.branch_id])).rows[0];
      const v = policy.config.verification;
      return {
        serverTime: now.toISOString(),
        timezone: tz,
        today,
        employee: { id: emp.id, fullName: emp.full_name, employeeCode: emp.employee_code, designation: emp.designation, photoUrl: emp.photo_url, branchId: emp.branch_id, branchName: emp.branch_name, workingMode: emp.working_mode, status: emp.status },
        state,
        allowedActions: allowedActions(state),
        shift,
        holiday: holiday ? { name: holiday.name, nameNe: holiday.name_ne } : null,
        day: day ?? null,
        // Today's events plus, while a session is open, that session from its check-in (night shifts cross midnight).
        // Earlier, already-closed sessions are not "today".
        events: events.filter((e, i) => e.work_date >= today || (openFrom >= 0 && i >= openFrom)).map((e) => publicEvent(e, true)),
        geofences: fences.map((f) => ({ id: f.id, name: f.name, lat: f.lat, lng: f.lng, radiusM: f.radius_m })),
        verification: {
          allowedMethods: v.allowedMethods,
          requireGeofence: v.requireGeofence,
          requireQr: v.requireQr,
          requireSelfie: v.requireSelfie,
          maxAccuracyM: v.maxAccuracyM,
          maxLocationAgeS: v.maxLocationAgeS,
          webAttendance: v.webAttendance,
          webRequireLocation: v.webRequireLocation,
          remoteRequireLocation: v.remoteRequireLocation,
          fieldRequireNote: v.fieldRequireNote,
          offlineAllowed: v.offlineAllowed,
          offlineMaxAgeHours: v.offlineMaxAgeHours,
        },
      };
    }),
  );

  app.post('/attendance/events', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, schema: { tags: ['attendance'], body: eventBody } }, async (req, reply) => {
    const ctx = await orgContext(req, db);
    if (!ctx.employeeId) throw forbidden('You do not have an employee profile in this organization');
    if (ctx.viaApiKey) throw forbidden('API keys cannot record attendance');
    const devTime = req.headers['x-device-time'];
    const deviceTime = typeof devTime === 'string' && !Number.isNaN(Date.parse(devTime)) ? new Date(devTime) : undefined;
    const res = await withOrg(db, { orgId: ctx.orgId, userId: ctx.userId }, (c) =>
      recordAttendance(
        c,
        { orgId: ctx.orgId, userId: ctx.userId, employeeId: ctx.employeeId!, tz: ctx.org.timezone, now: app.deps.now(), sessionId: req.auth?.kind === 'user' ? req.auth.sessionId : undefined, ip: req.ip, userAgent: req.headers['user-agent'] },
        { ...(req.body as RecordInput), deviceTime },
      ),
    );
    return withStatus(reply, res.duplicate ? 200 : 201, { duplicate: res.duplicate, state: res.state, allowedActions: allowedActions(res.state), event: publicEvent(res.event, true) });
  });

  /**
   * Offline sync. Each event is processed in its own transaction, in device-recorded order, and is idempotent
   * by clientEventId — retrying a whole batch is always safe. Results are returned per event.
   */
  app.post('/attendance/sync', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    schema: {
      tags: ['attendance'],
      body: z.object({ deviceSentAt: z.coerce.date(), events: z.array(eventBody.extend({ deviceRecordedAt: z.coerce.date() })).min(1).max(100) }),
    },
  }, async (req) => {
    const ctx = await orgContext(req, db);
    if (!ctx.employeeId) throw forbidden('You do not have an employee profile in this organization');
    const sorted = [...req.body.events].sort((a, b) => a.deviceRecordedAt.getTime() - b.deviceRecordedAt.getTime());
    const results: Array<Record<string, unknown>> = [];
    for (const ev of sorted) {
      try {
        const res = await withOrg(db, { orgId: ctx.orgId, userId: ctx.userId }, (c) =>
          recordAttendance(
            c,
            { orgId: ctx.orgId, userId: ctx.userId, employeeId: ctx.employeeId!, tz: ctx.org.timezone, now: app.deps.now(), sessionId: req.auth?.kind === 'user' ? req.auth.sessionId : undefined, ip: req.ip, userAgent: req.headers['user-agent'] },
            { ...(ev as RecordInput), offline: { deviceRecordedAt: ev.deviceRecordedAt, deviceSentAt: req.body.deviceSentAt } },
          ),
        );
        results.push({ clientEventId: ev.clientEventId, status: res.duplicate ? 'duplicate' : 'accepted', verificationStatus: res.event.verification_status, occurredAt: res.event.occurred_at, eventId: res.event.id });
      } catch (e) {
        if (e instanceof AppError && e.statusCode < 500) {
          results.push({ clientEventId: ev.clientEventId, status: 'rejected', code: e.code, message: e.message });
        } else throw e;
      }
    }
    return { results };
  });

  app.get('/attendance/me/history', { schema: { tags: ['attendance'], querystring: z.object({ from: dateKey, to: dateKey }) } }, async (req) =>
    selfTx(app, req, async (c, ctx) => {
      const { from, to } = req.query;
      if (to < from) throw badRequest('invalid_range', 'End date is before start date');
      if (new Date(to).getTime() - new Date(from).getTime() > 92 * 86_400_000) throw badRequest('range_too_long', 'Choose a range of up to 3 months');
      const [res] = await computeDays(c, { orgId: ctx.orgId, tz: ctx.org.timezone, weeklyOff: ctx.org.weeklyOff, employeeIds: [ctx.employeeId], start: from, end: to, now: app.deps.now() });
      const { rows } = await c.query('SELECT * FROM attendance_events WHERE org_id = $1 AND employee_id = $2 AND work_date BETWEEN $3 AND $4 ORDER BY occurred_at', [ctx.orgId, ctx.employeeId, from, to]);
      return { days: res?.days ?? [], events: rows.map((r) => publicEvent(r, true)) };
    }),
  );

  // ---------------------------------------------------------------- managers / HR
  app.get('/attendance/events', {
    schema: {
      tags: ['attendance'],
      querystring: z.object({
        employeeId: z.string().uuid().optional(),
        branchId: z.string().uuid().optional(),
        from: dateKey,
        to: dateKey,
        status: z.enum(['verified', 'pending_sync', 'pending_review', 'rejected', 'corrected']).optional(),
        flagged: z.coerce.boolean().optional(),
        page: z.coerce.number().int().min(1).optional(),
        pageSize: z.coerce.number().int().min(1).max(200).optional(),
      }),
    },
  }, async (req) =>
    orgTx(app, req, 'attendance.read', async (c, ctx) => {
      const q = req.query;
      const params: unknown[] = [ctx.orgId, q.from, q.to];
      const where = ['a.org_id = $1', 'a.work_date BETWEEN $2 AND $3', employeeScope(ctx, 'e', params)];
      if (q.employeeId) where.push(`a.employee_id = $${params.push(q.employeeId)}`);
      if (q.branchId) where.push(`a.branch_id = $${params.push(q.branchId)}`);
      if (q.status) where.push(`a.verification_status = $${params.push(q.status)}`);
      if (q.flagged) where.push('cardinality(a.risk_flags) > 0');
      const pg = pageParams(q);
      const { rows } = await c.query(
        `SELECT a.*, e.full_name, e.employee_code FROM attendance_events a JOIN employees e ON e.id = a.employee_id
          WHERE ${where.join(' AND ')} ORDER BY a.occurred_at DESC LIMIT ${pg.limit} OFFSET ${pg.offset}`,
        params,
      );
      const withLoc = can(ctx, 'attendance.location.read');
      return { events: rows.map((r) => publicEvent(r, withLoc)), page: pg.page, pageSize: pg.pageSize };
    }),
  );

  app.get('/attendance/review-queue', { schema: { tags: ['attendance'] } }, async (req) =>
    orgTx(app, req, 'attendance.review', async (c, ctx) => {
      const params: unknown[] = [ctx.orgId];
      const { rows } = await c.query(
        `SELECT a.*, e.full_name, e.employee_code, b.name AS branch_name FROM attendance_events a JOIN employees e ON e.id = a.employee_id LEFT JOIN branches b ON b.id = a.branch_id
          WHERE a.org_id = $1 AND a.verification_status = 'pending_review' AND ${employeeScope(ctx, 'e', params)} ORDER BY a.occurred_at LIMIT 200`,
        params,
      );
      const withLoc = can(ctx, 'attendance.location.read');
      return { events: rows.map((r) => publicEvent(r, withLoc)) };
    }),
  );

  app.post('/attendance/events/:id/review', { schema: { tags: ['attendance'], params: z.object({ id: z.string().uuid() }), body: z.object({ decision: z.enum(['approve', 'reject']), note: z.string().max(500).optional() }) } }, async (req) =>
    orgTx(app, req, 'attendance.review', async (c, ctx) => {
      const ev = (await c.query('SELECT a.*, e.branch_id AS emp_branch, e.team_id, e.user_id FROM attendance_events a JOIN employees e ON e.id = a.employee_id WHERE a.org_id = $1 AND a.id = $2 FOR UPDATE OF a', [ctx.orgId, req.params.id])).rows[0];
      if (!ev || !employeeInScope(ctx, { id: ev.employee_id, branch_id: ev.emp_branch, team_id: ev.team_id })) throw notFound('Attendance event');
      if (ev.employee_id === ctx.employeeId) throw forbidden('You cannot review your own attendance');
      if (ev.verification_status !== 'pending_review') throw badRequest('not_pending', 'This record is not awaiting review');
      if (req.body.decision === 'reject' && !req.body.note) throw badRequest('note_required', 'Give a reason when rejecting');
      const status = req.body.decision === 'approve' ? 'verified' : 'rejected';
      await c.query('UPDATE attendance_events SET verification_status = $3, reviewed_by = $4, reviewed_at = now(), review_note = $5 WHERE org_id = $1 AND id = $2', [ctx.orgId, ev.id, status, ctx.userId, req.body.note ?? null]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: `attendance.${req.body.decision}d`, targetType: 'attendance_event', targetId: ev.id, meta: { note: req.body.note } });
      if (ev.user_id) {
        await notify(c, { orgId: ctx.orgId, userId: ev.user_id, kind: 'attendance.reviewed', title: status === 'verified' ? 'Attendance approved' : 'Attendance rejected', body: req.body.note ?? '', data: { eventId: ev.id }, dedupeKey: `reviewed:${ev.id}` });
      }
      return { id: ev.id, verificationStatus: status };
    }),
  );

  /** Authorized manual attendance (e.g. device failure). Recorded with method=manual and the recorder's id; fully audited. */
  app.post('/attendance/manual', {
    schema: { tags: ['attendance'], body: z.object({ employeeId: z.string().uuid(), clientEventId: z.string().uuid(), type: eventType, note: z.string().min(3).max(500) }) },
  }, async (req, reply) =>
    orgTx(app, req, 'attendance.manual', async (c, ctx) => {
      const emp = (await c.query('SELECT id, branch_id, team_id FROM employees WHERE org_id = $1 AND id = $2', [ctx.orgId, req.body.employeeId])).rows[0];
      if (!emp || !employeeInScope(ctx, emp)) throw notFound('Employee');
      if (emp.id === ctx.employeeId) throw forbidden('You cannot record manual attendance for yourself');
      const res = await recordAttendance(
        c,
        { orgId: ctx.orgId, userId: ctx.userId, employeeId: emp.id, tz: ctx.org.timezone, now: app.deps.now(), ip: req.ip, manualBy: ctx.userId },
        { clientEventId: req.body.clientEventId, type: req.body.type, method: 'manual', note: req.body.note },
      );
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'attendance.manual', targetType: 'employee', targetId: emp.id, meta: { type: req.body.type, note: req.body.note } });
      return withStatus(reply, res.duplicate ? 200 : 201, { event: publicEvent(res.event, false), state: res.state });
    }),
  );

  /** Today's board: answers who is present / absent / late / on leave / not checked out, and what needs approval. */
  app.get('/attendance/live', { schema: { tags: ['attendance'], querystring: z.object({ date: dateKey.optional(), branchId: z.string().uuid().optional() }) } }, async (req) =>
    orgTx(app, req, 'attendance.read', async (c, ctx) => {
      const now = app.deps.now();
      const date = req.query.date ?? localDateKey(now, ctx.org.timezone);
      const params: unknown[] = [ctx.orgId];
      const scope = employeeScope(ctx, 'e', params);
      const branchSql = req.query.branchId ? `AND e.branch_id = $${params.push(req.query.branchId)}` : '';
      const { rows: emps } = await c.query(
        `SELECT e.id, e.full_name, e.employee_code, e.designation, e.branch_id, b.name AS branch_name, e.department_id, e.working_mode, e.photo_url
           FROM employees e LEFT JOIN branches b ON b.id = e.branch_id WHERE e.org_id = $1 AND e.status = 'active' AND ${scope} ${branchSql} ORDER BY e.full_name`,
        params,
      );
      const days = await computeDays(c, { orgId: ctx.orgId, tz: ctx.org.timezone, weeklyOff: ctx.org.weeklyOff, employeeIds: emps.map((e) => e.id), start: date, end: date, now });
      const byId = new Map(days.map((d) => [d.employeeId, d.days[0]!]));
      const { rows: lastEv } = await c.query(
        `SELECT DISTINCT ON (employee_id) employee_id, type, occurred_at, verification_status FROM attendance_events
          WHERE org_id = $1 AND work_date = $2 AND employee_id = ANY($3::uuid[]) ORDER BY employee_id, occurred_at DESC`,
        [ctx.orgId, date, emps.map((e) => e.id)],
      );
      const last = new Map(lastEv.map((r) => [r.employee_id, r]));
      const rows = emps.map((e) => {
        const d = byId.get(e.id)!;
        const l = last.get(e.id);
        const checkedIn = !!d.firstIn;
        const notCheckedOut = checkedIn && l && !/check_out/.test(l.type);
        return {
          employeeId: e.id, fullName: e.full_name, employeeCode: e.employee_code, designation: e.designation, branchId: e.branch_id, branchName: e.branch_name,
          workingMode: e.working_mode, photoUrl: e.photo_url, status: d.status, firstIn: d.firstIn, lastOut: d.lastOut, workedMinutes: d.workedMinutes,
          lateMinutes: d.lateMinutes, notCheckedOut: !!notCheckedOut, lastEvent: l ? { type: l.type, at: l.occurred_at, verificationStatus: l.verification_status } : null, flags: d.flags,
        };
      });
      const count = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
      const pending = (
        await c.query(
          `SELECT (SELECT count(*)::int FROM attendance_events WHERE org_id = $1 AND verification_status = 'pending_review') AS reviews,
                  (SELECT count(*)::int FROM attendance_corrections WHERE org_id = $1 AND status = 'pending') AS corrections,
                  (SELECT count(*)::int FROM leave_requests WHERE org_id = $1 AND status = 'pending') AS leaves`,
          [ctx.orgId],
        )
      ).rows[0];
      const branches = new Map<string, { branchId: string | null; branchName: string | null; total: number; present: number; absent: number; late: number; onLeave: number }>();
      for (const r of rows) {
        const k = r.branchId ?? 'none';
        const b = branches.get(k) ?? { branchId: r.branchId, branchName: r.branchName, total: 0, present: 0, absent: 0, late: 0, onLeave: 0 };
        b.total++;
        if (r.status === 'present' || r.status === 'late' || r.status === 'half_day') b.present++;
        if (r.status === 'absent') b.absent++;
        if (r.status === 'late') b.late++;
        if (r.status === 'on_leave' || r.status === 'half_day_leave') b.onLeave++;
        branches.set(k, b);
      }
      return {
        date,
        serverTime: now.toISOString(),
        summary: {
          total: rows.length,
          present: count((r) => ['present', 'late', 'half_day'].includes(r.status)),
          absent: count((r) => r.status === 'absent'),
          late: count((r) => r.status === 'late' || r.lateMinutes > 0),
          onLeave: count((r) => r.status === 'on_leave' || r.status === 'half_day_leave'),
          notCheckedOut: count((r) => r.notCheckedOut),
          holiday: count((r) => r.status === 'holiday' || r.status === 'weekly_off'),
        },
        pendingApprovals: pending,
        branches: [...branches.values()],
        employees: rows,
      };
    }),
  );
};
