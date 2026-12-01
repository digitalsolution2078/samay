export interface Fix {
  lat: number;
  lng: number;
  accuracyM: number;
  capturedAt: string;
}

export type GeoErrorCode = 'denied' | 'unavailable' | 'timeout' | 'unsupported' | 'insecure';

export class GeoError extends Error {
  constructor(public code: GeoErrorCode) {
    super(code);
  }
}

/**
 * One fresh, high-accuracy reading. Called only when the user presses an attendance button
 * (or explicitly asks to use their location) — never in the background.
 */
export function getFix(timeoutMs = 20_000): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (typeof window !== 'undefined' && !window.isSecureContext) return reject(new GeoError('insecure'));
    if (!('geolocation' in navigator)) return reject(new GeoError('unsupported'));
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracyM: Math.max(0, Math.round(p.coords.accuracy ?? 9999)),
          capturedAt: new Date(p.timestamp || Date.now()).toISOString(),
        }),
      (e) => reject(new GeoError(e.code === e.PERMISSION_DENIED ? 'denied' : e.code === e.TIMEOUT ? 'timeout' : 'unavailable')),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
    );
  });
}

/** Great-circle distance in metres (display only; the server makes the decision). */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_008.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Round coordinates for display/storage of office locations (≈ 0.1 m). */
export const roundCoord = (n: number) => Math.round(n * 1e6) / 1e6;
