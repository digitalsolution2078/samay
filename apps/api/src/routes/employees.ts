import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { bsToDateKey, isValidBs, normalizePhone, parseNumericDate, toCsv } from '@samay/core';
import { camel, camelAll } from '../db/pool';
import { orgTx, pageParams, withStatus } from '../lib/tx';
import { can, employeeInScope, employeeScope } from '../lib/context';
import { audit, emitWebhook } from '../lib/audit';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { parseCsv } from '../lib/csv';
import { assertCanAddEmployees } from '../services/orgs';

const id = z.object({ id: z.string().uuid() });
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const employeeType = z.enum(['full_time', 'part_time', 'contract', 'intern', 'temporary']);
const workingMode = z.enum(['office', 'remote', 'field']);

const employeeBody = z.object({
  employeeCode: z.string().trim().min(1).max(30),
  fullName: z.string().trim().min(1).max(120),
  photoUrl: z.string().url().max(500).nullable().optional(),
  phone: z.string().max(20).nullable().optional(),
  email: z.string().email().max(254).nullable().optional(),
  designation: z.string().max(100).nullable().optional(),
  departmentId: z.string().uuid().nullable().optional(),
  branchId: z.string().uuid().nullable().optional(),
  teamId: z.string().uuid().nullable().optional(),
  managerId: z.string().uuid().nullable().optional(),
  employmentType: employeeType.default('full_time'),
  joiningDate: dateKey.nullable().optional(),
  workingMode: workingMode.default('office'),
  shiftId: z.string().uuid().nullable().optional(),
  attendancePolicyId: z.string().uuid().nullable().optional(),
  emergencyContact: z.object({ name: z.string().max(120), relation: z.string().max(60).optional(), phone: z.string().max(20) }).nullable().optional(),
});

const COLS: Record<string, string> = {
  employeeCode: 'employee_code', fullName: 'full_name', photoUrl: 'photo_url', phone: 'phone', email: 'email', designation: 'designation',
  departmentId: 'department_id', branchId: 'branch_id', teamId: 'team_id', managerId: 'manager_id', employmentType: 'employment_type',
  joiningDate: 'joining_date', workingMode: 'working_mode', shiftId: 'shift_id', attendancePolicyId: 'attendance_policy_id', emergencyContact: 'emergency_contact',
};

const SENSITIVE = ['emergency_contact'];

