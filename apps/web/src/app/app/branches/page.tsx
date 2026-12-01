'use client';

import { useState } from 'react';
import { RequirePerm } from '@/components/Guard';
import { LocationFields, toLocation, type GeoValue } from '@/components/LocationFields';
import { useLabel } from '@/components/labels';
import { Alert, Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, ErrorAlert, Loading, PageHeader, SelectField, TextField } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import { PROVINCES, provinceLabel } from '@/lib/constants';
import { formatNumber } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import type { Branch } from '@/lib/types';

function BranchDialog({ branch, open, onClose, onSaved }: { branch: Branch | null; open: boolean; onClose: () => void; onSaved: () => void }) {
  const { t, locale } = usePrefs();
  const label = useLabel();
  const [name, setName] = useState(branch?.name ?? '');
  const [code, setCode] = useState(branch?.code ?? '');
  const [address, setAddress] = useState(branch?.address ?? '');
  const [province, setProvince] = useState(branch?.province ?? '');
  const [phone, setPhone] = useState(branch?.phone ?? '');
  const [qrMode, setQrMode] = useState(branch?.qrMode ?? 'dynamic');
  const [rotation, setRotation] = useState(String(branch?.qrRotationSeconds ?? 30));
  const [locs, setLocs] = useState<GeoValue[]>(branch?.locations.map((l) => ({ name: l.name, lat: String(l.lat), lng: String(l.lng), radiusM: String(l.radiusM) })) ?? [{ name: '', lat: '', lng: '', radiusM: '100' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function save() {
    setBusy(true);
    setError(null);
    const locations = [];
    for (const l of locs) {
      if (!l.lat.trim() && !l.lng.trim()) continue;
      const v = toLocation(l, name.trim() || 'Office');
      if (!v) {
        setError(new ApiError(400, 'validation', t('errors.validation')));
        setBusy(false);
        return;
      }
      locations.push(v);
    }
    const body = {
      name: name.trim(),
      code: code.trim() || null,
      address: address.trim() || null,
      province: province || null,
      phone: phone.trim() || null,
      qrMode,
      qrRotationSeconds: Math.min(3600, Math.max(10, Number(rotation) || 30)),
      locations,
    };
    try {
      if (branch) await api.patch(`/v1/branches/${branch.id}`, body);
      else await api.post('/v1/branches', body);
      onSaved();
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title={branch ? t('br.edit') : t('br.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} onClick={save} disabled={!name.trim()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t('c.name')} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
          <TextField label={t('c.code')} value={code} onChange={(e) => setCode(e.target.value)} maxLength={20} optional />
          <TextField label={t('br.address')} value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} optional />
          <SelectField label={t('o.province')} value={province} onChange={(e) => setProvince(e.target.value)}>
            <option value="">{t('c.none')}</option>
            {PROVINCES.map((p) => (
              <option key={p.value} value={p.value}>
                {p[locale]}
              </option>
            ))}
          </SelectField>
          <TextField label={t('c.phone')} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} optional />
        </div>
        <fieldset className="space-y-3 rounded-lg border border-line p-4">
          <legend className="px-1 font-semibold">{t('br.locations')}</legend>
          <p className="text-sm text-muted">{t('br.locationsHint')}</p>
          {locs.map((l, i) => (
            <div key={i} className="rounded-md border border-line p-3">
              <LocationFields value={l} showName onChange={(v) => setLocs((all) => all.map((x, j) => (j === i ? v : x)))} />
              <Button type="button" variant="ghost" size="sm" className="mt-2 text-danger" onClick={() => setLocs((all) => all.filter((_, j) => j !== i))}>
                {t('c.remove')}
              </Button>
            </div>
          ))}
          {locs.length < 20 && (
            <Button type="button" variant="secondary" size="sm" onClick={() => setLocs((all) => [...all, { name: '', lat: '', lng: '', radiusM: '100' }])}>
              + {t('br.addLocation')}
            </Button>
          )}
        </fieldset>
        <fieldset className="grid gap-4 rounded-lg border border-line p-4 sm:grid-cols-2">
          <legend className="px-1 font-semibold">{t('br.qr')}</legend>
          <SelectField label={t('br.qrMode')} value={qrMode} onChange={(e) => setQrMode(e.target.value as Branch['qrMode'])}>
            {(['dynamic', 'static', 'disabled'] as const).map((m) => (
              <option key={m} value={m}>
                {label('br.qr.', m)}
              </option>
            ))}
          </SelectField>
          {qrMode === 'dynamic' && <TextField label={t('br.qrRotation')} type="number" min={10} max={3600} value={rotation} onChange={(e) => setRotation(e.target.value)} />}
        </fieldset>
        {error ? <ErrorAlert error={error} /> : null}
      </div>
    </Dialog>
  );
}

function Branches() {
  const { t, locale } = usePrefs();
  const label = useLabel();
  const { can, org, reloadOrg } = useSession();
  const { data, error, reload } = useApi<{ branches: Branch[] }>('/v1/branches');
  const [editing, setEditing] = useState<Branch | null | 'new'>(null);
  const [rotate, setRotate] = useState<Branch | null>(null);
  const [archive, setArchive] = useState<Branch | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const manage = can('branches.manage');
  const maxBranches = org.subscription.maxBranches;
  const atLimit = maxBranches !== null && (data?.branches.length ?? 0) >= maxBranches;

  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageHeader
        title={t('br.title')}
        actions={
          manage ? (
            <Button onClick={() => setEditing('new')} disabled={atLimit} title={atLimit ? t('br.limit', { limit: maxBranches ?? 0 }) : undefined}>
              {t('br.add')}
            </Button>
          ) : undefined
        }
      />
      {manage && atLimit && (
        <div className="mb-4">
          <Alert tone="info">{t('br.limit', { limit: maxBranches ?? 0 })}</Alert>
        </div>
      )}
      {msg && (
        <div className="mb-4">
          <Alert tone="success">{msg}</Alert>
        </div>
      )}
      {data.branches.length === 0 ? (
        <EmptyState>{t('c.empty')}</EmptyState>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.branches.map((b) => (
            <Card
              key={b.id}
              title={
                <span>
                  {b.name}
                  {b.code && <span className="ml-2 font-mono text-sm text-muted">{b.code}</span>}
                </span>
              }
              actions={manage ? <Button size="sm" variant="secondary" onClick={() => setEditing(b)}>{t('c.edit')}</Button> : undefined}
            >
              <p className="text-sm text-muted">
                {[b.address, provinceLabel(b.province, locale) !== '—' ? provinceLabel(b.province, locale) : null].filter(Boolean).join(' · ') || '—'}
              </p>
              <p className="mt-1 text-sm">{t('br.employees', { count: formatNumber(b.employeeCount, locale, 0) })}</p>
              <div className="mt-3">
                <p className="text-sm font-semibold">{t('br.locations')}</p>
                {b.locations.length === 0 ? (
                  <p className="mt-1 text-sm text-warning">{t('br.noLocation')}</p>
                ) : (
                  <ul className="mt-1 space-y-1 text-sm">
                    {b.locations.map((l) => (
                      <li key={l.id} className="flex flex-wrap gap-x-2">
                        <span className="font-medium">{l.name}</span>
                        <span className="font-mono text-muted">
                          {l.lat.toFixed(5)}, {l.lng.toFixed(5)}
                        </span>
                        <span className="text-muted">r = {formatNumber(l.radiusM, locale, 0)} m</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Badge tone={b.qrMode === 'disabled' ? 'neutral' : 'brand'}>
                  {t('br.qr')}: {label('br.qr.', b.qrMode)}
                </Badge>
              </div>
              {manage && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {b.qrMode !== 'disabled' && (
                    <a href={`/qr-display/${b.id}`} target="_blank" rel="noopener" className="btn btn-primary btn-sm">
                      {t('br.openQr')}
                    </a>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setRotate(b)}>
                    {t('br.rotateSecret')}
                  </Button>
                  {data.branches.length > 1 && (
                    <Button size="sm" variant="ghost" onClick={() => setArchive(b)}>
                      {t('c.archive')}
                    </Button>
                  )}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
      {editing && (
        <BranchDialog
          key={editing === 'new' ? 'new' : editing.id}
          branch={editing === 'new' ? null : editing}
          open
          onClose={() => setEditing(null)}
          onSaved={() => {
            void reload();
            void reloadOrg();
          }}
        />
      )}
      <ConfirmDialog
        open={!!rotate}
        onClose={() => setRotate(null)}
        title={t('br.rotateSecret')}
        body={t('br.rotateConfirm')}
        confirmLabel={t('c.confirm')}
        tone="danger"
        onConfirm={async () => {
          await api.post(`/v1/branches/${rotate!.id}/qr/rotate`);
          setMsg(t('br.rotated'));
        }}
      />
      <ConfirmDialog
        open={!!archive}
        onClose={() => setArchive(null)}
        title={t('c.archive')}
        body={t('br.archiveConfirm')}
        confirmLabel={t('c.archive')}
        tone="danger"
        onConfirm={async () => {
          await api.patch(`/v1/branches/${archive!.id}`, { status: 'archived' });
          await reload();
          void reloadOrg();
        }}
      />
    </>
  );
}

export default function BranchesPage() {
  return (
    <RequirePerm perm={['branches.read', 'branches.manage']}>
      <Branches />
    </RequirePerm>
  );
}
