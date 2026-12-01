import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { PoolClient } from 'pg';
import { bsFiscalYear, countLeaveDays, dateKeyToBs, leaveBalance, LeaveValidationError, localDateKey, parseDateKey, weekdayOfAd, bsToDateKey, daysInBsMonth, type DateKey } from '@samay/core';
import { camel, camelAll } from '../db/pool';
import { orgTx, selfTx, withStatus } from '../lib/tx';
import { can, employeeInScope, employeeScope, type OrgContext } from '../lib/context';
import { audit, emitWebhook, notify } from '../lib/audit';
import { badRequest, forbidden, notFound } from '../lib/errors';

const id = z.object({ id: z.string().uuid() });
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const typeBody = z.object({
  code: z.string().trim().regex(/^[a-z0-9_]{2,30}$/),
  name: z.string().trim().min(1).max(80),
  nameNe: z.string().max(80).nullable().optional(),
  paid: z.boolean().default(true),
  annualDays: z.number().min(0).max(366).default(0),
  accrual: z.enum(['upfront', 'monthly', 'none']).default('upfront'),
  carryForwardMax: z.number().min(0).max(366).nullable().optional(),
  allowHalfDay: z.boolean().default(true),
  allowNegative: z.boolean().default(false),
  countNonWorkingDays: z.boolean().default(false),
  documentRequiredAfterDays: z.number().min(0).max(366).nullable().optional(),
  approvalLevels: z.number().int().min(1).max(3).default(1),
  color: z.string().max(20).nullable().optional(),
});

/** Leave year bounds. Default: Nepali fiscal year (1 Shrawan – end of Asar). Configurable per org via settings.leaveYear. */
export function leavePeriod(ctx: OrgContext, onDate: DateKey): { start: DateKey; end: DateKey; label: string } {
  const mode = (ctx.org.settings.leaveYear as string) ?? 'fiscal_bs';
  if (mode === 'calendar_ad') {
    const y = onDate.slice(0, 4);
    return { start: `${y}-01-01`, end: `${y}-12-31`, label: y };
  }
  const bs = dateKeyToBs(onDate);
  if (mode === 'calendar_bs') {
    return { start: bsToDateKey({ year: bs.year, month: 1, day: 1 }), end: bsToDateKey({ year: bs.year, month: 12, day: daysInBsMonth(bs.year, 12) }), label: String(bs.year) };
  }
  const fy = bsFiscalYear(bs);
  return { start: fy.start, end: fy.end, label: fy.label };
}

async function nonWorkingChecker(c: PoolClient, ctx: OrgContext, branchId: string | null, start: DateKey, end: DateKey) {
  const { rows } = await c.query(
    `SELECT date, is_working_day FROM holidays WHERE org_id = $1 AND status = 'published' AND NOT is_optional AND date BETWEEN $2 AND $3 AND (branch_id IS NULL OR branch_id = $4)`,
    [ctx.orgId, start, end, branchId],
  );
  const hol = new Map<string, boolean>(rows.map((r) => [r.date, r.is_working_day]));
  return (d: DateKey) => {
    const h = hol.get(d);
    if (h === true) return false;
    if (h === false) return true;
    return ctx.org.weeklyOff.includes(weekdayOfAd(parseDateKey(d)));
  };
}

