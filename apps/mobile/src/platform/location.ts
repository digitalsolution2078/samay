/**
 * Foreground-only location access (expo-location). No background permission is ever requested, no task manager,
 * no watchers left running: a fix is read on demand at the moment of an attendance action (or an opt-in SOS).
 */
import * as Location from 'expo-location';
import type { RawFix } from '../location/fix';

export type LocationPermission = 'granted' | 'approximate' | 'denied' | 'blocked' | 'undetermined';

function classify(p: Location.LocationPermissionResponse): LocationPermission {
  if (p.status === 'granted') {
    // iOS 14+ "Precise: Off" or Android "Approximate" grant.
    if (p.ios?.accuracy === 'reduced' || p.android?.accuracy === 'coarse') return 'approximate';
    return 'granted';
  }
  if (p.status === 'undetermined') return 'undetermined';
  return p.canAskAgain ? 'denied' : 'blocked';
}

export async function getLocationPermission(): Promise<LocationPermission> {
  try {
    return classify(await Location.getForegroundPermissionsAsync());
  } catch {
    return 'undetermined';
  }
}

/** Shows the OS prompt. Call only after the in-app explainer (`location.disclosure`). */
export async function requestLocationPermission(): Promise<LocationPermission> {
  return classify(await Location.requestForegroundPermissionsAsync());
}

export async function locationServicesEnabled(): Promise<boolean> {
  try {
    return await Location.hasServicesEnabledAsync();
  } catch {
    return false;
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('location_timeout')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/**
 * One fresh high-accuracy reading. getCurrentPositionAsync requests a new fix (it does not return the
 * last-known position); freshness is still verified by the caller (src/location/fix.ts).
 */
export async function readFix(timeoutMs = 20_000): Promise<RawFix> {
  const loc = await withTimeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest, mayShowUserSettingsDialog: true }), timeoutMs);
  return {
    lat: loc.coords.latitude,
    lng: loc.coords.longitude,
    accuracyM: loc.coords.accuracy ?? null,
    timestamp: loc.timestamp,
    mocked: typeof loc.mocked === 'boolean' ? loc.mocked : undefined,
  };
}
