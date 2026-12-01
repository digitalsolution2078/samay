import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import {
  createDynamicQr, createStaticQr, verifyQr, parseQr, assessRisk, countLeaveDays, leaveBalance, carryForward,
  summarize, toCsv, csvCell, canAddEmployees, DEFAULT_PLANS, formatNpr, type DayResult, LeaveValidationError,
} from '../src';

const hmac = (k: string, m: string) => createHmac('sha256', k).update(m).digest('base64url');
const BR = '11111111-2222-3333-4444-555555555555';
const SECRET = 'test-secret';

describe('QR tokens', () => {
  const opts = { rotationSeconds: 30 };
  const t0 = new Date('2026-12-01T03:00:05Z');
  it('accepts current and previous window, rejects older', () => {
    const { token } = createDynamicQr(hmac, SECRET, BR, t0, opts, 'abcdefgh1234');
    expect(verifyQr(hmac, token, { secret: SECRET, now: t0, dynamic: opts }).ok).toBe(true);
    expect(verifyQr(hmac, token, { secret: SECRET, now: new Date(t0.getTime() + 30_000), dynamic: opts }).ok).toBe(true);
    expect(verifyQr(hmac, token, { secret: SECRET, now: new Date(t0.getTime() + 61_000), dynamic: opts })).toEqual({ ok: false, error: 'expired' });
  });
  it('detects tampering, wrong branch, wrong secret', () => {
    const { token } = createDynamicQr(hmac, SECRET, BR, t0, opts, 'abcdefgh1234');
    const tampered = token.replace('abcdefgh1234', 'abcdefgh1235');
    expect(verifyQr(hmac, tampered, { secret: SECRET, now: t0, dynamic: opts })).toEqual({ ok: false, error: 'bad_signature' });
    expect(verifyQr(hmac, token, { secret: 'other', now: t0, dynamic: opts })).toEqual({ ok: false, error: 'bad_signature' });
    expect(verifyQr(hmac, token, { secret: SECRET, now: t0, dynamic: opts, expectedBranchIds: ['x'] })).toEqual({ ok: false, error: 'wrong_branch' });
    expect(verifyQr(hmac, 'garbage', { secret: SECRET, now: t0, dynamic: opts })).toEqual({ ok: false, error: 'malformed' });
  });
  it('static QR revocation by key version', () => {
    const token = createStaticQr(hmac, SECRET, BR, 2, 'staticnonce1');
    expect(parseQr(token)?.kind).toBe('static');
    expect(verifyQr(hmac, token, { secret: SECRET, now: t0, dynamic: opts, staticKeyVersion: 2 }).ok).toBe(true);
    expect(verifyQr(hmac, token, { secret: SECRET, now: t0, dynamic: opts, staticKeyVersion: 3 })).toEqual({ ok: false, error: 'revoked' });
  });
});

describe('risk', () => {
  it('single weak signal stays low/medium', () => {
    expect(assessRisk({ offlineDelayHours: 20 }).level).toBe('low');
    expect(assessRisk({ geofenceResult: 'uncertain' }).level).toBe('low');
  });
  it('mock location is high', () => {
    const r = assessRisk({ isMocked: true });
    expect(r.level).toBe('high');
    expect(r.evidence.mock_location).toBeDefined();
  });
  it('impossible travel + repeated coordinates', () => {
    const r = assessRisk({
      current: { lat: 27.7, lng: 85.3, at: new Date('2026-12-01T03:10:00Z') },
      previous: { lat: 28.2, lng: 83.98, at: new Date('2026-12-01T03:00:00Z') },
      recentFixes: [{ lat: 27.7, lng: 85.3 }, { lat: 27.7, lng: 85.3 }],
    });
    expect(r.flags).toEqual(expect.arrayContaining(['impossible_travel', 'repeated_exact_coordinates']));
    expect(r.level).toBe('high');
  });
});

describe('leave', () => {
  const sat = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay() === 6;
  it('excludes weekly offs and holidays', () => {
    // 2026-12-01 (Tue) .. 2026-12-07 (Mon), Saturday 12-05 off, holiday 12-03
    const r = countLeaveDays({ start: '2026-12-01', end: '2026-12-07', isNonWorkingDay: (d) => sat(d) || d === '2026-12-03' });
    expect(r.days).toBe(5);
  });
  it('sandwich rule counts non-working days', () => {
    expect(countLeaveDays({ start: '2026-12-04', end: '2026-12-06', isNonWorkingDay: sat, countNonWorkingDays: true }).days).toBe(3);
  });
  it('half days', () => {
    expect(countLeaveDays({ start: '2026-12-01', end: '2026-12-01', startHalf: true, isNonWorkingDay: () => false }).days).toBe(0.5);
    expect(countLeaveDays({ start: '2026-12-01', end: '2026-12-02', startHalf: true, endHalf: true, isNonWorkingDay: () => false }).days).toBe(1);
  });
  it('validation', () => {
    expect(() => countLeaveDays({ start: '2026-12-02', end: '2026-12-01', isNonWorkingDay: () => false })).toThrow(LeaveValidationError);
  });
  it('accrual and carry forward', () => {
    expect(leaveBalance({ annualDays: 18, method: 'monthly', monthsCompleted: 5, carriedForward: 2, used: 3, pending: 1 })).toEqual({ accrued: 7.5, total: 9.5, available: 5.5 });
    expect(carryForward(10, 6)).toBe(6);
    expect(carryForward(-1, 6)).toBe(0);
  });
});

describe('reports', () => {
  const mk = (status: DayResult['status'], scheduled = true, worked = 0): DayResult => ({
    date: '2026-12-01', status, scheduled, firstIn: null, lastOut: null, grossMinutes: worked, breakMinutes: 0, unpaidBreakMinutes: 0,
    workedMinutes: worked, scheduledMinutes: 420, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0, flags: [],
  });
  it('attendance % excludes holidays and approved leave from the denominator', () => {
    const days = [mk('present'), mk('late'), mk('half_day'), mk('absent'), mk('on_leave', false), mk('holiday', false), mk('weekly_off', false)];
    const s = summarize(days);
    // attended = 1 + 1 + 0.5 = 2.5 ; denominator = 5 scheduled-or-leave − 1 leave = 4
    expect(s.attendancePercent).toBe(62.5);
    expect(s).toMatchObject({ presentDays: 2, lateDays: 1, halfDays: 1, absentDays: 1, leaveDays: 1, holidays: 1, weeklyOffs: 1 });
  });
  it('csv escapes and blocks formula injection; has BOM', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(toCsv(['नाम'], [['सीता']]).startsWith('﻿')).toBe(true);
  });
});

describe('plans', () => {
  it('seed matches pricing policy', () => {
    const [free, biz, ent] = DEFAULT_PLANS;
    expect(free).toMatchObject({ maxEmployees: 10, monthlyPricePaisa: 0 });
    expect(biz).toMatchObject({ minEmployees: 11, maxEmployees: 100, monthlyPricePaisa: 99900 });
    expect(ent).toMatchObject({ minEmployees: 101, monthlyPricePaisa: null });
    expect(formatNpr(99900)).toBe('NPR 999');
  });
  it('blocks adding beyond limit only', () => {
    expect(canAddEmployees(10, 1, 10)).toMatchObject({ allowed: false, reason: 'employee_limit_reached' });
    expect(canAddEmployees(9, 1, 10).allowed).toBe(true);
    expect(canAddEmployees(5000, 1, null).allowed).toBe(true);
  });
});
