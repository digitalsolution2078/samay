import type { PoolClient } from 'pg';
import {
  type AttendanceEventType,
  type AttendanceMethod,
  type EngineEvent,
  type PolicyConfig,
  type ShiftDefinition,
  type VerificationStatus,
  type WorkingMode,
  assessRisk,
  attributeWorkDate,
  buildSessions,
  currentState,
  evaluateGeofence,
  isCheckIn,
  isCheckOut,
  localDateKey,
  modeOfEvent,
  normalizePolicy,
  transition,
  validateFix,
  verifyQr,
} from '@samay/core';
import { AppError, conflict, unprocessable } from '../lib/errors';
import { hmacSha256 } from '../lib/crypto';
import { emitWebhook, notify } from '../lib/audit';

export interface LocationInput {
  lat: number;
  lng: number;
  accuracyM: number;
  capturedAt: Date;
  isMocked?: boolean;
}

export interface RecordInput {
  clientEventId: string;
  type: Exclude<AttendanceEventType, 'manual_adjustment'>;
  method: AttendanceMethod;
  location?: LocationInput;
  qrToken?: string;
  note?: string;
  visitReference?: string;
  deviceId?: string;
  appVersion?: string;
  /** Captured offline: deviceRecordedAt is when the employee tapped, deviceSentAt when the sync request left the device. */
  offline?: { deviceRecordedAt: Date; deviceSentAt: Date };
  /** Device clock at submission for online events (X-Device-Time), used for fix-age and skew checks. */
  deviceTime?: Date;
}

export interface RecordMeta {
  orgId: string;
  userId: string;
  employeeId: string;
  tz: string;
  now: Date;
  sessionId?: string;
  ip?: string;
  userAgent?: string;
  /** Manual attendance recorded by an authorized admin on behalf of the employee. */
  manualBy?: string;
}

export interface RecordResult {
  duplicate: boolean;
  event: Record<string, unknown>;
  state: 'off' | 'working' | 'on_break';
}

export interface EmployeeRow {
  id: string;
  user_id: string | null;
  full_name: string;
  status: string;
  branch_id: string | null;
  team_id: string | null;
  manager_id: string | null;
  working_mode: WorkingMode;
  shift_id: string | null;
  attendance_policy_id: string | null;
}

export async function loadPolicy(c: PoolClient, orgId: string, policyId: string | null): Promise<{ policyId: string; version: number; config: PolicyConfig }> {
  const { rows } = await c.query(
    `SELECT p.id, p.current_version, v.config
       FROM attendance_policies p JOIN attendance_policy_versions v ON v.policy_id = p.id AND v.version = p.current_version
      WHERE p.org_id = $1 AND (p.id = $2 OR ($2::uuid IS NULL AND p.is_default))
      ORDER BY (p.id = $2) DESC NULLS LAST LIMIT 1`,
    [orgId, policyId],
  );
  if (!rows[0]) throw new AppError(500, 'policy_missing', 'No attendance policy configured');
  return { policyId: rows[0].id, version: rows[0].current_version, config: normalizePolicy(rows[0].config) };
}

export function rowToShift(r: Record<string, any> | undefined | null): ShiftDefinition | null {
  if (!r) return null;
  return { id: r.id, name: r.name, kind: r.kind, segments: r.segments ?? [], workdays: r.workdays ?? [], requiredMinutes: r.required_minutes ?? undefined, flexWindow: r.flex_window ?? undefined };
}

/** Effective shift for an employee on a date: dated assignment wins over the default shift. */
export async function loadShift(c: PoolClient, orgId: string, emp: { id: string; shift_id: string | null }, date: string): Promise<ShiftDefinition | null> {
  const { rows } = await c.query(
    `SELECT s.* FROM shifts s
      WHERE s.org_id = $1 AND s.id = coalesce(
        (SELECT shift_id FROM shift_assignments a WHERE a.org_id = $1 AND a.employee_id = $2 AND a.effective_from <= $3::date
            AND (a.effective_to IS NULL OR a.effective_to >= $3::date) ORDER BY a.effective_from DESC LIMIT 1),
        $4::uuid)`,
    [orgId, emp.id, date, emp.shift_id],
  );
  return rowToShift(rows[0]);
}

export function rowToEngine(r: Record<string, any>): EngineEvent {
  return {
    id: r.id,
    type: r.type,
    at: new Date(r.occurred_at),
    verification: r.verification_status as VerificationStatus,
    adjustmentOf: r.adjustment_of ?? undefined,
    supersedesEventId: r.supersedes_event_id ?? undefined,
  };
}

