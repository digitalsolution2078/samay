import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { DEFAULT_POLICY, SYSTEM_ROLES, type SystemRole, canAddEmployees, type FeatureKey } from '@samay/core';
import { orgCode, randomToken } from '../lib/crypto';
import { paymentRequired } from '../lib/errors';
import { audit } from '../lib/audit';

export interface CreateOrgInput {
  name: string;
  timezone: string;
  defaultCalendar: 'BS' | 'AD';
  weeklyOff: number[];
  province?: string;
  address?: string;
  phone?: string;
  email?: string;
  industry?: string;
  branch?: { name: string; lat?: number; lng?: number; radiusM?: number; address?: string };
  ownerIsEmployee: boolean;
  ownerName: string;
  ownerEmail?: string | null;
  ownerPhone?: string | null;
}

/** Leave types created for new orgs. Entitlements start at 0: statutory allowances must be configured by the org after verifying the applicable law. */
const DEFAULT_LEAVE_TYPES = [
  { code: 'annual', name: 'Annual / Home leave', ne: 'घर बिदा', paid: true },
  { code: 'sick', name: 'Sick leave', ne: 'बिरामी बिदा', paid: true },
  { code: 'casual', name: 'Casual leave', ne: 'भैपरी बिदा', paid: true },
  { code: 'maternity', name: 'Maternity leave', ne: 'प्रसूति बिदा', paid: true },
  { code: 'paternity', name: 'Paternity leave', ne: 'प्रसूति स्याहार बिदा', paid: true },
  { code: 'compensatory', name: 'Compensatory leave', ne: 'सट्टा बिदा', paid: true },
  { code: 'emergency', name: 'Emergency leave', ne: 'आकस्मिक बिदा', paid: true },
  { code: 'unpaid', name: 'Unpaid leave', ne: 'बेतलबी बिदा', paid: false },
];

