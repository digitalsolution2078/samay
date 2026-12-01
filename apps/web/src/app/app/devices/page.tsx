'use client';

import { useState } from 'react';
import { RequirePerm } from '@/components/Guard';
import { Alert, Button, Card, CopyButton, Dialog, EmptyState, ErrorAlert, Loading, PageHeader, SelectField, TextAreaField, TextField } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import { formatDateTime, formatNumber } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import type { Branch, Employee } from '@/lib/types';

interface Device {
  id: string;
  branchId: string | null;
  name: string;
  vendor: string;
  model: string | null;
  serial: string | null;
  status: string;
  lastSeenAt: string | null;
}
interface SyncLog {
  id: string;
  deviceId: string;
  received: number;
  accepted: number;
  duplicates: number;
  rejected: number;
  createdAt: string;
}

function MappingDialog({ device, onClose }: { device: Device; onClose: () => void }) {
  const { t } = usePrefs();
  const emps = useApi<{ employees: Employee[] }>('/v1/employees?status=active&pageSize=200');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState<number | null>(null);
  async function save() {
    setErr(null);
    const byCode = new Map((emps.data?.employees ?? []).map((e) => [e.employeeCode.toLowerCase(), e.id]));
    const mappings = [];
    for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
      const [uid, code] = line.split(',').map((x) => x.trim());
      const id = code ? byCode.get(code.toLowerCase()) : undefined;
      if (!uid || !id) {
        setErr(new ApiError(400, 'unknown', t('dev.unknownCode', { code: code ?? line })));
        return;
      }
      mappings.push({ deviceUserId: uid, employeeId: id });
    }
    setBusy(true);
    try {
      const r = await api.put<{ mapped: number }>(`/v1/devices/${device.id}/users`, { mappings });
      setOk(r.mapped);
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${t('dev.mapping')}: ${device.name}`}
      footer={
        <Button loading={busy} onClick={save} disabled={!emps.data}>
          {t('common.save')}
        </Button>
      }
    >
      <div className="space-y-3">
        <TextAreaField label={t('dev.mapping')} hint={t('dev.mappingHelp')} value={text} onChange={(e) => setText(e.target.value)} rows={8} spellCheck={false} />
        {err ? <ErrorAlert error={err} /> : null}
        {ok !== null && <Alert tone="success">{t('dev.mapped', { count: ok })}</Alert>}
      </div>
    </Dialog>
  );
}

function Devices() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const { data, error, reload } = useApi<{ devices: Device[]; syncLogs: SyncLog[] }>('/v1/devices');
  const branches = useApi<{ branches: Branch[] }>('/v1/branches');
  const [f, setF] = useState({ name: '', vendor: '', model: '', serial: '', branchId: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [key, setKey] = useState<string | null>(null);
  const [mapping, setMapping] = useState<Device | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<{ deviceKey: string }>('/v1/devices', { name: f.name.trim(), vendor: f.vendor.trim(), model: f.model.trim() || undefined, serial: f.serial.trim() || undefined, branchId: f.branchId || undefined });
      setKey(r.deviceKey);
      setF({ name: '', vendor: '', model: '', serial: '', branchId: '' });
      await reload();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }
  const n = (x: number) => formatNumber(x, locale, 0);
  return (
    <>
      <PageHeader title={t('dev.title')} />
      <Card title={t('dev.add')} className="mb-5">
        <form onSubmit={add} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <TextField label={t('c.name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} maxLength={80} />
          <TextField label={t('dev.vendor')} value={f.vendor} onChange={(e) => setF({ ...f, vendor: e.target.value })} required minLength={2} maxLength={60} placeholder="ZKTeco" />
          <TextField label={t('dev.model')} value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} maxLength={60} optional />
          <TextField label={t('dev.serial')} value={f.serial} onChange={(e) => setF({ ...f, serial: e.target.value })} maxLength={80} optional />
          <SelectField label={t('c.branch')} value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })}>
            <option value="">{t('c.none')}</option>
            {branches.data?.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectField>
          <div className="flex items-end">
            <Button type="submit" loading={busy}>
              {t('dev.add')}
            </Button>
          </div>
        </form>
        {err ? (
          <div className="mt-3">
            <ErrorAlert error={err} />
          </div>
        ) : null}
        {key && (
          <div className="mt-4 space-y-2">
            <Alert tone="warning">{t('dev.keyOnce')}</Alert>
            <div className="flex gap-2">
              <input readOnly className="input font-mono text-xs" value={key} aria-label={t('dev.keyOnce')} />
              <CopyButton text={key} />
            </div>
          </div>
        )}
      </Card>
      {error ? (
        <ErrorAlert error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.devices.length === 0 ? (
        <EmptyState>{t('c.empty')}</EmptyState>
      ) : (
        <div className="table-wrap mb-5">
          <table className="table">
            <thead>
              <tr>
                <th>{t('c.name')}</th>
                <th>{t('dev.vendor')}</th>
                <th>{t('dev.lastSeen')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.devices.map((d) => (
                <tr key={d.id}>
                  <td className="font-medium">{d.name}</td>
                  <td>
                    {d.vendor} {d.model ?? ''}
                    {d.serial && <span className="block text-xs text-muted">{d.serial}</span>}
                  </td>
                  <td>{formatDateTime(d.lastSeenAt, prefs)}</td>
                  <td className="text-right">
                    <Button size="sm" variant="secondary" onClick={() => setMapping(d)}>
                      {t('dev.mapping')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.syncLogs.length > 0 && (
        <Card title={t('dev.syncLogs')}>
          <ul className="divide-y divide-line text-sm">
            {data.syncLogs.map((l) => (
              <li key={l.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{formatDateTime(l.createdAt, prefs)}</span>
                <span className="tabular-nums">
                  {n(l.accepted)} / {n(l.received)} · dup {n(l.duplicates)} · ✕ {n(l.rejected)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {mapping && <MappingDialog device={mapping} onClose={() => setMapping(null)} />}
    </>
  );
}

export default function DevicesPage() {
  return (
    <RequirePerm perm="devices.manage">
      <Devices />
    </RequirePerm>
  );
}
