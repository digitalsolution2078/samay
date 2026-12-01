/**
 * DEVELOPMENT seed: one platform admin, one demo organization with a geofenced branch and a few employees.
 * Refuses to run in production. Demo data is clearly labelled and never used by production workflows.
 */
import { loadConfig } from '../config';
import { createDb, withOrg, withPlatform } from './pool';
import { hashPassword } from '../lib/crypto';
import { createOrganization } from '../services/orgs';

const cfg = loadConfig();
if (cfg.NODE_ENV === 'production') {
  console.error('Refusing to seed a production database');
  process.exit(1);
}
const db = createDb({ app: cfg.DATABASE_URL_APP, platform: cfg.DATABASE_URL_PLATFORM });
const PASSWORD = process.env.SEED_PASSWORD ?? 'samay-dev-password';

async function user(email: string, name: string, platformRole: string | null = null): Promise<string> {
  return withPlatform(db, async (c) => {
    const existing = (await c.query('SELECT id FROM users WHERE lower(email) = $1', [email])).rows[0];
    if (existing) return existing.id;
    return (
      await c.query('INSERT INTO users (email, email_verified_at, password_hash, full_name, platform_role) VALUES ($1, now(), $2, $3, $4) RETURNING id', [email, await hashPassword(PASSWORD), name, platformRole])
    ).rows[0].id;
  });
}

const adminId = await user('admin@samay.local', 'Platform Admin', 'super_admin');
const ownerId = await user('owner@demo.samay.local', 'Demo Owner');
const empUserId = await user('sita@demo.samay.local', 'Sita Demo');

const exists = await withPlatform(db, async (c) => (await c.query("SELECT id FROM organizations WHERE name = 'Demo Trading (DEMO DATA)'")).rows[0]);
if (!exists) {
  const { orgId } = await withOrg(db, { orgId: null, userId: ownerId }, (c) =>
    createOrganization(c, ownerId, {
      name: 'Demo Trading (DEMO DATA)',
      timezone: 'Asia/Kathmandu',
      defaultCalendar: 'BS',
      weeklyOff: [6],
      province: 'Bagmati',
      branch: { name: 'Demo Head Office', lat: 27.7172, lng: 85.324, radiusM: 150 },
      ownerIsEmployee: true,
      ownerName: 'Demo Owner',
      ownerEmail: 'owner@demo.samay.local',
    }),
  );
  await withOrg(db, { orgId, userId: ownerId }, async (c) => {
    const branch = (await c.query('SELECT id FROM branches WHERE org_id = $1 LIMIT 1', [orgId])).rows[0].id;
    const shift = (await c.query('SELECT id FROM shifts WHERE org_id = $1 LIMIT 1', [orgId])).rows[0].id;
    const policy = (await c.query('SELECT id FROM attendance_policies WHERE org_id = $1 AND is_default', [orgId])).rows[0].id;
    const role = (await c.query("SELECT id FROM roles WHERE org_id = $1 AND key = 'employee'", [orgId])).rows[0].id;
    const names = ['Sita Demo', 'Ram Demo', 'Gita Demo', 'Hari Demo'];
    for (const [i, n] of names.entries()) {
      const { rows } = await c.query(
        `INSERT INTO employees (org_id, user_id, employee_code, full_name, designation, branch_id, shift_id, attendance_policy_id, joining_date)
         VALUES ($1,$2,$3,$4,'Staff',$5,$6,$7,'2025-07-17') RETURNING id`,
        [orgId, i === 0 ? empUserId : null, `EMP-${String(i + 2).padStart(3, '0')}`, n, branch, shift, policy],
      );
      if (i === 0) await c.query('INSERT INTO memberships (org_id, user_id, role_id, employee_id) VALUES ($1,$2,$3,$4)', [orgId, empUserId, role, rows[0].id]);
    }
  });
  console.log(`Seeded demo organization ${orgId}`);
}
console.log(`Users (password from SEED_PASSWORD or default dev password): admin@samay.local (platform), owner@demo.samay.local, sita@demo.samay.local. adminId=${adminId}`);
await db.close();
