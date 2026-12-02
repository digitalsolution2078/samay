import { describe, expect, it } from 'vitest';
import { formatClock, formatDateKey, formatDualDate, formatHmLocal, formatNumber, hmToMinutes, humanize } from '../src/lib/format';
import { filterLive, presentRate, type LiveRow } from '../src/lib/live';
import { translate } from '../src/i18n';
import { W } from '../src/i18n/web';

const en = { locale: 'en' as const, calendar: 'BS' as const, timeFormat: '12h' as const, timezone: 'Asia/Kathmandu' };
const ne = { ...en, locale: 'ne' as const };

describe('date formatting', () => {
  it('shows BS and AD for the same day', () => {
    // 2026-12-02 AD = 16 Mangsir 2083 BS
    expect(formatDateKey('2026-12-02', en)).toBe('16 Mangsir 2083 BS');
    expect(formatDateKey('2026-12-02', { ...en, calendar: 'AD' })).toBe('2 December 2026');
    expect(formatDualDate('2026-12-02', en)).toBe('16 Mangsir 2083 BS (2026-12-02 AD)');
  });
  it('uses Devanagari in Nepali', () => {
    expect(formatDateKey('2026-12-02', ne)).toBe('१६ मंसिर २०८३');
    expect(formatNumber(1234, 'ne', 0)).toBe('१,२३४');
  });
  it('handles missing values', () => {
    expect(formatDateKey(null, en)).toBe('—');
    expect(formatClock(null, en)).toBe('—');
  });
});

describe('time formatting', () => {
  it('formats instants in Nepal time (UTC+5:45)', () => {
    expect(formatClock('2026-12-01T04:15:00Z', en)).toBe('10:00 AM');
    expect(formatClock('2026-12-01T04:15:00Z', { ...en, timeFormat: '24h' })).toBe('10:00');
    expect(formatClock('2026-12-01T11:15:00Z', ne)).toBe('बेलुका ५:००');
  });
  it('formats shift wall-clock times', () => {
    expect(formatHmLocal('17:30', en)).toBe('5:30 PM');
    expect(formatHmLocal('00:05', en)).toBe('12:05 AM');
    expect(formatHmLocal('09:00', { ...en, timeFormat: '24h' })).toBe('09:00');
    expect(formatHmLocal('10:00', ne)).toBe('बिहान १०:००');
  });
  it('parses HH:mm', () => {
    expect(hmToMinutes('10:30')).toBe(630);
    expect(hmToMinutes('24:00')).toBeNull();
    expect(hmToMinutes('ab')).toBeNull();
    expect(humanize('employee_limit_reached')).toBe('Employee limit reached');
  });
});

describe('live board helpers', () => {
  const row = (o: Partial<LiveRow>): LiveRow => ({ employeeId: 'x', fullName: 'Sita Sharma', employeeCode: 'EMP-1', designation: null, branchId: null, branchName: null, workingMode: 'office', status: 'absent', firstIn: null, lastOut: null, workedMinutes: 0, lateMinutes: 0, notCheckedOut: false, lastEvent: null, flags: [], ...o });
  const rows = [row({ employeeId: 'a' }), row({ employeeId: 'b', fullName: 'Ram', status: 'late', lateMinutes: 12, firstIn: 'x', notCheckedOut: true }), row({ employeeId: 'c', status: 'on_leave' })];
  it('filters by exception', () => {
    expect(filterLive(rows, 'absent').map((r) => r.employeeId)).toEqual(['a']);
    expect(filterLive(rows, 'late').map((r) => r.employeeId)).toEqual(['b']);
    expect(filterLive(rows, 'working').map((r) => r.employeeId)).toEqual(['b']);
    expect(filterLive(rows, 'on_leave').map((r) => r.employeeId)).toEqual(['c']);
    expect(filterLive(rows, 'all', 'ram').map((r) => r.employeeId)).toEqual(['b']);
  });
  it('computes present rate excluding leave', () => {
    expect(presentRate({ total: 10, present: 6, onLeave: 2 })).toBe(75);
    expect(presentRate({ total: 2, present: 0, onLeave: 2 })).toBeNull();
  });
});

describe('web catalog', () => {
  it('has a Nepali string for every English entry', () => {
    const missing = Object.entries(W).filter(([k, [e, n]]) => e && !n && k !== 'l.hero.freeEn');
    expect(missing).toEqual([]);
  });
  it('interpolates with Devanagari digits in Nepali and falls back to the core catalog', () => {
    expect(translate('ne', 'emp.count', { count: 12 })).toBe('१२ कर्मचारी');
    expect(translate('en', 'attendance.checkIn')).toBe('Check in');
    expect(translate('ne', 'attendance.checkIn')).not.toBe('Check in');
  });
});
