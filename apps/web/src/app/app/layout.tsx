'use client';

import type { ReactNode } from 'react';
import { AppShell } from '@/components/AppShell';
import { Alert, Button, Logo, Spinner } from '@/components/ui';
import { signOut, SessionProvider, useBootSession } from '@/lib/session';
import { useT } from '@/lib/prefs';

export default function AppLayout({ children }: { children: ReactNode }) {
  const boot = useBootSession();
  const t = useT();
  if (boot.kind === 'loading') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4">
        <Logo />
        <Spinner label={t('shell.loadingOrg')} />
      </div>
    );
  }
  if (boot.kind === 'error') {
    const suspended = boot.error.code === 'org_suspended';
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-4">
        <Logo />
        <Alert tone="danger">{suspended ? t('shell.suspended') : boot.error.message}</Alert>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => window.location.reload()}>
            {t('common.retry')}
          </Button>
          <Button variant="ghost" onClick={() => void signOut()}>
            {t('auth.signOut')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <SessionProvider value={boot.value}>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
