/**
 * Location-fix acquisition policy — PURE (the platform reader is injected), unit tested.
 *
 * Rules:
 *  - Only FRESH fixes count: a fix whose timestamp is older than `freshMs` when it arrives is treated as a
 *    cached/last-known position and discarded (Android can hand back an old fused position).
 *  - Retry up to `maxAttempts` while the reported accuracy is worse than the policy's `maxAccuracyM`.
 *  - Keep the best (smallest accuracy radius) fresh fix seen; report it even on failure so the UI can show ±m.
 *  - Client-side geofence evaluation is a PREVIEW ONLY; the server decides.
 */
import { type Geofence, type GeofenceEvaluation, evaluateGeofence } from '@samay/core';
import type { GeofenceInfo, LocationPayload } from '../api/types';

export interface RawFix {
  lat: number;
  lng: number;
  /** Reported horizontal accuracy (m); null when the platform gives none. */
  accuracyM: number | null;
  /** Epoch ms when the fix was produced (platform timestamp). */
  timestamp: number;
  /** Android `isFromMockProvider` / iOS simulated, when exposed (expo-location `mocked`). */
  mocked?: boolean;
}

export interface AcquireOptions {
  getFix: () => Promise<RawFix>;
  now: () => number;
  maxAccuracyM: number;
  maxAttempts?: number;
  /** A fix older than this when received is considered cached. */
  freshMs?: number;
  onAttempt?: (attempt: number, maxAttempts: number, best: RawFix | null) => void;
  isCancelled?: () => boolean;
}

export type AcquireResult =
  | { ok: true; fix: RawFix; attempts: number }
  | { ok: false; reason: 'low_accuracy' | 'stale' | 'error' | 'cancelled'; best: RawFix | null; attempts: number; error?: unknown };

export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_FRESH_MS = 15_000;

const acc = (f: RawFix) => (f.accuracyM === null || !Number.isFinite(f.accuracyM) ? Number.POSITIVE_INFINITY : f.accuracyM);

export function isFresh(fix: RawFix, nowMs: number, freshMs = DEFAULT_FRESH_MS): boolean {
  return nowMs - fix.timestamp <= freshMs;
}

export async function acquireFix(o: AcquireOptions): Promise<AcquireResult> {
  const max = Math.max(1, o.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
  const freshMs = o.freshMs ?? DEFAULT_FRESH_MS;
  let best: RawFix | null = null;
  let sawStale = false;
  let lastError: unknown;
  for (let attempt = 1; attempt <= max; attempt++) {
    if (o.isCancelled?.()) return { ok: false, reason: 'cancelled', best, attempts: attempt - 1 };
    o.onAttempt?.(attempt, max, best);
    let fix: RawFix;
    try {
      fix = await o.getFix();
    } catch (e) {
      lastError = e;
      continue;
    }
    if (!isFresh(fix, o.now(), freshMs)) {
      sawStale = true;
      continue;
    }
    if (!best || acc(fix) < acc(best)) best = fix;
    if (acc(fix) <= o.maxAccuracyM) return { ok: true, fix, attempts: attempt };
  }
  if (best) return { ok: false, reason: 'low_accuracy', best, attempts: max };
  if (sawStale) return { ok: false, reason: 'stale', best: null, attempts: max };
  return { ok: false, reason: 'error', best: null, attempts: max, error: lastError };
}

/** Wire payload. capturedAt is clamped to "now" so a GPS timestamp slightly ahead of the system clock is not rejected as future. */
export function toLocationPayload(fix: RawFix, nowMs: number): LocationPayload {
  const ts = Math.min(fix.timestamp, nowMs);
  const out: LocationPayload = {
    lat: fix.lat,
    lng: fix.lng,
    accuracyM: Math.round(acc(fix) === Number.POSITIVE_INFINITY ? 9999 : acc(fix) * 10) / 10,
    capturedAt: new Date(ts).toISOString(),
  };
  if (typeof fix.mocked === 'boolean') out.isMocked = fix.mocked;
  return out;
}

/** Client-side preview of the geofence decision (same core algorithm as the server, but NOT authoritative). */
export function previewGeofence(fix: RawFix, fences: GeofenceInfo[]): GeofenceEvaluation {
  const gf: Geofence[] = fences.map((f) => ({ id: f.id, lat: f.lat, lng: f.lng, radiusM: f.radiusM, name: f.name ?? undefined }));
  return evaluateGeofence({ lat: fix.lat, lng: fix.lng, accuracyM: acc(fix) === Number.POSITIVE_INFINITY ? 9999 : acc(fix) }, gf);
}