async function balancesFor(c: PoolClient, ctx: OrgContext, employeeId: string, onDate: DateKey) {
  const period = leavePeriod(ctx, onDate);
  const { rows: types } = await c.query('SELECT * FROM leave_types WHERE org_id = $1 AND archived_at IS NULL ORDER BY name', [ctx.orgId]);
  const { rows: bals } = await c.query('SELECT * FROM leave_balances WHERE org_id = $1 AND employee_id = $2 AND period_start = $3', [ctx.orgId, employeeId, period.start]);
  const { rows: usage } = await c.query(
    `SELECT leave_type_id, coalesce(sum(days) FILTER (WHERE status = 'approved'), 0) AS used, coalesce(sum(days) FILTER (WHERE status = 'pending'), 0) AS pending
       FROM leave_requests WHERE org_id = $1 AND employee_id = $2 AND start_date BETWEEN $3 AND $4 GROUP BY leave_type_id`,
    [ctx.orgId, employeeId, period.start, period.end],
  );
  const startBs = dateKeyToBs(period.start);
  const nowBs = dateKeyToBs(onDate);
  const monthsCompleted = Math.max(0, (nowBs.year - startBs.year) * 12 + (nowBs.month - startBs.month));
  return {
    period,
    balances: types.map((t) => {
      const b = bals.find((x) => x.leave_type_id === t.id);
      const u = usage.find((x) => x.leave_type_id === t.id);
      const annual = b?.entitled ?? t.annual_days;
      const calc = t.accrual === 'none'
        ? { accrued: 0, total: 0, available: 0 }
        : leaveBalance({ annualDays: annual, method: t.accrual, monthsCompleted, carriedForward: b?.carried_forward ?? 0, used: u?.used ?? 0, pending: u?.pending ?? 0 });
      const total = calc.total + (b?.adjustment ?? 0);
      return {
        leaveTypeId: t.id, code: t.code, name: t.name, nameNe: t.name_ne, paid: t.paid, color: t.color, accrual: t.accrual, allowHalfDay: t.allow_half_day,
        allowNegative: t.allow_negative, annualDays: annual, accrued: calc.accrued, carriedForward: b?.carried_forward ?? 0, adjustment: b?.adjustment ?? 0,
        used: u?.used ?? 0, pending: u?.pending ?? 0, available: Math.max(0, total - (u?.used ?? 0) - (u?.pending ?? 0)), unlimited: t.accrual === 'none',
      };
    }),
  };
}

