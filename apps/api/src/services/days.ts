import type { PoolClient } from 'pg';
import {
  type DateKey,
  type DayResult,
  type ShiftDefinition,
  addDaysToKey,
  buildSessions,
  eachDateKey,
  evaluateDay,
  normalizePolicy,
  parseDateKey,
  weekdayOfAd,
} from '@samay/core';
import { rowToEngine, rowToShift } from './attendance';

export interface EmployeeDays {
  employeeId: string;
  days: DayResult[];
}

/**
 * Compute per-day attendance facts for employees over [start, end] (local dates).
 * Policy rules come from the version recorded on the day's first check-in (so later policy edits
 * never rewrite history); days without events use the current version.
 */
export async function computeDays(
  c: PoolClient,
  opts: { orgId: string; tz: string; weeklyOff: number[]; employeeIds: string[]; start: DateKey; end: DateKey; now: Date; verifiedOnly?: boolean },
): Promise<EmployeeDays[]> {
  const { orgId, employeeIds, start, end } = opts;
  if (employeeIds.length === 0) return [];

  const [emps, events, holidays, leaves, assignments, shifts, policies] = await Promise.all([
    c.query('SELECT id, branch_id, shift_id, attendance_policy_id, joining_date, deactivated_at FROM employees WHERE org_id = $1 AND id = ANY($2::uuid[])', [orgId, employeeIds]),
    c.query(
      `SELECT id, employee_id, type, occurred_at, verification_status, adjustment_of, supersedes_event_id, work_date, policy_id, policy_version
         FROM attendance_events WHERE org_id = $1 AND employee_id = ANY($2::uuid[]) AND work_date BETWEEN $3::date AND $4::date ORDER BY occurred_at`,
      [orgId, employeeIds, start, end],
    ),
    c.query(
      `SELECT date, branch_id, is_working_day FROM holidays WHERE org_id = $1 AND status = 'published' AND date BETWEEN $2::date AND $3::date AND NOT is_optional`,
      [orgId, start, end],
    ),
    c.query(
      `SELECT employee_id, start_date, end_date, start_half, end_half FROM leave_requests
        WHERE org_id = $1 AND status = 'approved' AND employee_id = ANY($2::uuid[]) AND start_date <= $4::date AND end_date >= $3::date`,
      [orgId, employeeIds, start, end],
    ),
    c.query(
      `SELECT employee_id, shift_id, effective_from, effective_to FROM shift_assignments
        WHERE org_id = $1 AND employee_id = ANY($2::uuid[]) AND effective_from <= $4::date AND (effective_to IS NULL OR effective_to >= $3::date)
        ORDER BY effective_from`,
      [orgId, employeeIds, start, end],
    ),
    c.query('SELECT * FROM shifts WHERE org_id = $1', [orgId]),
    c.query(
      `SELECT p.id, p.is_default, p.current_version, v.version, v.config FROM attendance_policies p JOIN attendance_policy_versions v ON v.policy_id = p.id WHERE p.org_id = $1`,
      [orgId],
    ),
  ]);

  const shiftById = new Map<string, ShiftDefinition>(shifts.rows.map((r) => [r.id, rowToShift(r)!]));
  const policyVersion = new Map<string, ReturnType<typeof normalizePolicy>>(policies.rows.map((r) => [`${r.id}:${r.version}`, normalizePolicy(r.config)]));
  const currentPolicy = new Map<string, ReturnType<typeof normalizePolicy>>(
    policies.rows.filter((r) => r.version === r.current_version).map((r) => [r.id, normalizePolicy(r.config)]),
  );
  const defaultPolicyId = policies.rows.find((r) => r.is_default)?.id as string | undefined;

  const holidayOrg = new Map<string, boolean>(); // date → is working day override
  const holidayBranch = new Map<string, Map<string, boolean>>();
  for (const h of holidays.rows) {
    if (h.branch_id) {
      const m = holidayBranch.get(h.branch_id) ?? new Map();
      m.set(h.date, h.is_working_day);
      holidayBranch.set(h.branch_id, m);
    } else holidayOrg.set(h.date, h.is_working_day);
  }

  const eventsByEmp = new Map<string, Record<string, any>[]>();
  for (const e of events.rows) {
    const l = eventsByEmp.get(e.employee_id) ?? [];
    l.push(e);
    eventsByEmp.set(e.employee_id, l);
  }

  const dates = eachDateKey(start, end);
  const out: EmployeeDays[] = [];
  for (const emp of emps.rows) {
    const empEvents = eventsByEmp.get(emp.id) ?? [];
    const byDate = new Map<string, Record<string, any>[]>();
    for (const e of empEvents) {
      const l = byDate.get(e.work_date) ?? [];
      l.push(e);
      byDate.set(e.work_date, l);
    }
    const empLeaves = leaves.rows.filter((l) => l.employee_id === emp.id);
    const empAssign = assignments.rows.filter((a) => a.employee_id === emp.id);
    const days: DayResult[] = [];
    for (const date of dates) {
      const dayEvents = byDate.get(date) ?? [];
      const firstPolicyRef = dayEvents.find((e) => e.policy_id)?.policy_id;
      const firstPolicyVer = dayEvents.find((e) => e.policy_id)?.policy_version;
      const policy =
        (firstPolicyRef && policyVersion.get(`${firstPolicyRef}:${firstPolicyVer}`)) ||
        currentPolicy.get(emp.attendance_policy_id ?? defaultPolicyId ?? '') ||
        normalizePolicy(null);
      const assigned = [...empAssign].reverse().find((a) => a.effective_from <= date && (!a.effective_to || a.effective_to >= date));
      const shift = shiftById.get(assigned?.shift_id ?? emp.shift_id ?? '') ?? null;

      const branchHol = emp.branch_id ? holidayBranch.get(emp.branch_id)?.get(date) : undefined;
      const orgHol = holidayOrg.get(date);
      const holidayEntry = branchHol ?? orgHol;
      const isHoliday = holidayEntry === false; // published holiday that is not marked as a working day
      const isWorkingOverride = holidayEntry === true;
      const isWeeklyOff = !isWorkingOverride && opts.weeklyOff.includes(weekdayOfAd(parseDateKey(date)));

      let leave: 'full' | 'half' | null = null;
      // Leave never consumes holidays / weekly offs in attendance status (they show as holiday / weekly off).
      for (const l of isHoliday || isWeeklyOff ? [] : empLeaves) {
        if (l.start_date <= date && l.end_date >= date) {
          const half = (date === l.start_date && l.start_half) || (date === l.end_date && l.end_half);
          leave = half ? 'half' : 'full';
        }
      }
      const beforeJoin = emp.joining_date && date < emp.joining_date;
      const afterExit = emp.deactivated_at && date > new Date(emp.deactivated_at).toISOString().slice(0, 10);

      const { sessions } = buildSessions(dayEvents.map(rowToEngine), { verifiedOnly: opts.verifiedOnly ?? policy.rules.verifiedOnly });
      const r = evaluateDay({
        date,
        tz: opts.tz,
        sessions,
        shift: beforeJoin || afterExit ? null : shift,
        rules: policy.rules,
        isHoliday,
        isWeeklyOff,
        leave,
        now: opts.now,
      });
      if ((beforeJoin || afterExit) && sessions.length === 0) r.status = 'not_scheduled';
      days.push(r);
    }
    out.push({ employeeId: emp.id, days });
  }
  return out;
}

export { addDaysToKey };
