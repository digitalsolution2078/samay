import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { adMonthRange, bsMonthRange, diffDateKeys, summarize, toCsv, type DateKey, localDateKey, dateKeyToBs, addDaysToKey } from '@samay/core';
import { orgTx } from '../lib/tx';
import { employeeScope } from '../lib/context';
import { audit } from '../lib/audit';
import { badRequest } from '../lib/errors';
import { computeDays } from '../services/days';

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const filters = z.object({
  period: z.enum(['bs_month', 'ad_month', 'range']).default('bs_month'),
  year: z.coerce.number().int().optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  from: dateKey.optional(),
  to: dateKey.optional(),
  employeeId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  teamId: z.string().uuid().optional(),
  workingMode: z.enum(['office', 'remote', 'field']).optional(),
  designation: z.string().max(100).optional(),
  shiftId: z.string().uuid().optional(),
  status: z.string().max(30).optional(),
  detail: z.coerce.boolean().optional(),
  format: z.enum(['json', 'csv']).default('json'),
  countPaidLeaveAsPresent: z.coerce.boolean().optional(),
});

export const reportRoutes: FastifyPluginAsyncZod = async (app) => {
  function resolveRange(q: z.infer<typeof filters>, today: DateKey): { start: DateKey; end: DateKey; label: string } {
    if (q.period === 'range') {
      if (!q.from || !q.to) throw badRequest('range_required', 'from and to are required');
      if (diffDateKeys(q.to, q.from) < 0) throw badRequest('invalid_range', 'End date is before start date');
      if (diffDateKeys(q.to, q.from) > 366) throw badRequest('range_too_long', 'Choose a range of up to one year');
      return { start: q.from, end: q.to, label: `${q.from} – ${q.to}` };
    }
    if (q.period === 'bs_month') {
      const bs = dateKeyToBs(today);
      const r = bsMonthRange(q.year ?? bs.year, q.month ?? bs.month);
      return { start: r.start, end: r.end, label: `BS ${q.year ?? bs.year}-${String(q.month ?? bs.month).padStart(2, '0')}` };
    }
    const r = adMonthRange(q.year ?? Number(today.slice(0, 4)), q.month ?? Number(today.slice(5, 7)));
    return { start: r.start, end: r.end, label: `${q.year ?? today.slice(0, 4)}-${String(q.month ?? today.slice(5, 7)).padStart(2, '0')}` };
  }

  app.get('/reports/attendance', { schema: { tags: ['reports'], querystring: filters } }, async (req, reply) =>
    orgTx(app, req, 'reports.read', async (c, ctx) => {
      const q = req.query;
      const now = app.deps.now();
      const range = resolveRange(q, localDateKey(now, ctx.org.timezone));
      const params: unknown[] = [ctx.orgId];
      const where = ['e.org_id = $1', employeeScope(ctx, 'e', params)];
      if (q.employeeId) where.push(`e.id = $${params.push(q.employeeId)}`);
      if (q.branchId) where.push(`e.branch_id = $${params.push(q.branchId)}`);
      if (q.departmentId) where.push(`e.department_id = $${params.push(q.departmentId)}`);
      if (q.teamId) where.push(`e.team_id = $${params.push(q.teamId)}`);
      if (q.workingMode) where.push(`e.working_mode = $${params.push(q.workingMode)}`);
      if (q.designation) where.push(`e.designation ILIKE $${params.push(`%${q.designation}%`)}`);
      if (q.shiftId) where.push(`e.shift_id = $${params.push(q.shiftId)}`);
      // Include employees active during any part of the period.
      where.push(`(e.status = 'active' OR e.deactivated_at >= $${params.push(range.start)}::date)`);
      const { rows: emps } = await c.query(
        `SELECT e.id, e.employee_code, e.full_name, e.designation, b.name AS branch, d.name AS department FROM employees e
           LEFT JOIN branches b ON b.id = e.branch_id LEFT JOIN departments d ON d.id = e.department_id
          WHERE ${where.join(' AND ')} ORDER BY e.full_name LIMIT 2000`,
        params,
      );
      const days = await computeDays(c, { orgId: ctx.orgId, tz: ctx.org.timezone, weeklyOff: ctx.org.weeklyOff, employeeIds: emps.map((e) => e.id), start: range.start, end: range.end, now });
      const paidLeave = q.countPaidLeaveAsPresent
        ? new Map<string, Set<string>>(
            (
              await c.query(
                `SELECT l.employee_id, l.start_date, l.end_date FROM leave_requests l JOIN leave_types t ON t.id = l.leave_type_id
                  WHERE l.org_id = $1 AND l.status = 'approved' AND t.paid AND l.start_date <= $3 AND l.end_date >= $2`,
                [ctx.orgId, range.start, range.end],
              )
            ).rows.reduce((m: Map<string, Set<string>>, r) => {
              const s = m.get(r.employee_id) ?? new Set<string>();
              for (let d = r.start_date as string; d <= r.end_date; d = addDaysToKey(d, 1)) s.add(d);
              m.set(r.employee_id, s);
              return m;
            }, new Map())
          )
        : undefined;
      const byId = new Map(days.map((d) => [d.employeeId, d.days]));
      let rows = emps.map((e) => {
        const d = byId.get(e.id) ?? [];
        const filtered = q.status ? d.filter((x) => x.status === q.status) : d;
        const s = summarize(d, { countPaidLeaveAsPresent: q.countPaidLeaveAsPresent, paidLeaveDates: paidLeave?.get(e.id) });
        return { employeeId: e.id, employeeCode: e.employee_code, fullName: e.full_name, designation: e.designation, branch: e.branch, department: e.department, summary: s, days: q.detail ? filtered : undefined, matches: filtered.length };
      });
      if (q.status) rows = rows.filter((r) => r.matches > 0);
      const totals = summarize(days.flatMap((d) => d.days));
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'report.generated', meta: { range, format: q.format, employees: rows.length } });

      if (q.format === 'csv') {
        const headers = ['employee_code', 'full_name', 'designation', 'branch', 'department', 'scheduled_days', 'present_days', 'late_days', 'half_days', 'absent_days', 'leave_days', 'holidays', 'weekly_offs', 'missing_checkout_days', 'worked_hours', 'overtime_hours', 'late_minutes', 'early_leave_minutes', 'attendance_percent'];
        const data = rows.map((r) => {
          const s = r.summary;
          return [r.employeeCode, r.fullName, r.designation, r.branch, r.department, s.scheduledDays, s.presentDays, s.lateDays, s.halfDays, s.absentDays, s.leaveDays, s.holidays, s.weeklyOffs, s.incompleteDays, (s.workedMinutes / 60).toFixed(2), (s.overtimeMinutes / 60).toFixed(2), s.lateMinutes, s.earlyLeaveMinutes, s.attendancePercent ?? ''];
        });
        reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="attendance-${range.start}-${range.end}.csv"`);
        return toCsv(headers, data);
      }
      return {
        range,
        calculationMethod: 'attendance % = attended days ÷ (scheduled working days − approved leave days) × 100; holidays and weekly offs excluded; half day = 0.5',
        totals,
        employees: rows,
      };
    }),
  );

  /** Daily detail rows (CSV-ready) for one date. */
  app.get('/reports/daily', { schema: { tags: ['reports'], querystring: z.object({ date: dateKey, branchId: z.string().uuid().optional(), format: z.enum(['json', 'csv']).default('json') }) } }, async (req, reply) =>
    orgTx(app, req, 'reports.read', async (c, ctx) => {
      const params: unknown[] = [ctx.orgId];
      const branch = req.query.branchId ? `AND e.branch_id = $${params.push(req.query.branchId)}` : '';
      const { rows: emps } = await c.query(
        `SELECT e.id, e.employee_code, e.full_name, b.name AS branch FROM employees e LEFT JOIN branches b ON b.id = e.branch_id
          WHERE e.org_id = $1 AND e.status = 'active' AND ${employeeScope(ctx, 'e', params)} ${branch} ORDER BY e.full_name`,
        params,
      );
      const days = await computeDays(c, { orgId: ctx.orgId, tz: ctx.org.timezone, weeklyOff: ctx.org.weeklyOff, employeeIds: emps.map((e) => e.id), start: req.query.date, end: req.query.date, now: app.deps.now() });
      const byId = new Map(days.map((d) => [d.employeeId, d.days[0]!]));
      const fmt = (d: Date | null) => (d ? new Intl.DateTimeFormat('en-GB', { timeZone: ctx.org.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d) : '');
      const rows = emps.map((e) => {
        const d = byId.get(e.id)!;
        return { employeeCode: e.employee_code, fullName: e.full_name, branch: e.branch, status: d.status, checkIn: fmt(d.firstIn), checkOut: fmt(d.lastOut), workedMinutes: d.workedMinutes, lateMinutes: d.lateMinutes, earlyLeaveMinutes: d.earlyLeaveMinutes, overtimeMinutes: d.overtimeMinutes, flags: d.flags.join(' ') };
      });
      if (req.query.format === 'csv') {
        const headers = ['employeeCode', 'fullName', 'branch', 'status', 'checkIn', 'checkOut', 'workedMinutes', 'lateMinutes', 'earlyLeaveMinutes', 'overtimeMinutes', 'flags'];
        reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="daily-${req.query.date}.csv"`);
        return toCsv(headers, rows.map((r) => headers.map((h) => (r as Record<string, unknown>)[h])));
      }
      return { date: req.query.date, rows };
    }),
  );

  /** Monthly trend of attendance % and worked hours over the last N BS months. */
  app.get('/reports/trends', { schema: { tags: ['reports'], querystring: z.object({ months: z.coerce.number().int().min(1).max(12).default(6), branchId: z.string().uuid().optional() }) } }, async (req) =>
    orgTx(app, req, 'reports.read', async (c, ctx) => {
      const now = app.deps.now();
      const today = localDateKey(now, ctx.org.timezone);
      const params: unknown[] = [ctx.orgId];
      const branch = req.query.branchId ? `AND e.branch_id = $${params.push(req.query.branchId)}` : '';
      const { rows: emps } = await c.query(`SELECT e.id FROM employees e WHERE e.org_id = $1 AND e.status = 'active' AND ${employeeScope(ctx, 'e', params)} ${branch} LIMIT 1000`, params);
      const out = [];
      let { year, month } = dateKeyToBs(today);
      const periods: Array<{ year: number; month: number }> = [];
      for (let i = 0; i < req.query.months; i++) {
        periods.unshift({ year, month });
        month -= 1;
        if (month === 0) {
          month = 12;
          year -= 1;
        }
      }
      for (const p of periods) {
        const r = bsMonthRange(p.year, p.month);
        const end = r.end > today ? today : r.end;
        if (r.start > today) continue;
        const days = await computeDays(c, { orgId: ctx.orgId, tz: ctx.org.timezone, weeklyOff: ctx.org.weeklyOff, employeeIds: emps.map((e) => e.id), start: r.start, end, now });
        const s = summarize(days.flatMap((d) => d.days));
        out.push({ bsYear: p.year, bsMonth: p.month, start: r.start, end, attendancePercent: s.attendancePercent, workedHours: Math.round(s.workedMinutes / 6) / 10, overtimeHours: Math.round(s.overtimeMinutes / 6) / 10, lateDays: s.lateDays, absentDays: s.absentDays });
      }
      return { trends: out };
    }),
  );
};
