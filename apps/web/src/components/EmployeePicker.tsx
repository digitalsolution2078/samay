'use client';

import { useEffect, useState } from 'react';
import { qs, useApi } from '@/lib/api';
import { usePrefs } from '@/lib/prefs';
import type { Employee } from '@/lib/types';
import { Field } from './ui';

/** Searchable employee select (active employees in the caller's scope). */
export function EmployeePicker({ label, value, onChange, required, allowAll }: { label: string; value: string; onChange: (id: string, e?: Employee) => void; required?: boolean; allowAll?: boolean }) {
  const { t } = usePrefs();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(id);
  }, [q]);
  const { data } = useApi<{ employees: Employee[] }>(`/v1/employees${qs({ q: debounced, status: 'active', pageSize: 100 })}`);
  const list = data?.employees ?? [];
  return (
    <Field label={label}>
      {(id, d) => (
        <div className="space-y-2">
          <input type="search" className="input" placeholder={t('emp.searchPlaceholder')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`${label} — ${t('c.search')}`} />
          <select
            id={id}
            aria-describedby={d}
            className="input"
            value={value}
            required={required}
            onChange={(e) => onChange(e.target.value, list.find((x) => x.id === e.target.value))}
          >
            <option value="">{allowAll ? t('c.all') : t('c.select')}</option>
            {list.map((e) => (
              <option key={e.id} value={e.id}>
                {e.fullName} ({e.employeeCode})
              </option>
            ))}
          </select>
        </div>
      )}
    </Field>
  );
}
