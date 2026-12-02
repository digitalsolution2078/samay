/**
 * Maps API / client error codes to a localized message key plus the recovery the UI should offer.
 * Pure — unit tested. Codes come from apps/api/src/services/attendance.ts and the attendance routes.
 */
import type { TKey } from '../i18n';

export type Recovery =
  | 'retry' // same action again
  | 'retry_location' // get a fresh GPS fix and resubmit
  | 'scan_qr' // open the QR scanner
  | 'open_settings' // OS settings (permissions / location services)
  | 'request_correction' // file an attendance correction
  | 'refresh' // reload today's state (state-machine conflicts)
  | 'sign_in' // session expired
  | 'contact_admin' // nothing the employee can do in the app
  | 'none';

export interface ErrorInfo {
  key: TKey;
  recovery: Recovery;
  /** Interpolation variables for the message, derived from error details when available. */
  vars?: Record<string, string | number>;
}

const MAP: Record<string, ErrorInfo> = {
  // state machine (409)
  already_checked_in: { key: 'errors.already_checked_in', recovery: 'refresh' },
  not_checked_in: { key: 'errors.not_checked_in', recovery: 'refresh' },
  already_on_break: { key: 'errors.already_on_break', recovery: 'refresh' },
  not_on_break: { key: 'errors.not_on_break', recovery: 'refresh' },
  invalid_event: { key: 'x.err.invalid_event', recovery: 'refresh' },
  // location / geofence (422)
  outside_geofence: { key: 'errors.outside_geofence', recovery: 'retry_location' },
  geofence_uncertain: { key: 'location.uncertain', recovery: 'retry_location' },
  location_accuracy_too_low: { key: 'location.lowAccuracy', recovery: 'retry_location' },
  location_stale: { key: 'x.err.location_stale', recovery: 'retry_location' },
  location_required: { key: 'x.err.location_required', recovery: 'retry_location' },
  location_invalid: { key: 'x.err.location_invalid', recovery: 'retry_location' },
  // QR
  qr_required: { key: 'x.err.qr_required', recovery: 'scan_qr' },
  qr_expired: { key: 'errors.qr_expired', recovery: 'scan_qr' },
  qr_reused: { key: 'errors.qr_reused', recovery: 'scan_qr' },
  qr_invalid: { key: 'errors.qr_invalid', recovery: 'scan_qr' },
  qr_wrong_branch: { key: 'x.err.qr_wrong_branch', recovery: 'scan_qr' },
  // policy
  method_not_allowed: { key: 'errors.method_not_allowed', recovery: 'contact_admin' },
  mode_not_allowed: { key: 'x.err.mode_not_allowed', recovery: 'contact_admin' },
  method_not_available: { key: 'x.err.method_not_available', recovery: 'contact_admin' },
  note_required: { key: 'x.checkin.fieldNoteRequired', recovery: 'retry' },
  employee_inactive: { key: 'errors.employee_inactive', recovery: 'contact_admin' },
  employee_not_found: { key: 'x.err.employee_not_found', recovery: 'contact_admin' },
  forbidden: { key: 'errors.forbidden', recovery: 'contact_admin' },
  // offline sync
  offline_too_old: { key: 'x.err.offline_too_old', recovery: 'request_correction' },
  offline_invalid_time: { key: 'x.err.offline_invalid_time', recovery: 'request_correction' },
  offline_not_allowed: { key: 'x.err.offline_not_allowed', recovery: 'request_correction' },
  // transport / auth
  unauthorized: { key: 'x.err.unauthorized', recovery: 'sign_in' },
  rate_limited: { key: 'errors.rate_limited', recovery: 'retry' },
  validation: { key: 'errors.validation', recovery: 'none' },
  network: { key: 'x.err.network', recovery: 'retry' },
  // client-side
  location_permission_denied: { key: 'location.permissionDenied', recovery: 'open_settings' },
  location_approximate: { key: 'location.approximateOnly', recovery: 'open_settings' },
  location_services_off: { key: 'x.checkin.servicesOff', recovery: 'open_settings' },
  location_unavailable: { key: 'location.unavailable', recovery: 'retry_location' },
  location_timeout: { key: 'x.checkin.locationTimeout', recovery: 'retry_location' },
  camera_denied: { key: 'x.checkin.cameraDenied', recovery: 'open_settings' },
  offline_blocked: { key: 'x.checkin.offlineNotAllowed', recovery: 'retry' },
};

export const KNOWN_ERROR_CODES = Object.keys(MAP);

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

export function describeError(code: string, details?: unknown): ErrorInfo {
  const base = MAP[code] ?? { key: 'common.error' as TKey, recovery: 'retry' as Recovery };
  const d = (details ?? {}) as Record<string, unknown>;
  if (code === 'location_accuracy_too_low') {
    const m = num(d.accuracyM);
    return { ...base, vars: { meters: m !== undefined ? Math.round(m) : '?' } };
  }
  return base;
}

/** Best-matching correction kind for a rejected / failed record. */
export function correctionKindFor(code: string | undefined): 'offline_sync' | 'location_failure' | 'other' {
  if (!code) return 'other';
  if (code.startsWith('offline_')) return 'offline_sync';
  if (code.startsWith('location_') || code.includes('geofence') || code.startsWith('qr_')) return 'location_failure';
  return 'other';
}

/** Rejected offline records always come with a correction suggestion, whatever the code. */
export function recoveryForRejectedSync(code: string): Recovery {
  const r = describeError(code).recovery;
  return r === 'contact_admin' ? r : 'request_correction';
}
