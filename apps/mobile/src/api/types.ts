/**
 * Wire types for the SAMAY API (`/v1`). These mirror apps/api/src/routes/*.ts. Dates arrive as ISO strings;
 * `date` columns arrive as 'YYYY-MM-DD'. Only the fields the mobile app reads are typed; the server may send more.
 */
import type { AttendanceMethod, AttendanceState, DayStatus, VerificationStatus } from '@samay/core';

export type EventType = 'check_in' | 'check_out' | 'break_start' | 'break_end' | 'field_check_in' | 'field_check_out' | 'remote_check_in' | 'remote_check_out';

export type UiAction = 'check_in' | 'check_out' | 'break_start' | 'break_end';

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface SessionUser {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  emailVerified: boolean;
  isNew: boolean;
}

export interface SessionResponse {
  token: string;
  expiresAt: string;
  user: SessionUser;
}

export interface DeviceInfo {
  name?: string;
  platform?: 'android' | 'ios' | 'web';
}

export interface ServerPreferences {
  locale?: 'en' | 'ne';
  calendar?: 'BS' | 'AD';
  showSecondaryCalendar?: boolean;
  timeFormat?: '12h' | '24h';
  numerals?: 'auto' | 'latin' | 'devanagari';
  theme?: 'system' | 'light' | 'dark';
  timezone?: string | null;
  lastOrgId?: string | null;
  onboardingCompletedAt?: string | null;
}

export interface Membership {
  id: string;
  name: string;
  logoUrl: string | null;
  status: string;
  timezone: string;
  defaultCalendar: 'BS' | 'AD';
  role: { key: string; name: string; nameNe: string | null; scope: string; permissions: string[] };
  employeeId: string | null;
}

export interface MeResponse {
  user: {
    id: string;
    email: string | null;
    emailVerified: boolean;
    phone: string | null;
    phoneVerified: boolean;
    fullName: string;
    avatarUrl: string | null;
    platformRole: string | null;
    createdAt: string;
  };
  preferences: ServerPreferences | null;
  organizations: Membership[];
  pendingJoinRequests: number;
}

export interface LocationPayload {
  lat: number;
  lng: number;
  accuracyM: number;
  /** ISO timestamp of the fix (device clock). */
  capturedAt: string;
  isMocked?: boolean;
}

/** Body of POST /v1/attendance/events (and each element of /sync, plus deviceRecordedAt). */
export interface AttendanceEventBody {
  clientEventId: string;
  type: EventType;
  method: AttendanceMethod;
  location?: LocationPayload;
  qrToken?: string;
  note?: string;
  visitReference?: string;
  deviceId?: string;
  appVersion?: string;
}

/** Attendance event as returned by the API (snake_case columns camel-cased). */
export interface ServerEvent {
  id: string;
  clientEventId: string;
  type: EventType | 'manual_adjustment';
  method: AttendanceMethod;
  workingMode: 'office' | 'remote' | 'field';
  occurredAt: string;
  serverReceivedAt: string;
  deviceRecordedAt: string | null;
  isOffline: boolean;
  workDate: string;
  verificationStatus: VerificationStatus;
  geofenceResult: 'inside' | 'outside' | 'uncertain' | 'no_geofence' | 'not_required' | null;
  distanceM?: number | null;
  accuracyM?: number | null;
  riskFlags?: string[];
  reviewNote?: string | null;
  note?: string | null;
  visitReference?: string | null;
  adjustmentOf?: 'check_in' | 'check_out' | 'break_start' | 'break_end' | null;
  supersedesEventId?: string | null;
}

export interface EventResponse {
  duplicate: boolean;
  state: AttendanceState;
  allowedActions: UiAction[];
  event: ServerEvent;
}

export interface SyncResultItem {
  clientEventId: string;
  status: 'accepted' | 'duplicate' | 'rejected';
  verificationStatus?: VerificationStatus;
  occurredAt?: string;
  eventId?: string;
  code?: string;
  message?: string;
}

export interface SyncRequest {
  deviceSentAt: string;
  events: Array<AttendanceEventBody & { deviceRecordedAt: string }>;
}

export interface SyncResponse {
  results: SyncResultItem[];
}

