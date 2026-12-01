import { describe, expect, it } from 'vitest';
import {
  transition, buildSessions, currentState, evaluateDay, attributeWorkDate, groupSessionsByWorkDate, scheduledWindows,
  DEFAULT_RULES, type EngineEvent, type ShiftDefinition, zonedToUtc, allowedActions,
} from '../src';

const TZ = 'Asia/Kathmandu';
let seq = 0;
const ev = (type: EngineEvent['type'], date: string, hm: string, extra: Partial<EngineEvent> = {}): EngineEvent => {
  const [h, m] = hm.split(':').map(Number);
  return { id: `e${++seq}`, type, at: zonedToUtc(date, h! * 60 + m!, TZ), verification: 'verified', ...extra };
};
const allDays = [0, 1, 2, 3, 4, 5, 6];
const dayShift: ShiftDefinition = { id: 's1', name: 'Day', kind: 'fixed', segments: [{ start: '10:00', end: '17:00' }], workdays: [0, 1, 2, 3, 4, 5] };
const nightShift: ShiftDefinition = { id: 's2', name: 'Night', kind: 'night', segments: [{ start: '22:00', end: '06:00' }], workdays: allDays };
const later = new Date('2030-01-01T00:00:00Z');

describe('state machine', () => {
  it('prevents duplicate check-in and checkout without check-in', () => {
    expect(transition('off', 'check_in')).toEqual({ ok: true, next: 'working' });
    expect(transition('working', 'check_in')).toEqual({ ok: false, error: 'already_checked_in' });
    expect(transition('off', 'check_out')).toEqual({ ok: false, error: 'not_checked_in' });
    expect(transition('working', 'break_end')).toEqual({ ok: false, error: 'not_on_break' });
    expect(transition('on_break', 'break_start')).toEqual({ ok: false, error: 'already_on_break' });
    expect(transition('on_break', 'check_out')).toEqual({ ok: true, next: 'off' });
    expect(transition('off', 'field_check_in')).toEqual({ ok: true, next: 'working' });
    expect(allowedActions('working')).toEqual(['break_start', 'check_out']);
  });
  it('derives current state from history', () => {
    expect(currentState([ev('check_in', '2026-12-01', '10:00'), ev('break_start', '2026-12-01', '13:00')])).toBe('on_break');
    expect(currentState([])).toBe('off');
  });
});

describe('session building', () => {
  it('supports multiple sessions per day with breaks', () => {
    const { sessions } = buildSessions([
      ev('check_in', '2026-12-01', '09:00'), ev('break_start', '2026-12-01', '12:00'), ev('break_end', '2026-12-01', '12:30'),
      ev('check_out', '2026-12-01', '13:00'), ev('check_in', '2026-12-01', '14:00'), ev('check_out', '2026-12-01', '18:00'),
    ]);
    expect(sessions).toHaveLength(2);
    expect(sessions[0]!.breaks).toHaveLength(1);
  });
  it('ignores rejected and superseded events; applies manual adjustments', () => {
    const wrong = ev('check_out', '2026-12-01', '11:00');
    const { sessions } = buildSessions([
      ev('check_in', '2026-12-01', '10:00'),
      wrong,
      ev('manual_adjustment', '2026-12-01', '17:00', { adjustmentOf: 'check_out', supersedesEventId: wrong.id, verification: 'corrected' }),
      ev('check_in', '2026-12-01', '18:00', { verification: 'rejected' }),
    ]);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.end?.toISOString()).toBe(zonedToUtc('2026-12-01', 17 * 60, TZ).toISOString());
  });
  it('flags missing check-out when a new check-in arrives', () => {
    const { sessions } = buildSessions([ev('check_in', '2026-12-01', '10:00'), ev('check_in', '2026-12-02', '10:00')]);
    expect(sessions[0]!.anomalies).toContain('missing_check_out');
  });
  it('verifiedOnly excludes pending review', () => {
    const { sessions } = buildSessions([ev('check_in', '2026-12-01', '10:00', { verification: 'pending_review' })], { verifiedOnly: true });
    expect(sessions).toHaveLength(0);
  });
});

describe('work date attribution and overnight shifts', () => {
  it('night shift check-in after midnight belongs to previous evening', () => {
    expect(attributeWorkDate(zonedToUtc('2026-12-02', 20, TZ), TZ, nightShift)).toBe('2026-12-01');
    expect(attributeWorkDate(zonedToUtc('2026-12-01', 21 * 60 + 50, TZ), TZ, nightShift)).toBe('2026-12-01');
  });
  it('scheduled windows cross midnight', () => {
    const [w] = scheduledWindows(nightShift, '2026-12-31', TZ);
    expect((w!.end.getTime() - w!.start.getTime()) / 3_600_000).toBe(8);
  });
  it('overnight session worked minutes across year end', () => {
    const events = [ev('check_in', '2026-12-31', '22:05'), ev('check_out', '2027-01-01', '06:10')];
    const { sessions } = buildSessions(events);
    const groups = groupSessionsByWorkDate(sessions, TZ, nightShift);
    expect([...groups.keys()]).toEqual(['2026-12-31']);
    const r = evaluateDay({ date: '2026-12-31', tz: TZ, sessions, shift: nightShift, rules: DEFAULT_RULES, isHoliday: false, isWeeklyOff: false, leave: null, now: later });
    expect(r.workedMinutes).toBe(485);
    expect(r.status).toBe('present');
    expect(r.lateMinutes).toBe(0);
  });
});

