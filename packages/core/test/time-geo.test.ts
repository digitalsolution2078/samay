import { describe, expect, it } from 'vitest';
import {
  localDateKey, zonedToUtc, formatTime, zonedParts, timezoneOffsetMinutes, estimateClockSkew, formatDuration, localDayBounds,
  distanceMeters, evaluateGeofence, validateFix, impliedSpeedKmh, normalizePhone, maskPhone, t, catalogs,
} from '../src';

describe('Nepal time', () => {
  it('uses +05:45', () => {
    expect(timezoneOffsetMinutes(new Date('2026-12-01T00:00:00Z'), 'Asia/Kathmandu')).toBe(345);
    // Intl agrees with the fast path
    expect(timezoneOffsetMinutes(new Date('2026-12-01T00:00:00Z'), 'Asia/Calcutta')).toBe(330);
  });
  it('local date flips at 18:15 UTC', () => {
    expect(localDateKey(new Date('2026-12-31T18:14:59Z'))).toBe('2026-12-31');
    expect(localDateKey(new Date('2026-12-31T18:15:00Z'))).toBe('2027-01-01');
  });
  it('converts local wall time to UTC including overnight minutes', () => {
    expect(zonedToUtc('2026-12-01', 9 * 60 + 30).toISOString()).toBe('2026-12-01T03:45:00.000Z');
    expect(zonedToUtc('2026-12-01', 24 * 60 + 6 * 60).toISOString()).toBe('2026-12-02T00:15:00.000Z');
    const b = localDayBounds('2026-12-01');
    expect(b.start.toISOString()).toBe('2026-11-30T18:15:00.000Z');
    expect(b.end.toISOString()).toBe('2026-12-01T18:15:00.000Z');
  });
  it('handles DST zones via Intl (New York)', () => {
    expect(zonedToUtc('2026-07-01', 9 * 60, 'America/New_York').toISOString()).toBe('2026-07-01T13:00:00.000Z');
    expect(zonedToUtc('2026-12-01', 9 * 60, 'America/New_York').toISOString()).toBe('2026-12-01T14:00:00.000Z');
  });
  it('formats 12h/24h and Nepali', () => {
    const d = new Date('2026-12-01T08:45:00Z'); // 14:30 NPT
    expect(formatTime(d, 'Asia/Kathmandu', { hour12: false })).toBe('14:30');
    expect(formatTime(d, 'Asia/Kathmandu', { hour12: true })).toBe('2:30 PM');
    expect(formatTime(d, 'Asia/Kathmandu', { hour12: false, numerals: 'devanagari' })).toBe('१४:३०');
    const ne = (iso: string) => formatTime(new Date(iso), 'Asia/Kathmandu', { hour12: true, locale: 'ne', numerals: 'devanagari' });
    expect(ne('2026-12-03T03:15:00Z')).toBe('बिहान ९:००');
    expect(ne(d.toISOString())).toBe('दिउँसो २:३०');
    expect(ne('2026-12-03T12:15:00Z')).toBe('बेलुका ६:००');
    expect(ne('2026-12-03T16:15:00Z')).toBe('राति १०:००');
    expect(zonedParts(d).weekday).toBe(2);
    expect(formatDuration(485)).toBe('8h 05m');
  });
  it('detects device clock skew', () => {
    const server = new Date('2026-12-01T03:00:00Z');
    expect(estimateClockSkew(new Date('2026-12-01T02:59:58Z'), server).suspicious).toBe(false);
    expect(estimateClockSkew(new Date('2026-12-01T02:30:00Z'), server)).toEqual({ skewSeconds: 1800, suspicious: true });
  });
});

