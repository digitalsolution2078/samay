'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loading } from '@/components/ui';
import { useSession } from '@/lib/session';

/** Land managers on the overview and employees on their Today screen. */
export default function AppIndex() {
  const { can, isEmployee } = useSession();
  const router = useRouter();
  useEffect(() => {
    router.replace(can('attendance.read') ? '/app/overview' : isEmployee ? '/app/me' : '/app/settings');
  }, [can, isEmployee, router]);
  return <Loading />;
}
