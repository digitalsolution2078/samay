'use client';

import type { ReactNode } from 'react';
import type { Permission } from '@samay/core';
import { useSession } from '@/lib/session';
import { useT } from '@/lib/prefs';
import { Alert } from './ui';

/** Hide a page from members without the permission. The API enforces the same rule. */
export function RequirePerm({ perm, children }: { perm: Permission | Permission[]; children: ReactNode }) {
  const { can } = useSession();
  const t = useT();
  if (!can(perm)) return <Alert tone="warning">{t('shell.forbidden')}</Alert>;
  return <>{children}</>;
}

export function RequireEmployee({ children }: { children: ReactNode }) {
  const { isEmployee } = useSession();
  const t = useT();
  if (!isEmployee) return <Alert tone="info">{t('shell.noEmployeeProfile')}</Alert>;
  return <>{children}</>;
}
