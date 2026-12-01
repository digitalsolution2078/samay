import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { buildSessions, addDaysToKey, type EngineEvent } from '@samay/core';
import { camelAll } from '../db/pool';
import { orgTx, selfTx, withStatus } from '../lib/tx';
import { can, employeeInScope, employeeScope } from '../lib/context';
import { audit, emitWebhook, notify } from '../lib/audit';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { rowToEngine } from '../services/attendance';

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const kinds = z.enum(['missed_check_in', 'missed_check_out', 'wrong_status', 'location_failure', 'offline_sync', 'wrong_shift', 'fieldwork', 'other']);
const proposedItem = z.object({ type: z.enum(['check_in', 'check_out', 'break_start', 'break_end']), at: z.coerce.date() });

export const correctionRoutes: FastifyPluginAsyncZod = async (app) => {
  app.post('/corrections', {
    schema: {
      tags: ['corrections'],
      body: z.object({ workDate: dateKey, kind: kinds, proposed: z.array(proposedItem).max(6).default([]), targetEventId: z.string().uuid().optional(), reason: z.string().trim().min(5).max(1000), evidenceKey: z.string().max(300).optional() }),
    },
  }, async (req, reply) =>
    selfTx(app, req, async (c, ctx) => {
      const b = req.body;
      const now = app.deps.now();
      if (b.proposed.length === 0 && !b.targetEventId) throw badRequest('nothing_to_correct', 'Propose corrected times or select the record to re-verify');
      for (const p of b.proposed) {
        if (p.at > now) throw badRequest('future_time', 'Corrected times cannot be in the future');
        const lo = new Date(`${addDaysToKey(b.workDate, -1)}T00:00:00Z`).getTime();
        const hi = new Date(`${addDaysToKey(b.workDate, 2)}T00:00:00Z`).getTime();
        if (p.at.getTime() < lo || p.at.getTime() > hi) throw badRequest('time_out_of_range', 'Corrected times must be on or next to the selected date');
      }
      if (b.targetEventId) {
        const t = (await c.query('SELECT id FROM attendance_events WHERE org_id = $1 AND id = $2 AND employee_id = $3', [ctx.orgId, b.targetEventId, ctx.employeeId])).rows[0];
        if (!t) throw notFound('Attendance record');
      }
      const dup = await c.query("SELECT 1 FROM attendance_corrections WHERE org_id = $1 AND employee_id = $2 AND work_date = $3 AND status = 'pending'", [ctx.orgId, ctx.employeeId, b.workDate]);
      if (dup.rowCount) throw badRequest('correction_pending', 'You already have a pending correction for this date');
      const { rows } = await c.query(
        `INSERT INTO attendance_corrections (org_id, employee_id, work_date, kind, target_event_id, proposed, reason, evidence_key, requested_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [ctx.orgId, ctx.employeeId, b.workDate, b.kind, b.targetEventId ?? null, JSON.stringify(b.proposed), b.reason, b.evidenceKey ?? null, ctx.userId],
      );
      // Notify the reporting manager (if any) and org-wide approvers.
      const { rows: approvers } = await c.query(
        `SELECT DISTINCT m.user_id FROM memberships m JOIN roles r ON r.id = m.role_id
          WHERE m.org_id = $1 AND m.status = 'active' AND 'corrections.approve' = ANY(r.permissions) AND m.user_id <> $2
            AND (r.scope = 'organization' OR m.employee_id = (SELECT manager_id FROM employees WHERE id = $3)) LIMIT 20`,
        [ctx.orgId, ctx.userId, ctx.employeeId],
      );
      for (const a of approvers) {
        await notify(c, { orgId: ctx.orgId, userId: a.user_id, kind: 'correction.requested', title: 'Attendance correction requested', body: b.reason.slice(0, 140), data: { correctionId: rows[0].id }, dedupeKey: `corr:${rows[0].id}` });
      }
      return withStatus(reply, 201, { id: rows[0].id, status: 'pending' });
    }),
  );

  app.get('/corrections', { schema: { tags: ['corrections'], querystring: z.object({ status: z.enum(['pending', 'approved', 'rejected', 'cancelled', 'all']).default('pending'), mine: z.coerce.boolean().optional() }) } }, async (req) =>
    orgTx(app, req, null, async (c, ctx) => {
      const params: unknown[] = [ctx.orgId];
      const where = ['k.org_id = $1'];
      if (req.query.status !== 'all') where.push(`k.status = $${params.push(req.query.status)}`);
      if (req.query.mine || !can(ctx, 'corrections.approve')) {
        if (!ctx.employeeId) return { corrections: [] };
        where.push(`k.employee_id = $${params.push(ctx.employeeId)}`);
      } else where.push(employeeScope(ctx, 'e', params));
      const { rows } = await c.query(
        `SELECT k.*, e.full_name, e.employee_code FROM attendance_corrections k JOIN employees e ON e.id = k.employee_id WHERE ${where.join(' AND ')} ORDER BY k.created_at DESC LIMIT 200`,
        params,
      );
      return { corrections: camelAll(rows) };
    }),
  );

  app.post('/corrections/:id/cancel', { schema: { tags: ['corrections'], params: z.object({ id: z.string().uuid() }) } }, async (req) =>
    selfTx(app, req, async (c, ctx) => {
      const r = await c.query("UPDATE attendance_corrections SET status = 'cancelled' WHERE org_id = $1 AND id = $2 AND employee_id = $3 AND status = 'pending'", [ctx.orgId, req.params.id, ctx.employeeId]);
      if (!r.rowCount) throw notFound('Pending correction');
      return { ok: true };
    }),
  );

  app.post('/corrections/:id/decide', { schema: { tags: ['corrections'], params: z.object({ id: z.string().uuid() }), body: z.object({ approve: z.boolean(), note: z.string().max(500).optional() }) } }, async (req) =>
    orgTx(app, req, 'corrections.approve', async (c, ctx) => {
      const k = (
        await c.query(
          'SELECT k.*, e.branch_id, e.team_id, e.user_id FROM attendance_corrections k JOIN employees e ON e.id = k.employee_id WHERE k.org_id = $1 AND k.id = $2 FOR UPDATE OF k',
          [ctx.orgId, req.params.id],
        )
      ).rows[0];
      if (!k || !employeeInScope(ctx, { id: k.employee_id, branch_id: k.branch_id, team_id: k.team_id })) throw notFound('Correction');
      if (k.employee_id === ctx.employeeId) throw forbidden('You cannot approve your own correction');
      if (k.status !== 'pending') throw badRequest('not_pending', 'This correction was already decided');
      if (!req.body.approve) {
        if (!req.body.note) throw badRequest('note_required', 'Give a reason when rejecting');
        await c.query("UPDATE attendance_corrections SET status = 'rejected', decided_by = $3, decided_at = now(), decision_note = $4 WHERE org_id = $1 AND id = $2", [ctx.orgId, k.id, ctx.userId, req.body.note]);
        if (k.user_id) await notify(c, { orgId: ctx.orgId, userId: k.user_id, kind: 'correction.rejected', title: 'Correction rejected', body: req.body.note, data: { correctionId: k.id }, dedupeKey: `corr-dec:${k.id}` });
        await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'correction.rejected', targetType: 'correction', targetId: k.id });
        return { status: 'rejected' };
      }

      const proposed = (k.proposed as Array<{ type: 'check_in' | 'check_out' | 'break_start' | 'break_end'; at: string }>) ?? [];
      // Validate the corrected timeline before writing anything.
      const { rows: existing } = await c.query(
        `SELECT id, type, occurred_at, verification_status, adjustment_of, supersedes_event_id, work_date FROM attendance_events
          WHERE org_id = $1 AND employee_id = $2 AND work_date BETWEEN $3::date - 1 AND $3::date + 1 ORDER BY occurred_at`,
        [ctx.orgId, k.employee_id, k.work_date],
      );
      const simulated: EngineEvent[] = existing.map(rowToEngine);
      const adjustments = proposed.map((p, i) => ({
        id: randomUUID(),
        type: 'manual_adjustment' as const,
        at: new Date(p.at),
        verification: 'corrected' as const,
        adjustmentOf: p.type,
        supersedesEventId: i === 0 && k.target_event_id ? k.target_event_id : undefined,
      }));
      if (adjustments.length) {
        const { orphans } = buildSessions([...simulated, ...adjustments]);
        if (orphans.some((o) => adjustments.some((a) => a.id === o))) throw badRequest('correction_inconsistent', 'The corrected times do not form a valid check-in/check-out sequence');
      }
      const ref = (await c.query('SELECT policy_id, policy_version FROM attendance_events WHERE org_id = $1 AND employee_id = $2 AND work_date = $3 AND policy_id IS NOT NULL ORDER BY occurred_at LIMIT 1', [ctx.orgId, k.employee_id, k.work_date])).rows[0];
      for (const a of adjustments) {
        await c.query(
          `INSERT INTO attendance_events (id, org_id, employee_id, client_event_id, type, method, working_mode, occurred_at, work_date, verification_status,
                                          adjustment_of, supersedes_event_id, correction_id, geofence_result, note, created_by, policy_id, policy_version)
           VALUES ($1,$2,$3,$4,'manual_adjustment','manual','office',$5,$6,'corrected',$7,$8,$9,'not_required',$10,$11,$12,$13)`,
          [a.id, ctx.orgId, k.employee_id, randomUUID(), a.at, k.work_date, a.adjustmentOf, a.supersedesEventId ?? null, k.id, `Correction: ${k.reason}`.slice(0, 500), ctx.userId, ref?.policy_id ?? null, ref?.policy_version ?? null],
        );
      }
      if (!adjustments.length && k.target_event_id) {
        await c.query(
          "UPDATE attendance_events SET verification_status = 'corrected', reviewed_by = $3, reviewed_at = now(), review_note = $4 WHERE org_id = $1 AND id = $2 AND verification_status IN ('pending_review','rejected')",
          [ctx.orgId, k.target_event_id, ctx.userId, `Approved correction ${k.id}`],
        );
      }
      await c.query("UPDATE attendance_corrections SET status = 'approved', decided_by = $3, decided_at = now(), decision_note = $4 WHERE org_id = $1 AND id = $2", [ctx.orgId, k.id, ctx.userId, req.body.note ?? null]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'correction.approved', targetType: 'correction', targetId: k.id, meta: { adjustments: adjustments.length } });
      await emitWebhook(c, ctx.orgId, 'attendance.corrected', { correctionId: k.id, employeeId: k.employee_id, workDate: k.work_date });
      if (k.user_id) await notify(c, { orgId: ctx.orgId, userId: k.user_id, kind: 'correction.approved', title: 'Correction approved', body: req.body.note ?? '', data: { correctionId: k.id }, dedupeKey: `corr-dec:${k.id}` });
      return { status: 'approved', adjustments: adjustments.length };
    }),
  );
};
