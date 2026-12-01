'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import { getFix, roundCoord } from '@/lib/geo';
import { useT } from '@/lib/prefs';
import { Button, TextField } from './ui';

const MapPicker = dynamic(() => import('./MapPicker'), { ssr: false });

export interface GeoValue {
  name?: string;
  lat: string;
  lng: string;
  radiusM: string;
}

export function toLocation(v: GeoValue, fallbackName: string): { name: string; lat: number; lng: number; radiusM: number } | null {
  const lat = Number(v.lat);
  const lng = Number(v.lng);
  const radiusM = Math.round(Number(v.radiusM || 100));
  if (v.lat.trim() === '' || v.lng.trim() === '' || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { name: (v.name ?? '').trim() || fallbackName, lat, lng, radiusM: Math.min(5000, Math.max(10, radiusM)) };
}

/** Latitude / longitude / radius inputs with "use my current location" and an optional OSM map. */
export function LocationFields({ value, onChange, showName, showMap = true }: { value: GeoValue; onChange: (v: GeoValue) => void; showName?: boolean; showMap?: boolean }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [mapOpen, setMapOpen] = useState(false);

  async function useMine() {
    setBusy(true);
    setErr(null);
    try {
      const f = await getFix();
      setAccuracy(f.accuracyM);
      onChange({ ...value, lat: String(roundCoord(f.lat)), lng: String(roundCoord(f.lng)) });
    } catch {
      setErr(t('c.locationFailed'));
    } finally {
      setBusy(false);
    }
  }

  const lat = Number(value.lat);
  const lng = Number(value.lng);
  const valid = value.lat !== '' && value.lng !== '' && Number.isFinite(lat) && Number.isFinite(lng);

  return (
    <div className="space-y-3">
      {showName && <TextField label={t('c.name')} value={value.name ?? ''} onChange={(e) => onChange({ ...value, name: e.target.value })} maxLength={120} />}
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField label={t('c.lat')} inputMode="decimal" value={value.lat} onChange={(e) => onChange({ ...value, lat: e.target.value })} placeholder="27.7172" />
        <TextField label={t('c.lng')} inputMode="decimal" value={value.lng} onChange={(e) => onChange({ ...value, lng: e.target.value })} placeholder="85.3240" />
        <TextField label={t('c.radius')} type="number" min={10} max={5000} value={value.radiusM} onChange={(e) => onChange({ ...value, radiusM: e.target.value })} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" loading={busy} onClick={useMine}>
          {busy ? t('c.locating') : t('c.useMyLocation')}
        </Button>
        {showMap && (
          <Button type="button" variant="ghost" size="sm" aria-expanded={mapOpen} onClick={() => setMapOpen((o) => !o)}>
            {t('br.map')}
          </Button>
        )}
        {accuracy !== null && <span className="text-sm text-muted">{t('location.accuracy', { meters: accuracy })}</span>}
      </div>
      {err && <p className="text-sm font-medium text-danger">{err}</p>}
      {showMap && mapOpen && (
        <div>
          <p className="mb-2 text-sm text-muted">{t('br.mapHint')}</p>
          <MapPicker
            lat={valid ? lat : 27.7172}
            lng={valid ? lng : 85.324}
            radiusM={Number(value.radiusM) || 100}
            hasPoint={valid}
            onPick={(p) => onChange({ ...value, lat: String(roundCoord(p.lat)), lng: String(roundCoord(p.lng)) })}
          />
        </div>
      )}
    </div>
  );
}
