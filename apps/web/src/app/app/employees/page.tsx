'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { RequirePerm } from '@/components/Guard';
import { useLabel } from '@/components/labels';
import { Badge, ErrorAlert, LinkButton, Loading, PageHeader, Pagination, SelectField, TextField } from '@/components/ui';
import { qs, useApi } from '@/lib/api';
import { EMPLOYMENT_TYPES, WORKING_MODES } from '@/lib/constants';
import { formatNumber } from '@/lib/format';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';
import type { Branch, Department, Employee } from '@/lib/types';

function EmployeeList() {
  const { t, locale } = usePrefs();
  const { can } = useSession();
  const label = useLabel();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState('active');
  const [branchId, setBranchId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [workingMode, setWorkingMode] = useState('');
  const [employmentType, setEmploymentType] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  useEffect(() => {
    const id = setTimeout(() => setDebounced(q), 300);
    return () => clearTimeout(id);
  }, [q]);
  useEffect(() => setPage(1), [debounced, status, branchId, departmentId, workingMode, employmentType]);

  const { data, error, reload } = useApi<{ employees: Employee[]; total: number }>(
    `/v1/employees${qs({ q: debounced, status, branchId, departmentId, workingMode, employmentType, page, pageSize })}`,
  );
  const branches = useApi<{ branches: Branch[] }>('/v1/branches');
  const departments = useApi<{ departments: Department[] }>('/v1/departments');

  return (
    <>
      <PageHeader
        title={t('emp.title')}
        subtitle={data ? t('emp.count', { count: data.total }) : undefined}
        actions={
          <>
            {can(['org.export', 'reports.read']) && (
              <LinkButton href={`/api/proxy/v1/employees/export.csv${qs({ status: status || 'all' })}`} variant="secondary" download>
                {t('emp.export')}
              </LinkButton>
            )}
            {can('employees.manage') && (
              <>
                <LinkButton href="/app/employees/import" variant="secondary">
                  {t('emp.import')}
                </LinkButton>
                <LinkButton href="/app/employees/new">{t('emp.add')}</LinkButton>
              </>
            )}
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <TextField label={t('c.search')} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('emp.searchPlaceholder')} className="sm:col-span-2" type="search" />
        <SelectField label={t('c.status')} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="active">{t('emp.status.active')}</option>
          <option value="inactive">{t('emp.status.inactive')}</option>
          <option value="terminated">{t('emp.status.terminated')}</option>
          <option value="all">{t('c.all')}</option>
        </SelectField>
        <SelectField label={t('c.branch')} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
          <option value="">{t('c.all')}</option>
          {branches.data?.branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('c.department')} value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
          <option value="">{t('c.all')}</option>
          {departments.data?.departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('emp.workingMode')} value={workingMode} onChange={(e) => setWorkingMode(e.target.value)}>
          <option value="">{t('c.all')}</option>
          {WORKING_MODES.map((m) => (
            <option key={m} value={m}>
              {label('attendance.mode.', m)}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('emp.employmentType')} value={employmentType} onChange={(e) => setEmploymentType(e.target.value)}>
          <option value="">{t('c.all')}</option>
          {EMPLOYMENT_TYPES.map((m) => (
            <option key={m} value={m}>
              {label('emp.type.', m)}
            </option>
          ))}
        </SelectField>
      </div>
      {error ? (
        <ErrorAlert error={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('c.name')}</th>
                  <th>{t('emp.code')}</th>
                  <th>{t('emp.designation')}</th>
                  <th>{t('c.branch')}</th>
                  <th>{t('c.department')}</th>
                  <th>{t('emp.workingMode')}</th>
                  <th>{t('c.status')}</th>
                  <th>{t('emp.account')}</th>
                </tr>
              </thead>
              <tbody>
                {data.employees.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-muted">
                      {t('emp.notFound')}
                    </td>
                  </tr>
                ) : (
                  data.employees.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <Link href={`/app/employees/${e.id}`} className="font-semibold text-primary hover:underline">
                          {e.fullName}
                        </Link>
                        {e.phone && <span className="block text-xs text-muted">{e.phone}</span>}
                      </td>
                      <td className="font-mono text-sm">{e.employeeCode}</td>
                      <td>{e.designation ?? '—'}</td>
                      <td>{e.branchName ?? '—'}</td>
                      <td>{e.departmentName ?? '—'}</td>
                      <td>{label('attendance.mode.', e.workingMode)}</td>
                      <td>
                        <Badge tone={e.status === 'active' ? 'success' : 'neutral'}>{label('emp.status.', e.status)}</Badge>
                      </td>
                      <td>{e.hasAccount ? <Badge tone="info">{t('emp.linked')}</Badge> : <span className="text-sm text-muted">{t('emp.notLinked')}</span>}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pagination page={page} pageSize={pageSize} total={data.total} onPage={setPage} />
          <p className="mt-2 text-sm text-muted">{t('emp.count', { count: formatNumber(data.total, locale, 0) })}</p>
        </>
      )}
    </>
  );
}

export default function EmployeesPage() {
  return (
    <RequirePerm perm="employees.read">
      <EmployeeList />
    </RequirePerm>
  );
}
