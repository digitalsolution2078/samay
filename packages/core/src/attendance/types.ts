export const ATTENDANCE_EVENT_TYPES = [
  'check_in',
  'check_out',
  'break_start',
  'break_end',
  'field_check_in',
  'field_check_out',
  'remote_check_in',
  'remote_check_out',
  'manual_adjustment',
] as const;
export type AttendanceEventType = (typeof ATTENDANCE_EVENT_TYPES)[number];

export const ATTENDANCE_METHODS = ['gps', 'geofence', 'qr', 'gps_qr', 'selfie', 'gps_selfie', 'face', 'web', 'manual', 'biometric'] as const;
export type AttendanceMethod = (typeof ATTENDANCE_METHODS)[number];

export const VERIFICATION_STATUSES = ['verified', 'pending_sync', 'pending_review', 'rejected', 'corrected'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const WORKING_MODES = ['office', 'remote', 'field'] as const;
export type WorkingMode = (typeof WORKING_MODES)[number];

export type AttendanceState = 'off' | 'working' | 'on_break';

/** Minimal event shape the engine needs; the DB row has many more fields. */
export interface EngineEvent {
  id: string;
  type: AttendanceEventType;
  /** Effective time of the event (server time for online, bounded device time for offline). */
  at: Date;
  verification: VerificationStatus;
  /** For manual_adjustment events: what the adjustment represents. */
  adjustmentOf?: 'check_in' | 'check_out' | 'break_start' | 'break_end';
  /** If set, this event supersedes (voids) the referenced event in calculations. */
  supersedesEventId?: string;
}

export interface ShiftSegment {
  /** 'HH:mm' local */
  start: string;
  /** 'HH:mm' local; if ≤ start the segment crosses midnight */
  end: string;
}

export interface ShiftDefinition {
  id: string;
  name: string;
  kind: 'fixed' | 'flexible' | 'rotating' | 'night' | 'split' | 'part_time';
  /** One segment for normal shifts, several for split shifts. */
  segments: ShiftSegment[];
  /** Days of week this shift applies (0 = Sunday … 6 = Saturday). */
  workdays: number[];
  /** Flexible shifts: required minutes per day instead of a fixed start. */
  requiredMinutes?: number;
  /** Flexible shifts: earliest/latest allowed start ('HH:mm'). */
  flexWindow?: { earliest: string; latest: string };
}

export interface AttendanceRules {
  graceMinutes: number;
  /** Leaving this many minutes before shift end counts as early departure (after grace). */
  earlyLeaveGraceMinutes: number;
  /** Worked minutes below which the day is a half day (if > 0 and < fullDayMinMinutes). */
  halfDayMinMinutes: number;
  /** Worked minutes required for a full present day. */
  fullDayMinMinutes: number;
  /** Paid break allowance per day; break time beyond it is unpaid (deducted). */
  paidBreakMinutes: number;
  /** Automatic unpaid break deducted when no breaks were recorded (0 to disable). */
  autoBreakDeductMinutes: number;
  overtimeEnabled: boolean;
  /** Overtime counts only beyond this many minutes after the scheduled work. */
  overtimeThresholdMinutes: number;
  /** Count only verified events (pending review events are excluded from payroll facts). */
  verifiedOnly: boolean;
}

export const DEFAULT_RULES: AttendanceRules = {
  graceMinutes: 10,
  earlyLeaveGraceMinutes: 10,
  halfDayMinMinutes: 240,
  fullDayMinMinutes: 420,
  paidBreakMinutes: 60,
  autoBreakDeductMinutes: 0,
  overtimeEnabled: false,
  overtimeThresholdMinutes: 30,
  verifiedOnly: false,
};

export type DayStatus =
  | 'present'
  | 'late'
  | 'half_day'
  | 'absent'
  | 'on_leave'
  | 'half_day_leave'
  | 'holiday'
  | 'weekly_off'
  | 'incomplete'
  | 'not_scheduled'
  | 'upcoming';
