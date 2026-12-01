import { type AttendanceMethod, type AttendanceRules, DEFAULT_RULES } from './types';

/** Per-organization (or per-group) attendance policy. Stored versioned; events reference the version used. */
export interface VerificationPolicy {
  /** Methods employees may use. */
  allowedMethods: AttendanceMethod[];
  /** Office check-in/out must be inside a branch geofence. */
  requireGeofence: boolean;
  /** Office check-in/out must include a scanned branch QR. */
  requireQr: boolean;
  /** Require a fresh selfie with each check-in/out (needs object storage configured). */
  requireSelfie: boolean;
  maxAccuracyM: number;
  maxLocationAgeS: number;
  /** What to do when GPS uncertainty straddles the geofence boundary. */
  uncertainAction: 'review' | 'reject' | 'accept';
  /** What to do when the fix is clearly outside every geofence. */
  outsideAction: 'reject' | 'review';
  /** Extra metres of tolerance added to every geofence (tall buildings, urban canyons). */
  geofenceToleranceM: number;
  webAttendance: boolean;
  webRequireLocation: boolean;
  remoteRequireLocation: boolean;
  fieldRequireNote: boolean;
  fieldRequiresApproval: boolean;
  offlineAllowed: boolean;
  /** Offline events older than this (after clock-skew correction) are refused; employee files a correction instead. */
  offlineMaxAgeHours: number;
  offlineAutoVerify: boolean;
  /** Bind attendance to registered devices (first device auto-registers). */
  deviceRestriction: boolean;
  /** Risk score at or above which an event goes to review. */
  reviewRiskThreshold: number;
  clockSkewToleranceS: number;
}

export interface PolicyConfig {
  rules: AttendanceRules;
  verification: VerificationPolicy;
  /** Precise coordinates are redacted after this many days (geofence result is kept). */
  locationRetentionDays: number;
  /** Selfie images are deleted after this many days. */
  selfieRetentionDays: number;
}

export const DEFAULT_VERIFICATION: VerificationPolicy = {
  allowedMethods: ['gps', 'geofence', 'qr', 'gps_qr', 'web', 'manual', 'biometric'],
  requireGeofence: true,
  requireQr: false,
  requireSelfie: false,
  maxAccuracyM: 50,
  maxLocationAgeS: 60,
  uncertainAction: 'review',
  outsideAction: 'reject',
  geofenceToleranceM: 0,
  webAttendance: true,
  webRequireLocation: true,
  remoteRequireLocation: false,
  fieldRequireNote: false,
  fieldRequiresApproval: false,
  offlineAllowed: true,
  offlineMaxAgeHours: 72,
  offlineAutoVerify: false,
  deviceRestriction: false,
  reviewRiskThreshold: 50,
  clockSkewToleranceS: 120,
};

export const DEFAULT_POLICY: PolicyConfig = {
  rules: DEFAULT_RULES,
  verification: DEFAULT_VERIFICATION,
  locationRetentionDays: 90,
  selfieRetentionDays: 30,
};

/** Merge a partial (possibly older-shaped) stored config with current defaults. */
export function normalizePolicy(stored: Partial<PolicyConfig> | null | undefined): PolicyConfig {
  return {
    rules: { ...DEFAULT_RULES, ...(stored?.rules ?? {}) },
    verification: { ...DEFAULT_VERIFICATION, ...(stored?.verification ?? {}) },
    locationRetentionDays: stored?.locationRetentionDays ?? DEFAULT_POLICY.locationRetentionDays,
    selfieRetentionDays: stored?.selfieRetentionDays ?? DEFAULT_POLICY.selfieRetentionDays,
  };
}
