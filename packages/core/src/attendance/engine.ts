import { addDaysToKey, type DateKey, parseDateKey, weekdayOfAd } from '../calendar';
import { localDateKey, parseHm, zonedToUtc } from '../time';
import type {
  AttendanceEventType,
  AttendanceRules,
  AttendanceState,
  DayStatus,
  EngineEvent,
  ShiftDefinition,
  WorkingMode,
} from './types';

// ---------------------------------------------------------------------------
// State machine (used to validate a NEW event against the current state)
// ---------------------------------------------------------------------------

export type TransitionError = 'already_checked_in' | 'not_checked_in' | 'already_on_break' | 'not_on_break' | 'invalid_event';

const IN_TYPES = new Set<AttendanceEventType>(['check_in', 'field_check_in', 'remote_check_in']);
const OUT_TYPES = new Set<AttendanceEventType>(['check_out', 'field_check_out', 'remote_check_out']);

export function isCheckIn(t: AttendanceEventType): boolean {
  return IN_TYPES.has(t);
}
export function isCheckOut(t: AttendanceEventType): boolean {
  return OUT_TYPES.has(t);
}

export function modeOfEvent(t: AttendanceEventType): WorkingMode {
  if (t.startsWith('field_')) return 'field';
  if (t.startsWith('remote_')) return 'remote';
  return 'office';
}

export function transition(
  state: AttendanceState,
  type: AttendanceEventType,
): { ok: true; next: AttendanceState } | { ok: false; error: TransitionError } {
  if (IN_TYPES.has(type)) {
    return state === 'off' ? { ok: true, next: 'working' } : { ok: false, error: 'already_checked_in' };
  }
  if (OUT_TYPES.has(type)) {
    // Checking out while on break implicitly ends the break.
    return state === 'off' ? { ok: false, error: 'not_checked_in' } : { ok: true, next: 'off' };
  }
  if (type === 'break_start') {
    if (state === 'off') return { ok: false, error: 'not_checked_in' };
    return state === 'on_break' ? { ok: false, error: 'already_on_break' } : { ok: true, next: 'on_break' };
  }
  if (type === 'break_end') {
    if (state === 'off') return { ok: false, error: 'not_checked_in' };
    return state === 'working' ? { ok: false, error: 'not_on_break' } : { ok: true, next: 'working' };
  }
  return { ok: false, error: 'invalid_event' };
}

/** Which actions the UI should offer in a given state. */
export function allowedActions(state: AttendanceState): Array<'check_in' | 'check_out' | 'break_start' | 'break_end'> {
  switch (state) {
    case 'off':
      return ['check_in'];
    case 'working':
      return ['break_start', 'check_out'];
    case 'on_break':
      return ['break_end', 'check_out'];
  }
}

// ---------------------------------------------------------------------------
// Session reconstruction (tolerant: never throws on bad history, flags anomalies)
// ---------------------------------------------------------------------------

export interface BreakInterval {
  start: Date;
  end: Date | null;
}

export type SessionAnomaly = 'missing_check_out' | 'orphan_check_out' | 'orphan_break_end' | 'open_break_closed_by_check_out';

export interface WorkSession {
  start: Date;
  end: Date | null;
  mode: WorkingMode;
  breaks: BreakInterval[];
  checkInEventId: string;
  checkOutEventId: string | null;
  anomalies: SessionAnomaly[];
}

export interface BuildOptions {
  verifiedOnly?: boolean;
}

function effectiveType(e: EngineEvent): AttendanceEventType {
  if (e.type === 'manual_adjustment' && e.adjustmentOf) return e.adjustmentOf;
  return e.type;
}

/** Events that count towards calculations (excludes rejected, superseded and — optionally — unverified). */
export function effectiveEvents(events: EngineEvent[], opts: BuildOptions = {}): EngineEvent[] {
  const superseded = new Set(events.filter((e) => e.supersedesEventId).map((e) => e.supersedesEventId!));
  return events
    .filter((e) => e.verification !== 'rejected' && !superseded.has(e.id))
    .filter((e) => !opts.verifiedOnly || e.verification === 'verified' || e.verification === 'corrected')
    .sort((a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id));
}

export function buildSessions(events: EngineEvent[], opts: BuildOptions = {}): { sessions: WorkSession[]; orphans: string[] } {
  const sessions: WorkSession[] = [];
  const orphans: string[] = [];
  let current: WorkSession | null = null;

  for (const e of effectiveEvents(events, opts)) {
    const t = effectiveType(e);
    if (IN_TYPES.has(t)) {
      if (current) {
        current.anomalies.push('missing_check_out');
        sessions.push(current);
      }
      current = { start: e.at, end: null, mode: modeOfEvent(t), breaks: [], checkInEventId: e.id, checkOutEventId: null, anomalies: [] };
    } else if (OUT_TYPES.has(t)) {
      if (!current) {
        orphans.push(e.id);
        continue;
      }
      const openBreak = current.breaks.find((b) => b.end === null);
      if (openBreak) {
        openBreak.end = e.at;
        current.anomalies.push('open_break_closed_by_check_out');
      }
      current.end = e.at;
      current.checkOutEventId = e.id;
      sessions.push(current);
      current = null;
    } else if (t === 'break_start') {
      if (!current || current.breaks.some((b) => b.end === null)) {
        orphans.push(e.id);
        continue;
      }
      current.breaks.push({ start: e.at, end: null });
    } else if (t === 'break_end') {
      const open = current?.breaks.find((b) => b.end === null);
      if (!open) {
        orphans.push(e.id);
        continue;
      }
      open.end = e.at;
    }
  }
  if (current) sessions.push(current);
  return { sessions, orphans };
}

