'use client';

import { useEffect, useRef, useState } from 'react';
import { brandPalette, contrastRatio, DEFAULT_BRAND_COLOR, DEFAULT_ID_CARD_TEMPLATE, ID_CARD_TEMPLATES, normalizeHexColor, SAMPLE_ID_CARD, type IdCardData } from '@samay/core';
import { RequirePerm } from '@/components/Guard';
import { IdCardView, useQrModules } from '@/components/IdCardView';
import { Alert, Badge, Button, Card, ErrorAlert, LinkButton, PageHeader, cx } from '@/components/ui';
import { api } from '@/lib/api';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';

const MAX_LOGO = 256 * 1024;
/** Presets: Nepal flag crimson and blue first, then common corporate colours. */
const PRESETS = ['#DC143C', '#003893', '#5B2CA0', '#0E7490', '#166534', '#C2410C', '#7F1D1D', '#111827', '#B8860B', '#DB2777'];

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function Branding() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const { org, reloadOrg } = useSession();
  const enabled = org.subscription.features.includes('branding');
  const [color, setColor] = useState(org.brandColor ?? DEFAULT_BRAND_COLOR);
  const [hexInput, setHexInput] = useState(color);
  const [template, setTemplate] = useState<string>(org.idCardTemplate ?? DEFAULT_ID_CARD_TEMPLATE);
  const [busy, setBusy] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [logoErr, setLogoErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const qr = useQrModules(`${typeof window !== 'undefined' ? window.location.origin : 'https://samay.digitalsolutionnepal.com'}/verify/id/sample`);

  useEffect(() => setHexInput(color), [color]);

  const logoUrl = org.logoUrl;
  const palette = brandPalette(color);
  const whiteContrast = contrastRatio(color, '#FFFFFF');
  const dirty = color !== (org.brandColor ?? DEFAULT_BRAND_COLOR) || template !== (org.idCardTemplate ?? DEFAULT_ID_CARD_TEMPLATE);

  const sample: IdCardData = {
    ...SAMPLE_ID_CARD,
    fullName: locale === 'ne' ? 'सीता शर्मा' : SAMPLE_ID_CARD.fullName,
    designation: locale === 'ne' ? 'लेखा अधिकृत' : SAMPLE_ID_CARD.designation,
    department: locale === 'ne' ? 'लेखा' : SAMPLE_ID_CARD.department,
    validUntil: locale === 'ne' ? '१८ मंसिर २०८४' : SAMPLE_ID_CARD.validUntil,
    orgName: org.name,
    logoUrl,
    qr,
    labels: { title: t('nav.idCard'), code: t('emp.code'), validUntil: t('v.validUntil'), scan: t('id.scan') },
  };

  async function save() {
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      await api.patch('/v1/org', { brandColor: color === DEFAULT_BRAND_COLOR ? null : color, idCardTemplate: template });
      await reloadOrg();
      setMsg(t('brand.savedMsg'));
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    setLogoErr(null);
    setMsg(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return setLogoErr(t('brand.logoType'));
    if (file.size > MAX_LOGO) return setLogoErr(t('brand.logoSize'));
    setLogoBusy(true);
    try {
      await api.put('/v1/org/logo', { dataBase64: await readAsDataUrl(file) });
      await reloadOrg();
      setMsg(t('brand.logoSaved'));
    } catch (x) {
      setErr(x);
    } finally {
      setLogoBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function removeLogo() {
    setLogoBusy(true);
    setErr(null);
    try {
      await api.del('/v1/org/logo');
      await reloadOrg();
    } catch (x) {
      setErr(x);
    } finally {
      setLogoBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={t('brand.title')}
        subtitle={t('brand.subtitle')}
        actions={
          <Button onClick={() => void save()} loading={busy} disabled={!enabled || !dirty}>
            {t('common.save')}
          </Button>
        }
      />

      <div className="space-y-4">
        {!enabled && (
          <Alert tone="warning" title={t('brand.lockedTitle')} action={<LinkButton href="/app/billing" size="sm">{t('c.upgrade')}</LinkButton>}>
            {t('brand.lockedBody', { plan: org.subscription.planName })}
          </Alert>
        )}
        {msg && <Alert tone="success">{msg}</Alert>}
        <ErrorAlert error={err} />

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="space-y-4">
            <Card title={t('brand.logo')}>
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-surface-alt">
                  {logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logoUrl} alt={t('brand.logoAlt', { org: org.name })} className="h-full w-full object-contain" />
                  ) : (
                    <span className="text-xs text-muted">{t('brand.noLogo')}</span>
                  )}
                </div>
                <div className="min-w-0 space-y-2">
                  <p className="text-sm text-muted">{t('brand.logoHelp')}</p>
                  <div className="flex flex-wrap gap-2">
                    <input
                      ref={fileRef}
                      id="logo-file"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={!enabled || logoBusy}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void upload(f);
                      }}
                    />
                    <Button variant="secondary" size="sm" loading={logoBusy} disabled={!enabled} onClick={() => fileRef.current?.click()}>
                      {logoUrl ? t('brand.replaceLogo') : t('brand.uploadLogo')}
                    </Button>
                    {logoUrl && (
                      <Button variant="ghost" size="sm" className="text-danger" disabled={logoBusy} onClick={() => void removeLogo()}>
                        {t('c.remove')}
                      </Button>
                    )}
                  </div>
                  {logoErr && (
                    <p role="alert" className="text-sm text-danger">
                      {logoErr}
                    </p>
                  )}
                </div>
              </div>
            </Card>

            <Card title={t('brand.color')}>
              <div className="space-y-3">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    {t('brand.pick')}
                    <input type="color" value={color} onChange={(e) => setColor(e.target.value.toUpperCase())} className="h-11 w-16 cursor-pointer rounded-md border border-line bg-surface p-1" />
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-medium">
                    {t('brand.hex')}
                    <input
                      className="input w-32 font-mono uppercase"
                      value={hexInput}
                      maxLength={7}
                      spellCheck={false}
                      onChange={(e) => {
                        setHexInput(e.target.value);
                        const h = normalizeHexColor(e.target.value);
                        if (h && e.target.value.replace('#', '').length === 6) setColor(h);
                      }}
                      onBlur={() => setHexInput(color)}
                    />
                  </label>
                  <Button variant="ghost" size="sm" onClick={() => setColor(DEFAULT_BRAND_COLOR)}>
                    {t('brand.resetColor')}
                  </Button>
                </div>
                <div role="group" aria-label={t('brand.presets')} className="flex flex-wrap gap-2">
                  {PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setColor(p)}
                      aria-pressed={color === p}
                      aria-label={p}
                      title={p}
                      className={cx('h-9 w-9 rounded-full border-2 transition', color === p ? 'border-fg ring-2 ring-offset-2 ring-offset-surface' : 'border-line')}
                      style={{ background: p }}
                    />
                  ))}
                </div>
                <p className="text-sm text-muted">
                  {whiteContrast >= 4.5 ? t('brand.contrastGood') : t('brand.contrastAuto')}{' '}
                  <span className="inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold" style={{ background: palette.primary, color: palette.onPrimary }}>
                    {org.name}
                  </span>
                </p>
              </div>
            </Card>
          </div>

          <Card title={t('brand.preview')} className="lg:row-span-2" bodyClass="flex justify-center">
            <div className={ID_CARD_TEMPLATES.find((x) => x.id === template)?.orientation === 'landscape' ? 'w-full max-w-sm' : 'w-full max-w-[15rem]'}>
              <IdCardView data={sample} template={template} brandColor={color} label={t('brand.previewLabel')} />
            </div>
          </Card>
        </div>

        <Card title={t('brand.templates')} actions={<Badge tone="brand">{t('brand.templateCount', { n: ID_CARD_TEMPLATES.length })}</Badge>}>
          <div role="radiogroup" aria-label={t('brand.templates')} className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {ID_CARD_TEMPLATES.map((tp, i) => {
              const selected = template === tp.id;
              return (
                <button
                  key={tp.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setTemplate(tp.id)}
                  className={cx(
                    'flex flex-col items-center gap-2 rounded-xl border-2 p-3 text-left transition hover:bg-surface-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                    selected ? 'border-primary bg-brand-50' : 'border-line',
                  )}
                >
                  <div className="flex h-44 w-full items-center justify-center">
                    <div className={tp.orientation === 'landscape' ? 'w-full' : 'w-[62%]'}>
                      <IdCardView data={sample} template={tp.id} brandColor={color} label="" />
                    </div>
                  </div>
                  <span className="flex w-full items-center justify-between gap-1 text-sm font-semibold">
                    <span>
                      {i + 1}. {locale === 'ne' ? tp.nameNe : tp.name}
                    </span>
                    {selected && <span aria-hidden="true">✓</span>}
                  </span>
                  <span className="w-full text-xs text-muted">{tp.orientation === 'landscape' ? t('brand.landscape') : t('brand.portrait')}</span>
                </button>
              );
            })}
          </div>
        </Card>
      </div>
    </>
  );
}

export default function BrandingPage() {
  return (
    <RequirePerm perm="org.manage">
      <Branding />
    </RequirePerm>
  );
}
