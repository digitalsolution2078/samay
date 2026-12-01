'use client';

import { useState } from 'react';
import type { TKey } from '@/i18n';
import { Alert, Button, Card, ErrorAlert, PageHeader, TextAreaField, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';

export default function HelpPage() {
  const { t } = usePrefs();
  const { org } = useSession();
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setOk(false);
    try {
      await api.post('/v1/support/tickets', { orgId: org.id, subject: subject.trim(), body: body.trim() });
      setOk(true);
      setSubject('');
      setBody('');
    } catch (x) {
      setErr(x);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title={t('nav.help')} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t('l.faq.title')}>
          <div className="divide-y divide-line">
            {([1, 2, 3, 4, 5, 6] as const).map((n) => (
              <details key={n} className="py-2">
                <summary className="flex min-h-[44px] cursor-pointer items-center font-semibold">{t(`l.faq.q${n}` as TKey)}</summary>
                <p className="mt-1 text-muted">{t(`l.faq.a${n}` as TKey)}</p>
              </details>
            ))}
            <div className="py-3 text-sm">
              <p className="font-semibold">{t('location.webNotice')}</p>
              <p className="mt-1 text-muted">{t('me.permissionHelp')}</p>
            </div>
          </div>
        </Card>
        <Card title={t('help.contact')}>
          <form onSubmit={send} className="space-y-3">
            <TextField label={t('help.subject')} value={subject} onChange={(e) => setSubject(e.target.value)} required minLength={3} maxLength={160} />
            <TextAreaField label={t('l.enterprise.message')} value={body} onChange={(e) => setBody(e.target.value)} required minLength={10} maxLength={5000} rows={6} />
            {err ? <ErrorAlert error={err} /> : null}
            {ok && <Alert tone="success">{t('help.sent')}</Alert>}
            <Button type="submit" loading={busy} disabled={subject.trim().length < 3 || body.trim().length < 10}>
              {t('common.submit')}
            </Button>
          </form>
        </Card>
      </div>
    </>
  );
}
