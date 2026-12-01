'use client';

import Link from 'next/link';
import { useState } from 'react';
import { RequirePerm } from '@/components/Guard';
import { Alert, Badge, Button, Card, ErrorAlert, LinkButton, PageHeader, TextAreaField } from '@/components/ui';
import { api } from '@/lib/api';
import { usePrefs } from '@/lib/prefs';
import { useSession } from '@/lib/session';

interface PreviewRow {
  line: number;
  data: { employeeCode: string; fullName: string; email: string | null; phone: string | null; designation: string | null; departmentName: string | null; employmentType: string; workingMode: string; joiningDate: string | null; branchId: string | null };
  errors: string[];
  warnings: string[];
}
interface Preview {
  committed: boolean;
  summary: { total: number; valid: number; invalid: number; newDepartments: string[] };
  rows?: PreviewRow[];
}

const TEMPLATE = 'employee_code,full_name,email,phone,designation,branch,department,employment_type,working_mode,joining_date_bs\nEMP-101,Sita Sharma,sita@example.com,9800000000,Accountant,Head Office,Finance,full_time,office,2081-04-01\n';

function ImportInner() {
  const { t } = usePrefs();
  const { reloadOrg } = useSession();
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<'preview' | 'commit' | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<number | null>(null);

  async function run(commit: boolean) {
    setBusy(commit ? 'commit' : 'preview');
    setError(null);
    try {
      const r = await api.post<Preview>('/v1/employees/import', { csv, commit });
      if (commit) {
        setDone(r.summary.valid);
        setPreview(null);
        setCsv('');
        void reloadOrg();
      } else setPreview(r);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsv(await file.text());
    setPreview(null);
    setDone(null);
  }

  const templateHref = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`;
  return (
    <>
      <PageHeader title={t('imp.title')} />
      <p className="mb-4 text-sm">
        <Link href="/app/employees" className="link">
          ← {t('emp.title')}
        </Link>
      </p>
      <Card>
        <p className="text-muted">{t('imp.help')}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <a href={templateHref} download="samay-employees-template.csv" className="btn btn-secondary btn-sm">
            {t('imp.template')}
          </a>
          <label className="btn btn-secondary btn-sm cursor-pointer">
            {t('imp.choose')}
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={onFile} />
          </label>
        </div>
        <TextAreaField
          className="mt-4"
          label={t('imp.paste')}
          value={csv}
          onChange={(e) => {
            setCsv(e.target.value);
            setPreview(null);
          }}
          rows={8}
          spellCheck={false}
          style={{ fontFamily: 'var(--font-mono, monospace)', fontSize: '0.85rem' }}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => run(false)} loading={busy === 'preview'} disabled={!csv.trim()}>
            {t('imp.preview')}
          </Button>
        </div>
        {error ? (
          <div className="mt-4">
            <ErrorAlert error={error} />
          </div>
        ) : null}
        {done !== null && (
          <div className="mt-4">
            <Alert
              tone="success"
              action={
                <LinkButton href="/app/employees" size="sm" variant="secondary">
                  {t('emp.title')}
                </LinkButton>
              }
            >
              {t('imp.done', { count: done })}
            </Alert>
          </div>
        )}
      </Card>

      {preview && (
        <Card className="mt-5" title={t('imp.summary', { total: preview.summary.total, valid: preview.summary.valid, invalid: preview.summary.invalid })}>
          {preview.summary.newDepartments.length > 0 && <p className="mb-3 text-sm text-info">{t('imp.newDepartments', { list: preview.summary.newDepartments.join(', ') })}</p>}
          {preview.summary.invalid > 0 && (
            <div className="mb-3">
              <Alert tone="warning">{t('imp.fixErrors')}</Alert>
            </div>
          )}
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('imp.line')}</th>
                  <th>{t('emp.code')}</th>
                  <th>{t('c.name')}</th>
                  <th>{t('auth.email')}</th>
                  <th>{t('auth.phone')}</th>
                  <th>{t('c.department')}</th>
                  <th>{t('imp.problems')}</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows?.map((r) => (
                  <tr key={r.line} className={r.errors.length ? 'bg-danger-bg' : undefined}>
                    <td className="tabular-nums">{r.line}</td>
                    <td className="font-mono text-sm">{r.data.employeeCode}</td>
                    <td>{r.data.fullName}</td>
                    <td>{r.data.email ?? '—'}</td>
                    <td>{r.data.phone ?? '—'}</td>
                    <td>{r.data.departmentName ?? '—'}</td>
                    <td>
                      {r.errors.length === 0 && r.warnings.length === 0 && <Badge tone="success">{t('imp.ok')}</Badge>}
                      <ul className="space-y-0.5 text-sm">
                        {r.errors.map((m) => (
                          <li key={m} className="font-medium text-danger">
                            ✕ {m}
                          </li>
                        ))}
                        {r.warnings.map((m) => (
                          <li key={m} className="text-warning">
                            ! {m}
                          </li>
                        ))}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex justify-end">
            <Button onClick={() => run(true)} loading={busy === 'commit'} disabled={preview.summary.invalid > 0 || preview.summary.valid === 0}>
              {t('imp.commit', { count: preview.summary.valid })}
            </Button>
          </div>
        </Card>
      )}
    </>
  );
}

export default function ImportPage() {
  return (
    <RequirePerm perm="employees.manage">
      <ImportInner />
    </RequirePerm>
  );
}