export interface ShiftInfo {
  id: string;
  name: string;
  kind: string;
  segments: Array<{ start: string; end: string }>;
  workdays: number[];
}

export interface DayInfo {
  date: string;
  status: DayStatus;
  scheduled: boolean;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  breakMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  scheduledMinutes: number;
  flags: string[];
}

export interface GeofenceInfo {
  id: string;
  name: string | null;
  lat: number;
  lng: number;
  radiusM: number;
}

export interface VerificationInfo {
  allowedMethods: AttendanceMethod[];
  requireGeofence: boolean;
  requireQr: boolean;
  requireSelfie: boolean;
  maxAccuracyM: number;
  maxLocationAgeS: number;
  webAttendance: boolean;
  webRequireLocation: boolean;
  remoteRequireLocation: boolean;
  fieldRequireNote: boolean;
  offlineAllowed: boolean;
  offlineMaxAgeHours: number;
}

export interface TodayResponse {
  serverTime: string;
  timezone: string;
  today: string;
  employee: {
    id: string;
    fullName: string;
    employeeCode: string | null;
    designation: string | null;
    photoUrl: string | null;
    branchId: string | null;
    branchName: string | null;
    workingMode: 'office' | 'remote' | 'field';
    status: string;
  };
  state: AttendanceState;
  allowedActions: UiAction[];
  shift: ShiftInfo | null;
  holiday: { name: string; nameNe: string | null } | null;
  day: DayInfo | null;
  events: ServerEvent[];
  geofences: GeofenceInfo[];
  verification: VerificationInfo;
}

export interface HistoryResponse {
  days: DayInfo[];
  events: ServerEvent[];
}

export type CorrectionKind =
  | 'missed_check_in'
  | 'missed_check_out'
  | 'wrong_status'
  | 'location_failure'
  | 'offline_sync'
  | 'wrong_shift'
  | 'fieldwork'
  | 'other';

export interface CorrectionRequestBody {
  workDate: string;
  kind: CorrectionKind;
  proposed: Array<{ type: UiAction; at: string }>;
  targetEventId?: string;
  reason: string;
}

export interface Correction {
  id: string;
  workDate: string;
  kind: CorrectionKind;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  reason: string;
  createdAt: string;
}

export interface LeaveBalance {
  leaveTypeId: string;
  code: string;
  name: string;
  nameNe: string | null;
  paid: boolean;
  color: string | null;
  accrual: 'upfront' | 'monthly' | 'none';
  allowHalfDay: boolean;
  annualDays: number;
  accrued: number;
  used: number;
  pending: number;
  available: number;
  unlimited: boolean;
}

export interface LeaveBalancesResponse {
  period: { start: string; end: string; label?: string };
  balances: LeaveBalance[];
}

export interface LeaveRequest {
  id: string;
  leaveTypeId: string;
  leaveTypeName: string;
  leaveTypeNameNe: string | null;
  startDate: string;
  endDate: string;
  startHalf: boolean;
  endHalf: boolean;
  days: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  createdAt: string;
}

export interface LeaveRequestBody {
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  startHalf: boolean;
  endHalf: boolean;
  reason: string;
}

export interface IdCard {
  id: string;
  serial: string;
  fullName: string;
  employeeCode: string | null;
  designation: string | null;
  department: string | null;
  photoUrl: string | null;
  orgName: string;
  logoUrl: string | null;
  validUntil: string | null;
  issuedAt: string;
  verifyUrl: string;
}

/** Effective organization branding for ID cards (defaults when the plan has no branding). */
export interface Branding {
  enabled: boolean;
  brandColor: string;
  idCardTemplate: string;
  logoUrl: string | null;
}

export interface NotificationItem {
  id: string;
  orgId: string | null;
  kind: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export interface SessionItem {
  id: string;
  deviceName: string | null;
  platform: string | null;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

export interface SosResponse {
  id: string;
  deliveredTo: number;
  emergencyContact: string | null;
  disclaimer: string;
}

export interface JoinResponse {
  requestId: string;
  organization: { name: string };
  status: 'pending';
}

export interface InvitationPreview {
  organization: { name: string; logoUrl: string | null };
  role: string;
}
