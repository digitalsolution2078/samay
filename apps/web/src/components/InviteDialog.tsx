'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { Button, Checkbox, CopyButton, Dialog, ErrorAlert, QrCode } from './ui';

interface Invitation {
  id: string;
  link: string;
  expiresAt: string;
}

/** Create a one-time invitation for an employee profile; shows the link and a QR code of it. */
export function InviteDialog({ open, onClose, employee }: { open: boolean; onClose: () => void; employee: { id: string; fullName: string; email: string | null } }) {
  const prefs = usePrefs();
  const { t } = prefs;
  const [sendEmail, setSendEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [inv, setInv] = useState<Invitation | null>(null);

  useEffect(() => {
    if (open) {
      setInv(null);
      setError(null);
      setSendEmail(false);
    }
  }, [open]);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<Invitation>('/v1/org/invitations', {
        employeeId: employee.id,
        roleKey: 'employee',
        maxUses: 1,
        expiresInDays: 7,
        email: sendEmail && employee.email ? employee.email : undefined,
        send: sendEmail,
      });
      setInv(r);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title={t('emp.inviteTitle', { name: employee.fullName })}>
      {!inv ? (
        <div className="space-y-4">
          {employee.email && <Checkbox label={t('emp.inviteSendEmail', { email: employee.email })} checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} />}
          {error ? <ErrorAlert error={error} /> : null}
          <Button onClick={create} loading={busy} className="w-full">
            {t('set.newInvite')}
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">{t('emp.inviteBody', { date: formatDateTime(inv.expiresAt, prefs) })}</p>
          <div className="flex justify-center">
            <QrCode value={inv.link} label={inv.link} size={220} />
          </div>
          <div className="flex items-center gap-2">
            <input readOnly value={inv.link} className="input font-mono text-xs" aria-label={t('o.inviteLink')} onFocus={(e) => e.currentTarget.select()} />
            <CopyButton text={inv.link} />
          </div>
        </div>
      )}
    </Dialog>
  );
}