export async function createOrganization(c: PoolClient, userId: string, input: CreateOrgInput, ip?: string): Promise<{ orgId: string; code: string }> {
  const orgId = randomUUID();
  const code = orgCode();
  await c.query("SELECT set_config('app.org_id', $1, true)", [orgId]);
  await c.query(
    `INSERT INTO organizations (id, name, code, timezone, default_calendar, weekly_off, province, address, phone, email, industry, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [orgId, input.name, code, input.timezone, input.defaultCalendar, input.weeklyOff, input.province ?? null, input.address ?? null, input.phone ?? null, input.email ?? null, input.industry ?? null, userId],
  );

  const roleIds: Partial<Record<SystemRole, string>> = {};
  for (const [key, r] of Object.entries(SYSTEM_ROLES) as [SystemRole, (typeof SYSTEM_ROLES)[SystemRole]][]) {
    const { rows } = await c.query(
      'INSERT INTO roles (org_id, key, name, name_ne, is_system, scope, permissions) VALUES ($1,$2,$3,$4,true,$5,$6) RETURNING id',
      [orgId, key, r.name, r.nameNe, r.scope, r.permissions],
    );
    roleIds[key] = rows[0].id;
  }

  const { rows: pol } = await c.query("INSERT INTO attendance_policies (org_id, name, is_default) VALUES ($1, 'Standard', true) RETURNING id", [orgId]);
  await c.query('INSERT INTO attendance_policy_versions (org_id, policy_id, version, config, created_by) VALUES ($1,$2,1,$3,$4)', [orgId, pol[0].id, DEFAULT_POLICY, userId]);

  const workdays = [0, 1, 2, 3, 4, 5, 6].filter((d) => !input.weeklyOff.includes(d));
  const { rows: sh } = await c.query(
    `INSERT INTO shifts (org_id, name, kind, segments, workdays) VALUES ($1, 'Office hours', 'fixed', $2, $3) RETURNING id`,
    [orgId, JSON.stringify([{ start: '10:00', end: '17:00' }]), workdays],
  );

  const b = input.branch ?? { name: 'Head Office' };
  const { rows: br } = await c.query('INSERT INTO branches (org_id, name, address, province, qr_secret) VALUES ($1,$2,$3,$4,$5) RETURNING id', [
    orgId,
    b.name,
    b.address ?? input.address ?? null,
    input.province ?? null,
    randomToken(32),
  ]);
  if (b.lat !== undefined && b.lng !== undefined) {
    await c.query('INSERT INTO branch_locations (org_id, branch_id, name, lat, lng, radius_m) VALUES ($1,$2,$3,$4,$5,$6)', [orgId, br[0].id, b.name, b.lat, b.lng, b.radiusM ?? 100]);
  }

  for (const lt of DEFAULT_LEAVE_TYPES) {
    await c.query('INSERT INTO leave_types (org_id, code, name, name_ne, paid, annual_days, accrual) VALUES ($1,$2,$3,$4,$5,0,$6)', [
      orgId,
      lt.code,
      lt.name,
      lt.ne,
      lt.paid,
      lt.code === 'unpaid' ? 'none' : 'upfront',
    ]);
  }

  let employeeId: string | null = null;
  if (input.ownerIsEmployee) {
    const { rows } = await c.query(
      `INSERT INTO employees (org_id, user_id, employee_code, full_name, email, phone, designation, branch_id, shift_id, attendance_policy_id, joining_date)
       VALUES ($1,$2,'EMP-001',$3,$4,$5,'Owner',$6,$7,$8, current_date) RETURNING id`,
      [orgId, userId, input.ownerName || 'Owner', input.ownerEmail ?? null, input.ownerPhone ?? null, br[0].id, sh[0].id, pol[0].id],
    );
    employeeId = rows[0].id;
  }
  await c.query('INSERT INTO memberships (org_id, user_id, role_id, employee_id) VALUES ($1,$2,$3,$4)', [orgId, userId, roleIds.owner, employeeId]);

  const { rows: plan } = await c.query("SELECT id FROM plans WHERE code = 'free'");
  if (plan[0]) await c.query("INSERT INTO subscriptions (org_id, plan_id, status, current_period_end) VALUES ($1,$2,'active',NULL)", [orgId, plan[0].id]);

  await audit(c, { orgId, actorUserId: userId, action: 'org.created', targetType: 'organization', targetId: orgId, ip });
  return { orgId, code };
}

export interface Entitlements {
  planCode: string;
  planName: string;
  status: string;
  maxEmployees: number | null;
  maxBranches: number | null;
  features: Set<string>;
  activeEmployees: number;
  usable: boolean;
}

/** Effective entitlements. Expired paid plans fall back to Free limits for NEW additions; existing data is untouched. */
export async function entitlements(c: PoolClient, orgId: string): Promise<Entitlements> {
  const { rows } = await c.query(
    `SELECT p.code, p.name, p.max_employees, p.max_branches, s.status, s.grace_until, s.current_period_end,
            coalesce(array_agg(pf.feature) FILTER (WHERE pf.feature IS NOT NULL), '{}') AS features,
            (SELECT count(*) FROM employees e WHERE e.org_id = $1 AND e.status = 'active') AS active
       FROM subscriptions s JOIN plans p ON p.id = s.plan_id LEFT JOIN plan_features pf ON pf.plan_id = p.id
      WHERE s.org_id = $1 GROUP BY p.id, s.id`,
    [orgId],
  );
  const r = rows[0];
  if (!r) return { planCode: 'none', planName: 'None', status: 'none', maxEmployees: 0, maxBranches: 0, features: new Set(), activeEmployees: 0, usable: false };
  const usable = ['active', 'trialing', 'grace', 'past_due'].includes(r.status);
  if (!usable && r.code !== 'free') {
    const { rows: free } = await c.query(
      `SELECT p.max_employees, p.max_branches, coalesce(array_agg(pf.feature) FILTER (WHERE pf.feature IS NOT NULL), '{}') AS features
         FROM plans p LEFT JOIN plan_features pf ON pf.plan_id = p.id WHERE p.code = 'free' GROUP BY p.id`,
    );
    return { planCode: r.code, planName: r.name, status: r.status, maxEmployees: free[0]?.max_employees ?? 10, maxBranches: free[0]?.max_branches ?? 1, features: new Set(free[0]?.features ?? []), activeEmployees: r.active, usable: false };
  }
  return { planCode: r.code, planName: r.name, status: r.status, maxEmployees: r.max_employees, maxBranches: r.max_branches, features: new Set(r.features), activeEmployees: r.active, usable };
}

export async function assertCanAddEmployees(c: PoolClient, orgId: string, count: number): Promise<void> {
  const e = await entitlements(c, orgId);
  const check = canAddEmployees(e.activeEmployees, count, e.maxEmployees);
  if (!check.allowed) {
    throw paymentRequired('employee_limit_reached', `Your ${e.planName} plan allows ${e.maxEmployees} active employees. Upgrade to add more.`, {
      limit: e.maxEmployees,
      current: e.activeEmployees,
      requested: count,
    });
  }
}

export async function assertFeature(c: PoolClient, orgId: string, feature: FeatureKey): Promise<void> {
  const e = await entitlements(c, orgId);
  if (!e.features.has(feature)) throw paymentRequired('feature_not_in_plan', `This feature is not included in your ${e.planName} plan`, { feature });
}
