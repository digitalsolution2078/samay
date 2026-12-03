/**
 * Sample data for Play Store screenshots (local dev database only). Uses the real API with an injected clock
 * so history is created through the same code paths as live use.
 */
import { randomUUID } from 'node:crypto';
import { buildApp } from '../../apps/api/src/app';
import { loadConfig } from '../../apps/api/src/config';
import { createDb } from '../../apps/api/src/db/pool';
import { DevOutbox } from '../../apps/api/src/lib/messenger';

const clock = { now: new Date() };
const config = loadConfig({ ...process.env, NODE_ENV: 'development' });
const db = createDb({ app: config.DATABASE_URL_APP, platform: config.DATABASE_URL_PLATFORM });
const app = await buildApp({ config, db, messenger: new DevOutbox(), payments: {}, now: () => clock.now, rateLimit: false, logger: false });
await app.ready();

const PW = 'samay-screens-2026';
const call = async (method: string, url: string, token?: string, org?: string, payload?: unknown) => {
  const r = await app.inject({ method: method as 'GET', url, payload: payload as object, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(org ? { 'x-org-id': org } : {}) } });
  if (r.statusCode >= 400) throw new Error(`${method} ${url} → ${r.statusCode} ${r.body}`);
  return r.json();
};
const signUp = async (email: string, fullName: string) => {
  const r = await app.inject({ method: 'POST', url: '/v1/auth/register', payload: { email, password: PW, fullName } });
  if (r.statusCode === 409) return (await call('POST', '/v1/auth/login', undefined, undefined, { email, password: PW })).token as string;
  return r.json().token as string;
};

// NPT wall time → UTC instant
const npt = (date: string, hm: string) => new Date(`${date}T${hm}:00+05:45`);
const KTM = { lat: 27.7172, lng: 85.324 };

const ownerT = await signUp('owner.screens@samay.local', 'Ramesh Adhikari');
const sitaT = await signUp('sita.sharma@example.com', 'Sita Sharma');
const orgRes = await call('POST', '/v1/orgs', ownerT, undefined, { name: 'Himalayan Traders (Demo)', province: 'Bagmati', branch: { name: 'Kathmandu Office', lat: KTM.lat, lng: KTM.lng, radiusM: 150 } });
const org = orgRes.id as string;
const dept = await call('POST', '/v1/departments', ownerT, org, { name: 'Finance' });
const emp = await call('POST', '/v1/employees', ownerT, org, { employeeCode: 'HT-014', fullName: 'Sita Sharma', designation: 'Accounts Officer', departmentId: dept.id, joiningDate: '2024-04-15' });
const inv = await call('POST', '/v1/org/invitations', ownerT, org, { employeeId: emp.id, send: false });
await call('POST', '/v1/invitations/accept', sitaT, undefined, { token: inv.token });
for (const name of ['Bikash Thapa', 'Anita Gurung', 'Suman Karki', 'Pooja Shrestha']) {
  await call('POST', '/v1/employees', ownerT, org, { employeeCode: `HT-${Math.floor(Math.random() * 900 + 100)}`, fullName: name, designation: 'Sales Executive' });
}
// Leave entitlements set by this sample organization (not statutory values).
const types = (await call('GET', '/v1/leave/types', ownerT, org)).types as Array<{ id: string; code: string }>;
const byCode = (c: string) => types.find((t) => t.code === c)!.id;
await call('PATCH', `/v1/leave/types/${byCode('annual')}`, ownerT, org, { annualDays: 18 });
await call('PATCH', `/v1/leave/types/${byCode('sick')}`, ownerT, org, { annualDays: 12 });
await call('PATCH', `/v1/leave/types/${byCode('casual')}`, ownerT, org, { annualDays: 6 });

// Two weeks of attendance (Sun–Fri), ending yesterday; today = checked in this morning.
const today = new Date(Date.now() + 345 * 60_000).toISOString().slice(0, 10);
const day = (offset: number) => new Date(Date.parse(today + 'T00:00:00Z') + offset * 86_400_000).toISOString().slice(0, 10);
const fix = () => ({ lat: KTM.lat + (Math.random() - 0.5) * 0.0004, lng: KTM.lng + (Math.random() - 0.5) * 0.0004, accuracyM: 8 + Math.round(Math.random() * 10) });
const ev = async (type: string, at: Date) => {
  clock.now = at;
  await call('POST', '/v1/attendance/events', sitaT, org, { clientEventId: randomUUID(), type, method: 'gps', location: { ...fix(), capturedAt: new Date(at.getTime() - 2000).toISOString() } });
};
const ins = ['09:52', '09:57', '10:03', '09:49', '10:21', '09:55', '09:58', '10:01', '09:54', '09:50', '10:06', '09:59'];
const outs = ['17:06', '17:11', '17:02', '17:20', '17:15', '17:04', '17:09', '16:58', '17:12', '17:05', '17:18', '17:03'];
const sickOff = new Date(day(-6) + 'T00:00:00Z').getUTCDay() === 6 ? -5 : -6;
let k = 0;
for (let off = -16; off <= -1; off++) {
  const d = day(off);
  const wd = new Date(d + 'T00:00:00Z').getUTCDay();
  if (wd === 6) continue; // Saturday weekly off
  if (off === sickOff) continue; // sick leave day
  await ev('check_in', npt(d, ins[k % ins.length]!));
  if (k % 4 === 1) {
    await ev('break_start', npt(d, '13:00'));
    await ev('break_end', npt(d, '13:40'));
  }
  await ev('check_out', npt(d, outs[k % outs.length]!));
  k++;
}
await ev('check_in', npt(today, '09:58'));

// Leave: one approved sick day in the past, one pending annual leave next month.
clock.now = new Date(Date.parse(day(sickOff - 1) + 'T03:00:00Z'));
const sick = await call('POST', '/v1/leave/requests', sitaT, org, { leaveTypeId: byCode('sick'), startDate: day(sickOff), endDate: day(sickOff), reason: 'Fever' });
await call('POST', `/v1/leave/requests/${sick.id}/decide`, ownerT, org, { approve: true, note: 'Get well soon' });
clock.now = new Date();
await call('POST', '/v1/leave/requests', sitaT, org, { leaveTypeId: byCode('annual'), startDate: day(20), endDate: day(22), reason: 'Family function in Pokhara' });
await call('POST', '/v1/id-cards', ownerT, org, { employeeId: emp.id, validUntil: day(365) });
await call('PATCH', '/v1/me/preferences', sitaT, undefined, { onboardingCompleted: true, calendar: 'BS', timeFormat: '12h' });

console.log(JSON.stringify({ org, employee: emp.id, login: 'sita.sharma@example.com', password: PW, today }));
await app.close();
await db.close();
