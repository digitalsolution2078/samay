import { type DateKey, diffDateKeys, eachDateKey } from '../calendar';

export interface LeaveDayInput {
  start: DateKey;
  end: DateKey;
  /** First day taken as a half day (second half). */
  startHalf?: boolean;
  /** Last day taken as a half day (first half). */
  endHalf?: boolean;
  /** Returns true for holidays / weekly offs that should not consume leave. */
  isNonWorkingDay: (d: DateKey) => boolean;
  /** If true, non-working days inside the range DO consume leave ("sandwich" rule). Default false. */
  countNonWorkingDays?: boolean;
}

export interface LeaveDayBreakdown {
  days: number;
  dates: Array<{ date: DateKey; portion: 0 | 0.5 | 1; nonWorking: boolean }>;
}

export class LeaveValidationError extends Error {
  constructor(public code: 'end_before_start' | 'range_too_long' | 'half_day_same_day_conflict', message: string) {
    super(message);
    this.name = 'LeaveValidationError';
  }
}

/** Holiday-aware leave day count. Supports half days at either end; a single-day half leave is 0.5. */
export function countLeaveDays(input: LeaveDayInput): LeaveDayBreakdown {
  if (diffDateKeys(input.end, input.start) < 0) throw new LeaveValidationError('end_before_start', 'End date is before start date');
  if (diffDateKeys(input.end, input.start) > 366) throw new LeaveValidationError('range_too_long', 'Leave range exceeds one year');
  const single = input.start === input.end;
  if (single && input.startHalf && input.endHalf) {
    throw new LeaveValidationError('half_day_same_day_conflict', 'Use a single half-day flag for one-day half leave');
  }
  const dates = eachDateKey(input.start, input.end).map((date) => {
    const nonWorking = input.isNonWorkingDay(date);
    let portion: 0 | 0.5 | 1 = nonWorking && !input.countNonWorkingDays ? 0 : 1;
    if (portion && ((date === input.start && input.startHalf) || (date === input.end && input.endHalf))) portion = 0.5;
    return { date, portion, nonWorking };
  });
  return { days: dates.reduce((s, d) => s + d.portion, 0), dates };
}

export interface AccrualInput {
  /** Annual entitlement in days. */
  annualDays: number;
  /** 'upfront' grants everything at period start; 'monthly' accrues 1/12 per completed month. */
  method: 'upfront' | 'monthly';
  /** Completed months in the leave period so far (0–12). */
  monthsCompleted: number;
  /** Carry-forward from previous period (already capped). */
  carriedForward: number;
  used: number;
  pending: number;
  /** Round accrued balance to this step (e.g. 0.5). */
  roundingStep?: number;
}

export function leaveBalance(i: AccrualInput): { accrued: number; available: number; total: number } {
  const step = i.roundingStep ?? 0.5;
  const raw = i.method === 'upfront' ? i.annualDays : (i.annualDays * Math.min(12, Math.max(0, i.monthsCompleted))) / 12;
  const accrued = Math.floor(raw / step) * step;
  const total = accrued + i.carriedForward;
  return { accrued, total, available: Math.max(0, total - i.used - i.pending) };
}

export function carryForward(remaining: number, maxCarry: number | null): number {
  if (remaining <= 0) return 0;
  return maxCarry === null ? remaining : Math.min(remaining, maxCarry);
}
