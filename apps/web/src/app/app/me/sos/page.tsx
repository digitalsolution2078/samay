'use client';

import { useEffect, useRef, useState } from 'react';
import { RequireEmployee } from '@/components/Guard';
import { Alert, Card, Checkbox, ErrorAlert, PageHeader, TextAreaField } from '@/components/ui';
import { api } from '@/lib/api';
import { getFix } from '@/lib/geo';
import { usePrefs } from '@/lib/prefs';

const HOLD_MS = 3000;

interface SosResult {
  deliveredTo: number;
  emergencyContact: { name: string; phone: string; relation?: string } | null;
}

function Sos() {
  const { t } = usePrefs();
  const [share, setShare] = useState(false);
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState(0);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<SosResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const start = useRef<number | null>(null);
  const raf = useRef<number | null>(null);

  useEffect(() => () => {
    if (raf.current) cancelAnimationFrame(raf.current);
  }, []);

  async function send() {
    setSending(true);
    setError(null);
    try {
      let location: { lat: number; lng: number; accuracyM: number } | undefined;
      // Location is read ONLY if the user ticked the box, and only now.
      if (share) {
        try {
          const f = await getFix(15_000);
          location = { lat: f.lat, lng: f.lng, accuracyM: f.accuracyM };
        } catch {
          location = undefined;
        }
      }
      const r = await api.post<SosResult>('/v1/sos', { message: message.trim() || undefined, shareLocation: share && !!location, location: share ? location : undefined });
      setResult(r);
    } catch (e) {
      setError(e);
    } finally {
      setSending(false);
    }
  }

  function tick() {
    if (start.current === null) return;
    const p = Math.min(1, (performance.now() - start.current) / HOLD_MS);
    setProgress(p);
    if (p >= 1) {
      start.current = null;
      setProgress(0);
      void send();
      return;
    }
    raf.current = requestAnimationFrame(tick);
  }
  function down() {
    if (sending) return;
    start.current = performance.now();
    raf.current = requestAnimationFrame(tick);
  }
  function up() {
    start.current = null;
    if (raf.current) cancelAnimationFrame(raf.current);
    setProgress(0);
  }

  return (
    <>
      <PageHeader title={t('sos.title')} />
      <div className="mx-auto max-w-xl space-y-5">
        <Alert tone="warning">{t('sos.disclaimer')}</Alert>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['100', 'me.police'],
              ['102', 'me.ambulance'],
              ['101', 'me.fire'],
            ] as const
          ).map(([n, k]) => (
            <a key={n} href={`tel:${n}`} className="btn btn-secondary flex-col py-2 leading-tight" style={{ minHeight: 64 }}>
              <span className="text-xl font-bold">{n}</span>
              <span className="text-xs">{t(k)}</span>
            </a>
          ))}
        </div>
        <Card>
          <div className="space-y-4">
            <Checkbox label={t('sos.shareLocation')} hint={t('me.locationNotShared')} checked={share} onChange={(e) => setShare(e.target.checked)} />
            <TextAreaField label={t('me.sosMessage')} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} rows={2} />
            <p className="text-center text-sm text-muted">{t('sos.hold')}</p>
            <button
              type="button"
              className="relative mx-auto flex h-44 w-44 items-center justify-center overflow-hidden rounded-full bg-danger text-xl font-bold text-white select-none focus-visible:outline-offset-4 disabled:opacity-60"
              onPointerDown={down}
              onPointerUp={up}
              onPointerLeave={up}
              onPointerCancel={up}
              onKeyDown={(e) => {
                if ((e.key === ' ' || e.key === 'Enter') && start.current === null && !e.repeat) down();
              }}
              onKeyUp={up}
              onContextMenu={(e) => e.preventDefault()}
              disabled={sending}
              aria-describedby="sos-help"
            >
              <span aria-hidden="true" className="absolute inset-x-0 bottom-0 bg-black/25" style={{ height: `${progress * 100}%` }} />
              <span className="relative">{sending ? t('common.loading') : progress > 0 ? t('me.sosHolding') : 'SOS'}</span>
            </button>
            <p id="sos-help" className="sr-only">
              {t('sos.hold')}
            </p>
            <div aria-live="assertive" className="space-y-2">
              {error ? <ErrorAlert error={error} /> : null}
              {result && (
                <>
                  {result.deliveredTo > 0 ? <Alert tone="success">{t('sos.sent', { count: result.deliveredTo })}</Alert> : <Alert tone="danger">{t('me.sosNoReceivers')}</Alert>}
                  {result.emergencyContact && (
                    <p className="text-center">
                      {t('me.emergencyContact', { name: result.emergencyContact.name, phone: '' })}
                      <a className="link ml-1 font-semibold" href={`tel:${result.emergencyContact.phone}`}>
                        {result.emergencyContact.phone}
                      </a>
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}

export default function SosPage() {
  return (
    <RequireEmployee>
      <Sos />
    </RequireEmployee>
  );
}
