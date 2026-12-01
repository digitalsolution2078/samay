'use client';

import { useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { usePrefs } from '@/lib/prefs';
import { Button, Dialog, ErrorAlert, TextAreaField } from './ui';

/** Approve / reject with a note (required when rejecting). */
export function DecisionDialog({ open, onClose, title, summary, onDecide }: { open: boolean; onClose: () => void; title: string; summary?: React.ReactNode; onDecide: (approve: boolean, note: string) => Promise<void> }) {
  const { t } = usePrefs();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'a' | 'r' | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (open) {
      setNote('');
      setErr(null);
    }
  }, [open]);
  async function decide(approve: boolean) {
    if (!approve && note.trim().length < 3) {
      setErr(new ApiError(400, 'note_required', t('c.reasonRequired')));
      return;
    }
    setBusy(approve ? 'a' : 'r');
    setErr(null);
    try {
      await onDecide(approve, note.trim());
      onClose();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(null);
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={() => decide(false)} loading={busy === 'r'} disabled={!!busy}>
            {t('common.reject')}
          </Button>
          <Button variant="success" onClick={() => decide(true)} loading={busy === 'a'} disabled={!!busy}>
            {t('common.approve')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {summary}
        <TextAreaField label={t('cor.approveNote')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={3} />
        {err ? <ErrorAlert error={err} /> : null}
      </div>
    </Dialog>
  );
}