/** Current state derived from the employee's effective events. */
export function currentState(events: EngineEvent[]): AttendanceState {
  const { sessions } = buildSessions(events);
  const last = sessions[sessions.length - 1];
  if (!last || last.end !== null) return 'off';
  return last.breaks.some((b) => b.end === null) ? 'on_break' : 'working';
}

// ---------------------------------------------------------------------------
// Shift scheduling
// ---------------------------------------------------------------------------

export interface ScheduledWindow {
  start: Date;
  end: Date;
}

/** Scheduled windows of a shift on a given local date (segments that cross midnight end the next day). */
export function scheduledWindows(shift: ShiftDefinition, date: DateKey, tz: string): ScheduledWindow[] {
  let dayOffset = 0;
  let prevEnd = -Infinity;
  return shift.segments.map((seg) => {
    let s = parseHm(seg.start) + dayOffset;
    if (s < prevEnd) {
      dayOffset += 1440;
      s += 1440;
    }
    let e = parseHm(seg.end) + dayOffset;
    if (e <= s) e += 1440;
    prevEnd = e;
    return { start: zonedToUtc(date, s, tz), end: zonedToUtc(date, e, tz) };
  });
}

export function shiftAppliesOn(shift: ShiftDefinition, date: DateKey): boolean {
  return shift.workdays.includes(weekdayOfAd(parseDateKey(date)));
}

export function scheduledMinutes(shift: ShiftDefinition, date: DateKey, tz: string): number {
  if (shift.kind === 'flexible' && shift.requiredMinutes) return shift.requiredMinutes;
  return scheduledWindows(shift, date, tz).reduce((m, w) => m + (w.end.getTime() - w.start.getTime()) / 60_000, 0);
}

/**
 * Work date a session belongs to. Without a shift it is the local date of check-in.
 * With a shift, it is the date (D-1, D or D+1) whose scheduled start is closest to the
 * check-in — so a night-shift check-in at 21:50 or a late one at 00:20 both belong to the
 * shift that started on the previous evening.
 */
export function attributeWorkDate(checkIn: Date, tz: string, shift?: ShiftDefinition | null): DateKey {
  const local = localDateKey(checkIn, tz);
  if (!shift || shift.kind === 'flexible' || shift.segments.length === 0) return local;
  let best = local;
  let bestDiff = Infinity;
  for (const d of [addDaysToKey(local, -1), local, addDaysToKey(local, 1)]) {
    if (!shiftAppliesOn(shift, d)) continue;
    const w = scheduledWindows(shift, d, tz)[0]!;
    const diff = Math.abs(checkIn.getTime() - w.start.getTime());
    if (diff < bestDiff) {
      bestDiff = diff;
      best = d;
    }
  }
  // Ignore attribution further than 12h from any scheduled start (unscheduled work).
  return bestDiff <= 12 * 3_600_000 ? best : local;
}

// ---------------------------------------------------------------------------
// Daily evaluation (produces the per-day "facts" used by reports and future payroll)
// ---------------------------------------------------------------------------

export interface DayContext {
  date: DateKey;
  tz: string;
  sessions: WorkSession[];
  shift: ShiftDefinition | null;
  rules: AttendanceRules;
  isHoliday: boolean;
  isWeeklyOff: boolean;
  leave: 'full' | 'half' | null;
  /** Used to tell an in-progress day from a missed check-out. */
  now: Date;
}

export type DayFlag =
  | 'missing_check_out'
  | 'worked_on_holiday'
  | 'worked_while_on_leave'
  | 'insufficient_hours'
  | 'in_progress'
  | 'unscheduled_work';

export interface DayResult {
  date: DateKey;
  status: DayStatus;
  scheduled: boolean;
  firstIn: Date | null;
  lastOut: Date | null;
  grossMinutes: number;
  breakMinutes: number;
  unpaidBreakMinutes: number;
  /** Payable worked minutes = gross − unpaid break. */
  workedMinutes: number;
  scheduledMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  flags: DayFlag[];
}

const mins = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 60_000;

