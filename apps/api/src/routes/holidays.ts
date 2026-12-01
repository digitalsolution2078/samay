import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { camel, camelAll } from '../db/pool';
import { orgTx, withStatus } from '../lib/tx';
import { can } from '../lib/context';
import { audit } from '../lib/audit';
import { badRequest, notFound } from '../lib/errors';

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const holidayBody = z.object({
  date: dateKey,
  name: z.string().trim().min(1).max(120),
  nameNe: z.string().max(120).nullable().optional(),
  kind: z.enum(['national', 'provincial', 'organization', 'branch']).default('organization'),
  branchId: z.string().uuid().nullable().optional(),
  province: z.string().max(60).nullable().optional(),
  isOptional: z.boolean().default(false),
  isWorkingDay: z.boolean().default(false),
  status: z.enum(['draft', 'published']).default('draft'),
  source: z.string().max(200).nullable().optional(),
});

export const holidayRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/holidays', { schema: { tags: ['holidays'], querystring: z.object({ from: dateKey, to: dateKey, includeDrafts: z.coerce.boolean().optional() }) } }, async (req) =>
    orgTx(app, req, null, async (c, ctx) => {
      const drafts = req.query.includeDrafts && can(ctx, 'holidays.manage');
      const { rows } = await c.query(
        `SELECT h.*, b.name AS branch_name FROM holidays h LEFT JOIN branches b ON b.id = h.branch_id
          WHERE h.org_id = $1 AND h.date BETWEEN $2 AND $3 ${drafts ? '' : "AND h.status = 'published'"} ORDER BY h.date`,
        [ctx.orgId, req.query.from, req.query.to],
      );
      return { holidays: camelAll(rows), weeklyOff: ctx.org.weeklyOff };
    }),
  );

  app.post('/holidays', { schema: { tags: ['holidays'], body: holidayBody } }, async (req, reply) =>
    orgTx(app, req, 'holidays.manage', async (c, ctx) => {
      const b = req.body;
      if (b.kind === 'branch' && !b.branchId) throw badRequest('branch_required', 'Choose the branch for a branch holiday');
      const { rows } = await c.query(
        `INSERT INTO holidays (org_id, branch_id, date, name, name_ne, kind, province, is_optional, is_working_day, status, source, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
        [ctx.orgId, b.branchId ?? null, b.date, b.name, b.nameNe ?? null, b.kind, b.province ?? null, b.isOptional, b.isWorkingDay, b.status, b.source ?? null, ctx.userId],
      );
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'holiday.created', targetType: 'holiday', targetId: rows[0].id });
      return withStatus(reply, 201, camel(rows[0]));
    }),
  );

  app.patch('/holidays/:id', { schema: { tags: ['holidays'], params: z.object({ id: z.string().uuid() }), body: holidayBody.partial() } }, async (req) =>
    orgTx(app, req, 'holidays.manage', async (c, ctx) => {
      const b = req.body;
      const map: Record<string, string> = { date: 'date', name: 'name', nameNe: 'name_ne', kind: 'kind', branchId: 'branch_id', province: 'province', isOptional: 'is_optional', isWorkingDay: 'is_working_day', status: 'status', source: 'source' };
      const sets: string[] = [];
      const params: unknown[] = [ctx.orgId, req.params.id];
      for (const [k, col] of Object.entries(map)) {
        const v = (b as Record<string, unknown>)[k];
        if (v !== undefined) sets.push(`${col} = $${params.push(v)}`);
      }
      if (!sets.length) return { ok: true };
      const r = await c.query(`UPDATE holidays SET ${sets.join(', ')} WHERE org_id = $1 AND id = $2`, params);
      if (!r.rowCount) throw notFound('Holiday');
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'holiday.updated', targetType: 'holiday', targetId: req.params.id });
      return { ok: true };
    }),
  );

  app.delete('/holidays/:id', { schema: { tags: ['holidays'], params: z.object({ id: z.string().uuid() }) } }, async (req) =>
    orgTx(app, req, 'holidays.manage', async (c, ctx) => {
      await c.query('DELETE FROM holidays WHERE org_id = $1 AND id = $2', [ctx.orgId, req.params.id]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'holiday.deleted', targetType: 'holiday', targetId: req.params.id });
      return { ok: true };
    }),
  );

  app.post('/holidays/publish', { schema: { tags: ['holidays'], body: z.object({ ids: z.array(z.string().uuid()).min(1).max(200) }) } }, async (req) =>
    orgTx(app, req, 'holidays.manage', async (c, ctx) => {
      const r = await c.query("UPDATE holidays SET status = 'published' WHERE org_id = $1 AND id = ANY($2::uuid[]) AND status = 'draft'", [ctx.orgId, req.body.ids]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'holiday.published', meta: { count: r.rowCount } });
      return { published: r.rowCount };
    }),
  );

  /** Platform-curated national/provincial catalogue (verified by SAMAY staff against official sources). */
  app.get('/holidays/catalog', { schema: { tags: ['holidays'], querystring: z.object({ from: dateKey, to: dateKey, province: z.string().max(60).optional() }) } }, async (req) =>
    orgTx(app, req, 'holidays.manage', async (c) => {
      const { rows } = await c.query(
        `SELECT id, date, name, name_ne, kind, province, is_optional, source FROM holidays
          WHERE org_id IS NULL AND status = 'published' AND date BETWEEN $1 AND $2 AND (kind = 'national' OR province = $3) ORDER BY date`,
        [req.query.from, req.query.to, req.query.province ?? null],
      );
      return { holidays: camelAll(rows) };
    }),
  );

  /** Import catalogue entries as DRAFTS so an administrator reviews them before publishing. */
  app.post('/holidays/import', { schema: { tags: ['holidays'], body: z.object({ catalogIds: z.array(z.string().uuid()).min(1).max(100) }) } }, async (req) =>
    orgTx(app, req, 'holidays.manage', async (c, ctx) => {
      const r = await c.query(
        `INSERT INTO holidays (org_id, date, name, name_ne, kind, province, is_optional, status, source, created_by)
         SELECT $1, h.date, h.name, h.name_ne, h.kind, h.province, h.is_optional, 'draft', coalesce(h.source, 'SAMAY catalogue'), $3
           FROM holidays h WHERE h.org_id IS NULL AND h.status = 'published' AND h.id = ANY($2::uuid[])
            AND NOT EXISTS (SELECT 1 FROM holidays x WHERE x.org_id = $1 AND x.date = h.date AND x.name = h.name)`,
        [ctx.orgId, req.body.catalogIds, ctx.userId],
      );
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'holiday.imported', meta: { count: r.rowCount } });
      return { imported: r.rowCount };
    }),
  );
};
