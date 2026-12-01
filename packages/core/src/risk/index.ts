import { distanceMeters, impliedSpeedKmh, type LatLng } from '../geo';

/**
 * Layered risk signals. No single signal marks an employee as fraudulent: the score only
 * decides whether an event needs human review. Reviewers see every flag with its evidence.
 */
export type RiskFlag =
  | 'mock_location'
  | 'clock_skew'
  | 'impossible_travel'
  | 'repeated_exact_coordinates'
  | 'stale_fix'
  | 'low_accuracy'
  | 'unregistered_device'
  | 'qr_reuse'
  | 'offline_delayed_sync'
  | 'geofence_uncertain'
  | 'outside_geofence';

export const RISK_WEIGHTS: Record<RiskFlag, number> = {
  mock_location: 60,
  impossible_travel: 45,
  qr_reuse: 45,
  clock_skew: 30,
  repeated_exact_coordinates: 25,
  outside_geofence: 40,
  unregistered_device: 20,
  geofence_uncertain: 15,
  stale_fix: 15,
  offline_delayed_sync: 10,
  low_accuracy: 10,
};

export interface RiskInput {
  isMocked?: boolean;
  clockSkewSeconds?: number;
  clockSkewToleranceSeconds?: number;
  current?: LatLng & { at: Date };
  previous?: LatLng & { at: Date };
  /** Recent fixes for the same employee (newest first). */
  recentFixes?: LatLng[];
  fixAgeSeconds?: number;
  maxFixAgeSeconds?: number;
  accuracyM?: number;
  maxAccuracyM?: number;
  deviceRegistered?: boolean;
  deviceRestrictionEnabled?: boolean;
  qrNonceReused?: boolean;
  offlineDelayHours?: number;
  geofenceResult?: 'inside' | 'outside' | 'uncertain' | 'no_geofence';
  /** Max plausible ground speed (km/h). Default 250 — faster than any road travel in Nepal; flights are rare but possible, hence review not rejection. */
  maxSpeedKmh?: number;
}

export interface RiskAssessment {
  flags: RiskFlag[];
  score: number;
  level: 'low' | 'medium' | 'high';
  evidence: Partial<Record<RiskFlag, string>>;
}

export function assessRisk(input: RiskInput): RiskAssessment {
  const flags: RiskFlag[] = [];
  const evidence: Partial<Record<RiskFlag, string>> = {};
  const add = (f: RiskFlag, why: string) => {
    flags.push(f);
    evidence[f] = why;
  };

  if (input.isMocked) add('mock_location', 'Device reported the location came from a mock provider');
  if (input.clockSkewSeconds !== undefined && Math.abs(input.clockSkewSeconds) > (input.clockSkewToleranceSeconds ?? 120)) {
    add('clock_skew', `Device clock differs from server by ${input.clockSkewSeconds}s`);
  }
  if (input.current && input.previous) {
    const speed = impliedSpeedKmh(input.previous, input.current);
    if (speed > (input.maxSpeedKmh ?? 250)) add('impossible_travel', `Implied speed ${Number.isFinite(speed) ? Math.round(speed) : '∞'} km/h since previous event`);
  }
  if (input.current && input.recentFixes && input.recentFixes.length >= 2) {
    // Real GPS jitters by metres between fixes; bit-identical coordinates repeated across days suggest replay.
    const same = input.recentFixes.filter((p) => p.lat === input.current!.lat && p.lng === input.current!.lng).length;
    if (same >= 2) add('repeated_exact_coordinates', `Identical coordinates submitted ${same + 1} times`);
  }
  if (input.fixAgeSeconds !== undefined && input.fixAgeSeconds > (input.maxFixAgeSeconds ?? 60)) {
    add('stale_fix', `Location fix was ${Math.round(input.fixAgeSeconds)}s old`);
  }
  if (input.accuracyM !== undefined && input.maxAccuracyM !== undefined && input.accuracyM > input.maxAccuracyM) {
    add('low_accuracy', `Reported accuracy ±${Math.round(input.accuracyM)} m exceeds ±${input.maxAccuracyM} m`);
  }
  if (input.deviceRestrictionEnabled && input.deviceRegistered === false) add('unregistered_device', 'Device is not registered for this employee');
  if (input.qrNonceReused) add('qr_reuse', 'This QR code was already used by this employee');
  if (input.offlineDelayHours !== undefined && input.offlineDelayHours > 12) add('offline_delayed_sync', `Recorded offline, synced ${Math.round(input.offlineDelayHours)}h later`);
  if (input.geofenceResult === 'uncertain') add('geofence_uncertain', 'GPS uncertainty overlaps the geofence boundary');
  if (input.geofenceResult === 'outside') add('outside_geofence', 'Location is outside all authorized geofences');

  const score = Math.min(100, flags.reduce((s, f) => s + RISK_WEIGHTS[f], 0));
  const level = score >= 50 ? 'high' : score >= 20 ? 'medium' : 'low';
  return { flags, score, level, evidence };
}

/** Distance helper re-exported for convenience in reviewers' evidence. */
export { distanceMeters };
