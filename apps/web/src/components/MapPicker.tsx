'use client';

import { useEffect, useRef } from 'react';
import type { Circle, Map as LeafletMap, CircleMarker } from 'leaflet';
import 'leaflet/dist/leaflet.css';

/** OpenStreetMap picker (Leaflet). Clicking the map moves the geofence centre. */
export default function MapPicker({ lat, lng, radiusM, hasPoint, onPick }: { lat: number; lng: number; radiusM: number; hasPoint: boolean; onPick: (p: { lat: number; lng: number }) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const circle = useRef<Circle | null>(null);
  const dot = useRef<CircleMarker | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;

  useEffect(() => {
    let cancelled = false;
    void import('leaflet').then((L) => {
      if (cancelled || !el.current || map.current) return;
      const m = L.map(el.current, { center: [lat, lng], zoom: hasPoint ? 17 : 13 });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(m);
      m.on('click', (e) => pick.current({ lat: e.latlng.lat, lng: e.latlng.lng }));
      map.current = m;
      circle.current = L.circle([lat, lng], { radius: radiusM, color: '#5B2CA0', weight: 2, fillOpacity: 0.12 }).addTo(m);
      dot.current = L.circleMarker([lat, lng], { radius: 5, color: '#5B2CA0', fillOpacity: 1 }).addTo(m);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
    // The map is created once; position updates are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    circle.current?.setLatLng([lat, lng]).setRadius(radiusM);
    dot.current?.setLatLng([lat, lng]);
    if (hasPoint) map.current?.panTo([lat, lng]);
  }, [lat, lng, radiusM, hasPoint]);

  return <div ref={el} className="h-72 w-full overflow-hidden rounded-lg border border-line" role="application" aria-label="Map" />;
}
