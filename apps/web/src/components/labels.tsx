'use client';

import type { TKey } from '@/i18n';
import { humanize } from '@/lib/format';
import { statusTone, verificationTone, requestTone } from '@/lib/constants';
import { usePrefs } from '@/lib/prefs';
import { Badge } from './ui';
import { hasKey } from '@/i18n';

/** Translate `${prefix}${code}` if a key exists, otherwise humanize the code. */
export function useLabel() {
  const { t } = usePrefs();
  return (prefix: string, code: string | null | undefined): string => {
    if (!code) return '—';
    const key = `${prefix}${code}`;
    return hasKey(key) ? t(key as TKey) : humanize(code);
  };
}

export function DayStatusBadge({ status }: { status: string }) {
  const label = useLabel();
  return <Badge tone={statusTone(status)}>{label('status.', status)}</Badge>;
}

export function VerificationBadge({ status }: { status: string }) {
  const label = useLabel();
  return <Badge tone={verificationTone(status)}>{label('verification.', status)}</Badge>;
}

export function RequestStatusBadge({ status }: { status: string }) {
  const label = useLabel();
  return <Badge tone={requestTone(status)}>{label('leave.status.', status)}</Badge>;
}
