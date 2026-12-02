'use client';

import { useState } from 'react';
import { DecisionDialog } from '@/components/DecisionDialog';
import { RequirePerm } from '@/components/Guard';
import { RequestStatusBadge, useLabel } from '@/components/labels';
import { Button, EmptyState, ErrorAlert, Loading, PageHeader, SelectField } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { formatDateTime, formatDualDate } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import type { Correction } from '@/lib/types';
import { ProposedTimes } from '@/components/ProposedTimes';

function Corrections() {
  const prefs = usePrefs();
  const { t } = prefs;
  const label = useLabel();
  const [status, setStatus] = useState('pending');
  const { data, error, reload } = useApi<{ corrections: Correction[] }>(`/v1/corrections?status=${status}`);
  const [deciding, setDeciding] = useState<Correction | null>(null);
  if (error) return <ErrorAlert error={error} onRetry={reload} />;
  return (
    <>
      <PageHeader title={t('cor.title')} />
      <div className="mb-4 max-w-xs">
        <SelectField label={t('c.status')} value={status} onChange={(e) => setStatus(e.target.value)}>
          {['pending', 'approved', 'rejected', 'cancelled', 'all'].map((s) => (
            <option key={s} value={s}>
              {s === 'all' ? t('c.all') : label('leave.status.', s)}
            </option>
          ))}
        </SelectField>
      </div>
      {!data ? (
        <Loading />
      ) : data.corrections.length === 0 ? (
        <EmptyState>{t('cor.empty')}</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('c.employee')}</th>
                <th>{t('cor.workDate')}</th>
                <th>{t('cor.kind')}</th>
                <th>{t('cor.proposed')}</th>
                <th>{t('c.reason')}</th>
                <th>{t('c.status')}</th>
                <th>{t('c.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {data.corrections.map((c) => (
                <tr key={c.id}>
                  <td>
                    <span className="font-medium">{c.fullName}</span>
                    <span className="block text-xs text-muted">{c.employeeCode}</span>
                  </td>
                  <td className="whitespace-nowrap">{formatDualDate(c.workDate, prefs)}</td>
                  <td>{label('correction.type.', c.kind)}</td>
                  <td>
                    <ProposedTimes items={c.proposed} />
                  </td>
                  <td className="max-w-[18rem]">{c.reason}</td>
                  <td>
                    <RequestStatusBadge status={c.status} />
                    {c.decisionNote && <span className="block text-xs text-muted">{c.decisionNote}</span>}
                  </td>
                  <td>
                    {c.status === 'pending' && (
                      <Button size="sm" onClick={() => setDeciding(c)}>
                        {t('common.approve')} / {t('common.reject')}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <DecisionDialog
        open={!!deciding}
        onClose={() => setDeciding(null)}
        title={deciding ? `${deciding.fullName} — ${formatDualDate(deciding.workDate, prefs)}` : ''}
        summary={
          deciding && (
            <div className="space-y-2 text-sm">
              <p className="font-medium">{label('correction.type.', deciding.kind)}</p>
              <ProposedTimes items={deciding.proposed} />
              <p className="text-muted">{deciding.reason}</p>
            </div>
          )
        }
        onDecide={async (approve, note) => {
          await api.post(`/v1/corrections/${deciding!.id}/decide`, { approve, note: note || undefined });
          await reload();
        }}
      />
    </>
  );
}

export default function CorrectionsPage() {
  return (
    <RequirePerm perm="corrections.approve">
      <Corrections />
    </RequirePerm>
  );
}
