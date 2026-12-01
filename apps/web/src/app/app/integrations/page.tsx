'use client';

import { useState } from 'react';
import { RequirePerm } from '@/components/Guard';
import { Alert, Badge, Button, Card, Checkbox, ConfirmDialog, CopyButton, ErrorAlert, Loading, PageHeader, TextField } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';

const SCOPES = ['employees.read', 'attendance.read', 'leave.read', 'reports.read', 'branches.read', 'holidays.read'];

interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}
interface Hooks {
  endpoints: Array<{ id: string; url: string; events: string[]; active: boolean; createdAt: string }>;
  recentDeliveries: Array<{ id: string; event: string; status: string; attempts: number; lastStatusCode: number | null; createdAt: string }>;
  events: string[];
}

function Integrations() {
  const prefs = usePrefs();
  const { t } = prefs;
  const keys = useApi<{ keys: ApiKey[] }>('/v1/integrations/api-keys');
  const hooks = useApi<Hooks>('/v1/integrations/webhooks');
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<string[]>(['attendance.read']);
  const [days, setDays] = useState('');
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<string[]>([]);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState<'key' | 'hook' | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [revoke, setRevoke] = useState<ApiKey | null>(null);
  const [delHook, setDelHook] = useState<string | null>(null);

  async function createKey(e: React.FormEvent) {
    e.preventDefault();
    setBusy('key');
    setErr(null);
    setSecret(null);
    try {
      const r = await api.post<{ secret: string }>('/v1/integrations/api-keys', { name: name.trim(), scopes, expiresInDays: days ? Number(days) : undefined });
      setSecret(r.secret);
      setName('');
      await keys.reload();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(null);
    }
  }
  async function createHook(e: React.FormEvent) {
    e.preventDefault();
    setBusy('hook');
    setErr(null);
    setSecret(null);
    try {
      const r = await api.post<{ secret: string }>('/v1/integrations/webhooks', { url: url.trim(), events });
      setSecret(r.secret);
      setUrl('');
      await hooks.reload();
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader title={t('int.title')} />
      {err ? (
        <div className="mb-4">
          <ErrorAlert error={err} />
        </div>
      ) : null}
      {secret && (
        <div className="mb-4 space-y-2">
          <Alert tone="warning">{t('int.secretOnce')}</Alert>
          <div className="flex gap-2">
            <input readOnly className="input font-mono text-xs" value={secret} aria-label={t('int.secretOnce')} />
            <CopyButton text={secret} />
          </div>
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t('int.apiKeys')}>
          <form onSubmit={createKey} className="space-y-3">
            <TextField label={t('c.name')} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} />
            <fieldset>
              <legend className="field-label">{t('int.scopes')}</legend>
              <div className="grid sm:grid-cols-2">
                {SCOPES.map((s) => (
                  <Checkbox key={s} label={s} checked={scopes.includes(s)} onChange={(e) => setScopes((x) => (e.target.checked ? [...x, s] : x.filter((y) => y !== s)))} />
                ))}
              </div>
            </fieldset>
            <TextField label={t('int.expiresDays')} type="number" min={1} max={730} value={days} onChange={(e) => setDays(e.target.value)} optional />
            <Button type="submit" loading={busy === 'key'} disabled={!scopes.length}>
              {t('int.newKey')}
            </Button>
          </form>
          {keys.error ? (
            <div className="mt-4">
              <ErrorAlert error={keys.error} />
            </div>
          ) : !keys.data ? (
            <Loading />
          ) : (
            <ul className="mt-4 divide-y divide-line text-sm">
              {keys.data.keys.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium">{k.name}</span> <span className="font-mono text-xs text-muted">{k.prefix}…</span>
                    <span className="block text-xs text-muted">
                      {k.scopes.join(', ')} · {t('int.lastUsed')}: {formatDateTime(k.lastUsedAt, prefs)}
                    </span>
                  </span>
                  {k.revokedAt ? (
                    <Badge tone="danger">{t('id.revoked')}</Badge>
                  ) : (
                    <Button size="sm" variant="ghost" className="text-danger" onClick={() => setRevoke(k)}>
                      {t('c.revoke')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={t('int.webhooks')}>
          <form onSubmit={createHook} className="space-y-3">
            <TextField label={t('int.url')} type="url" value={url} onChange={(e) => setUrl(e.target.value)} required placeholder="https://example.com/samay-webhook" />
            <fieldset>
              <legend className="field-label">{t('int.events')}</legend>
              <div className="grid sm:grid-cols-2">
                {(hooks.data?.events ?? []).map((ev) => (
                  <Checkbox key={ev} label={ev} checked={events.includes(ev)} onChange={(e) => setEvents((x) => (e.target.checked ? [...x, ev] : x.filter((y) => y !== ev)))} />
                ))}
              </div>
            </fieldset>
            <Button type="submit" loading={busy === 'hook'} disabled={!events.length || !url}>
              {t('int.newWebhook')}
            </Button>
          </form>
          {hooks.error ? (
            <div className="mt-4">
              <ErrorAlert error={hooks.error} />
            </div>
          ) : hooks.data ? (
            <>
              <ul className="mt-4 divide-y divide-line text-sm">
                {hooks.data.endpoints.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="min-w-0 break-all">
                      <span className="font-mono text-xs">{h.url}</span>
                      <span className="block text-xs text-muted">{h.events.join(', ')}</span>
                    </span>
                    <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDelHook(h.id)}>
                      {t('common.delete')}
                    </Button>
                  </li>
                ))}
              </ul>
              {hooks.data.recentDeliveries.length > 0 && (
                <>
                  <p className="mt-4 text-sm font-semibold">{t('int.deliveries')}</p>
                  <ul className="text-xs">
                    {hooks.data.recentDeliveries.slice(0, 20).map((d) => (
                      <li key={d.id} className="flex justify-between gap-2 py-1">
                        <span>
                          {formatDateTime(d.createdAt, prefs)} · {d.event}
                        </span>
                        <span>
                          {d.status} {d.lastStatusCode ?? ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          ) : null}
        </Card>
      </div>
      <ConfirmDialog
        open={!!revoke}
        onClose={() => setRevoke(null)}
        title={t('c.revoke')}
        body={revoke?.name}
        confirmLabel={t('c.revoke')}
        tone="danger"
        onConfirm={async () => {
          await api.del(`/v1/integrations/api-keys/${revoke!.id}`);
          await keys.reload();
        }}
      />
      <ConfirmDialog
        open={!!delHook}
        onClose={() => setDelHook(null)}
        title={t('common.delete')}
        confirmLabel={t('c.yesDelete')}
        tone="danger"
        onConfirm={async () => {
          await api.del(`/v1/integrations/webhooks/${delHook!}`);
          await hooks.reload();
        }}
      />
    </>
  );
}

export default function IntegrationsPage() {
  return (
    <RequirePerm perm="integrations.manage">
      <Integrations />
    </RequirePerm>
  );
}
