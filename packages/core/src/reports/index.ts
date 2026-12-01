import type { DayResult } from '../attendance/engine';

/**
 * Attendance percentage — documented method.
 *
 *   Scheduled working days (S) = days with a shift that are not holidays or weekly offs.
 *   Approved leave days (L)    = full leave days within S (+0.5 per half-day leave).
 *   Attended days (A)          = present + late (1 each) + half_day (0.5) + half_day_leave days (0.5 worked part).
 *
 *   attendance % = A / (S − L) × 100        (leave is excused and excluded from the denominator)
 *
 * With `countPaidLeaveAsPresent = true` (some organizations prefer this), paid leave is counted
 * as attended instead:  (A + L_paid) / S × 100.
 * Days still upcoming or in progress are excluded. Returns null when the denominator is 0.
 */
export interface PercentageOptions {
  countPaidLeaveAsPresent?: boolean;
  /** Dates that are paid leave (only used with countPaidLeaveAsPresent). */
  paidLeaveDates?: Set<string>;
}

export interface AttendanceSummary {
  scheduledDays: number;
  presentDays: number;
  lateDays: number;
  halfDays: number;
  absentDays: number;
  leaveDays: number;
  holidays: number;
  weeklyOffs: number;
  incompleteDays: number;
  workedMinutes: number;
  overtimeMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  attendancePercent: number | null;
}

export function summarize(days: DayResult[], opts: PercentageOptions = {}): AttendanceSummary {
  const s: AttendanceSummary = {
    scheduledDays: 0,
    presentDays: 0,
    lateDays: 0,
    halfDays: 0,
    absentDays: 0,
    leaveDays: 0,
    holidays: 0,
    weeklyOffs: 0,
    incompleteDays: 0,
    workedMinutes: 0,
    overtimeMinutes: 0,
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    attendancePercent: null,
  };
  let attended = 0;
  let leave = 0;
  let paidLeave = 0;
  let denomDays = 0;
  for (const d of days) {
    s.workedMinutes += d.workedMinutes;
    s.overtimeMinutes += d.overtimeMinutes;
    s.lateMinutes += d.lateMinutes;
    s.earlyLeaveMinutes += d.earlyLeaveMinutes;
    if (d.status === 'upcoming' || d.flags.includes('in_progress')) continue;
    if (d.status === 'holiday') s.holidays++;
    if (d.status === 'weekly_off') s.weeklyOffs++;
    if (d.scheduled || d.status === 'on_leave' || d.status === 'half_day_leave') {
      s.scheduledDays++;
      denomDays++;
    }
    switch (d.status) {
      case 'present':
        if (d.scheduled) attended += 1;
        s.presentDays++;
        break;
      case 'late':
        attended += 1;
        s.presentDays++;
        s.lateDays++;
        break;
      case 'half_day':
        attended += 0.5;
        s.halfDays++;
        break;
      case 'absent':
        s.absentDays++;
        break;
      case 'incomplete':
        s.incompleteDays++;
        break;
      case 'on_leave':
        leave += 1;
        s.leaveDays += 1;
        if (opts.paidLeaveDates?.has(d.date)) paidLeave += 1;
        break;
      case 'half_day_leave':
        leave += 0.5;
        s.leaveDays += 0.5;
        if (d.workedMinutes > 0) attended += 0.5;
        if (opts.paidLeaveDates?.has(d.date)) paidLeave += 0.5;
        break;
    }
  }
  if (opts.countPaidLeaveAsPresent) {
    s.attendancePercent = denomDays > 0 ? round1(((attended + paidLeave) / denomDays) * 100) : null;
  } else {
    const denom = denomDays - leave;
    s.attendancePercent = denom > 0 ? round1((attended / denom) * 100) : null;
  }
  return s;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Escape a value for CSV (RFC 4180) and neutralise spreadsheet formula injection. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  // BOM so Excel opens UTF-8 (Nepali text) correctly.
  return '﻿' + [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
