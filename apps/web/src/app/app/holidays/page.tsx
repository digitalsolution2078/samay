'use client';

import { useState } from 'react';
import { addDaysToKey, bsFiscalYear, dateKeyToBs, toDevanagariDigits } from '@samay/core';
import { DateField } from '@/components/DateField';
import { RequirePerm } from '@/components/Guard';
import { useLabel } from '@/components/labels';
import { Alert, Badge, Button, Checkbox, ConfirmDialog, Dialog, EmptyState, ErrorAlert, Loading, PageHeader, SelectField, TextField } from '@/components/ui';
import { api, qs, useApi } from '@/lib/api';
import { formatDateKey, todayKey, weekdayOf } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import type { Branch, Holiday } from '@/lib/types';

function fyFor(key: string) {
  return bsFiscalYear(dateKeyToBs(key));
}

function AddDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { t } = usePrefs();
  const label = useLabel();
  const { org } = useSession();
  const branches = useApi<{ branches: Branch[] }>('/v1/branches');
  const [f, setF] = useState({ date: '', name: '', nameNe: '', kind: 'organization', branchId: '', isOptional: false, isWorkingDay: false, publish: true });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  async function save() {
    setBusy(true);
    setErr(null);
    try {
      await api.post('/v1/holidays', {
        date: f.date,
        name: f.name.trim(),
        nameNe: f.nameNe.trim() || null,
        kind: f.kind,
        branchId: f.kind === 'branch' ? f.branchId || null : null,
        province: f.kind === 'provincial' ? org.province : null,
        isOptional: f.isOptional,
        isWorkingDay: f.isWorkingDay,
        status: f.publish ? 'published' : 'draft',
      });
      onSaved();
      onClose();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('hol.add')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} onClick={save} disabled={!f.date || !f.name.trim()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <DateField label={t('c.date')} value={f.date} onChange={(v) => setF({ ...f, date: v })} required />
        <TextField label={t('c.name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required maxLength={120} />
        <TextField label={t('c.nameNe')} value={f.nameNe} onChange={(e) => setF({ ...f, nameNe: e.target.value })} maxLength={120} optional />
        <SelectField label={t('c.type')} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
          {['organization', 'branch', 'national', 'provincial'].map((k) => (
            <option key={k} value={k}>
              {label('hol.kind.', k)}
            </option>
          ))}
        </SelectField>
        {f.kind === 'branch' && (
          <SelectField label={t('c.branch')} value={f.branchId} onChange={(e) => setF({ ...f, branchId: e.target.value })} required>
            <option value="">{t('c.select')}</option>
            {branches.data?.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </SelectField>
        )}
        <Checkbox label={t('hol.optional')} checked={f.isOptional} onChange={(e) => setF({ ...f, isOptional: e.target.checked })} />
        <Checkbox label={t('hol.workingDay')} checked={f.isWorkingDay} onChange={(e) => setF({ ...f, isWorkingDay: e.target.checked })} />
        <Checkbox label={t('hol.publish')} checked={f.publish} onChange={(e) => setF({ ...f, publish: e.target.checked })} />
        {err ? <ErrorAlert error={err} /> : null}
      </div>
    </Dialog>
  );
}

function CatalogDialog({ open, onClose, from, to, onImported }: { open: boolean; onClose: () => void; from: string; to: string; onImported: (n: number) => void }) {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const label = useLabel();
  const { org } = useSession();
  const { data, error } = useApi<{ holidays: Holiday[] }>(open ? `/v1/holidays/catalog${qs({ from, to, province: org.province })}` : null);
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  async function run() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post<{ imported: number }>('/v1/holidays/import', { catalogIds: sel });
      onImported(r.imported);
      setSel([]);
      onClose();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title={t('hol.importCatalog')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={busy} disabled={!sel.length} onClick={run}>
            {t('hol.importSelected')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-muted">{t('hol.importHelp')}</p>
      {error ? (
        <ErrorAlert error={error} />
      ) : !data ? (
        <Loading />
      ) : data.holidays.length === 0 ? (
        <EmptyState>{t('hol.catalogEmpty')}</EmptyState>
      ) : (
        <>
          <Checkbox label={t('c.all')} checked={sel.length === data.holidays.length} onChange={(e) => setSel(e.target.checked ? data.holidays.map((h) => h.id) : [])} />
          <ul className="divide-y divide-line">
            {data.holidays.map((h) => (
              <li key={h.id}>
                <Checkbox
                  label={`${formatDateKey(h.date, prefs)} — ${locale === 'ne' ? (h.nameNe ?? h.name) : h.name}`}
                  hint={`${label('hol.kind.', h.kind)}${h.isOptional ? ` · ${t('hol.optional')}` : ''}${h.source ? ` · ${h.source}` : ''}`}
                  checked={sel.includes(h.id)}
                  onChange={(e) => setSel((s) => (e.target.checked ? [...s, h.id] : s.filter((x) => x !== h.id)))}
                />
              </li>
            ))}
          </ul>
        </>
      )}
      {err ? <ErrorAlert error={err} /> : null}
    </Dialog>
  );
}

function Holidays() {
  const prefs = usePrefs();
  const { t, locale } = prefs;
  const label = useLabel();
  const [anchor, setAnchor] = useState(() => todayKey(prefs.timezone));
  const fy = fyFor(anchor);
  const { data, error, reload } = useApi<{ holidays: Holiday[] }>(`/v1/holidays?from=${fy.start}&to=${fy.end}&includeDrafts=true`);
  const [sel, setSel] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [catalog, setCatalog] = useState(false);
  const [del, setDel] = useState<Holiday | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);

  async function publish(ids: string[]) {
    setErr(null);
    try {
      await api.post('/v1/holidays/publish', { ids });
      setSel([]);
      await reload();
    } catch (e) {
      setErr(e);
    }
  }

  const fyLabel = locale === 'ne' ? toDevanagariDigits(fy.label) : fy.label;
  const drafts = data?.holidays.filter((h) => h.status === 'draft') ?? [];
  return (
    <>
      <PageHeader
        title={t('hol.title')}
        subtitle={t('hol.fiscalYear', { label: fyLabel })}
        actions={
          <>
            <Button variant="secondary" onClick={() => setCatalog(true)}>
              {t('hol.importCatalog')}
            </Button>
            <Button onClick={() => setAdding(true)}>{t('hol.add')}</Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => setAnchor(addDaysToKey(fy.start, -1))}>
          ← {t('c.previous')}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setAnchor(addDaysToKey(fy.end, 1))}>
          {t('c.nextPage')} →
        </Button>
        {sel.length > 0 && (
          <Button size="sm" onClick={() => publish(sel)}>
            {t('hol.publishSelected')} ({sel.length})
          </Button>
        )}
      </div>
      {msg && (
        <div className="mb-3">
          <Alert tone="success">{msg}</Alert>
        </div>
      )}
      {err ? (
        <div className="mb-3">
          <ErrorAlert error={err} />
        </div>
      ) : null}
      {error ? (
        <ErrorAlert error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.holidays.length === 0 ? (
        <EmptyState>{t('hol.empty')}</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th className="w-10">
                  <input
                    type="checkbox"
                    className="h-5 w-5"
                    aria-label={t('c.all')}
                    checked={drafts.length > 0 && sel.length === drafts.length}
                    onChange={(e) => setSel(e.target.checked ? drafts.map((h) => h.id) : [])}
                    disabled={!drafts.length}
                  />
                </th>
                <th>{t('c.date')} ({t('c.bs')})</th>
                <th>{t('c.date')} ({t('c.ad')})</th>
                <th>{t('c.name')}</th>
                <th>{t('c.type')}</th>
                <th>{t('c.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.holidays.map((h) => (
                <tr key={h.id}>
                  <td>
                    {h.status === 'draft' && (
                      <input
                        type="checkbox"
                        className="h-5 w-5"
                        aria-label={h.name}
                        checked={sel.includes(h.id)}
                        onChange={(e) => setSel((s) => (e.target.checked ? [...s, h.id] : s.filter((x) => x !== h.id)))}
                      />
                    )}
                  </td>
                  <td className="whitespace-nowrap">
                    {formatDateKey(h.date, { locale, calendar: 'BS' })}
                    <span className="block text-xs text-muted">{weekdayOf(h.date, locale)}</span>
                  </td>
                  <td className="whitespace-nowrap">{formatDateKey(h.date, { locale, calendar: 'AD' })}</td>
                  <td>
                    <span className="font-medium">{locale === 'ne' ? (h.nameNe ?? h.name) : h.name}</span>
                    {h.isOptional && <span className="block text-xs text-muted">{t('hol.optional')}</span>}
                    {h.isWorkingDay && <span className="block text-xs text-info">{t('hol.workingDay')}</span>}
                    {h.source && <span className="block text-xs text-muted">{t('hol.source')}: {h.source}</span>}
                  </td>
                  <td>
                    {label('hol.kind.', h.kind)}
                    {h.branchName && <span className="block text-xs text-muted">{h.branchName}</span>}
                  </td>
                  <td>{h.status === 'draft' ? <Badge tone="warning">{t('hol.draft')}</Badge> : <Badge tone="success">{t('hol.published')}</Badge>}</td>
                  <td className="text-right whitespace-nowrap">
                    {h.status === 'draft' && (
                      <Button size="sm" variant="secondary" onClick={() => publish([h.id])}>
                        {t('hol.publish')}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDel(h)}>
                      {t('common.delete')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && <AddDialog open onClose={() => setAdding(false)} onSaved={() => void reload()} />}
      <CatalogDialog
        open={catalog}
        onClose={() => setCatalog(false)}
        from={fy.start}
        to={fy.end}
        onImported={(n) => {
          setMsg(t('hol.imported', { count: n }));
          void reload();
        }}
      />
      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        title={t('common.delete')}
        body={t('hol.deleteConfirm')}
        confirmLabel={t('c.yesDelete')}
        tone="danger"
        onConfirm={async () => {
          await api.del(`/v1/holidays/${del!.id}`);
          await reload();
        }}
      />
    </>
  );
}

export default function HolidaysPage() {
  return (
    <RequirePerm perm="holidays.manage">
      <Holidays />
    </RequirePerm>
  );
}
