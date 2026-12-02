/**
 * Today's timeline and live state, merging server events with this phone's offline queue — PURE, unit tested.
 * Uses the shared @samay/core state machine so the phone and the server agree on what "working" means.
 */
import {
  type AttendanceMethod,
  type AttendanceState,
  type EngineEvent,
  type VerificationStatus,
  type WorkingMode,
  allowedActions,
  buildSessions,
  currentState,
} from '@samay/core';
import type { EventType, ServerEvent, UiAction, VerificationInfo } from '../api/types';
import { type QueuedEvent, displayStatus } from '../offline/queue';

export interface TimelineItem {
  id: string;
  clientEventId?: string;
  type: EventType | 'manual_adjustment';
  adjustmentOf?: UiAction;
  at: Date;
  status: VerificationStatus;
  source: 'server' | 'queue';
  method?: AttendanceMethod;
  geofenceResult?: string | null;
  isOffline?: boolean;
  reviewNote?: string | null;
  rejectCode?: string;
  rejectMessage?: string;
  supersedesEventId?: string;
}

/**
 * @param skewMs server clock minus device clock (from /today serverTime). Pending offline events are placed
 *               at their device time corrected by this offset, mirroring what the server will do.
 */
export function buildTimeline(serverEvents: ServerEvent[], queued: QueuedEvent[], skewMs = 0): TimelineItem[] {
  const seenClientIds = new Set(serverEvents.map((e) => e.clientEventId));
  const seenIds = new Set(serverEvents.map((e) => e.id));
  const items: TimelineItem[] = serverEvents.map((e) => ({
    id: e.id,
    clientEventId: e.clientEventId,
    type: e.type,
    adjustmentOf: e.adjustmentOf ?? undefined,
    at: new Date(e.occurredAt),
    status: e.verificationStatus,
    source: 'server',
    method: e.method,
    geofenceResult: e.geofenceResult,
    isOffline: e.isOffline,
    reviewNote: e.reviewNote,
    supersedesEventId: e.supersedesEventId ?? undefined,
  }));
  for (const q of queued) {
    if (seenClientIds.has(q.clientEventId) || (q.serverEventId && seenIds.has(q.serverEventId))) continue;
    const at = q.status === 'synced' && q.serverOccurredAt ? new Date(q.serverOccurredAt) : new Date(Date.parse(q.deviceRecordedAt) + skewMs);
    items.push({
      id: q.serverEventId ?? `local:${q.clientEventId}`,
      clientEventId: q.clientEventId,
      type: q.body.type,
      at,
      status: displayStatus(q),
      source: 'queue',
      method: q.body.method,
      isOffline: true,
      rejectCode: q.rejectCode,
      rejectMessage: q.rejectMessage,
    });
  }
  return items.sort((a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id));
}

export function toEngine(items: TimelineItem[]): EngineEvent[] {
  return items.map((i) => ({
    id: i.id,
    type: i.type,
    at: i.at,
    verification: i.status,
    adjustmentOf: i.adjustmentOf,
    supersedesEventId: i.supersedesEventId,
  }));
}

/** State including not-yet-synced events (rejected ones are ignored by the core engine). */
export function projectState(items: TimelineItem[]): AttendanceState {
  return currentState(toEngine(items));
}

export function projectedActions(items: TimelineItem[]): UiAction[] {
  return allowedActions(projectState(items));
}

/** Live worked minutes (gross minus breaks) up to `now`, for the home-screen counter. */
export function workedMinutesNow(items: TimelineItem[], now: Date): number {
  const { sessions } = buildSessions(toEngine(items));
  let ms = 0;
  for (const s of sessions) {
    const end = s.end ?? now;
    let span = end.getTime() - s.start.getTime();
    for (const b of s.breaks) span -= (b.end ?? end).getTime() - b.start.getTime();
    ms += Math.max(0, span);
  }
  return Math.floor(ms / 60_000);
}

export function eventTypeFor(action: UiAction, mode: WorkingMode): EventType {
  if (action === 'check_in') return mode === 'field' ? 'field_check_in' : mode === 'remote' ? 'remote_check_in' : 'check_in';
  if (action === 'check_out') return mode === 'field' ? 'field_check_out' : mode === 'remote' ? 'remote_check_out' : 'check_out';
  return action;
}

export interface MethodPlan {
  /** Ask for a GPS fix. */
  needsLocation: boolean;
  /** Location is mandatory (no fallback when it fails). */
  locationMandatory: boolean;
  /** Office QR must be scanned. */
  requiresQr: boolean;
  /** The QR alternative may be offered. */
  qrAvailable: boolean;
  /** Ask for a visit reference / note (field). */
  showFieldNote: boolean;
  fieldNoteRequired: boolean;
}

export function planFor(mode: WorkingMode, action: UiAction, v: VerificationInfo): MethodPlan {
  const qrAllowed = v.allowedMethods.includes('gps_qr') || v.allowedMethods.includes('qr');
  if (mode === 'field') {
    return {
      needsLocation: true,
      locationMandatory: true,
      requiresQr: false,
      qrAvailable: false,
      showFieldNote: action === 'check_in' || action === 'check_out',
      fieldNoteRequired: v.fieldRequireNote && action === 'check_in',
    };
  }
  if (mode === 'remote') {
    return {
      needsLocation: true,
      locationMandatory: v.remoteRequireLocation,
      requiresQr: false,
      qrAvailable: false,
      showFieldNote: false,
      fieldNoteRequired: false,
    };
  }
  return {
    needsLocation: true,
    // With QR the server accepts method 'qr' without GPS (dynamic QR only); without QR the geofence needs GPS.
    locationMandatory: !v.requireQr,
    requiresQr: v.requireQr,
    qrAvailable: v.requireQr || qrAllowed,
    showFieldNote: false,
    fieldNoteRequired: false,
  };
}

/**
 * Method sent to the API. 'web' is used ONLY for remote staff whose policy does not require location when no fix
 * could be taken — the API has no location-less mobile method (reported as an API gap).
 */
export function methodFor(mode: WorkingMode, hasLocation: boolean, hasQr: boolean): AttendanceMethod {
  if (hasQr) return hasLocation ? 'gps_qr' : 'qr';
  if (!hasLocation && mode === 'remote') return 'web';
  return 'gps';
}
