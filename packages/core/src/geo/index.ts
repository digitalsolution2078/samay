export interface LatLng {
  lat: number;
  lng: number;
}

export interface LocationFix extends LatLng {
  /** Reported horizontal accuracy radius in metres (68% confidence on both platforms). */
  accuracyM: number;
  /** When the fix was acquired (device clock). */
  capturedAt: Date;
  /** Android `isFromMockProvider` / `isMock`, when the platform exposes it. */
  isMocked?: boolean;
}

export interface Geofence extends LatLng {
  id: string;
  radiusM: number;
  name?: string;
}

const EARTH_RADIUS_M = 6_371_008.8; // IUGG mean radius

export function isValidLatLng(p: LatLng): boolean {
  return (
    Number.isFinite(p.lat) && Number.isFinite(p.lng) && p.lat >= -90 && p.lat <= 90 && p.lng >= -180 && p.lng <= 180
  );
}

/** Great-circle distance in metres (Haversine). Error vs. WGS84 ellipsoid is <0.5%, i.e. <1 m at geofence scales. */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLng = (b.lng - a.lng) * toRad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toRad) * Math.cos(b.lat * toRad) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

export type FixRejection = 'invalid_coordinates' | 'accuracy_too_low' | 'fix_too_old' | 'fix_in_future';

export interface FixPolicy {
  /** Maximum acceptable reported accuracy radius (m). */
  maxAccuracyM: number;
  /** Maximum age of the fix at submission (s). */
  maxAgeS: number;
}

export const DEFAULT_FIX_POLICY: FixPolicy = { maxAccuracyM: 50, maxAgeS: 60 };

/** Validates a fix against policy. `now` is the device time at submission (fix age is measured on one clock). */
export function validateFix(fix: LocationFix, policy: FixPolicy, now: Date): FixRejection[] {
  const reasons: FixRejection[] = [];
  if (!isValidLatLng(fix) || !Number.isFinite(fix.accuracyM) || fix.accuracyM < 0) reasons.push('invalid_coordinates');
  else if (fix.accuracyM > policy.maxAccuracyM) reasons.push('accuracy_too_low');
  const ageS = (now.getTime() - fix.capturedAt.getTime()) / 1000;
  if (ageS > policy.maxAgeS) reasons.push('fix_too_old');
  if (ageS < -30) reasons.push('fix_in_future');
  return reasons;
}

export type GeofenceResult = 'inside' | 'outside' | 'uncertain' | 'no_geofence';

export interface GeofenceEvaluation {
  result: GeofenceResult;
  /** Nearest geofence and distance from the fix to its centre. */
  nearest: { geofenceId: string; distanceM: number; radiusM: number; name?: string } | null;
  /** Distance from the fix to the nearest geofence boundary (negative → inside). */
  boundaryDistanceM: number | null;
}

/**
 * Decide whether a fix is within any authorized geofence, accounting for GPS uncertainty.
 *
 *   inside     : distance + accuracy ≤ radius        (entire uncertainty circle inside)
 *   outside    : distance − accuracy > radius        (entire uncertainty circle outside)
 *   uncertain  : otherwise                            (boundary case; retry or review per policy)
 *
 * `toleranceM` widens the fence for "inside" decisions only (e.g. tall buildings), default 0.
 */
export function evaluateGeofence(fix: LatLng & { accuracyM: number }, fences: Geofence[], toleranceM = 0): GeofenceEvaluation {
  if (fences.length === 0) return { result: 'no_geofence', nearest: null, boundaryDistanceM: null };
  let best: GeofenceEvaluation | null = null;
  let bestRank = 3;
  const rank: Record<GeofenceResult, number> = { inside: 0, uncertain: 1, outside: 2, no_geofence: 3 };
  for (const f of fences) {
    const d = distanceMeters(fix, f);
    const r = f.radiusM + toleranceM;
    let result: GeofenceResult;
    if (d + fix.accuracyM <= r) result = 'inside';
    else if (d - fix.accuracyM > r) result = 'outside';
    else result = 'uncertain';
    const ev: GeofenceEvaluation = {
      result,
      nearest: { geofenceId: f.id, distanceM: Math.round(d * 10) / 10, radiusM: f.radiusM, name: f.name },
      boundaryDistanceM: Math.round((d - f.radiusM) * 10) / 10,
    };
    if (
      !best ||
      rank[result] < bestRank ||
      (rank[result] === bestRank && d < (best.nearest?.distanceM ?? Infinity))
    ) {
      best = ev;
      bestRank = rank[result];
    }
  }
  return best!;
}

/** Implied ground speed between two fixes in km/h (for impossible-travel detection). */
export function impliedSpeedKmh(a: LatLng & { at: Date }, b: LatLng & { at: Date }): number {
  const hours = Math.abs(b.at.getTime() - a.at.getTime()) / 3_600_000;
  const km = distanceMeters(a, b) / 1000;
  if (hours === 0) return km > 0.5 ? Infinity : 0;
  return km / hours;
}
