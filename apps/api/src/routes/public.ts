import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { withStatus } from '../lib/tx';
import { adToBs, bsToAd, CalendarRangeError, daysInBsMonth, bsToDateKey, weekdayOfAd, isProvisionalYear, supportedBsRange } from '@samay/core';
import { camelAll, withPlatform } from '../db/pool';
import { requireUser } from '../lib/context';
import { badRequest, notFound } from '../lib/errors';
import { effectiveBranding } from '../services/branding';

const lim = { rateLimit: { max: 30, timeWindow: '1 minute' } };

export const publicRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps;

  /** Public ID card verification: shows ONLY what is needed to confirm validity. No phone, email, attendance or internal ids. */
  app.get('/public/id-cards/:token', { config: lim, schema: { tags: ['public'], security: [], params: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/) }) } }, async (req) =>
    withPlatform(db, async (c) => {
      const r = (
        await c.query(
          `SELECT k.serial, k.valid_until, k.revoked_at, k.issued_at, e.full_name, e.designation, e.photo_url, e.status AS employee_status, o.name AS org_name, o.logo_url, o.brand_color, o.id_card_template, o.status AS org_status, k.org_id
             FROM id_cards k JOIN employees e ON e.id = k.employee_id JOIN organizations o ON o.id = k.org_id WHERE k.public_token = $1`,
          [req.params.token],
        )
      ).rows[0];
      if (!r) throw notFound('ID card');
      const expired = r.valid_until && r.valid_until < new Date().toISOString().slice(0, 10);
      const valid = !r.revoked_at && !expired && r.employee_status === 'active' && r.org_status === 'active';
      const branding = await effectiveBranding(c, r.org_id, r);
      return {
        valid,
        reason: r.revoked_at ? 'revoked' : expired ? 'expired' : r.employee_status !== 'active' ? 'employee_inactive' : r.org_status !== 'active' ? 'organization_inactive' : null,
        card: { serial: r.serial, fullName: r.full_name, designation: r.designation, photoUrl: valid ? r.photo_url : null, organization: r.org_name, logoUrl: branding.logoUrl, brandColor: branding.brandColor, issuedAt: r.issued_at, validUntil: r.valid_until },
      };
    }),
  );

  app.get('/public/certificates/:token', { config: lim, schema: { tags: ['public'], security: [], params: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/) }) } }, async (req) =>
    withPlatform(db, async (c) => {
      const r = (
        await c.query(
          `SELECT k.number, k.period_start, k.period_end, k.data, k.status, k.issued_at, k.revoked_at, k.signatory, e.full_name, e.designation, o.name AS org_name, o.logo_url
             FROM certificates k JOIN employees e ON e.id = k.employee_id JOIN organizations o ON o.id = k.org_id WHERE k.public_token = $1`,
          [req.params.token],
        )
      ).rows[0];
      if (!r) throw notFound('Certificate');
      return {
        valid: r.status === 'issued',
        notice: 'This certificate is issued by the organization named below using SAMAY. It is not a government-issued document.',
        certificate: { number: r.number, fullName: r.full_name, designation: r.designation, organization: r.org_name, logoUrl: r.logo_url, periodStart: r.period_start, periodEnd: r.period_end, summary: r.data, signatory: r.signatory, issuedAt: r.issued_at, revokedAt: r.revoked_at },
      };
    }),
  );

  /** Organization logo uploaded with PUT /org/logo. Served with a strict content type; URLs are versioned by hash. */
  app.get('/public/orgs/:id/logo', { config: { rateLimit: { max: 300, timeWindow: '1 minute' } }, schema: { tags: ['public'], security: [], params: z.object({ id: z.string().uuid() }), querystring: z.object({ v: z.string().max(64).optional() }) } }, async (req, reply) => {
    const r = (await withPlatform(db, (c) => c.query('SELECT content_type, data, sha256 FROM org_logos WHERE org_id = $1', [req.params.id]))).rows[0];
    if (!r) throw notFound('Logo');
    const versioned = req.query.v && r.sha256.startsWith(req.query.v);
    reply
      .header('content-type', r.content_type)
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox")
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('cache-control', versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=300')
      .header('etag', `"${r.sha256.slice(0, 32)}"`);
    return reply.send(r.data as Buffer);
  });

  app.get('/public/app-config', { schema: { tags: ['public'], security: [] } }, async () =>
    withPlatform(db, async (c) => {
      const versions = camelAll((await c.query('SELECT platform, min_supported, latest FROM app_versions')).rows);
      const maintenance = (await c.query("SELECT value FROM system_settings WHERE key = 'maintenance'")).rows[0]?.value ?? { enabled: false };
      const announcements = camelAll((await c.query('SELECT id, title, body, published_at FROM announcements WHERE org_id IS NULL AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 5')).rows);
      return { versions, maintenance, announcements, calendar: supportedBsRange() };
    }),
  );

  /** BS ↔ AD conversion utility (same engine as clients). */
  app.get('/calendar/convert', { schema: { tags: ['public'], security: [], querystring: z.object({ ad: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), bs: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }) } }, async (req) => {
    try {
      if (req.query.ad) {
        const [y, m, d] = req.query.ad.split('-').map(Number) as [number, number, number];
        const bs = adToBs({ year: y, month: m, day: d });
        return { ad: req.query.ad, bs: `${bs.year}-${String(bs.month).padStart(2, '0')}-${String(bs.day).padStart(2, '0')}`, provisional: bs.provisional };
      }
      if (req.query.bs) {
        const [y, m, d] = req.query.bs.split('-').map(Number) as [number, number, number];
        const ad = bsToAd({ year: y, month: m, day: d });
        return { bs: req.query.bs, ad: `${ad.year}-${String(ad.month).padStart(2, '0')}-${String(ad.day).padStart(2, '0')}`, provisional: isProvisionalYear(y) };
      }
    } catch (e) {
      if (e instanceof CalendarRangeError) throw badRequest('calendar_range', e.message);
      throw e;
    }
    throw badRequest('date_required', 'Provide ad or bs');
  });

  app.get('/calendar/bs-month', { schema: { tags: ['public'], security: [], querystring: z.object({ year: z.coerce.number().int(), month: z.coerce.number().int().min(1).max(12) }) } }, async (req) => {
    try {
      const n = daysInBsMonth(req.query.year, req.query.month);
      const days = Array.from({ length: n }, (_, i) => {
        const ad = bsToAd({ year: req.query.year, month: req.query.month, day: i + 1 });
        return { bsDay: i + 1, ad: bsToDateKey({ year: req.query.year, month: req.query.month, day: i + 1 }), weekday: weekdayOfAd(ad) };
      });
      return { year: req.query.year, month: req.query.month, provisional: isProvisionalYear(req.query.year), days };
    } catch (e) {
      if (e instanceof CalendarRangeError) throw badRequest('calendar_range', e.message);
      throw e;
    }
  });

  app.post('/support/tickets', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } }, schema: { tags: ['public'], body: z.object({ orgId: z.string().uuid().optional(), subject: z.string().min(3).max(160), body: z.string().min(10).max(5000) }) } }, async (req, reply) => {
    const a = requireUser(req);
    const r = await withPlatform(db, async (c) => {
      if (req.body.orgId) {
        const m = await c.query("SELECT 1 FROM memberships WHERE org_id = $1 AND user_id = $2 AND status = 'active'", [req.body.orgId, a.userId]);
        if (!m.rowCount) throw notFound('Organization');
      }
      return (await c.query('INSERT INTO support_tickets (org_id, user_id, subject, body) VALUES ($1,$2,$3,$4) RETURNING id', [req.body.orgId ?? null, a.userId, req.body.subject, req.body.body])).rows[0];
    });
    return withStatus(reply, 201, { id: r.id });
  });
};
