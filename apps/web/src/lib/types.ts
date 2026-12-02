/** Response shapes of the SAMAY API (subset used by the web app). */

export interface DayResult {
  date: string;
  status: string;
  scheduled: boolean;
  firstIn: string | null;
  lastOut: string | null;
  grossMinutes: number;
  breakMinutes: number;
  workedMinutes: number;
  scheduledMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  flags: string[];
}

export interface AttendanceEvent {
  id: string;
  employeeId: string;
  branchId: string | null;
  type: string;
  method: string;
  workingMode: string;
  occurredAt: string;
  workDate: string;
  verificationStatus: string;
  geofenceResult: string | null;
  distanceM?: number | null;
  lat?: number | null;
  lng?: number | null;
  accuracyM?: number | null;
  isOffline: boolean;
  riskScore: number | null;
  riskFlags: string[] | null;
  note: string | null;
  visitReference: string | null;
  reviewNote: string | null;
  fullName?: string;
  employeeCode?: string;
  branchName?: string | null;
}

export interface Shift {
  id: string;
  name: string;
  kind: 'fixed' | 'flexible' | 'rotating' | 'night' | 'split' | 'part_time';
  segments: Array<{ start: string; end: string }>;
  workdays: number[];
  requiredMinutes?: number | null;
  flexWindow?: { earliest: string; latest: string } | null;
  color?: string | null;
  employeeCount?: number;
}

export interface TodayResponse {
  serverTime: string;
  timezone: string;
  today: string;
  employee: { id: string; fullName: string; employeeCode: string; designation: string | null; photoUrl: string | null; branchId: string | null; branchName: string | null; workingMode: 'office' | 'remote' | 'field'; status: string };
  state: 'off' | 'working' | 'on_break';
  allowedActions: Array<'check_in' | 'check_out' | 'break_start' | 'break_end'>;
  shift: Shift | null;
  holiday: { name: string; nameNe: string | null } | null;
  day: DayResult | null;
  events: AttendanceEvent[];
  geofences: Array<{ id: string; name: string; lat: number; lng: number; radiusM: number }>;
  verification: {
    allowedMethods: string[];
    requireGeofence: boolean;
    requireQr: boolean;
    maxAccuracyM: number;
    maxLocationAgeS: number;
    webAttendance: boolean;
    webRequireLocation: boolean;
    remoteRequireLocation: boolean;
    fieldRequireNote: boolean;
  };
}

export interface Employee {
  id: string;
  employeeCode: string;
  fullName: string;
  photoUrl: string | null;
  phone: string | null;
  email: string | null;
  designation: string | null;
  departmentId: string | null;
  departmentName?: string | null;
  branchId: string | null;
  branchName?: string | null;
  teamId: string | null;
  teamName?: string | null;
  managerId: string | null;
  employmentType: string;
  joiningDate: string | null;
  status: 'active' | 'inactive' | 'terminated';
  workingMode: 'office' | 'remote' | 'field';
  shiftId: string | null;
  shiftName?: string | null;
  attendancePolicyId?: string | null;
  hasAccount?: boolean;
  userId?: string | null;
  emergencyContact?: { name: string; relation?: string; phone: string } | null;
}

export interface Branch {
  id: string;
  name: string;
  code: string | null;
  address: string | null;
  province: string | null;
  phone: string | null;
  qrMode: 'dynamic' | 'static' | 'disabled';
  qrRotationSeconds: number;
  allowedNetworks: string[];
  status: string;
  employeeCount: number;
  locations: Array<{ id: string; name: string; lat: number; lng: number; radiusM: number }>;
}

export interface Department {
  id: string;
  name: string;
  parentId: string | null;
  employeeCount: number;
}
export interface Team {
  id: string;
  name: string;
  departmentId: string | null;
  branchId: string | null;
  employeeCount: number;
}

export interface LeaveType {
  id: string;
  code: string;
  name: string;
  nameNe: string | null;
  paid: boolean;
  annualDays: number;
  accrual: 'upfront' | 'monthly' | 'none';
  carryForwardMax: number | null;
  allowHalfDay: boolean;
  allowNegative: boolean;
  countNonWorkingDays: boolean;
  documentRequiredAfterDays: number | null;
  approvalLevels: number;
  color: string | null;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  fullName: string;
  employeeCode: string;
  leaveTypeId: string;
  leaveTypeName: string;
  leaveTypeNameNe: string | null;
  startDate: string;
  endDate: string;
  startHalf: boolean;
  endHalf: boolean;
  days: number;
  reason: string;
  status: string;
  currentLevel: number;
  approvalLevels: number;
  createdAt: string;
}

export interface LeaveBalance {
  leaveTypeId: string;
  code: string;
  name: string;
  nameNe: string | null;
  paid: boolean;
  accrual: string;
  allowHalfDay: boolean;
  annualDays: number;
  accrued: number;
  carriedForward: number;
  adjustment: number;
  used: number;
  pending: number;
  available: number;
  unlimited: boolean;
}

export interface Correction {
  id: string;
  employeeId: string;
  fullName: string;
  employeeCode: string;
  workDate: string;
  kind: string;
  proposed: Array<{ type: string; at: string }>;
  reason: string;
  status: string;
  decisionNote: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface Holiday {
  id: string;
  date: string;
  name: string;
  nameNe: string | null;
  kind: string;
  branchId: string | null;
  branchName?: string | null;
  province: string | null;
  isOptional: boolean;
  isWorkingDay: boolean;
  status: 'draft' | 'published';
  source: string | null;
}

export interface Plan {
  code: string;
  name: string;
  nameNe: string | null;
  monthlyPricePaisa: number | null;
  annualPricePaisa: number | null;
  minEmployees: number;
  maxEmployees: number | null;
  maxBranches: number | null;
  trialDays: number;
  features: string[];
  contactSales?: boolean;
}

export interface Policy {
  id: string;
  name: string;
  isDefault: boolean;
  currentVersion: number;
  employeeCount: number;
  versionCreatedAt: string;
  config: {
    rules: Record<string, number | boolean>;
    verification: Record<string, unknown> & { allowedMethods: string[] };
    locationRetentionDays: number;
    selfieRetentionDays: number;
  };
}