describe('daily evaluation', () => {
  const base = { tz: TZ, shift: dayShift, rules: DEFAULT_RULES, isHoliday: false, isWeeklyOff: false, leave: null, now: later } as const;
  const day = (events: EngineEvent[], extra: Partial<Parameters<typeof evaluateDay>[0]> = {}) =>
    evaluateDay({ ...base, date: '2026-12-01', sessions: buildSessions(events).sessions, ...extra });

  it('on-time full day', () => {
    const r = day([ev('check_in', '2026-12-01', '09:55'), ev('check_out', '2026-12-01', '17:05')]);
    expect(r).toMatchObject({ status: 'present', lateMinutes: 0, earlyLeaveMinutes: 0, workedMinutes: 430, scheduledMinutes: 420 });
  });
  it('within grace is not late; beyond grace is late', () => {
    expect(day([ev('check_in', '2026-12-01', '10:09'), ev('check_out', '2026-12-01', '17:30')]).status).toBe('present');
    const r = day([ev('check_in', '2026-12-01', '10:25'), ev('check_out', '2026-12-01', '17:40')]);
    expect(r).toMatchObject({ status: 'late', lateMinutes: 25 });
  });
  it('early departure and half day', () => {
    const r = day([ev('check_in', '2026-12-01', '10:00'), ev('check_out', '2026-12-01', '15:00')]);
    expect(r).toMatchObject({ status: 'half_day', earlyLeaveMinutes: 120, workedMinutes: 300 });
  });
  it('insufficient hours → absent with flag', () => {
    const r = day([ev('check_in', '2026-12-01', '10:00'), ev('check_out', '2026-12-01', '11:00')]);
    expect(r.status).toBe('absent');
    expect(r.flags).toContain('insufficient_hours');
  });
  it('unpaid break beyond allowance is deducted', () => {
    const r = day([
      ev('check_in', '2026-12-01', '10:00'), ev('break_start', '2026-12-01', '12:00'), ev('break_end', '2026-12-01', '13:30'),
      ev('check_out', '2026-12-01', '18:00'),
    ]);
    expect(r).toMatchObject({ breakMinutes: 90, unpaidBreakMinutes: 30, workedMinutes: 450 });
  });
  it('missing check-out on a past day → incomplete', () => {
    const r = day([ev('check_in', '2026-12-01', '10:00')]);
    expect(r.status).toBe('incomplete');
    expect(r.flags).toContain('missing_check_out');
  });
  it('in-progress today counts until now', () => {
    const r = day([ev('check_in', '2026-12-01', '10:00')], { now: zonedToUtc('2026-12-01', 12 * 60, TZ) });
    expect(r.status).toBe('present');
    expect(r.workedMinutes).toBe(120);
    expect(r.flags).toContain('in_progress');
  });
  it('no events: absent on past scheduled day, upcoming in future, weekly off on Saturday', () => {
    expect(day([]).status).toBe('absent');
    expect(day([], { now: new Date('2026-11-01T00:00:00Z') }).status).toBe('upcoming');
    expect(day([], { date: '2026-12-05' }).status).toBe('weekly_off');
  });
  it('holiday and leave', () => {
    expect(day([], { isHoliday: true }).status).toBe('holiday');
    const worked = day([ev('check_in', '2026-12-01', '10:00'), ev('check_out', '2026-12-01', '14:00')], { isHoliday: true });
    expect(worked.status).toBe('present');
    expect(worked.flags).toContain('worked_on_holiday');
    expect(day([], { leave: 'full' }).status).toBe('on_leave');
    expect(day([ev('check_in', '2026-12-01', '10:00'), ev('check_out', '2026-12-01', '14:30')], { leave: 'half' }).status).toBe('half_day_leave');
  });
  it('overtime beyond threshold', () => {
    const rules = { ...DEFAULT_RULES, overtimeEnabled: true };
    const r = day([ev('check_in', '2026-12-01', '10:00'), ev('check_out', '2026-12-01', '19:00')], { rules });
    expect(r.overtimeMinutes).toBe(120);
    expect(day([ev('check_in', '2026-12-01', '10:00'), ev('check_out', '2026-12-01', '17:20')], { rules }).overtimeMinutes).toBe(0);
  });
  it('split shift uses last segment end for early departure', () => {
    const split: ShiftDefinition = { id: 's3', name: 'Split', kind: 'split', segments: [{ start: '07:00', end: '11:00' }, { start: '15:00', end: '19:00' }], workdays: allDays };
    const r = day([ev('check_in', '2026-12-01', '07:00'), ev('check_out', '2026-12-01', '11:00'), ev('check_in', '2026-12-01', '15:00'), ev('check_out', '2026-12-01', '19:00')], { shift: split });
    expect(r).toMatchObject({ scheduledMinutes: 480, workedMinutes: 480, earlyLeaveMinutes: 0, status: 'present' });
  });
  it('flexible shift: required minutes and latest start', () => {
    const flex: ShiftDefinition = { id: 's4', name: 'Flex', kind: 'flexible', segments: [], workdays: allDays, requiredMinutes: 480, flexWindow: { earliest: '07:00', latest: '11:00' } };
    const ok = day([ev('check_in', '2026-12-01', '10:30'), ev('check_out', '2026-12-01', '18:30')], { shift: flex });
    expect(ok).toMatchObject({ status: 'present', lateMinutes: 0, scheduledMinutes: 480 });
    expect(day([ev('check_in', '2026-12-01', '11:30'), ev('check_out', '2026-12-01', '19:30')], { shift: flex }).status).toBe('late');
  });
});
