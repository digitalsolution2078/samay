'use client';

import { formatNumber } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import type { LeaveBalance } from '@/lib/types';
import { Button } from './ui';

export function BalanceTable({ balances, onAdjust }: { balances: LeaveBalance[]; onAdjust?: (b: LeaveBalance) => void }) {
  const { t, locale } = usePrefs();
  const n = (x: number) => formatNumber(x, locale);
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>{t('leave.type')}</th>
            <th className="text-right">{t('lv.annualDays')}</th>
            <th className="text-right">{t('lv.used')}</th>
            <th className="text-right">{t('lv.pending')}</th>
            <th className="text-right">{t('lv.available')}</th>
            {onAdjust && <th />}
          </tr>
        </thead>
        <tbody>
          {balances.map((b) => (
            <tr key={b.leaveTypeId}>
              <td className="font-medium">{locale === 'ne' ? (b.nameNe ?? b.name) : b.name}</td>
              <td className="text-right tabular-nums">{b.unlimited ? '—' : n(b.annualDays)}</td>
              <td className="text-right tabular-nums">{n(b.used)}</td>
              <td className="text-right tabular-nums">{n(b.pending)}</td>
              <td className="text-right font-semibold tabular-nums">{b.unlimited ? t('lv.unlimited') : n(b.available)}</td>
              {onAdjust && (
                <td className="text-right">
                  {!b.unlimited && (
                    <Button size="sm" variant="secondary" onClick={() => onAdjust(b)}>
                      {t('lv.adjust')}
                    </Button>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