const QR_METHODS = new Set<AttendanceMethod>(['qr', 'gps_qr']);
const GPS_METHODS = new Set<AttendanceMethod>(['gps', 'geofence', 'gps_qr', 'gps_selfie']);
const SELFIE_METHODS = new Set<AttendanceMethod>(['selfie', 'gps_selfie']);

export async function recordAttendance(c: PoolClient, meta: RecordMeta, input: RecordInput): Promise<RecordResult> {
  const { orgId, employeeId, now, tz } = meta;

  // Serialize submissions per employee: concurrent double-taps / parallel syncs cannot both pass the state check.
  const { rows: empRows } = await c.query<EmployeeRow>('SELECT * FROM employees WHERE org_id = $1 AND id = $2 FOR UPDATE', [orgId, employeeId]);
  const emp = empRows[0];
  if (!emp) throw new AppError(404, 'employee_not_found', 'Employee profile not found');

  const existing = await c.query('SELECT * FROM attendance_events WHERE org_id = $1 AND employee_id = $2 AND client_event_id = $3', [orgId, employeeId, input.clientEventId]);
  if (existing.rows[0]) {
    const st = await stateFor(c, orgId, employeeId, now);
    return { duplicate: true, event: existing.rows[0], state: st };
  }
  if (emp.status !== 'active') throw new AppError(403, 'employee_inactive', 'Employee profile is inactive');

  const policy = await loadPolicy(c, orgId, emp.attendance_policy_id);
  const v = policy.config.verification;
  const flags: string[] = [];

  // ---- method & working mode
  const mode = modeOfEvent(input.type);
  if (!meta.manualBy) {
    if (!v.allowedMethods.includes(input.method)) throw unprocessable('method_not_allowed', `Attendance method '${input.method}' is not enabled`);
    if (input.method === 'manual' || input.method === 'biometric') throw unprocessable('method_not_allowed', 'This method can only be recorded by an administrator or a registered device');
    if (input.method === 'web' && !v.webAttendance) throw unprocessable('method_not_allowed', 'Web attendance is disabled for you');
    if (mode === 'remote' && emp.working_mode !== 'remote') throw unprocessable('mode_not_allowed', 'Remote attendance is only available to remote employees');
    if (mode === 'field' && emp.working_mode !== 'field') throw unprocessable('mode_not_allowed', 'Field attendance is only available to field employees');
    if (mode === 'field' && v.fieldRequireNote && isCheckIn(input.type) && !input.note && !input.visitReference) {
      throw unprocessable('note_required', 'Add a visit reference or note for field check-in');
    }
    if (SELFIE_METHODS.has(input.method) || v.requireSelfie) {
      throw unprocessable('method_not_available', 'Selfie verification requires object storage, which is not configured on this server');
    }
  }

  // ---- effective time (server time online; bounded, skew-corrected device time offline)
  let occurredAt = now;
  let clockSkewS: number | null = null;
  let offlineDelayHours: number | undefined;
  if (input.offline) {
    if (!v.offlineAllowed) throw unprocessable('offline_not_allowed', 'Offline attendance is disabled for your organization');
    clockSkewS = Math.round((now.getTime() - input.offline.deviceSentAt.getTime()) / 1000);
    const corrected = new Date(input.offline.deviceRecordedAt.getTime() + clockSkewS * 1000);
    if (input.offline.deviceRecordedAt.getTime() > input.offline.deviceSentAt.getTime() + 60_000) {
      throw unprocessable('offline_invalid_time', 'Recorded time is after the sync time');
    }
    occurredAt = corrected > now ? now : corrected;
    offlineDelayHours = (now.getTime() - occurredAt.getTime()) / 3_600_000;
    if (offlineDelayHours > v.offlineMaxAgeHours) {
      throw unprocessable('offline_too_old', `Offline records older than ${v.offlineMaxAgeHours} hours cannot be synced. Submit an attendance correction instead.`);
    }
  } else if (input.deviceTime) {
    clockSkewS = Math.round((now.getTime() - input.deviceTime.getTime()) / 1000);
  }
  const deviceNow = input.offline?.deviceSentAt ?? input.deviceTime ?? now;

  // ---- location
  const needsLocation =
    GPS_METHODS.has(input.method) ||
    mode === 'field' ||
    (mode === 'remote' && v.remoteRequireLocation) ||
    (input.method === 'web' && v.webRequireLocation && mode === 'office') ||
    (mode === 'office' && v.requireGeofence && !meta.manualBy && input.method !== 'qr');
  let geofence: { result: string; locationId: string | null; distanceM: number | null } = { result: 'not_required', locationId: null, distanceM: null };
  let fixAgeS: number | undefined;
  if (input.location) {
    const rejections = validateFix({ ...input.location }, { maxAccuracyM: v.maxAccuracyM, maxAgeS: v.maxLocationAgeS }, deviceNow);
    fixAgeS = (deviceNow.getTime() - input.location.capturedAt.getTime()) / 1000;
    if (rejections.includes('invalid_coordinates')) throw unprocessable('location_invalid', 'Location coordinates are invalid');
    if (rejections.includes('accuracy_too_low')) {
      throw unprocessable('location_accuracy_too_low', `GPS accuracy ±${Math.round(input.location.accuracyM)} m is worse than the required ±${v.maxAccuracyM} m. Move to an open area and retry.`, {
        accuracyM: input.location.accuracyM,
        requiredM: v.maxAccuracyM,
      });
    }
    if (rejections.includes('fix_too_old') || rejections.includes('fix_in_future')) {
      throw unprocessable('location_stale', 'Location reading is too old. Retry to get a fresh location.');
    }
  } else if (needsLocation && !meta.manualBy) {
    throw unprocessable('location_required', 'A fresh location is required for this attendance');
  }

  // ---- QR
  let qrNonce: string | null = null;
  let branchId = emp.branch_id;
  if (QR_METHODS.has(input.method) || input.qrToken) {
    if (!input.qrToken) throw unprocessable('qr_required', 'Scan the office QR code');
    const parsedBranch = input.qrToken.split('.')[2];
    const { rows: brs } = await c.query('SELECT id, qr_secret, qr_mode, qr_rotation_seconds, qr_static_version FROM branches WHERE org_id = $1 AND id::text = $2 AND status = $3', [
      orgId,
      parsedBranch ?? '',
      'active',
    ]);
    const br = brs[0];
    if (!br || br.qr_mode === 'disabled') throw unprocessable('qr_invalid', 'This QR code is not valid for your organization');
    if (emp.branch_id && br.id !== emp.branch_id) throw unprocessable('qr_wrong_branch', 'This QR code belongs to a different branch');
    const res = verifyQr(hmacSha256, input.qrToken, {
      secret: br.qr_secret,
      now: occurredAt,
      dynamic: { rotationSeconds: br.qr_rotation_seconds, acceptPreviousWindows: 1 },
      staticKeyVersion: br.qr_static_version,
    });
    if (!res.ok) throw unprocessable(res.error === 'expired' ? 'qr_expired' : 'qr_invalid', res.error === 'expired' ? 'This QR code has expired' : 'This QR code is not valid');
    if (res.qr.kind === 'static' && !input.location) throw unprocessable('location_required', 'Static QR codes require location verification');
    if (res.qr.kind === 'dynamic' && br.qr_mode === 'static') throw unprocessable('qr_invalid', 'This QR code is not valid');
    const used = await c.query('INSERT INTO qr_nonce_uses (org_id, employee_id, nonce, branch_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING nonce', [
      orgId,
      employeeId,
      `${res.qr.nonce}:${input.type}`,
      br.id,
    ]);
    if (!used.rowCount) throw unprocessable('qr_reused', 'This QR code was already used. Scan the current code.');
    qrNonce = res.qr.nonce;
    branchId = br.id;
  } else if (mode === 'office' && v.requireQr && !meta.manualBy && input.method !== 'web') {
    throw unprocessable('qr_required', 'Your organization requires scanning the office QR code');
  }

  // ---- office network restriction for web attendance (IP is NOT treated as location; it is only a network check)
  if (input.method === 'web' && !meta.manualBy && branchId && meta.ip) {
    const { rows: net } = await c.query(
      `SELECT cardinality(allowed_networks) > 0 AS restricted, $3::inet <<= ANY(allowed_networks) AS allowed FROM branches WHERE org_id = $1 AND id = $2`,
      [orgId, branchId, meta.ip],
    );
    if (net[0]?.restricted && !net[0].allowed) throw unprocessable('network_not_allowed', 'Web attendance is only allowed from the office network');
  }

  // ---- geofence (office mode)
  if (input.location && mode === 'office' && (v.requireGeofence || GPS_METHODS.has(input.method))) {
    const { rows: fences } = await c.query(
      `SELECT id, lat, lng, radius_m, name FROM branch_locations WHERE org_id = $1 AND ($2::uuid IS NULL OR branch_id = $2)`,
      [orgId, branchId],
    );
    const ev = evaluateGeofence(
      input.location,
      fences.map((f) => ({ id: f.id, lat: f.lat, lng: f.lng, radiusM: f.radius_m, name: f.name })),
      v.geofenceToleranceM,
    );
    geofence = { result: ev.result, locationId: ev.nearest?.geofenceId ?? null, distanceM: ev.nearest?.distanceM ?? null };
    if (ev.result === 'outside' && v.outsideAction === 'reject' && !meta.manualBy) {
      throw unprocessable('outside_geofence', `You are ${Math.round(ev.boundaryDistanceM ?? 0)} m outside the allowed area of ${ev.nearest?.name ?? 'the office'}`, {
        distanceM: ev.nearest?.distanceM,
        radiusM: ev.nearest?.radiusM,
        accuracyM: input.location.accuracyM,
      });
    }
    if (ev.result === 'uncertain' && v.uncertainAction === 'reject' && !meta.manualBy) {
      throw unprocessable('geofence_uncertain', 'Your location is too imprecise near the office boundary. Retry for a better GPS fix.', {
        distanceM: ev.nearest?.distanceM,
        radiusM: ev.nearest?.radiusM,
        accuracyM: input.location.accuracyM,
      });
    }
    if (ev.result === 'no_geofence') flags.push('no_geofence_configured');
  }

  // ---- device binding
  let deviceRegistered: boolean | undefined;
  if (v.deviceRestriction && input.deviceId && !meta.manualBy) {
    const { rows: devs } = await c.query('SELECT device_id FROM employee_devices WHERE org_id = $1 AND employee_id = $2 AND revoked_at IS NULL', [orgId, employeeId]);
    if (devs.length === 0) {
      await c.query('INSERT INTO employee_devices (org_id, employee_id, device_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [orgId, employeeId, input.deviceId]);
      deviceRegistered = true;
    } else deviceRegistered = devs.some((d) => d.device_id === input.deviceId);
  }

  // ---- state machine (against events effective before this one)
  const { rows: evRows } = await c.query(
    `SELECT id, type, occurred_at, verification_status, adjustment_of, supersedes_event_id, work_date, lat, lng
       FROM attendance_events WHERE org_id = $1 AND employee_id = $2 AND occurred_at >= $3::timestamptz - interval '3 days'
      ORDER BY occurred_at`,
    [orgId, employeeId, occurredAt],
  );
  const before = evRows.filter((r) => new Date(r.occurred_at) <= occurredAt);
  const after = evRows.filter((r) => new Date(r.occurred_at) > occurredAt);
  const stateBefore = currentState(before.map(rowToEngine));
  const t = transition(stateBefore, input.type);
  if (!t.ok) throw conflict(t.error, stateMessage(t.error), { state: stateBefore });
  if (after.length > 0) flags.push('out_of_order');

  // ---- work date: check-ins are attributed via shift; other events follow their open session
  let workDate: string;
  const prelimDate = localDateKey(occurredAt, tz);
  const shift = await loadShift(c, orgId, emp, prelimDate);
  if (isCheckIn(input.type)) workDate = attributeWorkDate(occurredAt, tz, shift);
  else {
    const { sessions } = buildSessions(before.map(rowToEngine));
    const open = sessions[sessions.length - 1];
    const openRow = before.find((r) => r.id === open?.checkInEventId);
    workDate = openRow?.work_date ?? prelimDate;
  }

  // ---- risk
  const lastWithLoc = [...before].reverse().find((r) => r.lat !== null && r.lng !== null);
  const recent = before.filter((r) => r.lat !== null).slice(-5).map((r) => ({ lat: r.lat, lng: r.lng }));
  const risk = assessRisk({
    isMocked: input.location?.isMocked,
    clockSkewSeconds: clockSkewS ?? undefined,
    clockSkewToleranceSeconds: v.clockSkewToleranceS,
    current: input.location ? { lat: input.location.lat, lng: input.location.lng, at: occurredAt } : undefined,
    previous: input.location && lastWithLoc ? { lat: lastWithLoc.lat, lng: lastWithLoc.lng, at: new Date(lastWithLoc.occurred_at) } : undefined,
    recentFixes: input.location ? recent : undefined,
    fixAgeSeconds: fixAgeS,
    maxFixAgeSeconds: v.maxLocationAgeS,
    deviceRegistered,
    deviceRestrictionEnabled: v.deviceRestriction,
    offlineDelayHours,
    geofenceResult: geofence.result === 'not_required' ? undefined : (geofence.result as 'inside' | 'outside' | 'uncertain' | 'no_geofence'),
  });

  // ---- verification status
  let status: VerificationStatus = 'verified';
  const reviewReasons: string[] = [];
  if (input.offline && !v.offlineAutoVerify) reviewReasons.push('offline');
  if (risk.score >= v.reviewRiskThreshold) reviewReasons.push('risk');
  if (geofence.result === 'uncertain' && v.uncertainAction === 'review') reviewReasons.push('geofence_uncertain');
  if (geofence.result === 'outside' && v.outsideAction === 'review') reviewReasons.push('outside_geofence');
  if (mode === 'field' && v.fieldRequiresApproval) reviewReasons.push('field_approval');
  if (flags.includes('out_of_order')) reviewReasons.push('out_of_order');
  if (reviewReasons.length && !meta.manualBy) status = 'pending_review';

  const { rows: inserted } = await c.query(
    `INSERT INTO attendance_events (
        org_id, employee_id, branch_id, client_event_id, type, method, working_mode, occurred_at, server_received_at, device_recorded_at, synced_at,
        is_offline, clock_skew_s, work_date, lat, lng, accuracy_m, location_captured_at, geofence_result, geofence_location_id, distance_m,
        verification_status, policy_id, policy_version, shift_id, device_id, auth_session_id, ip, user_agent, app_version,
        risk_score, risk_flags, risk_evidence, qr_nonce, note, visit_reference, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37)
     RETURNING *`,
    [
      orgId, employeeId, branchId, input.clientEventId, input.type, meta.manualBy && input.method !== 'biometric' ? 'manual' : input.method, mode, occurredAt, now,
      input.offline?.deviceRecordedAt ?? input.deviceTime ?? null, input.offline ? now : null, !!input.offline, clockSkewS, workDate,
      input.location?.lat ?? null, input.location?.lng ?? null, input.location?.accuracyM ?? null, input.location?.capturedAt ?? null,
      geofence.result, geofence.locationId, geofence.distanceM, status, policy.policyId, policy.version, shift?.id ?? null,
      input.deviceId ?? null, meta.sessionId ?? null, meta.ip ?? null, meta.userAgent?.slice(0, 300) ?? null, input.appVersion ?? null,
      risk.score, [...risk.flags, ...flags], { ...risk.evidence, reviewReasons }, qrNonce, input.note ?? null, input.visitReference ?? null,
      meta.manualBy ?? meta.userId,
    ],
  );
  const event = inserted[0];

  const hookData = { eventId: event.id, employeeId, type: input.type, occurredAt: occurredAt.toISOString(), verificationStatus: status, workDate };
  if (isCheckIn(input.type)) await emitWebhook(c, orgId, 'attendance.checked_in', hookData);
  if (isCheckOut(input.type)) await emitWebhook(c, orgId, 'attendance.checked_out', hookData);
  if (status === 'pending_review') {
    await emitWebhook(c, orgId, 'attendance.flagged', { ...hookData, riskFlags: event.risk_flags });
    await notifyReviewers(c, orgId, emp, event.id, `${emp.full_name}: attendance needs review`);
  }
  return { duplicate: false, event, state: t.next };
}

async function notifyReviewers(c: PoolClient, orgId: string, emp: EmployeeRow, eventId: string, title: string) {
  // Reviewers: org-wide reviewers + the branch's managers. Dedupe per event.
  const { rows } = await c.query(
    `SELECT DISTINCT m.user_id FROM memberships m JOIN roles r ON r.id = m.role_id
      WHERE m.org_id = $1 AND m.status = 'active' AND 'attendance.review' = ANY(r.permissions)
        AND (r.scope = 'organization' OR (r.scope = 'branches' AND $2::uuid = ANY(m.scope_branch_ids)))
      LIMIT 50`,
    [orgId, emp.branch_id],
  );
  for (const r of rows) {
    await notify(c, { orgId, userId: r.user_id, kind: 'attendance.review', title, body: 'Open SAMAY to review the flagged attendance record.', data: { eventId }, dedupeKey: `review:${eventId}` });
  }
}

export async function stateFor(c: PoolClient, orgId: string, employeeId: string, at: Date) {
  const { rows } = await c.query(
    `SELECT id, type, occurred_at, verification_status, adjustment_of, supersedes_event_id FROM attendance_events
      WHERE org_id = $1 AND employee_id = $2 AND occurred_at BETWEEN $3::timestamptz - interval '3 days' AND $3::timestamptz ORDER BY occurred_at`,
    [orgId, employeeId, at],
  );
  return currentState(rows.map(rowToEngine));
}

function stateMessage(code: string): string {
  switch (code) {
    case 'already_checked_in':
      return 'You are already checked in';
    case 'not_checked_in':
      return 'You are not checked in';
    case 'already_on_break':
      return 'You are already on a break';
    case 'not_on_break':
      return 'You are not on a break';
    default:
      return 'Invalid attendance action';
  }
}
