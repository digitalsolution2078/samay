import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ALL_PERMISSIONS, DEFAULT_ID_CARD_TEMPLATE, ID_CARD_TEMPLATES, isValidTimezone, normalizeHexColor, normalizePhone } from '@samay/core';
import { requireUser } from '../lib/context';
import { withOrg, withPlatform, camel, camelAll } from '../db/pool';
import { orgTx, withStatus } from '../lib/tx';
import { audit } from '../lib/audit';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors';
import { hashToken, orgCode, randomToken } from '../lib/crypto';
import { assertCanAddEmployees, assertFeature, createOrganization, entitlements } from '../services/orgs';
import { effectiveBranding, logoHash, MAX_LOGO_BYTES, publicLogoUrl, sniffLogo } from '../services/branding';

const weekday = z.number().int().min(0).max(6);

export const orgRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config, messenger } = app.deps;
  const pepper = config.TOKEN_PEPPER;

  app.post('/orgs', {
    config: { rateLimit: { max: 5, timeWindow: '1 hour' } },
    schema: {
      tags: ['organizations'],
      body: z.object({
        name: z.string().trim().min(2).max(120),
        timezone: z.string().default('Asia/Kathmandu'),
        defaultCalendar: z.enum(['BS', 'AD']).default('BS'),
        weeklyOff: z.array(weekday).max(3).default([6]),
        province: z.string().max(60).optional(),
        address: z.string().max(300).optional(),
        phone: z.string().max(20).optional(),
        email: z.string().email().optional(),
        industry: z.string().max(60).optional(),
        branch: z.object({ name: z.string().trim().min(1).max(120), address: z.string().max(300).optional(), lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional(), radiusM: z.number().int().min(10).max(5000).optional() }).optional(),
        ownerIsEmployee: z.boolean().default(true),
      }),
    },
  }, async (req, reply) => {
    const a = requireUser(req);
    if (!isValidTimezone(req.body.timezone)) throw badRequest('invalid_timezone', 'Unknown timezone');
    const u = (await db.app.query('SELECT full_name, email, phone FROM users WHERE id = $1', [a.userId])).rows[0];
    const res = await withOrg(db, { orgId: null, userId: a.userId }, (c) =>
      createOrganization(c, a.userId, { ...req.body, ownerName: u.full_name, ownerEmail: u.email, ownerPhone: u.phone }, req.ip),
    );
    await db.app.query('UPDATE user_preferences SET last_org_id = $2 WHERE user_id = $1', [a.userId, res.orgId]);
    return withStatus(reply, 201, { id: res.orgId, code: res.code });
  });

  app.get('/org', { schema: { tags: ['organizations'] } }, async (req) =>
    orgTx(app, req, 'org.read', async (c, ctx) => {
      const o = (await c.query('SELECT * FROM organizations WHERE id = $1', [ctx.orgId])).rows[0];
      const ent = await entitlements(c, ctx.orgId);
      const counts = (
        await c.query(
          `SELECT (SELECT count(*) FROM employees WHERE status = 'active')::int AS employees,
                  (SELECT count(*) FROM branches WHERE status = 'active')::int AS branches`,
        )
      ).rows[0];
      const showCode = ctx.permissions.has('members.invite');
      return {
        ...camel({ ...o, code: showCode ? o.code : undefined }),
        subscription: { planCode: ent.planCode, planName: ent.planName, status: ent.status, maxEmployees: ent.maxEmployees, maxBranches: ent.maxBranches, features: [...ent.features] },
        branding: await effectiveBranding(c, ctx.orgId, o),
        counts,
        me: { role: ctx.roleKey, permissions: [...ctx.permissions], scope: ctx.scope, employeeId: ctx.employeeId },
      };
    }),
  );

  app.patch('/org', {
    schema: {
      tags: ['organizations'],
      body: z.object({
        name: z.string().trim().min(2).max(120).optional(),
        /** Logos are uploaded with PUT /org/logo; only removal is accepted here. */
        logoUrl: z.null().optional(),
        brandColor: z.string().trim().max(7).nullable().optional(),
        idCardTemplate: z.enum(ID_CARD_TEMPLATES.map((t) => t.id) as [string, ...string[]]).optional(),
        timezone: z.string().optional(),
        defaultCalendar: z.enum(['BS', 'AD']).optional(),
        weeklyOff: z.array(weekday).max(3).optional(),
        province: z.string().max(60).nullable().optional(),
        address: z.string().max(300).nullable().optional(),
        phone: z.string().max(20).nullable().optional(),
        email: z.string().email().nullable().optional(),
        panVat: z.string().max(20).nullable().optional(),
        joinByCodeEnabled: z.boolean().optional(),
        settings: z.record(z.string(), z.unknown()).optional(),
      }),
    },
  }, async (req) =>
    orgTx(app, req, 'org.manage', async (c, ctx) => {
      const b = req.body;
      if (b.timezone && !isValidTimezone(b.timezone)) throw badRequest('invalid_timezone', 'Unknown timezone');
      const fields = b as Record<string, unknown>;
      if (b.brandColor != null) {
        const hex = normalizeHexColor(b.brandColor);
        if (!hex) throw badRequest('invalid_color', 'Brand colour must be a hex colour such as #5B2CA0');
        fields.brandColor = hex;
      }
      // Choosing a colour or a non-default card design is a paid feature; resetting to defaults is always allowed.
      if (b.brandColor != null || (b.idCardTemplate !== undefined && b.idCardTemplate !== DEFAULT_ID_CARD_TEMPLATE)) await assertFeature(c, ctx.orgId, 'branding');
      if (b.logoUrl === null) await c.query('DELETE FROM org_logos WHERE org_id = $1', [ctx.orgId]);
      const map: Record<string, string> = { name: 'name', logoUrl: 'logo_url', timezone: 'timezone', defaultCalendar: 'default_calendar', weeklyOff: 'weekly_off', province: 'province', address: 'address', phone: 'phone', email: 'email', panVat: 'pan_vat', joinByCodeEnabled: 'join_by_code_enabled', settings: 'settings', brandColor: 'brand_color', idCardTemplate: 'id_card_template' };
      const sets: string[] = [];
      const params: unknown[] = [ctx.orgId];
      for (const [k, col] of Object.entries(map)) {
        if (fields[k] !== undefined) {
          params.push(fields[k]);
          sets.push(`${col} = $${params.length}`);
        }
      }
      if (!sets.length) return { ok: true };
      await c.query(`UPDATE organizations SET ${sets.join(', ')} WHERE id = $1`, params);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'org.updated', meta: { fields: Object.keys(b) }, ip: req.ip });
      return { ok: true };
    }),
  );

  app.put('/org/logo', {
    config: { rateLimit: { max: 20, timeWindow: '1 hour' } },
    schema: {
      tags: ['organizations'],
      description: 'Upload the organization logo (PNG, JPEG or WebP, at most 256 KB, base64 encoded). Requires the branding feature.',
      body: z.object({ dataBase64: z.string().min(16).max(Math.ceil((MAX_LOGO_BYTES * 4) / 3) + 8) }),
    },
  }, async (req) =>
    orgTx(app, req, 'org.manage', async (c, ctx) => {
      await assertFeature(c, ctx.orgId, 'branding');
      const raw = req.body.dataBase64.replace(/^data:[^,]*,/, '');
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) throw badRequest('invalid_image', 'Logo must be base64 encoded');
      const buf = Buffer.from(raw, 'base64');
      if (buf.length > MAX_LOGO_BYTES) throw badRequest('image_too_large', 'Logo must be 256 KB or smaller');
      const type = sniffLogo(buf);
      if (!type) throw badRequest('invalid_image', 'Logo must be a PNG, JPEG or WebP image');
      const sha = logoHash(buf);
      await c.query(
        `INSERT INTO org_logos (org_id, content_type, data, sha256, updated_by) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (org_id) DO UPDATE SET content_type = EXCLUDED.content_type, data = EXCLUDED.data, sha256 = EXCLUDED.sha256, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [ctx.orgId, type, buf, sha, ctx.userId],
      );
      const logoUrl = publicLogoUrl(config.PUBLIC_API_URL, ctx.orgId, sha);
      await c.query('UPDATE organizations SET logo_url = $2 WHERE id = $1', [ctx.orgId, logoUrl]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'org.logo_updated', meta: { bytes: buf.length, type }, ip: req.ip });
      return { logoUrl };
    }),
  );

  app.delete('/org/logo', { schema: { tags: ['organizations'] } }, async (req) =>
    orgTx(app, req, 'org.manage', async (c, ctx) => {
      await c.query('DELETE FROM org_logos WHERE org_id = $1', [ctx.orgId]);
      await c.query('UPDATE organizations SET logo_url = NULL WHERE id = $1', [ctx.orgId]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'org.logo_removed', ip: req.ip });
      return { ok: true };
    }),
  );

  app.post('/org/code/rotate', { schema: { tags: ['organizations'] } }, async (req) =>
    orgTx(app, req, 'members.invite', async (c, ctx) => {
      const code = orgCode();
      await c.query('UPDATE organizations SET code = $2 WHERE id = $1', [ctx.orgId, code]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'org.code_rotated', ip: req.ip });
      return { code };
    }),
  );

  // ---- join by code (always requires admin approval; rate limited; codes are 40-bit random)
  app.post('/orgs/join', {
    config: { rateLimit: { max: 5, timeWindow: '15 minutes' } },
    schema: { tags: ['organizations'], body: z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6,12}$/), message: z.string().max(300).optional() }) },
  }, async (req, reply) => {
    const a = requireUser(req);
    // Narrow privileged lookup: code → org id/name only.
    const org = await withPlatform(db, async (c) => (await c.query("SELECT id, name, join_by_code_enabled FROM organizations WHERE code = $1 AND status = 'active'", [req.body.code])).rows[0]);
    if (!org || !org.join_by_code_enabled) throw notFound('Organization');
    return withOrg(db, { orgId: org.id, userId: a.userId }, async (c) => {
      const member = await c.query("SELECT 1 FROM memberships WHERE org_id = $1 AND user_id = $2 AND status = 'active'", [org.id, a.userId]);
      if (member.rowCount) throw conflict('already_member', 'You are already a member of this organization');
      const { rows } = await c.query(
        `INSERT INTO join_requests (org_id, user_id, message) VALUES ($1,$2,$3)
         ON CONFLICT (org_id, user_id) WHERE status = 'pending' DO UPDATE SET message = EXCLUDED.message RETURNING id`,
        [org.id, a.userId, req.body.message ?? null],
      );
      return withStatus(reply, 202, { requestId: rows[0].id, organization: { name: org.name }, status: 'pending' });
    });
  });

  app.get('/org/join-requests', { schema: { tags: ['organizations'] } }, async (req) =>
    orgTx(app, req, 'members.invite', async (c) => {
      const { rows } = await c.query(
        `SELECT j.id, j.message, j.created_at, u.full_name, u.email, u.phone FROM join_requests j JOIN users u ON u.id = j.user_id
          WHERE j.status = 'pending' ORDER BY j.created_at`,
      );
      return { requests: camelAll(rows) };
    }),
  );

  app.post('/org/join-requests/:id/decide', {
    schema: {
      tags: ['organizations'],
      params: z.object({ id: z.string().uuid() }),
      body: z.object({ approve: z.boolean(), roleKey: z.string().default('employee'), employeeId: z.string().uuid().optional(), createEmployee: z.object({ employeeCode: z.string().min(1).max(30), designation: z.string().max(100).optional(), branchId: z.string().uuid().optional() }).optional() }),
    },
  }, async (req) =>
    orgTx(app, req, 'members.invite', async (c, ctx) => {
      const jr = (await c.query("SELECT * FROM join_requests WHERE id = $1 AND status = 'pending' FOR UPDATE", [req.params.id])).rows[0];
      if (!jr) throw notFound('Join request');
      if (!req.body.approve) {
        await c.query("UPDATE join_requests SET status = 'rejected', decided_by = $2, decided_at = now() WHERE id = $1", [jr.id, ctx.userId]);
        return { status: 'rejected' };
      }
      const role = (await c.query('SELECT id, key FROM roles WHERE key = $1', [req.body.roleKey])).rows[0];
      if (!role) throw badRequest('invalid_role', 'Role not found');
      if (role.key === 'owner') throw forbidden('Use ownership transfer to add an owner');
      let employeeId = req.body.employeeId ?? null;
      if (!employeeId && req.body.createEmployee) {
        await assertCanAddEmployees(c, ctx.orgId, 1);
        const u = (await c.query('SELECT full_name, email, phone FROM users WHERE id = $1', [jr.user_id])).rows[0];
        const pol = (await c.query('SELECT id FROM attendance_policies WHERE is_default')).rows[0];
        const sh = (await c.query('SELECT id FROM shifts WHERE archived_at IS NULL ORDER BY created_at LIMIT 1')).rows[0];
        employeeId = (
          await c.query(
            `INSERT INTO employees (org_id, user_id, employee_code, full_name, email, phone, designation, branch_id, shift_id, attendance_policy_id, joining_date)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,current_date) RETURNING id`,
            [ctx.orgId, jr.user_id, req.body.createEmployee.employeeCode, u.full_name || 'Employee', u.email, u.phone, req.body.createEmployee.designation ?? null, req.body.createEmployee.branchId ?? null, sh?.id ?? null, pol?.id ?? null],
          )
        ).rows[0].id;
      } else if (employeeId) {
        const r = await c.query('UPDATE employees SET user_id = $2 WHERE id = $1 AND user_id IS NULL RETURNING id', [employeeId, jr.user_id]);
        if (!r.rowCount) throw conflict('employee_linked', 'That employee is already linked to another account');
      }
      await c.query(
        `INSERT INTO memberships (org_id, user_id, role_id, employee_id) VALUES ($1,$2,$3,$4)
         ON CONFLICT (org_id, user_id) DO UPDATE SET role_id = EXCLUDED.role_id, employee_id = EXCLUDED.employee_id, status = 'active'`,
        [ctx.orgId, jr.user_id, role.id, employeeId],
      );
      await c.query("UPDATE join_requests SET status = 'approved', decided_by = $2, decided_at = now() WHERE id = $1", [jr.id, ctx.userId]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'member.joined', targetType: 'user', targetId: jr.user_id, meta: { via: 'code', role: role.key } });
      return { status: 'approved', employeeId };
    }),
  );

  // ---- invitations (link / email / SMS / QR — the QR simply encodes the invitation link)
  app.post('/org/invitations', {
    schema: {
      tags: ['organizations'],
      body: z.object({
        email: z.string().email().optional(),
        phone: z.string().max(20).optional(),
        roleKey: z.string().default('employee'),
        employeeId: z.string().uuid().optional(),
        maxUses: z.number().int().min(1).max(500).default(1),
        expiresInDays: z.number().int().min(1).max(30).default(7),
        send: z.boolean().default(true),
      }),
    },
  }, async (req, reply) =>
    orgTx(app, req, 'members.invite', async (c, ctx) => {
      const b = req.body;
      const role = (await c.query('SELECT id, key FROM roles WHERE key = $1', [b.roleKey])).rows[0];
      if (!role) throw badRequest('invalid_role', 'Role not found');
      if (role.key === 'owner') throw forbidden('Use ownership transfer to add an owner');
      if (role.key !== 'employee' && !ctx.permissions.has('roles.manage')) throw forbidden('Only administrators with role management can invite managers');
      const phone = b.phone ? normalizePhone(b.phone)?.e164 : undefined;
      if (b.phone && !phone) throw badRequest('invalid_phone', 'Enter a valid mobile number');
      const token = randomToken(32);
      const { rows } = await c.query(
        `INSERT INTO invitations (org_id, email, phone, role_id, employee_id, token_hash, expires_at, max_uses, created_by)
         VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7), $8, $9) RETURNING id, expires_at`,
        [ctx.orgId, b.email ?? null, phone ?? null, role.id, b.employeeId ?? null, hashToken(token, pepper), b.expiresInDays, b.maxUses, ctx.userId],
      );
      const link = `${config.PUBLIC_WEB_URL}/join?invite=${token}`;
      let delivered = false;
      try {
        if (b.send && b.email) await messenger.send({ channel: 'email', to: b.email, template: 'invitation', vars: { link, org: ctx.org.name } });
        if (b.send && phone) await messenger.send({ channel: 'sms', to: phone, template: 'invitation', vars: { link, org: ctx.org.name } });
        delivered = b.send && !!(b.email || phone);
      } catch (e) {
        app.log.warn({ msg: 'invitation delivery failed', error: (e as Error).message }); // the link is still returned to share manually
      }
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'invitation.created', targetType: 'invitation', targetId: rows[0].id, meta: { role: role.key, maxUses: b.maxUses } });
      return withStatus(reply, 201, { id: rows[0].id, link, token, expiresAt: rows[0].expires_at, delivered });
    }),
  );

  app.get('/org/invitations', { schema: { tags: ['organizations'] } }, async (req) =>
    orgTx(app, req, 'members.invite', async (c) => {
      const { rows } = await c.query(
        `SELECT i.id, i.email, i.phone, r.key AS role_key, i.employee_id, i.expires_at, i.max_uses, i.use_count, i.revoked_at, i.created_at
           FROM invitations i JOIN roles r ON r.id = i.role_id ORDER BY i.created_at DESC LIMIT 200`,
      );
      return { invitations: camelAll(rows) };
    }),
  );

  app.delete('/org/invitations/:id', { schema: { tags: ['organizations'], params: z.object({ id: z.string().uuid() }) } }, async (req) =>
    orgTx(app, req, 'members.invite', async (c) => {
      await c.query('UPDATE invitations SET revoked_at = now() WHERE id = $1', [req.params.id]);
      return { ok: true };
    }),
  );

  app.get('/invitations/:token', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } }, schema: { tags: ['organizations'], security: [], params: z.object({ token: z.string().min(20).max(100) }) } }, async (req) => {
    const inv = await withPlatform(db, async (c) =>
      (
        await c.query(
          `SELECT o.name, o.logo_url, r.name AS role_name FROM invitations i JOIN organizations o ON o.id = i.org_id JOIN roles r ON r.id = i.role_id
            WHERE i.token_hash = $1 AND i.revoked_at IS NULL AND i.expires_at > now() AND i.use_count < i.max_uses AND o.status = 'active'`,
          [hashToken(req.params.token, pepper)],
        )
      ).rows[0],
    );
    if (!inv) throw notFound('Invitation');
    return { organization: { name: inv.name, logoUrl: inv.logo_url }, role: inv.role_name };
  });

  app.post('/invitations/accept', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: { tags: ['organizations'], body: z.object({ token: z.string().min(20).max(100) }) } }, async (req) => {
    const a = requireUser(req);
    const inv = await withPlatform(db, async (c) =>
      (await c.query('SELECT * FROM invitations WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now() AND use_count < max_uses', [hashToken(req.body.token, pepper)])).rows[0],
    );
    if (!inv) throw notFound('Invitation');
    return withOrg(db, { orgId: inv.org_id, userId: a.userId }, async (c) => {
      const org = (await c.query("SELECT status FROM organizations WHERE id = $1", [inv.org_id])).rows[0];
      if (org?.status !== 'active') throw new AppError(403, 'org_suspended', 'Organization is not active');
      const u = (await c.query('SELECT email, phone, email_verified_at, phone_verified_at FROM users WHERE id = $1', [a.userId])).rows[0];
      // Targeted invitations can only be accepted by the matching verified email/phone.
      if (inv.email && !(u.email?.toLowerCase() === inv.email.toLowerCase() && u.email_verified_at)) throw forbidden('This invitation was sent to a different email address. Verify that email to accept.');
      if (inv.phone && !(u.phone === inv.phone && u.phone_verified_at)) throw forbidden('This invitation was sent to a different mobile number');
      const claimed = await c.query('UPDATE invitations SET use_count = use_count + 1 WHERE id = $1 AND use_count < max_uses RETURNING id', [inv.id]);
      if (!claimed.rowCount) throw notFound('Invitation');
      let employeeId = inv.employee_id;
      if (employeeId) {
        const r = await c.query('UPDATE employees SET user_id = $2 WHERE id = $1 AND (user_id IS NULL OR user_id = $2) RETURNING id', [employeeId, a.userId]);
        if (!r.rowCount) throw conflict('employee_linked', 'This employee profile is already linked to another account');
      } else {
        employeeId = (await c.query('SELECT id FROM employees WHERE user_id = $1', [a.userId])).rows[0]?.id ?? null;
      }
      await c.query(
        `INSERT INTO memberships (org_id, user_id, role_id, employee_id) VALUES ($1,$2,$3,$4)
         ON CONFLICT (org_id, user_id) DO UPDATE SET role_id = EXCLUDED.role_id, employee_id = coalesce(EXCLUDED.employee_id, memberships.employee_id), status = 'active'`,
        [inv.org_id, a.userId, inv.role_id, employeeId],
      );
      await audit(c, { orgId: inv.org_id, actorUserId: a.userId, action: 'member.joined', targetType: 'invitation', targetId: inv.id, meta: { via: 'invitation' } });
      return { orgId: inv.org_id, employeeId };
    });
  });

  // ---- members & roles
  app.get('/org/members', { schema: { tags: ['organizations'] } }, async (req) =>
    orgTx(app, req, 'members.invite', async (c) => {
      const { rows } = await c.query(
        `SELECT m.id, m.user_id, m.status, m.employee_id, m.scope_branch_ids, m.scope_team_ids, m.created_at, r.key AS role_key, r.name AS role_name, u.full_name, u.email, u.phone
           FROM memberships m JOIN roles r ON r.id = m.role_id JOIN users u ON u.id = m.user_id WHERE m.status <> 'removed' ORDER BY u.full_name`,
      );
      return { members: camelAll(rows) };
    }),
  );

  app.patch('/org/members/:id', {
    schema: { tags: ['organizations'], params: z.object({ id: z.string().uuid() }), body: z.object({ roleKey: z.string().optional(), scopeBranchIds: z.array(z.string().uuid()).optional(), scopeTeamIds: z.array(z.string().uuid()).optional(), status: z.enum(['active', 'suspended', 'removed']).optional(), employeeId: z.string().uuid().nullable().optional() }) },
  }, async (req) =>
    orgTx(app, req, 'roles.manage', async (c, ctx) => {
      const m = (await c.query('SELECT m.*, r.key AS role_key FROM memberships m JOIN roles r ON r.id = m.role_id WHERE m.id = $1', [req.params.id])).rows[0];
      if (!m) throw notFound('Member');
      if (m.role_key === 'owner') throw forbidden('The owner can only change through ownership transfer');
      if (m.user_id === ctx.userId) throw forbidden('You cannot change your own role');
      let roleId = m.role_id;
      if (req.body.roleKey) {
        const r = (await c.query('SELECT id, key FROM roles WHERE key = $1', [req.body.roleKey])).rows[0];
        if (!r) throw badRequest('invalid_role', 'Role not found');
        if (r.key === 'owner') throw forbidden('Use ownership transfer');
        roleId = r.id;
      }
      await c.query(
        `UPDATE memberships SET role_id = $2, scope_branch_ids = coalesce($3, scope_branch_ids), scope_team_ids = coalesce($4, scope_team_ids),
                status = coalesce($5, status), employee_id = CASE WHEN $6::boolean THEN $7 ELSE employee_id END WHERE id = $1`,
        [m.id, roleId, req.body.scopeBranchIds ?? null, req.body.scopeTeamIds ?? null, req.body.status ?? null, req.body.employeeId !== undefined, req.body.employeeId ?? null],
      );
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'member.updated', targetType: 'membership', targetId: m.id, meta: req.body });
      return { ok: true };
    }),
  );

  app.post('/org/transfer-ownership', { schema: { tags: ['organizations'], body: z.object({ membershipId: z.string().uuid(), confirmOrgName: z.string() }) } }, async (req) =>
    orgTx(app, req, 'org.transfer', async (c, ctx) => {
      if (req.body.confirmOrgName.trim() !== ctx.org.name) throw badRequest('confirmation_mismatch', 'Type the organization name exactly to confirm');
      const target = (await c.query("SELECT * FROM memberships WHERE id = $1 AND status = 'active'", [req.body.membershipId])).rows[0];
      if (!target || target.user_id === ctx.userId) throw badRequest('invalid_target', 'Choose another active member');
      const roles = (await c.query("SELECT id, key FROM roles WHERE key IN ('owner','hr_admin')")).rows;
      const owner = roles.find((r) => r.key === 'owner')!.id;
      const hr = roles.find((r) => r.key === 'hr_admin')!.id;
      await c.query('UPDATE memberships SET role_id = $2 WHERE id = $1', [target.id, owner]);
      await c.query('UPDATE memberships SET role_id = $2 WHERE id = $1', [ctx.membershipId, hr]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'org.ownership_transferred', targetType: 'membership', targetId: target.id, ip: req.ip });
      return { ok: true };
    }),
  );

  app.get('/org/roles', { schema: { tags: ['organizations'] } }, async (req) =>
    orgTx(app, req, null, async (c) => {
      const { rows } = await c.query('SELECT id, key, name, name_ne, is_system, scope, permissions FROM roles ORDER BY is_system DESC, name');
      return { roles: camelAll(rows), allPermissions: ALL_PERMISSIONS };
    }),
  );

  const roleBody = z.object({
    name: z.string().trim().min(2).max(60),
    nameNe: z.string().max(60).optional(),
    scope: z.enum(['organization', 'branches', 'teams', 'self']),
    permissions: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])).max(ALL_PERMISSIONS.length),
  });

  app.post('/org/roles', { schema: { tags: ['organizations'], body: roleBody } }, async (req, reply) =>
    orgTx(app, req, 'roles.manage', async (c, ctx) => {
      // Custom roles can never grant more than the creator holds.
      const excess = req.body.permissions.filter((p) => !ctx.permissions.has(p));
      if (excess.length) throw forbidden(`You cannot grant permissions you do not have: ${excess.join(', ')}`);
      const blocked = ['org.transfer', 'billing.manage', 'roles.manage'].filter((p) => req.body.permissions.includes(p));
      if (blocked.length) throw forbidden(`Reserved for the owner: ${blocked.join(', ')}`);
      const key = `custom_${req.body.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30)}`;
      const { rows } = await c.query('INSERT INTO roles (org_id, key, name, name_ne, scope, permissions) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, key', [
        ctx.orgId,
        key,
        req.body.name,
        req.body.nameNe ?? null,
        req.body.scope,
        req.body.permissions,
      ]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'role.created', targetType: 'role', targetId: rows[0].id, meta: { permissions: req.body.permissions } });
      return withStatus(reply, 201, rows[0]);
    }),
  );

  app.patch('/org/roles/:id', { schema: { tags: ['organizations'], params: z.object({ id: z.string().uuid() }), body: roleBody.partial() } }, async (req) =>
    orgTx(app, req, 'roles.manage', async (c, ctx) => {
      const r = (await c.query('SELECT * FROM roles WHERE id = $1', [req.params.id])).rows[0];
      if (!r) throw notFound('Role');
      if (r.is_system) throw forbidden('System roles cannot be edited. Create a custom role instead.');
      const excess = (req.body.permissions ?? []).filter((p) => !ctx.permissions.has(p) || ['org.transfer', 'billing.manage', 'roles.manage'].includes(p));
      if (excess.length) throw forbidden(`Cannot grant: ${excess.join(', ')}`);
      await c.query('UPDATE roles SET name = coalesce($2, name), name_ne = coalesce($3, name_ne), scope = coalesce($4, scope), permissions = coalesce($5, permissions) WHERE id = $1', [
        r.id,
        req.body.name ?? null,
        req.body.nameNe ?? null,
        req.body.scope ?? null,
        req.body.permissions ?? null,
      ]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'role.updated', targetType: 'role', targetId: r.id, meta: req.body });
      return { ok: true };
    }),
  );

  app.get('/org/audit-logs', { schema: { tags: ['organizations'], querystring: z.object({ limit: z.coerce.number().int().min(1).max(200).default(100), before: z.coerce.number().int().optional() }) } }, async (req) =>
    orgTx(app, req, 'audit.read', async (c) => {
      const { rows } = await c.query(
        `SELECT a.id, a.actor_user_id, u.full_name AS actor_name, a.actor_kind, a.action, a.target_type, a.target_id, a.meta, a.created_at
           FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id WHERE ($2::bigint IS NULL OR a.id < $2) ORDER BY a.id DESC LIMIT $1`,
        [req.query.limit, req.query.before ?? null],
      );
      return { logs: camelAll(rows) };
    }),
  );
};