describe('geofence', () => {
  const office = { id: 'hq', lat: 27.7172, lng: 85.324, radiusM: 100 };
  const offsetNorth = (m: number) => ({ lat: office.lat + m / 111_195, lng: office.lng });

  it('haversine is accurate at city scale', () => {
    expect(distanceMeters(office, offsetNorth(100))).toBeCloseTo(100, 0);
    // Kathmandu → Pokhara ≈ 140 km straight line
    expect(distanceMeters({ lat: 27.7172, lng: 85.324 }, { lat: 28.2096, lng: 83.9856 }) / 1000).toBeGreaterThan(135);
  });
  it('inside when uncertainty circle fully inside', () => {
    expect(evaluateGeofence({ ...offsetNorth(40), accuracyM: 20 }, [office]).result).toBe('inside');
  });
  it('outside when uncertainty circle fully outside', () => {
    expect(evaluateGeofence({ ...offsetNorth(200), accuracyM: 30 }, [office]).result).toBe('outside');
  });
  it('uncertain at the boundary', () => {
    expect(evaluateGeofence({ ...offsetNorth(95), accuracyM: 15 }, [office]).result).toBe('uncertain');
    expect(evaluateGeofence({ ...offsetNorth(40), accuracyM: 80 }, [office]).result).toBe('uncertain');
  });
  it('picks best of multiple authorized locations', () => {
    const site2 = { id: 'site2', lat: 27.68, lng: 85.31, radiusM: 50 };
    const r = evaluateGeofence({ lat: 27.68, lng: 85.31, accuracyM: 10 }, [office, site2]);
    expect(r.result).toBe('inside');
    expect(r.nearest?.geofenceId).toBe('site2');
  });
  it('no geofence configured', () => {
    expect(evaluateGeofence({ lat: 0, lng: 0, accuracyM: 5 }, []).result).toBe('no_geofence');
  });
  it('validates fix accuracy, staleness and coordinates', () => {
    const now = new Date('2026-12-01T03:00:00Z');
    const policy = { maxAccuracyM: 50, maxAgeS: 60 };
    expect(validateFix({ lat: 27.7, lng: 85.3, accuracyM: 12, capturedAt: new Date(now.getTime() - 5000) }, policy, now)).toEqual([]);
    expect(validateFix({ lat: 27.7, lng: 85.3, accuracyM: 120, capturedAt: now }, policy, now)).toEqual(['accuracy_too_low']);
    expect(validateFix({ lat: 27.7, lng: 85.3, accuracyM: 10, capturedAt: new Date(now.getTime() - 300_000) }, policy, now)).toEqual(['fix_too_old']);
    expect(validateFix({ lat: 95, lng: 85.3, accuracyM: 10, capturedAt: now }, policy, now)).toContain('invalid_coordinates');
  });
  it('implied speed', () => {
    const a = { lat: 27.7172, lng: 85.324, at: new Date('2026-12-01T03:00:00Z') };
    const b = { lat: 28.2096, lng: 83.9856, at: new Date('2026-12-01T03:10:00Z') };
    expect(impliedSpeedKmh(a, b)).toBeGreaterThan(500);
  });
});

describe('phone + i18n', () => {
  it('normalizes Nepal mobiles with +977 default', () => {
    expect(normalizePhone('9841234567')?.e164).toBe('+9779841234567');
    expect(normalizePhone('+977-984-123-4567')?.e164).toBe('+9779841234567');
    expect(normalizePhone('९८४१२३४५६७')?.e164).toBe('+9779841234567');
    expect(normalizePhone('014412345')).toBeNull();
    expect(normalizePhone('+14155550123')).toEqual({ e164: '+14155550123', isNepalMobile: false });
    expect(normalizePhone('+9771234')).toBeNull();
    expect(maskPhone('+9779841234567')).toBe('+977•••••••567');
  });
  it('every English key has a Nepali translation', () => {
    for (const k of Object.keys(catalogs.en)) expect(catalogs.ne[k as keyof typeof catalogs.ne], k).toBeTruthy();
  });
  it('interpolates with Devanagari numbers in Nepali', () => {
    expect(t('ne', 'leave.days', { count: 3 })).toBe('३ दिन');
    expect(t('en', 'home.greeting', { name: 'Sita' })).toBe('Hello, Sita');
  });
});
