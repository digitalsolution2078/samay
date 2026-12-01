import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ATTENDANCE_METHODS, normalizePolicy, parseHm } from '@samay/core';
import { camel, camelAll } from '../db/pool';
import { orgTx, withStatus } from '../lib/tx';
import { audit } from '../lib/audit';
import { badRequest, notFound } from '../lib/errors';

const id = z.object({ id: z.string().uuid() });
const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm');
const segment = z.object({ start: hm, end: hm });

const shiftBody = z
  .object({
    name: z.string().trim().min(1).max(80),
    kind: z.enum(['fixed', 'flexible', 'rotating', 'night', 'split', 'part_time']),
    segments: z.array(segment).max(4).default([]),
    workdays: z.array(z.number().int().min(0).max(6)).max(7),
    requiredMinutes: z.number().int().min(30).max(24 * 60).nullable().optional(),
    flexWindow: z.object({ earliest: hm, latest: hm }).nullable().optional(),
    color: z.string().max(20).nullable().optional(),
  })
  .superRefine((s, ctx) => {
    if (s.kind !== 'flexible' && s.segments.length === 0) ctx.addIssue({ code: 'custom', message: 'At least one time segment is required', path: ['segments'] });
    if (s.kind === 'flexible' && !s.requiredMinutes) ctx.addIssue({ code: 'custom', message: 'Flexible shifts need required minutes', path: ['requiredMinutes'] });
    if (s.kind === 'split' && s.segments.length < 2) ctx.addIssue({ code: 'custom', message: 'Split shifts need two or more segments', path: ['segments'] });
    for (const seg of s.segments) if (seg.start === seg.end) ctx.addIssue({ code: 'custom', message: 'Segment start and end cannot be equal', path: ['segments'] });
    const total = s.segments.reduce((m, seg) => m + ((parseHm(seg.end) - parseHm(seg.start) + 1440) % 1440), 0);
    if (total > 16 * 60) ctx.addIssue({ code: 'custom', message: 'Scheduled time exceeds 16 hours', path: ['segments'] });
  });

const rulesSchema = z.object({
  graceMinutes: z.number().int().min(0).max(240),
  earlyLeaveGraceMinutes: z.number().int().min(0).max(240),
  halfDayMinMinutes: z.number().int().min(0).max(1440),
  fullDayMinMinutes: z.number().int().min(0).max(1440),
  paidBreakMinutes: z.number().int().min(0).max(480),
  autoBreakDeductMinutes: z.number().int().min(0).max(240),
  overtimeEnabled: z.boolean(),
  overtimeThresholdMinutes: z.number().int().min(0).max(480),
  verifiedOnly: z.boolean(),
});

const verificationSchema = z.object({
  allowedMethods: z.array(z.enum(ATTENDANCE_METHODS)).min(1),
  requireGeofence: z.boolean(),
  requireQr: z.boolean(),
  requireSelfie: z.boolean(),
  maxAccuracyM: z.number().int().min(5).max(500),
  maxLocationAgeS: z.number().int().min(5).max(600),
  uncertainAction: z.enum(['review', 'reject', 'accept']),
  outsideAction: z.enum(['reject', 'review']),
  geofenceToleranceM: z.number().int().min(0).max(200),
  webAttendance: z.boolean(),
  webRequireLocation: z.boolean(),
  remoteRequireLocation: z.boolean(),
  fieldRequireNote: z.boolean(),
  fieldRequiresApproval: z.boolean(),
  offlineAllowed: z.boolean(),
  offlineMaxAgeHours: z.number().int().min(1).max(168),
  offlineAutoVerify: z.boolean(),
  deviceRestriction: z.boolean(),
  reviewRiskThreshold: z.number().int().min(1).max(100),
  clockSkewToleranceS: z.number().int().min(10).max(3600),
});

const policyBody = z.object({
  rules: rulesSchema.partial().optional(),
  verification: verificationSchema.partial().optional(),
  locationRetentionDays: z.number().int().min(7).max(3650).optional(),
  selfieRetentionDays: z.number().int().min(1).max(365).optional(),
});

