'use client';

import { useState } from 'react';
import { Checkbox, ErrorAlert, Loading, PageHeader } from '@/components/ui';
import { useApi } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';

interface Log {
  id: number;
  orgId: string | null;
  actorName: string | null;
  actorKind: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  justification: string | null;
  createdAt: string;
}

export default function PlatformAudit() {
  const prefs = usePrefs();
  const { t } = prefs;
  const [platformOnly, setPlatformOnly] = useState(true);
  const { data, error, reload } = useApi<{ logs: Log[] }>(`/v1/platform/audit${platformOnly ? '?platformOnly=true' : ''}`);
  return (
    <>
      <PageHeader title={t('pf.audit')} />
      <Checkbox label={t('pf.platformOnly')} checked={platformOnly} onChange={(e) => setPlatformOnly(e.target.checked)} />
      {error ? (
        <ErrorAlert error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <div className="table-wrap mt-3">
          <table className="table">
            <tbody>
              {data.logs.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap">{formatDateTime(l.createdAt, prefs)}</td>
                  <td>
                    {l.actorName ?? l.actorKind}
                    <span className="block text-xs text-muted">{l.actorKind}</span>
                  </td>
                  <td className="font-mono text-xs">{l.action}</td>
                  <td className="text-xs text-muted">
                    {l.targetType ?? ''} {l.targetId ?? ''}
                  </td>
                  <td className="text-sm">{l.justification ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
