import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import type { Permission } from '@samay/core';
import { withOrg } from '../db/pool';
import { type OrgContext, orgContext, requirePerm } from './context';
import { forbidden } from './errors';

/** Resolve org context, enforce a permission (or null = any member), and run `fn` in an RLS-scoped transaction. */
export async function orgTx<T>(
  app: FastifyInstance,
  req: FastifyRequest,
  perm: Permission | Permission[] | null,
  fn: (c: PoolClient, ctx: OrgContext) => Promise<T>,
): Promise<T> {
  const ctx = await orgContext(req, app.deps.db);
  if (Array.isArray(perm)) {
    if (!perm.some((p) => ctx.permissions.has(p))) throw forbidden();
  } else if (perm) requirePerm(ctx, perm);
  return withOrg(app.deps.db, { orgId: ctx.orgId, userId: ctx.userId }, (c) => fn(c, ctx));
}

/** Like orgTx but requires the caller to have an employee profile in the org (self-service). */
export async function selfTx<T>(app: FastifyInstance, req: FastifyRequest, fn: (c: PoolClient, ctx: OrgContext & { employeeId: string }) => Promise<T>): Promise<T> {
  const ctx = await orgContext(req, app.deps.db);
  if (!ctx.employeeId) throw forbidden('You do not have an employee profile in this organization');
  return withOrg(app.deps.db, { orgId: ctx.orgId, userId: ctx.userId }, (c) => fn(c, ctx as OrgContext & { employeeId: string }));
}

export function pageParams(q: { page?: number; pageSize?: number }) {
  const pageSize = Math.min(Math.max(q.pageSize ?? 50, 1), 200);
  const page = Math.max(q.page ?? 1, 1);
  return { limit: pageSize, offset: (page - 1) * pageSize, page, pageSize };
}

/**
 * Set the HTTP status and return the payload. Handlers must RETURN the body (never call reply.send inside a
 * transaction callback) so the response is only sent after COMMIT.
 */
export function withStatus<T>(reply: { code(c: number): unknown }, status: number, body: T): T {
  reply.code(status);
  return body;
}
