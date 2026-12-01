import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { createDynamicQr, createStaticQr } from '@samay/core';
import { camel, camelAll } from '../db/pool';
import { orgTx, withStatus } from '../lib/tx';
import { audit } from '../lib/audit';
import { hmacSha256, nonce, randomToken } from '../lib/crypto';
import { badRequest, notFound, paymentRequired } from '../lib/errors';
import { entitlements } from '../services/orgs';

const id = z.object({ id: z.string().uuid() });
const location = z.object({ name: z.string().trim().min(1).max(120), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), radiusM: z.number().int().min(10).max(5000) });
const cidr = z.string().regex(/^[0-9a-fA-F:.]+\/\d{1,3}$/, 'Use CIDR notation, e.g. 203.0.113.0/24');

export const structureRoutes: FastifyPluginAsyncZod = async (app) => {
  // ---------------------------------------------------------------- branches
  app.get('/branches', { schema: { tags: ['structure'] } }, async (req) =>
    orgTx(app, req, null, async (c, ctx) => {
      const { rows } = await c.query(
        `SELECT b.id, b.name, b.code, b.address, b.province, b.phone, b.qr_mode, b.qr_rotation_seconds, b.allowed_networks, b.status, b.created_at,
                (SELECT count(*)::int FROM employees e WHERE e.branch_id = b.id AND e.status = 'active') AS employee_count,
                coalesce((SELECT json_agg(json_build_object('id', l.id, 'name', l.name, 'lat', l.lat, 'lng', l.lng, 'radiusM', l.radius_m) ORDER BY l.created_at)
                            FROM branch_locations l WHERE l.branch_id = b.id), '[]') AS locations
           FROM branches b WHERE b.org_id = $1 AND b.status = 'active' ORDER BY b.name`,
        [ctx.orgId],
      );
      return { branches: camelAll(rows) };
    }),
  );

  const branchBody = z.object({
    name: z.string().trim().min(1).max(120),
    code: z.string().max(20).nullable().optional(),
    address: z.string().max(300).nullable().optional(),
    province: z.string().max(60).nullable().optional(),
    phone: z.string().max(20).nullable().optional(),
    qrMode: z.enum(['dynamic', 'static', 'disabled']).optional(),
    qrRotationSeconds: z.number().int().min(10).max(3600).optional(),
    allowedNetworks: z.array(cidr).max(20).optional(),
    locations: z.array(location).max(20).optional(),
  });

  app.post('/branches', { schema: { tags: ['structure'], body: branchBody } }, async (req, reply) =>
    orgTx(app, req, 'branches.manage', async (c, ctx) => {
      const ent = await entitlements(c, ctx.orgId);
      const count = (await c.query("SELECT count(*)::int AS n FROM branches WHERE org_id = $1 AND status = 'active'", [ctx.orgId])).rows[0].n;
      if (ent.maxBranches !== null && count >= ent.maxBranches) throw paymentRequired('branch_limit_reached', `Your ${ent.planName} plan allows ${ent.maxBranches} branch(es). Upgrade for multiple branches.`);
      const b = req.body;
      const { rows } = await c.query(
        `INSERT INTO branches (org_id, name, code, address, province, phone, qr_mode, qr_rotation_seconds, allowed_networks, qr_secret)
         VALUES ($1,$2,$3,$4,$5,$6,coalesce($7,'dynamic'),coalesce($8,30),coalesce($9,'{}')::cidr[],$10) RETURNING id`,
        [ctx.orgId, b.name, b.code ?? null, b.address ?? null, b.province ?? null, b.phone ?? null, b.qrMode ?? null, b.qrRotationSeconds ?? null, b.allowedNetworks ?? null, randomToken(32)],
      );
      for (const l of b.locations ?? []) {
        await c.query('INSERT INTO branch_locations (org_id, branch_id, name, lat, lng, radius_m) VALUES ($1,$2,$3,$4,$5,$6)', [ctx.orgId, rows[0].id, l.name, l.lat, l.lng, l.radiusM]);
      }
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'branch.created', targetType: 'branch', targetId: rows[0].id });
      return withStatus(reply, 201, { id: rows[0].id });
    }),
  );

  app.patch('/branches/:id', { schema: { tags: ['structure'], params: id, body: branchBody.partial().extend({ status: z.enum(['active', 'archived']).optional() }) } }, async (req) =>
    orgTx(app, req, 'branches.manage', async (c, ctx) => {
      const b = req.body;
      const r = await c.query(
        `UPDATE branches SET name = coalesce($3, name), code = CASE WHEN $4::boolean THEN $5 ELSE code END, address = CASE WHEN $6::boolean THEN $7 ELSE address END,
                province = CASE WHEN $8::boolean THEN $9 ELSE province END, qr_mode = coalesce($10, qr_mode), qr_rotation_seconds = coalesce($11, qr_rotation_seconds),
                allowed_networks = coalesce($12::cidr[], allowed_networks), status = coalesce($13, status)
          WHERE org_id = $1 AND id = $2 RETURNING id`,
        [ctx.orgId, req.params.id, b.name ?? null, b.code !== undefined, b.code ?? null, b.address !== undefined, b.address ?? null, b.province !== undefined, b.province ?? null, b.qrMode ?? null, b.qrRotationSeconds ?? null, b.allowedNetworks ?? null, b.status ?? null],
      );
      if (!r.rowCount) throw notFound('Branch');
      if (b.locations) {
        await c.query('DELETE FROM branch_locations WHERE org_id = $1 AND branch_id = $2', [ctx.orgId, req.params.id]);
        for (const l of b.locations) {
          await c.query('INSERT INTO branch_locations (org_id, branch_id, name, lat, lng, radius_m) VALUES ($1,$2,$3,$4,$5,$6)', [ctx.orgId, req.params.id, l.name, l.lat, l.lng, l.radiusM]);
        }
      }
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'branch.updated', targetType: 'branch', targetId: req.params.id, meta: { fields: Object.keys(b) } });
      return { ok: true };
    }),
  );

  /** Current dynamic QR for an office display (requires branch management permission; the display page polls this). */
  app.get('/branches/:id/qr', { schema: { tags: ['structure'], params: id, querystring: z.object({ kind: z.enum(['dynamic', 'static']).default('dynamic') }) } }, async (req) =>
    orgTx(app, req, 'branches.manage', async (c, ctx) => {
      const br = (await c.query('SELECT id, name, qr_secret, qr_mode, qr_rotation_seconds, qr_static_version FROM branches WHERE org_id = $1 AND id = $2', [ctx.orgId, req.params.id])).rows[0];
      if (!br) throw notFound('Branch');
      if (br.qr_mode === 'disabled') throw badRequest('qr_disabled', 'QR attendance is disabled for this branch');
      if (req.query.kind === 'static' || br.qr_mode === 'static') {
        return { kind: 'static', token: createStaticQr(hmacSha256, br.qr_secret, br.id, br.qr_static_version, nonce(12)), branch: br.name, expiresAt: null, note: 'Static QR codes require GPS verification in addition to the scan.' };
      }
      const now = app.deps.now();
      const q = createDynamicQr(hmacSha256, br.qr_secret, br.id, now, { rotationSeconds: br.qr_rotation_seconds }, nonce(12));
      return { kind: 'dynamic', token: q.token, branch: br.name, expiresAt: q.expiresAt, rotationSeconds: br.qr_rotation_seconds };
    }),
  );

  /** Rotate the QR secret (invalidates all printed static codes and any leaked dynamic codes). */
  app.post('/branches/:id/qr/rotate', { schema: { tags: ['structure'], params: id } }, async (req) =>
    orgTx(app, req, 'branches.manage', async (c, ctx) => {
      const r = await c.query('UPDATE branches SET qr_secret = $3, qr_static_version = qr_static_version + 1 WHERE org_id = $1 AND id = $2 RETURNING qr_static_version', [ctx.orgId, req.params.id, randomToken(32)]);
      if (!r.rowCount) throw notFound('Branch');
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'branch.qr_rotated', targetType: 'branch', targetId: req.params.id });
      return { staticVersion: r.rows[0].qr_static_version };
    }),
  );

  // ---------------------------------------------------------------- departments & teams
  app.get('/departments', { schema: { tags: ['structure'] } }, async (req) =>
    orgTx(app, req, null, async (c, ctx) => {
      const { rows } = await c.query(
        `SELECT d.id, d.name, d.parent_id, (SELECT count(*)::int FROM employees e WHERE e.department_id = d.id AND e.status = 'active') AS employee_count
           FROM departments d WHERE d.org_id = $1 ORDER BY d.name`,
        [ctx.orgId],
      );
      return { departments: camelAll(rows) };
    }),
  );

  app.post('/departments', { schema: { tags: ['structure'], body: z.object({ name: z.string().trim().min(1).max(120), parentId: z.string().uuid().nullable().optional() }) } }, async (req, reply) =>
    orgTx(app, req, 'departments.manage', async (c, ctx) => {
      const { rows } = await c.query('INSERT INTO departments (org_id, name, parent_id) VALUES ($1,$2,$3) RETURNING *', [ctx.orgId, req.body.name, req.body.parentId ?? null]);
      return withStatus(reply, 201, camel(rows[0]));
    }),
  );

  app.patch('/departments/:id', { schema: { tags: ['structure'], params: id, body: z.object({ name: z.string().trim().min(1).max(120) }) } }, async (req) =>
    orgTx(app, req, 'departments.manage', async (c, ctx) => {
      const r = await c.query('UPDATE departments SET name = $3 WHERE org_id = $1 AND id = $2', [ctx.orgId, req.params.id, req.body.name]);
      if (!r.rowCount) throw notFound('Department');
      return { ok: true };
    }),
  );

  app.delete('/departments/:id', { schema: { tags: ['structure'], params: id } }, async (req) =>
    orgTx(app, req, 'departments.manage', async (c, ctx) => {
      const used = (await c.query('SELECT count(*)::int AS n FROM employees WHERE org_id = $1 AND department_id = $2', [ctx.orgId, req.params.id])).rows[0].n;
      if (used) throw badRequest('department_in_use', `Move the ${used} employee(s) in this department first`);
      await c.query('DELETE FROM departments WHERE org_id = $1 AND id = $2', [ctx.orgId, req.params.id]);
      return { ok: true };
    }),
  );

  app.get('/teams', { schema: { tags: ['structure'] } }, async (req) =>
    orgTx(app, req, null, async (c, ctx) => {
      const { rows } = await c.query(
        `SELECT t.id, t.name, t.department_id, t.branch_id, (SELECT count(*)::int FROM employees e WHERE e.team_id = t.id AND e.status = 'active') AS employee_count
           FROM teams t WHERE t.org_id = $1 ORDER BY t.name`,
        [ctx.orgId],
      );
      return { teams: camelAll(rows) };
    }),
  );

  app.post('/teams', { schema: { tags: ['structure'], body: z.object({ name: z.string().trim().min(1).max(120), departmentId: z.string().uuid().nullable().optional(), branchId: z.string().uuid().nullable().optional() }) } }, async (req, reply) =>
    orgTx(app, req, 'departments.manage', async (c, ctx) => {
      const { rows } = await c.query('INSERT INTO teams (org_id, name, department_id, branch_id) VALUES ($1,$2,$3,$4) RETURNING *', [ctx.orgId, req.body.name, req.body.departmentId ?? null, req.body.branchId ?? null]);
      return withStatus(reply, 201, camel(rows[0]));
    }),
  );

  app.delete('/teams/:id', { schema: { tags: ['structure'], params: id } }, async (req) =>
    orgTx(app, req, 'departments.manage', async (c, ctx) => {
      await c.query('UPDATE employees SET team_id = NULL WHERE org_id = $1 AND team_id = $2', [ctx.orgId, req.params.id]);
      await c.query('DELETE FROM teams WHERE org_id = $1 AND id = $2', [ctx.orgId, req.params.id]);
      return { ok: true };
    }),
  );
};