export const leaveRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/leave/types', { schema: { tags: ['leave'] } }, async (req) =>
    orgTx(app, req, null, async (c, ctx) => ({ types: camelAll((await c.query('SELECT * FROM leave_types WHERE org_id = $1 AND archived_at IS NULL ORDER BY name', [ctx.orgId])).rows) })),
  );

  app.post('/leave/types', { schema: { tags: ['leave'], body: typeBody } }, async (req, reply) =>
    orgTx(app, req, 'leave.manage', async (c, ctx) => {
      const b = req.body;
      const { rows } = await c.query(
        `INSERT INTO leave_types (org_id, code, name, name_ne, paid, annual_days, accrual, carry_forward_max, allow_half_day, allow_negative, count_non_working_days, document_required_after_days, approval_levels, color)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
        [ctx.orgId, b.code, b.name, b.nameNe ?? null, b.paid, b.annualDays, b.accrual, b.carryForwardMax ?? null, b.allowHalfDay, b.allowNegative, b.countNonWorkingDays, b.documentRequiredAfterDays ?? null, b.approvalLevels, b.color ?? null],
      );
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'leave_type.created', targetType: 'leave_type', targetId: rows[0].id });
      return withStatus(reply, 201, camel(rows[0]));
    }),
  );

  app.patch('/leave/types/:id', { schema: { tags: ['leave'], params: id, body: typeBody.partial().extend({ archived: z.boolean().optional() }) } }, async (req) =>
    orgTx(app, req, 'leave.manage', async (c, ctx) => {
      const b = req.body;
      const map: Record<string, string> = { name: 'name', nameNe: 'name_ne', paid: 'paid', annualDays: 'annual_days', accrual: 'accrual', carryForwardMax: 'carry_forward_max', allowHalfDay: 'allow_half_day', allowNegative: 'allow_negative', countNonWorkingDays: 'count_non_working_days', documentRequiredAfterDays: 'document_required_after_days', approvalLevels: 'approval_levels', color: 'color' };
      const sets: string[] = [];
      const params: unknown[] = [ctx.orgId, req.params.id];
      for (const [k, col] of Object.entries(map)) {
        const v = (b as Record<string, unknown>)[k];
        if (v !== undefined) sets.push(`${col} = $${params.push(v)}`);
      }
      if (b.archived !== undefined) sets.push(b.archived ? 'archived_at = now()' : 'archived_at = NULL');
      if (!sets.length) return { ok: true };
      const r = await c.query(`UPDATE leave_types SET ${sets.join(', ')} WHERE org_id = $1 AND id = $2`, params);
      if (!r.rowCount) throw notFound('Leave type');
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'leave_type.updated', targetType: 'leave_type', targetId: req.params.id, meta: b });
      return { ok: true };
    }),
  );

  app.get('/leave/balances', { schema: { tags: ['leave'], querystring: z.object({ employeeId: z.string().uuid().optional(), date: dateKey.optional() }) } }, async (req) =>
    orgTx(app, req, null, async (c, ctx) => {
      const empId = req.query.employeeId ?? ctx.employeeId;
      if (!empId) throw badRequest('employee_required', 'Specify an employee');
      if (empId !== ctx.employeeId) {
        const e = (await c.query('SELECT id, branch_id, team_id FROM employees WHERE org_id = $1 AND id = $2', [ctx.orgId, empId])).rows[0];
        if (!e || !can(ctx, 'leave.read') || !employeeInScope(ctx, e)) throw notFound('Employee');
      }
      return balancesFor(c, ctx, empId, req.query.date ?? localDateKey(app.deps.now(), ctx.org.timezone));
    }),
  );

  app.post('/leave/balances/adjust', {
    schema: { tags: ['leave'], body: z.object({ employeeId: z.string().uuid(), leaveTypeId: z.string().uuid(), entitled: z.number().min(0).max(366).nullable().optional(), carriedForward: z.number().min(0).max(366).optional(), adjustment: z.number().min(-366).max(366).optional(), reason: z.string().min(3).max(300) }) },
  }, async (req) =>
    orgTx(app, req, 'leave.manage', async (c, ctx) => {
      const p = leavePeriod(ctx, localDateKey(app.deps.now(), ctx.org.timezone));
      const b = req.body;
      await c.query(
        `INSERT INTO leave_balances (org_id, employee_id, leave_type_id, period_start, period_end, entitled, carried_forward, adjustment) VALUES ($1,$2,$3,$4,$5,$6,coalesce($7,0),coalesce($8,0))
         ON CONFLICT (org_id, employee_id, leave_type_id, period_start) DO UPDATE SET
           entitled = CASE WHEN $9::boolean THEN EXCLUDED.entitled ELSE leave_balances.entitled END,
           carried_forward = coalesce($7, leave_balances.carried_forward), adjustment = coalesce($8, leave_balances.adjustment)`,
        [ctx.orgId, b.employeeId, b.leaveTypeId, p.start, p.end, b.entitled ?? null, b.carriedForward ?? null, b.adjustment ?? null, b.entitled !== undefined],
      );
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'leave_balance.adjusted', targetType: 'employee', targetId: b.employeeId, meta: b });
      return { ok: true, period: p };
    }),
  );

  app.post('/leave/requests', {
    schema: {
      tags: ['leave'],
      body: z.object({ leaveTypeId: z.string().uuid(), startDate: dateKey, endDate: dateKey, startHalf: z.boolean().default(false), endHalf: z.boolean().default(false), reason: z.string().trim().min(3).max(1000), documentKey: z.string().max(300).optional() }),
    },
  }, async (req, reply) =>
    selfTx(app, req, async (c, ctx) => {
      const b = req.body;
      const t = (await c.query('SELECT * FROM leave_types WHERE org_id = $1 AND id = $2 AND archived_at IS NULL', [ctx.orgId, b.leaveTypeId])).rows[0];
      if (!t) throw notFound('Leave type');
      if ((b.startHalf || b.endHalf) && !t.allow_half_day) throw badRequest('half_day_not_allowed', 'Half days are not allowed for this leave type');
      const emp = (await c.query('SELECT branch_id, manager_id FROM employees WHERE org_id = $1 AND id = $2', [ctx.orgId, ctx.employeeId])).rows[0];
      const isNonWorking = await nonWorkingChecker(c, ctx, emp.branch_id, b.startDate, b.endDate);
      let days: number;
      try {
        days = countLeaveDays({ start: b.startDate, end: b.endDate, startHalf: b.startHalf, endHalf: b.endHalf, isNonWorkingDay: isNonWorking, countNonWorkingDays: t.count_non_working_days }).days;
      } catch (e) {
        if (e instanceof LeaveValidationError) throw badRequest(e.code, e.message);
        throw e;
      }
      if (days <= 0) throw badRequest('no_working_days', 'The selected dates are all holidays or weekly offs');
      if (t.document_required_after_days !== null && days > t.document_required_after_days && !b.documentKey) {
        throw badRequest('document_required', `A supporting document is required for more than ${t.document_required_after_days} day(s)`);
      }
      const overlap = await c.query(
        "SELECT 1 FROM leave_requests WHERE org_id = $1 AND employee_id = $2 AND status IN ('pending','approved') AND start_date <= $4 AND end_date >= $3",
        [ctx.orgId, ctx.employeeId, b.startDate, b.endDate],
      );
      if (overlap.rowCount) throw badRequest('leave_overlap', 'You already have leave on some of these dates');
      if (t.accrual !== 'none' && !t.allow_negative) {
        const bal = (await balancesFor(c, ctx, ctx.employeeId, b.startDate)).balances.find((x) => x.leaveTypeId === t.id);
        if (bal && days > bal.available) throw badRequest('insufficient_balance', `Only ${bal.available} day(s) available`, { available: bal.available, requested: days });
      }
      const { rows } = await c.query(
        `INSERT INTO leave_requests (org_id, employee_id, leave_type_id, start_date, end_date, start_half, end_half, days, reason, document_key, requested_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [ctx.orgId, ctx.employeeId, t.id, b.startDate, b.endDate, b.startHalf, b.endHalf, days, b.reason, b.documentKey ?? null, ctx.userId],
      );
      await emitWebhook(c, ctx.orgId, 'leave.requested', { leaveRequestId: rows[0].id, employeeId: ctx.employeeId, startDate: b.startDate, endDate: b.endDate, days });
      const { rows: approvers } = await c.query(
        `SELECT DISTINCT m.user_id FROM memberships m JOIN roles r ON r.id = m.role_id
          WHERE m.org_id = $1 AND m.status = 'active' AND 'leave.approve' = ANY(r.permissions) AND m.user_id <> $2
            AND (m.employee_id = $3 OR r.scope = 'organization') LIMIT 20`,
        [ctx.orgId, ctx.userId, emp.manager_id],
      );
      for (const a of approvers) {
        await notify(c, { orgId: ctx.orgId, userId: a.user_id, kind: 'leave.requested', title: 'Leave request', body: `${days} day(s): ${b.reason.slice(0, 100)}`, data: { leaveRequestId: rows[0].id }, dedupeKey: `leave:${rows[0].id}` });
      }
      return withStatus(reply, 201, camel(rows[0]));
    }),
  );

  app.get('/leave/requests', {
    schema: { tags: ['leave'], querystring: z.object({ status: z.enum(['pending', 'approved', 'rejected', 'cancelled', 'all']).default('all'), mine: z.coerce.boolean().optional(), from: dateKey.optional(), to: dateKey.optional() }) },
  }, async (req) =>
    orgTx(app, req, null, async (c, ctx) => {
      const params: unknown[] = [ctx.orgId];
      const where = ['l.org_id = $1'];
      if (req.query.status !== 'all') where.push(`l.status = $${params.push(req.query.status)}`);
      if (req.query.from) where.push(`l.end_date >= $${params.push(req.query.from)}`);
      if (req.query.to) where.push(`l.start_date <= $${params.push(req.query.to)}`);
      if (req.query.mine || !can(ctx, 'leave.read')) {
        if (!ctx.employeeId) return { requests: [] };
        where.push(`l.employee_id = $${params.push(ctx.employeeId)}`);
      } else where.push(employeeScope(ctx, 'e', params));
      const { rows } = await c.query(
        `SELECT l.*, e.full_name, e.employee_code, t.name AS leave_type_name, t.name_ne AS leave_type_name_ne, t.color, t.approval_levels
           FROM leave_requests l JOIN employees e ON e.id = l.employee_id JOIN leave_types t ON t.id = l.leave_type_id
          WHERE ${where.join(' AND ')} ORDER BY l.start_date DESC LIMIT 300`,
        params,
      );
      return { requests: camelAll(rows) };
    }),
  );

  app.post('/leave/requests/:id/decide', { schema: { tags: ['leave'], params: id, body: z.object({ approve: z.boolean(), note: z.string().max(500).optional() }) } }, async (req) =>
    orgTx(app, req, 'leave.approve', async (c, ctx) => {
      const l = (
        await c.query(
          `SELECT l.*, e.branch_id, e.team_id, e.user_id, t.approval_levels FROM leave_requests l JOIN employees e ON e.id = l.employee_id JOIN leave_types t ON t.id = l.leave_type_id
            WHERE l.org_id = $1 AND l.id = $2 FOR UPDATE OF l`,
          [ctx.orgId, req.params.id],
        )
      ).rows[0];
      if (!l || !employeeInScope(ctx, { id: l.employee_id, branch_id: l.branch_id, team_id: l.team_id })) throw notFound('Leave request');
      if (l.employee_id === ctx.employeeId) throw forbidden('You cannot approve your own leave');
      if (l.status !== 'pending') throw badRequest('not_pending', 'This request was already decided');
      const already = await c.query('SELECT 1 FROM leave_approvals WHERE org_id = $1 AND request_id = $2 AND approver_user_id = $3', [ctx.orgId, l.id, ctx.userId]);
      if (already.rowCount) throw badRequest('already_decided_by_you', 'You already approved an earlier level; another approver must decide this level');
      await c.query('INSERT INTO leave_approvals (org_id, request_id, level, approver_user_id, decision, note) VALUES ($1,$2,$3,$4,$5,$6)', [
        ctx.orgId, l.id, l.current_level, ctx.userId, req.body.approve ? 'approved' : 'rejected', req.body.note ?? null,
      ]);
      let status = 'pending';
      if (!req.body.approve) {
        if (!req.body.note) throw badRequest('note_required', 'Give a reason when rejecting');
        status = 'rejected';
        await c.query("UPDATE leave_requests SET status = 'rejected' WHERE org_id = $1 AND id = $2", [ctx.orgId, l.id]);
        await emitWebhook(c, ctx.orgId, 'leave.rejected', { leaveRequestId: l.id, employeeId: l.employee_id });
      } else if (l.current_level >= l.approval_levels) {
        status = 'approved';
        await c.query("UPDATE leave_requests SET status = 'approved' WHERE org_id = $1 AND id = $2", [ctx.orgId, l.id]);
        await emitWebhook(c, ctx.orgId, 'leave.approved', { leaveRequestId: l.id, employeeId: l.employee_id, startDate: l.start_date, endDate: l.end_date, days: l.days });
      } else {
        await c.query('UPDATE leave_requests SET current_level = current_level + 1 WHERE org_id = $1 AND id = $2', [ctx.orgId, l.id]);
      }
      if (l.user_id && status !== 'pending') {
        await notify(c, { orgId: ctx.orgId, userId: l.user_id, kind: `leave.${status}`, title: status === 'approved' ? 'Leave approved' : 'Leave rejected', body: req.body.note ?? '', data: { leaveRequestId: l.id }, dedupeKey: `leave-dec:${l.id}` });
      }
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: `leave.${req.body.approve ? 'approve' : 'reject'}`, targetType: 'leave_request', targetId: l.id, meta: { level: l.current_level } });
      return { status, level: l.current_level };
    }),
  );

  app.post('/leave/requests/:id/cancel', { schema: { tags: ['leave'], params: id } }, async (req) =>
    selfTx(app, req, async (c, ctx) => {
      const today = localDateKey(app.deps.now(), ctx.org.timezone);
      const r = await c.query(
        `UPDATE leave_requests SET status = 'cancelled' WHERE org_id = $1 AND id = $2 AND employee_id = $3 AND (status = 'pending' OR (status = 'approved' AND start_date > $4)) RETURNING id`,
        [ctx.orgId, req.params.id, ctx.employeeId, today],
      );
      if (!r.rowCount) throw badRequest('cannot_cancel', 'Only pending or future approved leave can be cancelled');
      return { ok: true };
    }),
  );

  /** Team leave calendar (approved + pending) within the caller's scope. */
  app.get('/leave/calendar', { schema: { tags: ['leave'], querystring: z.object({ from: dateKey, to: dateKey }) } }, async (req) =>
    orgTx(app, req, 'leave.read', async (c, ctx) => {
      const params: unknown[] = [ctx.orgId, req.query.from, req.query.to];
      const { rows } = await c.query(
        `SELECT l.id, l.employee_id, e.full_name, l.start_date, l.end_date, l.start_half, l.end_half, l.status, t.name AS leave_type_name, t.color
           FROM leave_requests l JOIN employees e ON e.id = l.employee_id JOIN leave_types t ON t.id = l.leave_type_id
          WHERE l.org_id = $1 AND l.status IN ('approved','pending') AND l.start_date <= $3 AND l.end_date >= $2 AND ${employeeScope(ctx, 'e', params)}
          ORDER BY l.start_date`,
        params,
      );
      return { entries: camelAll(rows) };
    }),
  );
};