export const shiftRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/shifts', { schema: { tags: ['shifts'] } }, async (req) =>
    orgTx(app, req, null, async (c, ctx) => {
      const { rows } = await c.query(
        `SELECT s.*, (SELECT count(*)::int FROM employees e WHERE e.shift_id = s.id AND e.status = 'active') AS employee_count
           FROM shifts s WHERE s.org_id = $1 AND s.archived_at IS NULL ORDER BY s.name`,
        [ctx.orgId],
      );
      return { shifts: camelAll(rows) };
    }),
  );

  app.post('/shifts', { schema: { tags: ['shifts'], body: shiftBody } }, async (req, reply) =>
    orgTx(app, req, 'shifts.manage', async (c, ctx) => {
      const b = req.body;
      const { rows } = await c.query(
        'INSERT INTO shifts (org_id, name, kind, segments, workdays, required_minutes, flex_window, color) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
        [ctx.orgId, b.name, b.kind, JSON.stringify(b.segments), b.workdays, b.requiredMinutes ?? null, b.flexWindow ?? null, b.color ?? null],
      );
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'shift.created', targetType: 'shift', targetId: rows[0].id });
      return withStatus(reply, 201, camel(rows[0]));
    }),
  );

  /** Editing a shift changes future evaluation; past days that already have events keep their recorded shift id. */
  app.put('/shifts/:id', { schema: { tags: ['shifts'], params: id, body: shiftBody } }, async (req) =>
    orgTx(app, req, 'shifts.manage', async (c, ctx) => {
      const b = req.body;
      const r = await c.query(
        'UPDATE shifts SET name = $3, kind = $4, segments = $5, workdays = $6, required_minutes = $7, flex_window = $8, color = $9 WHERE org_id = $1 AND id = $2 RETURNING *',
        [ctx.orgId, req.params.id, b.name, b.kind, JSON.stringify(b.segments), b.workdays, b.requiredMinutes ?? null, b.flexWindow ?? null, b.color ?? null],
      );
      if (!r.rowCount) throw notFound('Shift');
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'shift.updated', targetType: 'shift', targetId: req.params.id });
      return camel(r.rows[0]);
    }),
  );

  app.delete('/shifts/:id', { schema: { tags: ['shifts'], params: id } }, async (req) =>
    orgTx(app, req, 'shifts.manage', async (c, ctx) => {
      const used = (await c.query("SELECT count(*)::int AS n FROM employees WHERE org_id = $1 AND shift_id = $2 AND status = 'active'", [ctx.orgId, req.params.id])).rows[0].n;
      if (used) throw badRequest('shift_in_use', `Reassign the ${used} employee(s) on this shift first`);
      await c.query('UPDATE shifts SET archived_at = now() WHERE org_id = $1 AND id = $2', [ctx.orgId, req.params.id]);
      return { ok: true };
    }),
  );

  /** Rotating / temporary assignments (dated). */
  app.post('/shift-assignments', {
    schema: { tags: ['shifts'], body: z.object({ employeeIds: z.array(z.string().uuid()).min(1).max(500), shiftId: z.string().uuid(), effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), effectiveTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() }) },
  }, async (req, reply) =>
    orgTx(app, req, 'shifts.manage', async (c, ctx) => {
      const b = req.body;
      if (b.effectiveTo && b.effectiveTo < b.effectiveFrom) throw badRequest('invalid_range', 'End date is before start date');
      for (const e of b.employeeIds) {
        await c.query('INSERT INTO shift_assignments (org_id, employee_id, shift_id, effective_from, effective_to) VALUES ($1,$2,$3,$4,$5)', [ctx.orgId, e, b.shiftId, b.effectiveFrom, b.effectiveTo ?? null]);
      }
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'shift.assigned', meta: { count: b.employeeIds.length, shiftId: b.shiftId } });
      return withStatus(reply, 201, { created: b.employeeIds.length });
    }),
  );

  app.get('/shift-assignments', { schema: { tags: ['shifts'], querystring: z.object({ employeeId: z.string().uuid().optional() }) } }, async (req) =>
    orgTx(app, req, 'shifts.manage', async (c, ctx) => {
      const { rows } = await c.query(
        `SELECT a.*, s.name AS shift_name, e.full_name FROM shift_assignments a JOIN shifts s ON s.id = a.shift_id JOIN employees e ON e.id = a.employee_id
          WHERE a.org_id = $1 AND ($2::uuid IS NULL OR a.employee_id = $2) AND (a.effective_to IS NULL OR a.effective_to >= current_date - 31) ORDER BY a.effective_from DESC LIMIT 500`,
        [ctx.orgId, req.query.employeeId ?? null],
      );
      return { assignments: camelAll(rows) };
    }),
  );

  // ---------------------------------------------------------------- attendance policies (versioned)
  app.get('/policies', { schema: { tags: ['shifts'] } }, async (req) =>
    orgTx(app, req, null, async (c, ctx) => {
      const { rows } = await c.query(
        `SELECT p.id, p.name, p.is_default, p.current_version, v.config, v.created_at AS version_created_at,
                (SELECT count(*)::int FROM employees e WHERE e.attendance_policy_id = p.id AND e.status = 'active') AS employee_count
           FROM attendance_policies p JOIN attendance_policy_versions v ON v.policy_id = p.id AND v.version = p.current_version
          WHERE p.org_id = $1 ORDER BY p.is_default DESC, p.name`,
        [ctx.orgId],
      );
      return { policies: rows.map((r) => ({ ...camel(r), config: normalizePolicy(r.config) })) };
    }),
  );

  app.post('/policies', { schema: { tags: ['shifts'], body: policyBody.extend({ name: z.string().trim().min(1).max(80) }) } }, async (req, reply) =>
    orgTx(app, req, 'shifts.manage', async (c, ctx) => {
      const cfg = normalizePolicy({ rules: req.body.rules as never, verification: req.body.verification as never, locationRetentionDays: req.body.locationRetentionDays, selfieRetentionDays: req.body.selfieRetentionDays });
      const { rows } = await c.query('INSERT INTO attendance_policies (org_id, name) VALUES ($1,$2) RETURNING id', [ctx.orgId, req.body.name]);
      await c.query('INSERT INTO attendance_policy_versions (org_id, policy_id, version, config, created_by) VALUES ($1,$2,1,$3,$4)', [ctx.orgId, rows[0].id, cfg, ctx.userId]);
      return withStatus(reply, 201, { id: rows[0].id, version: 1, config: cfg });
    }),
  );

  /** Updating creates a new version. Events keep the version they were evaluated under. */
  app.patch('/policies/:id', { schema: { tags: ['shifts'], params: id, body: policyBody.extend({ name: z.string().trim().min(1).max(80).optional() }) } }, async (req) =>
    orgTx(app, req, 'shifts.manage', async (c, ctx) => {
      const p = (
        await c.query(
          `SELECT p.id, p.current_version, v.config FROM attendance_policies p JOIN attendance_policy_versions v ON v.policy_id = p.id AND v.version = p.current_version
            WHERE p.org_id = $1 AND p.id = $2 FOR UPDATE OF p`,
          [ctx.orgId, req.params.id],
        )
      ).rows[0];
      if (!p) throw notFound('Policy');
      const cur = normalizePolicy(p.config);
      const next = normalizePolicy({
        rules: { ...cur.rules, ...(req.body.rules ?? {}) },
        verification: { ...cur.verification, ...(req.body.verification ?? {}) },
        locationRetentionDays: req.body.locationRetentionDays ?? cur.locationRetentionDays,
        selfieRetentionDays: req.body.selfieRetentionDays ?? cur.selfieRetentionDays,
      });
      if (next.rules.halfDayMinMinutes > next.rules.fullDayMinMinutes) throw badRequest('invalid_policy', 'Half-day minimum cannot exceed full-day minimum');
      const version = p.current_version + 1;
      await c.query('INSERT INTO attendance_policy_versions (org_id, policy_id, version, config, created_by) VALUES ($1,$2,$3,$4,$5)', [ctx.orgId, p.id, version, next, ctx.userId]);
      await c.query('UPDATE attendance_policies SET current_version = $3, name = coalesce($4, name) WHERE org_id = $1 AND id = $2', [ctx.orgId, p.id, version, req.body.name ?? null]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'policy.updated', targetType: 'attendance_policy', targetId: p.id, meta: { version } });
      return { id: p.id, version, config: next };
    }),
  );

  app.get('/policies/:id/versions', { schema: { tags: ['shifts'], params: id } }, async (req) =>
    orgTx(app, req, 'shifts.manage', async (c, ctx) => {
      const { rows } = await c.query(
        'SELECT v.version, v.config, v.created_at, u.full_name AS created_by_name FROM attendance_policy_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.org_id = $1 AND v.policy_id = $2 ORDER BY v.version DESC',
        [ctx.orgId, req.params.id],
      );
      return { versions: camelAll(rows) };
    }),
  );
};