export const employeeRoutes: FastifyPluginAsyncZod = async (app) => {
  const view = (row: Record<string, unknown>, sensitive: boolean) => {
    const r = { ...row };
    if (!sensitive) for (const k of SENSITIVE) delete r[k];
    return camel(r);
  };

  app.get('/employees', {
    schema: {
      tags: ['employees'],
      querystring: z.object({
        q: z.string().max(100).optional(),
        status: z.enum(['active', 'inactive', 'terminated', 'all']).default('active'),
        branchId: z.string().uuid().optional(),
        departmentId: z.string().uuid().optional(),
        teamId: z.string().uuid().optional(),
        workingMode: workingMode.optional(),
        employmentType: employeeType.optional(),
        designation: z.string().max(100).optional(),
        page: z.coerce.number().int().min(1).optional(),
        pageSize: z.coerce.number().int().min(1).max(200).optional(),
      }),
    },
  }, async (req) =>
    orgTx(app, req, 'employees.read', async (c, ctx) => {
      const q = req.query;
      const params: unknown[] = [ctx.orgId];
      const where = ['e.org_id = $1', employeeScope(ctx, 'e', params)];
      const add = (sql: string, v: unknown) => {
        params.push(v);
        where.push(sql.replace('?', `$${params.length}`));
      };
      if (q.status !== 'all') add('e.status = ?', q.status);
      if (q.branchId) add('e.branch_id = ?', q.branchId);
      if (q.departmentId) add('e.department_id = ?', q.departmentId);
      if (q.teamId) add('e.team_id = ?', q.teamId);
      if (q.workingMode) add('e.working_mode = ?', q.workingMode);
      if (q.employmentType) add('e.employment_type = ?', q.employmentType);
      if (q.designation) add('e.designation ILIKE ?', `%${q.designation}%`);
      if (q.q) add("(e.full_name ILIKE ? OR e.employee_code ILIKE $X OR e.email ILIKE $X OR e.phone ILIKE $X)".replace(/\$X/g, `$${params.length + 1}`), `%${q.q.replace(/[%_]/g, '\\$&')}%`);
      const pg = pageParams(q);
      const total = (await c.query(`SELECT count(*)::int AS n FROM employees e WHERE ${where.join(' AND ')}`, params)).rows[0].n;
      const { rows } = await c.query(
        `SELECT e.id, e.employee_code, e.full_name, e.photo_url, e.phone, e.email, e.designation, e.department_id, d.name AS department_name,
                e.branch_id, b.name AS branch_name, e.team_id, t.name AS team_name, e.manager_id, e.employment_type, e.joining_date, e.status,
                e.working_mode, e.shift_id, s.name AS shift_name, e.user_id IS NOT NULL AS has_account
           FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN branches b ON b.id = e.branch_id
           LEFT JOIN teams t ON t.id = e.team_id LEFT JOIN shifts s ON s.id = e.shift_id
          WHERE ${where.join(' AND ')} ORDER BY e.full_name LIMIT ${pg.limit} OFFSET ${pg.offset}`,
        params,
      );
      return { employees: camelAll(rows), total, page: pg.page, pageSize: pg.pageSize };
    }),
  );

  app.get('/employees/:id', { schema: { tags: ['employees'], params: id } }, async (req) =>
    orgTx(app, req, null, async (c, ctx) => {
      const e = (await c.query('SELECT * FROM employees WHERE org_id = $1 AND id = $2', [ctx.orgId, req.params.id])).rows[0];
      if (!e) throw notFound('Employee');
      const isSelf = e.id === ctx.employeeId;
      if (!isSelf && !(can(ctx, 'employees.read') && employeeInScope(ctx, e))) throw notFound('Employee');
      const history = (await c.query('SELECT kind, from_value, to_value, effective_date, created_at FROM employee_history WHERE org_id = $1 AND employee_id = $2 ORDER BY created_at DESC LIMIT 50', [ctx.orgId, e.id])).rows;
      return { employee: view(e, isSelf || can(ctx, 'employees.sensitive.read')), history: camelAll(history) };
    }),
  );

  app.post('/employees', { schema: { tags: ['employees'], body: employeeBody } }, async (req, reply) =>
    orgTx(app, req, 'employees.manage', async (c, ctx) => {
      await assertCanAddEmployees(c, ctx.orgId, 1);
      const b = { ...req.body };
      if (b.phone) {
        const p = normalizePhone(b.phone);
        if (!p) throw badRequest('invalid_phone', 'Enter a valid mobile number');
        b.phone = p.e164;
      }
      if (!b.attendancePolicyId) b.attendancePolicyId = (await c.query('SELECT id FROM attendance_policies WHERE org_id = $1 AND is_default', [ctx.orgId])).rows[0]?.id;
      // Default to the organization's first active shift unless explicitly set (null = no fixed schedule).
      if (b.shiftId === undefined) b.shiftId = (await c.query('SELECT id FROM shifts WHERE org_id = $1 AND archived_at IS NULL ORDER BY created_at LIMIT 1', [ctx.orgId])).rows[0]?.id ?? null;
      const cols = ['org_id'];
      const vals: unknown[] = [ctx.orgId];
      for (const [k, col] of Object.entries(COLS)) {
        const v = (b as Record<string, unknown>)[k];
        if (v !== undefined) {
          cols.push(col);
          vals.push(v);
        }
      }
      const { rows } = await c.query(`INSERT INTO employees (${cols.join(',')}) VALUES (${vals.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, vals);
      await c.query("INSERT INTO employee_history (org_id, employee_id, kind, to_value, created_by) VALUES ($1,$2,'created',$3,$4)", [ctx.orgId, rows[0].id, { branchId: b.branchId, designation: b.designation }, ctx.userId]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'employee.created', targetType: 'employee', targetId: rows[0].id });
      await emitWebhook(c, ctx.orgId, 'employee.created', { employeeId: rows[0].id, employeeCode: rows[0].employee_code, fullName: rows[0].full_name });
      return withStatus(reply, 201, view(rows[0], true));
    }),
  );

  app.patch('/employees/:id', { schema: { tags: ['employees'], params: id, body: employeeBody.partial().omit({ employmentType: true, workingMode: true }).extend({ employmentType: employeeType.optional(), workingMode: workingMode.optional() }) } }, async (req) =>
    orgTx(app, req, 'employees.manage', async (c, ctx) => {
      const before = (await c.query('SELECT * FROM employees WHERE org_id = $1 AND id = $2 FOR UPDATE', [ctx.orgId, req.params.id])).rows[0];
      if (!before || !employeeInScope(ctx, before)) throw notFound('Employee');
      const b = { ...req.body };
      if (b.phone) {
        const p = normalizePhone(b.phone);
        if (!p) throw badRequest('invalid_phone', 'Enter a valid mobile number');
        b.phone = p.e164;
      }
      if (b.managerId && b.managerId === req.params.id) throw badRequest('invalid_manager', 'An employee cannot report to themselves');
      const sets: string[] = [];
      const params: unknown[] = [ctx.orgId, req.params.id];
      for (const [k, col] of Object.entries(COLS)) {
        const v = (b as Record<string, unknown>)[k];
        if (v !== undefined) {
          params.push(v);
          sets.push(`${col} = $${params.length}`);
        }
      }
      if (!sets.length) return { ok: true };
      const { rows } = await c.query(`UPDATE employees SET ${sets.join(', ')} WHERE org_id = $1 AND id = $2 RETURNING *`, params);
      const after = rows[0];
      if (before.branch_id !== after.branch_id) {
        await c.query("INSERT INTO employee_history (org_id, employee_id, kind, from_value, to_value, created_by) VALUES ($1,$2,'transfer',$3,$4,$5)", [ctx.orgId, after.id, { branchId: before.branch_id }, { branchId: after.branch_id }, ctx.userId]);
      }
      if (before.designation !== after.designation) {
        await c.query("INSERT INTO employee_history (org_id, employee_id, kind, from_value, to_value, created_by) VALUES ($1,$2,'promotion',$3,$4,$5)", [ctx.orgId, after.id, { designation: before.designation }, { designation: after.designation }, ctx.userId]);
      }
      if (before.shift_id !== after.shift_id) {
        await c.query("INSERT INTO employee_history (org_id, employee_id, kind, from_value, to_value, created_by) VALUES ($1,$2,'shift',$3,$4,$5)", [ctx.orgId, after.id, { shiftId: before.shift_id }, { shiftId: after.shift_id }, ctx.userId]);
      }
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'employee.updated', targetType: 'employee', targetId: after.id, meta: { fields: Object.keys(b) } });
      await emitWebhook(c, ctx.orgId, 'employee.updated', { employeeId: after.id, fields: Object.keys(b) });
      return view(after, true);
    }),
  );

  /** Offboarding / reactivation. Records are never deleted; deactivated employees stop counting toward plan limits. */
  app.post('/employees/:id/status', { schema: { tags: ['employees'], params: id, body: z.object({ status: z.enum(['active', 'inactive', 'terminated']), effectiveDate: dateKey.optional(), reason: z.string().max(300).optional() }) } }, async (req) =>
    orgTx(app, req, 'employees.manage', async (c, ctx) => {
      const e = (await c.query('SELECT * FROM employees WHERE org_id = $1 AND id = $2 FOR UPDATE', [ctx.orgId, req.params.id])).rows[0];
      if (!e || !employeeInScope(ctx, e)) throw notFound('Employee');
      if (e.id === ctx.employeeId && req.body.status !== 'active') throw forbidden('You cannot deactivate yourself');
      if (req.body.status === 'active' && e.status !== 'active') await assertCanAddEmployees(c, ctx.orgId, 1);
      await c.query(`UPDATE employees SET status = $3, deactivated_at = CASE WHEN $3 = 'active' THEN NULL ELSE coalesce($4::date::timestamptz, now()) END WHERE org_id = $1 AND id = $2`, [
        ctx.orgId,
        e.id,
        req.body.status,
        req.body.effectiveDate ?? null,
      ]);
      if (req.body.status !== 'active' && e.user_id) {
        await c.query("UPDATE memberships SET status = 'suspended' WHERE org_id = $1 AND user_id = $2 AND role_id IN (SELECT id FROM roles WHERE org_id = $1 AND key <> 'owner')", [ctx.orgId, e.user_id]);
      } else if (req.body.status === 'active' && e.user_id) {
        await c.query("UPDATE memberships SET status = 'active' WHERE org_id = $1 AND user_id = $2 AND status = 'suspended'", [ctx.orgId, e.user_id]);
      }
      await c.query("INSERT INTO employee_history (org_id, employee_id, kind, from_value, to_value, effective_date, created_by) VALUES ($1,$2,'status',$3,$4,coalesce($5::date, current_date),$6)", [
        ctx.orgId,
        e.id,
        { status: e.status },
        { status: req.body.status, reason: req.body.reason },
        req.body.effectiveDate ?? null,
        ctx.userId,
      ]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: `employee.${req.body.status}`, targetType: 'employee', targetId: e.id });
      if (req.body.status !== 'active') await emitWebhook(c, ctx.orgId, 'employee.deactivated', { employeeId: e.id, status: req.body.status });
      return { ok: true };
    }),
  );

  // ---- CSV import: preview validates everything; commit is all-or-nothing.
  app.post('/employees/import', {
    bodyLimit: 5 * 1024 * 1024,
    schema: { tags: ['employees'], body: z.object({ csv: z.string().min(1).max(5_000_000), commit: z.boolean().default(false) }) },
  }, async (req) =>
    orgTx(app, req, 'employees.manage', async (c, ctx) => {
      let table: string[][];
      try {
        table = parseCsv(req.body.csv, 5000);
      } catch (e) {
        throw badRequest('csv_invalid', (e as Error).message);
      }
      if (table.length < 2) throw badRequest('csv_empty', 'The file has no data rows');
      const header = table[0]!.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
      const idx = (n: string) => header.indexOf(n);
      for (const req_ of ['employee_code', 'full_name']) if (idx(req_) < 0) throw badRequest('csv_missing_column', `Missing required column: ${req_}`);

      const [branches, departments, existing] = await Promise.all([
        c.query('SELECT id, lower(name) AS name, lower(coalesce(code, \'\')) AS code FROM branches WHERE org_id = $1', [ctx.orgId]),
        c.query('SELECT id, lower(name) AS name FROM departments WHERE org_id = $1', [ctx.orgId]),
        c.query('SELECT lower(employee_code) AS code, lower(email) AS email, phone FROM employees WHERE org_id = $1', [ctx.orgId]),
      ]);
      const existingCodes = new Set(existing.rows.map((r) => r.code));
      const existingEmails = new Set(existing.rows.map((r) => r.email).filter(Boolean));
      const existingPhones = new Set(existing.rows.map((r) => r.phone).filter(Boolean));
      const seenCodes = new Set<string>();
      const seenEmails = new Set<string>();
      const seenPhones = new Set<string>();
      const newDepartments = new Set<string>();

      const rows = table.slice(1).map((cells, i) => {
        const get = (n: string) => (idx(n) >= 0 ? (cells[idx(n)] ?? '').trim() : '');
        const errors: string[] = [];
        const warnings: string[] = [];
        const code = get('employee_code');
        const name = get('full_name');
        if (!code) errors.push('employee_code is required');
        if (!name) errors.push('full_name is required');
        if (code && (existingCodes.has(code.toLowerCase()) || seenCodes.has(code.toLowerCase()))) errors.push(`Duplicate employee_code ${code}`);
        seenCodes.add(code.toLowerCase());
        const email = get('email').toLowerCase() || null;
        if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.push('Invalid email');
        if (email && (existingEmails.has(email) || seenEmails.has(email))) warnings.push('Email already used by another employee');
        if (email) seenEmails.add(email);
        let phone: string | null = null;
        if (get('phone')) {
          phone = normalizePhone(get('phone'))?.e164 ?? null;
          if (!phone) errors.push('Invalid phone number');
          else if (existingPhones.has(phone) || seenPhones.has(phone)) warnings.push('Phone already used by another employee');
          if (phone) seenPhones.add(phone);
        }
        let joiningDate: string | null = null;
        if (get('joining_date')) {
          const d = get('joining_date');
          if (/^\d{4}-\d{2}-\d{2}$/.test(d)) joiningDate = d;
          else errors.push('joining_date must be YYYY-MM-DD (AD)');
        } else if (get('joining_date_bs')) {
          const p = parseNumericDate(get('joining_date_bs'));
          if (p && isValidBs(p)) joiningDate = bsToDateKey(p);
          else errors.push('joining_date_bs is not a valid BS date (YYYY-MM-DD)');
        }
        const branchName = get('branch').toLowerCase();
        const branch = branchName ? branches.rows.find((b) => b.name === branchName || b.code === branchName) : undefined;
        if (branchName && !branch) errors.push(`Unknown branch "${get('branch')}"`);
        const deptName = get('department').toLowerCase();
        const dept = deptName ? departments.rows.find((d) => d.name === deptName) : undefined;
        if (deptName && !dept) {
          warnings.push(`Department "${get('department')}" will be created`);
          newDepartments.add(get('department'));
        }
        const type = get('employment_type') || 'full_time';
        if (!employeeType.safeParse(type).success) errors.push('employment_type must be full_time, part_time, contract, intern or temporary');
        const mode = get('working_mode') || 'office';
        if (!workingMode.safeParse(mode).success) errors.push('working_mode must be office, remote or field');
        return {
          line: i + 2,
          data: { employeeCode: code, fullName: name, email, phone, designation: get('designation') || null, branchId: branch?.id ?? null, departmentId: dept?.id ?? null, departmentName: deptName ? get('department') : null, employmentType: type, workingMode: mode, joiningDate },
          errors,
          warnings,
        };
      });

      const valid = rows.filter((r) => r.errors.length === 0);
      const summary = { total: rows.length, valid: valid.length, invalid: rows.length - valid.length, newDepartments: [...newDepartments] };
      if (!req.body.commit) return { committed: false, summary, rows };
      if (summary.invalid > 0) throw badRequest('import_has_errors', 'Fix all errors before importing', { summary, rows: rows.filter((r) => r.errors.length) });
      await assertCanAddEmployees(c, ctx.orgId, valid.length);
      const deptIds = new Map<string, string>();
      for (const name of newDepartments) {
        const { rows: d } = await c.query('INSERT INTO departments (org_id, name) VALUES ($1,$2) ON CONFLICT (org_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING id', [ctx.orgId, name]);
        deptIds.set(name.toLowerCase(), d[0].id);
      }
      const policy = (await c.query('SELECT id FROM attendance_policies WHERE org_id = $1 AND is_default', [ctx.orgId])).rows[0]?.id ?? null;
      const shift = (await c.query('SELECT id FROM shifts WHERE org_id = $1 AND archived_at IS NULL ORDER BY created_at LIMIT 1', [ctx.orgId])).rows[0]?.id ?? null;
      for (const r of valid) {
        const d = r.data;
        await c.query(
          `INSERT INTO employees (org_id, employee_code, full_name, email, phone, designation, branch_id, department_id, employment_type, working_mode, joining_date, attendance_policy_id, shift_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [ctx.orgId, d.employeeCode, d.fullName, d.email, d.phone, d.designation, d.branchId, d.departmentId ?? (d.departmentName ? deptIds.get(d.departmentName.toLowerCase()) : null), d.employmentType, d.workingMode, d.joiningDate, policy, shift],
        );
      }
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'employee.imported', meta: { count: valid.length } });
      return { committed: true, summary };
    }),
  );

  app.get('/employees/export.csv', { schema: { tags: ['employees'], querystring: z.object({ status: z.enum(['active', 'inactive', 'terminated', 'all']).default('all') }) } }, async (req, reply) =>
    orgTx(app, req, ['org.export', 'reports.read'], async (c, ctx) => {
      const params: unknown[] = [ctx.orgId];
      const scope = employeeScope(ctx, 'e', params);
      const statusSql = req.query.status === 'all' ? '' : (params.push(req.query.status), `AND e.status = $${params.length}`);
      const { rows } = await c.query(
        `SELECT e.employee_code, e.full_name, e.email, e.phone, e.designation, d.name AS department, b.name AS branch, t.name AS team, e.employment_type, e.working_mode, e.joining_date, e.status
           FROM employees e LEFT JOIN departments d ON d.id = e.department_id LEFT JOIN branches b ON b.id = e.branch_id LEFT JOIN teams t ON t.id = e.team_id
          WHERE e.org_id = $1 AND ${scope} ${statusSql} ORDER BY e.employee_code`,
        params,
      );
      const headers = ['employee_code', 'full_name', 'email', 'phone', 'designation', 'department', 'branch', 'team', 'employment_type', 'working_mode', 'joining_date', 'status'];
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'employee.exported', meta: { count: rows.length } });
      reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="employees.csv"');
      return toCsv(headers, rows.map((r) => headers.map((h) => r[h])));
    }),
  );

  // ---- devices bound to an employee (device restriction)
  app.get('/employees/:id/devices', { schema: { tags: ['employees'], params: id } }, async (req) =>
    orgTx(app, req, 'employees.manage', async (c, ctx) => {
      const { rows } = await c.query('SELECT id, device_id, platform, model, registered_at, revoked_at FROM employee_devices WHERE org_id = $1 AND employee_id = $2 ORDER BY registered_at DESC', [ctx.orgId, req.params.id]);
      return { devices: camelAll(rows) };
    }),
  );

  app.delete('/employees/:id/devices/:deviceRowId', { schema: { tags: ['employees'], params: z.object({ id: z.string().uuid(), deviceRowId: z.string().uuid() }) } }, async (req) =>
    orgTx(app, req, 'employees.manage', async (c, ctx) => {
      await c.query('UPDATE employee_devices SET revoked_at = now() WHERE org_id = $1 AND employee_id = $2 AND id = $3', [ctx.orgId, req.params.id, req.params.deviceRowId]);
      await audit(c, { orgId: ctx.orgId, actorUserId: ctx.userId, action: 'employee.device_revoked', targetType: 'employee', targetId: req.params.id });
      return { ok: true };
    }),
  );
};