export function evaluateDay(ctx: DayContext): DayResult {
  const { sessions, shift, rules, tz, date, now } = ctx;
  const flags: DayFlag[] = [];
  const shiftToday = shift && shiftAppliesOn(shift, date) ? shift : null;
  const scheduled = !!shiftToday && !ctx.isHoliday && !ctx.isWeeklyOff;

  let gross = 0;
  let breaks = 0;
  let open = false;
  for (const s of sessions) {
    const end = s.end ?? (isSameOrFutureDay(date, now, tz) ? now : null);
    if (!s.end) {
      if (end) {
        open = true;
        flags.push('in_progress');
      } else flags.push('missing_check_out');
    }
    if (!end) continue;
    gross += Math.max(0, mins(s.start, end));
    for (const b of s.breaks) {
      const be = b.end ?? end;
      breaks += Math.max(0, mins(b.start, be));
    }
  }
  let unpaidBreak = Math.max(0, breaks - rules.paidBreakMinutes);
  if (breaks === 0 && rules.autoBreakDeductMinutes > 0 && gross > rules.halfDayMinMinutes) {
    unpaidBreak = rules.autoBreakDeductMinutes;
  }
  const worked = Math.max(0, Math.round(gross - unpaidBreak));

  const firstIn = sessions[0]?.start ?? null;
  const closed = sessions.filter((s) => s.end);
  const lastOut = closed.length ? closed[closed.length - 1]!.end : null;

  let sched = 0;
  let late = 0;
  let early = 0;
  if (shiftToday) {
    sched = Math.round(scheduledMinutes(shiftToday, date, tz));
    if (firstIn && scheduled) {
      if (shiftToday.kind === 'flexible') {
        if (shiftToday.flexWindow) {
          const latest = zonedToUtc(date, parseHm(shiftToday.flexWindow.latest), tz);
          const over = mins(latest, firstIn);
          if (over > rules.graceMinutes) late = Math.round(over);
        }
      } else {
        const windows = scheduledWindows(shiftToday, date, tz);
        const over = mins(windows[0]!.start, firstIn);
        if (over > rules.graceMinutes) late = Math.round(over);
        const lastSessionOpen = sessions.length > 0 && !sessions[sessions.length - 1]!.end;
        if (lastOut && !lastSessionOpen) {
          const under = mins(lastOut, windows[windows.length - 1]!.end);
          if (under > rules.earlyLeaveGraceMinutes) early = Math.round(under);
        }
      }
    }
  }

  let overtime = 0;
  if (rules.overtimeEnabled) {
    const base = scheduled ? sched : 0;
    const extra = worked - base;
    if (extra > rules.overtimeThresholdMinutes) overtime = extra;
  }

  let status: DayStatus;
  const hasWork = sessions.length > 0;
  const fullMin = shiftToday?.kind === 'flexible' && shiftToday.requiredMinutes ? shiftToday.requiredMinutes : rules.fullDayMinMinutes;

  if (ctx.leave === 'full') {
    status = 'on_leave';
    if (hasWork) flags.push('worked_while_on_leave');
  } else if (ctx.isHoliday || ctx.isWeeklyOff) {
    status = hasWork ? 'present' : ctx.isHoliday ? 'holiday' : 'weekly_off';
    if (hasWork) flags.push('worked_on_holiday');
  } else if (!shiftToday && !hasWork) {
    status = shift ? 'weekly_off' : 'not_scheduled';
  } else if (!hasWork) {
    if (ctx.leave === 'half') status = 'half_day_leave';
    else status = date > localDateKey(now, tz) ? 'upcoming' : 'absent';
  } else if (open) {
    status = late > 0 ? 'late' : 'present';
  } else if (flags.includes('missing_check_out') && closed.length === 0) {
    status = 'incomplete';
  } else {
    const needFull = ctx.leave === 'half' ? rules.halfDayMinMinutes : fullMin;
    if (worked >= needFull) status = ctx.leave === 'half' ? 'half_day_leave' : late > 0 ? 'late' : 'present';
    else if (worked >= rules.halfDayMinMinutes) status = 'half_day';
    else {
      status = 'absent';
      flags.push('insufficient_hours');
    }
    if (!shiftToday) flags.push('unscheduled_work');
  }

  return {
    date,
    status,
    scheduled,
    firstIn,
    lastOut,
    grossMinutes: Math.round(gross),
    breakMinutes: Math.round(breaks),
    unpaidBreakMinutes: Math.round(unpaidBreak),
    workedMinutes: worked,
    scheduledMinutes: scheduled ? sched : 0,
    lateMinutes: late,
    earlyLeaveMinutes: early,
    overtimeMinutes: overtime,
    flags: [...new Set(flags)],
  };
}

function isSameOrFutureDay(date: DateKey, now: Date, tz: string): boolean {
  return date >= localDateKey(now, tz);
}

/** Group sessions by attributed work date. */
export function groupSessionsByWorkDate(sessions: WorkSession[], tz: string, shift?: ShiftDefinition | null): Map<DateKey, WorkSession[]> {
  const map = new Map<DateKey, WorkSession[]>();
  for (const s of sessions) {
    const d = attributeWorkDate(s.start, tz, shift);
    const list = map.get(d) ?? [];
    list.push(s);
    map.set(d, list);
  }
  return map;
}
