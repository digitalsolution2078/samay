import type { FastifyRequest } from 'fastify';
import type { Permission, RoleScope } from '@samay/core';
import { type Db, withOrg } from '../db/pool';
import { forbidden, unauthorized, AppError } from './errors';

export interface UserAuth {
  kind: 'user';
  userId: string;
  sessionId: string;
  platformRole: 'super_admin' | 'support' | 'billing' | null;
}
export interface ApiKeyAuth {
  kind: 'api_key';
  keyId: string;
  orgId: string;
  scopes: string[];
  createdBy: string;
}
export type Auth = UserAuth | ApiKeyAuth;

export interface OrgInfo {
  name: string;
  timezone: string;
  weeklyOff: number[];
  status: string;
  defaultCalendar: string;
  province: string | null;
  settings: Record<string, unknown>;
}

export interface OrgContext {
  orgId: string;
  userId: string;
  membershipId: string | null;
  roleKey: string;
  permissions: Set<string>;
  scope: RoleScope;
  employeeId: string | null;
  branchIds: string[];
  teamIds: string[];
  org: OrgInfo;
  viaApiKey: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: Auth | null;
    orgCtx?: OrgContext;
  }
}

export function requireUser(req: FastifyRequest): UserAuth {
  if (!req.auth || req.auth.kind !== 'user') throw unauthorized();
  return req.auth;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID_RE.test(s);

const orgInfo = (r: Record<string, any>): OrgInfo => ({
  name: r.name,
  timezone: r.timezone,
  weeklyOff: r.weekly_off,
  status: r.org_status ?? r.status,
  defaultCalendar: r.default_calendar,
  province: r.province,
  settings: r.settings ?? {},
});

/** Resolve the active organization from X-Org-Id and verify membership. Never trusts the client beyond the id. */
export async function orgContext(req: FastifyRequest, db: Db): Promise<OrgContext> {
  if (req.orgCtx) return req.orgCtx;
  if (!req.auth) throw unauthorized();
  if (req.auth.kind === 'api_key') {
    const a = req.auth;
    const org = await withOrg(db, { orgId: a.orgId, userId: a.createdBy }, async (c) =>
      (await c.query('SELECT name, timezone, weekly_off, status, default_calendar, province, settings FROM organizations WHERE id = $1', [a.orgId])).rows[0],
    );
    if (!org || org.status !== 'active') throw forbidden('Organization is not active');
    req.orgCtx = {
      orgId: a.orgId,
      userId: a.createdBy,
      membershipId: null,
      roleKey: 'api_key',
      permissions: new Set(a.scopes),
      scope: 'organization',
      employeeId: null,
      branchIds: [],
      teamIds: [],
      viaApiKey: true,
      org: orgInfo(org),
    };
    return req.orgCtx;
  }
  const orgId = req.headers['x-org-id'];
  if (!isUuid(orgId)) throw new AppError(400, 'org_required', 'X-Org-Id header with a valid organization id is required');
  const userId = req.auth.userId;
  const row = await withOrg(db, { orgId, userId }, async (c) =>
    (
      await c.query(
        `SELECT m.id AS membership_id, m.status AS m_status, m.employee_id, m.scope_branch_ids, m.scope_team_ids,
                r.key AS role_key, r.permissions, r.scope,
                o.name, o.timezone, o.weekly_off, o.status AS org_status, o.default_calendar, o.province, o.settings
           FROM memberships m JOIN roles r ON r.id = m.role_id JOIN organizations o ON o.id = m.org_id
          WHERE m.org_id = $1 AND m.user_id = $2`,
        [orgId, userId],
      )
    ).rows[0],
  );
  if (!row || row.m_status !== 'active') throw forbidden('You are not a member of this organization');
  if (row.org_status !== 'active') throw new AppError(403, 'org_suspended', 'This organization is suspended. Contact SAMAY support.');
  req.orgCtx = {
    orgId,
    userId,
    membershipId: row.membership_id,
    roleKey: row.role_key,
    permissions: new Set(row.permissions),
    scope: row.scope,
    employeeId: row.employee_id,
    branchIds: row.scope_branch_ids ?? [],
    teamIds: row.scope_team_ids ?? [],
    viaApiKey: false,
    org: orgInfo(row),
  };
  return req.orgCtx;
}

export function can(ctx: OrgContext, perm: Permission): boolean {
  return ctx.permissions.has(perm);
}

export function requirePerm(ctx: OrgContext, perm: Permission): void {
  if (!can(ctx, perm)) throw forbidden();
}

/**
 * SQL predicate restricting employee rows to the caller's scope (branch/team managers, self).
 * `alias` is the employees table alias; `params` is mutated (values are always bound, never interpolated).
 */
export function employeeScope(ctx: OrgContext, alias: string, params: unknown[]): string {
  switch (ctx.scope) {
    case 'organization':
      return 'TRUE';
    case 'branches':
    case 'teams': {
      params.push(ctx.scope === 'branches' ? ctx.branchIds : ctx.teamIds);
      const col = ctx.scope === 'branches' ? 'branch_id' : 'team_id';
      const p = `$${params.length}::uuid[]`;
      params.push(ctx.employeeId);
      return `(${alias}.${col} = ANY(${p}) OR ${alias}.id = $${params.length}::uuid)`;
    }
    case 'self':
      params.push(ctx.employeeId);
      return `${alias}.id = $${params.length}::uuid`;
  }
}

/** Is this employee within the caller's management scope? */
export function employeeInScope(ctx: OrgContext, emp: { id: string; branch_id: string | null; team_id: string | null }): boolean {
  switch (ctx.scope) {
    case 'organization':
      return true;
    case 'branches':
      return emp.id === ctx.employeeId || (!!emp.branch_id && ctx.branchIds.includes(emp.branch_id));
    case 'teams':
      return emp.id === ctx.employeeId || (!!emp.team_id && ctx.teamIds.includes(emp.team_id));
    case 'self':
      return emp.id === ctx.employeeId;
  }
}
