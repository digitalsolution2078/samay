'use client';

import { use, useCallback, useEffect, useRef, useState } from 'react';
import { Logo, QrCode } from '@/components/ui';
import { api, ApiError, setActiveOrgId } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';

interface QrResponse {
  kind: 'dynamic' | 'static';
  token: string;
  branch: string;
  expiresAt: string | null;
  rotationSeconds?: number;
  note?: string;
}

function readOrgCookie(): string | null {
  const m = document.cookie.match(/(?:^|; )samay_org=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : null;
}

/** Full-screen office display. Polls the API for the current signed token and renders it as a QR code. */
export default function QrDisplayPage({ params }: { params: Promise<{ branchId: string }> }) {
  const { branchId } = use(params);
  const { t, locale, setLocale } = usePrefs();
  const [qr, setQr] = useState<QrResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [now, setNow] = useState(Date.now());
  const skew = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    setActiveOrgId(readOrgCookie());
    try {
      const r = await api.get<QrResponse>(`/v1/branches/${branchId}/qr`);
      setQr(r);
      setError(null);
      // Poll every few seconds, and right after the current window ends (server accepts current + previous window).
      const untilExpiry = r.expiresAt ? Math.max(1000, new Date(r.expiresAt).getTime() - Date.now() - skew.current + 300) : 60_000;
      timer.current = setTimeout(load, Math.min(untilExpiry, r.kind === 'dynamic' ? 5000 : 60_000));
    } catch (e) {
      setError(e as ApiError);
      timer.current = setTimeout(load, 5000);
    }
  }, [branchId]);

  useEffect(() => {
    void load();
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => {
      clearInterval(tick);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);

  const remaining = qr?.expiresAt ? Math.max(0, Math.ceil((new Date(qr.expiresAt).getTime() - now) / 1000)) : null;
  const total = qr?.rotationSeconds ?? 30;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 bg-surface p-6 text-center">
      <div className="flex w-full max-w-3xl items-center justify-between">
        <Logo />
        <div className="flex gap-2">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLocale(locale === 'ne' ? 'en' : 'ne')}>
            {locale === 'ne' ? 'English' : 'नेपाली'}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void document.documentElement.requestFullscreen?.()}>
            {t('qr.fullscreen')}
          </button>
        </div>
      </div>
      <h1 className="text-3xl font-bold sm:text-4xl">{t('qr.title')}</h1>
      {qr && <p className="text-xl font-semibold text-muted">{qr.branch}</p>}
      <div className="flex min-h-[340px] items-center justify-center">
        {qr ? <QrCode value={qr.token} size={Math.min(420, typeof window !== 'undefined' ? window.innerWidth - 64 : 420)} label={t('qr.title')} /> : !error && <p className="text-muted">{t('common.loading')}</p>}
      </div>
      {qr?.kind === 'dynamic' && remaining !== null && (
        <div className="w-full max-w-sm">
          <p className="text-lg font-semibold tabular-nums" aria-live="polite">
            {t('qr.refreshIn', { s: formatNumber(remaining, locale, 0) })}
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-alt" aria-hidden="true">
            <div className="h-full bg-primary transition-[width] duration-200" style={{ width: `${Math.min(100, (remaining / total) * 100)}%` }} />
          </div>
        </div>
      )}
      {qr?.kind === 'static' && <p className="max-w-md text-warning">{t('qr.static')}</p>}
      {error && (
        <p role="alert" className="max-w-md font-medium text-danger">
          {error.code === 'qr_disabled' || error.status === 403 || error.status === 404 ? error.message : t('qr.error')}
        </p>
      )}
      <p className="max-w-lg text-sm text-muted">{t('qr.keepOpen')}</p>
    </main>
  );
}
