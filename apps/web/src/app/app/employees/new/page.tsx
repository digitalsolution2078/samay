'use client';

import { useRouter } from 'next/navigation';
import { EmployeeForm } from '@/components/EmployeeForm';
import { RequirePerm } from '@/components/Guard';
import { Alert, Card, LinkButton, PageHeader } from '@/components/ui';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';

export default function NewEmployeePage() {
  const { t } = usePrefs();
  const router = useRouter();
  const { org, reloadOrg } = useSession();
  const max = org.subscription.maxEmployees;
  const atLimit = max !== null && org.counts.employees >= max;
  return (
    <RequirePerm perm="employees.manage">
      <PageHeader title={t('emp.add')} />
      {atLimit && (
        <div className="mb-4">
          <Alert
            tone="warning"
            title={t('c.planLimit')}
            action={
              <LinkButton href="/app/billing" size="sm">
                {t('c.upgrade')}
              </LinkButton>
            }
          >
            {t('emp.limitReached', { limit: max })}
          </Alert>
        </div>
      )}
      <Card>
        <EmployeeForm
          onCancel={() => router.push('/app/employees')}
          onSaved={(e) => {
            void reloadOrg();
            router.push(`/app/employees/${e.id}`);
          }}
        />
      </Card>
    </RequirePerm>
  );
}
