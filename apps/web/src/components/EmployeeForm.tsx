'use client';

import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { EMPLOYMENT_TYPES, WORKING_MODES } from '@/lib/constants';
import { usePrefs } from '@/lib/prefs';
import type { Branch, Department, Employee, Policy, Shift, Team } from '@/lib/types';
import { DateField } from './DateField';
import { useLabel } from './labels';
import { Button, ErrorAlert, SelectField, TextField } from './ui';

type FormState = {
  employeeCode: string;
  fullName: string;
  phone: string;
  email: string;
  designation: string;
  departmentId: string;
  branchId: string;
  teamId: string;
  managerId: string;
  employmentType: string;
  workingMode: string;
  joiningDate: string;
  shiftId: string;
  attendancePolicyId: string;
  ecName: string;
  ecRelation: string;
  ecPhone: string;
};

function initial(e?: Employee): FormState {
  return {
    employeeCode: e?.employeeCode ?? '',
    fullName: e?.fullName ?? '',
    phone: e?.phone ?? '',
    email: e?.email ?? '',
    designation: e?.designation ?? '',
    departmentId: e?.departmentId ?? '',
    branchId: e?.branchId ?? '',
    teamId: e?.teamId ?? '',
    managerId: e?.managerId ?? '',
    employmentType: e?.employmentType ?? 'full_time',
    workingMode: e?.workingMode ?? 'office',
    joiningDate: e?.joiningDate ?? '',
    shiftId: e?.shiftId ?? '',
    attendancePolicyId: e?.attendancePolicyId ?? '',
    ecName: e?.emergencyContact?.name ?? '',
    ecRelation: e?.emergencyContact?.relation ?? '',
    ecPhone: e?.emergencyContact?.phone ?? '',
  };
}

/** Create / edit employee. Empty optional selects send null so assignments can be cleared. */
export function EmployeeForm({ employee, onSaved, onCancel }: { employee?: Employee; onSaved: (e: Employee) => void; onCancel?: () => void }) {
  const { t } = usePrefs();
  const label = useLabel();
  const [f, setF] = useState<FormState>(() => initial(employee));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const branches = useApi<{ branches: Branch[] }>('/v1/branches');
  const departments = useApi<{ departments: Department[] }>('/v1/departments');
  const teams = useApi<{ teams: Team[] }>('/v1/teams');
  const shifts = useApi<{ shifts: Shift[] }>('/v1/shifts');
  const policies = useApi<{ policies: Policy[] }>('/v1/policies');
  const managers = useApi<{ employees: Employee[] }>('/v1/employees?status=active&pageSize=200');

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const nul = (v: string) => (v.trim() ? v.trim() : null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = {
      employeeCode: f.employeeCode.trim(),
      fullName: f.fullName.trim(),
      phone: nul(f.phone),
      email: nul(f.email),
      designation: nul(f.designation),
      departmentId: nul(f.departmentId),
      branchId: nul(f.branchId),
      teamId: nul(f.teamId),
      managerId: nul(f.managerId),
      employmentType: f.employmentType,
      workingMode: f.workingMode,
      joiningDate: nul(f.joiningDate),
      emergencyContact: f.ecName.trim() && f.ecPhone.trim() ? { name: f.ecName.trim(), relation: f.ecRelation.trim() || undefined, phone: f.ecPhone.trim() } : null,
    };
    // Without permission to read sensitive fields the API omits emergencyContact; never clear it blindly.
    if (employee && employee.emergencyContact === undefined && !f.ecName.trim() && !f.ecPhone.trim()) delete body.emergencyContact;
    // New employees get the org's first shift / default policy unless chosen.
    if (f.shiftId || employee) body.shiftId = nul(f.shiftId);
    if (f.attendancePolicyId) body.attendancePolicyId = f.attendancePolicyId;
    try {
      const saved = employee ? await api.patch<Employee>(`/v1/employees/${employee.id}`, body) : await api.post<Employee>('/v1/employees', body);
      onSaved(saved);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('a.fullName')} value={f.fullName} onChange={set('fullName')} required maxLength={120} />
        <TextField label={t('emp.code')} value={f.employeeCode} onChange={set('employeeCode')} required maxLength={30} placeholder="EMP-002" />
        <TextField label={t('auth.phone')} type="tel" value={f.phone} onChange={set('phone')} maxLength={20} placeholder="98XXXXXXXX" optional />
        <TextField label={t('auth.email')} type="email" value={f.email} onChange={set('email')} maxLength={254} optional />
        <TextField label={t('emp.designation')} value={f.designation} onChange={set('designation')} maxLength={100} optional />
        <DateField label={t('emp.joiningDate').replace(/\s*\(.*\)$/, '')} value={f.joiningDate} onChange={(v) => setF((s) => ({ ...s, joiningDate: v }))} optional />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <SelectField label={t('c.branch')} value={f.branchId} onChange={set('branchId')}>
          <option value="">{t('c.none')}</option>
          {branches.data?.branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('c.department')} value={f.departmentId} onChange={set('departmentId')}>
          <option value="">{t('c.none')}</option>
          {departments.data?.departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('c.team')} value={f.teamId} onChange={set('teamId')}>
          <option value="">{t('c.none')}</option>
          {teams.data?.teams.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('emp.manager')} value={f.managerId} onChange={set('managerId')}>
          <option value="">{t('c.none')}</option>
          {managers.data?.employees
            .filter((m) => m.id !== employee?.id)
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName} ({m.employeeCode})
              </option>
            ))}
        </SelectField>
        <SelectField label={t('emp.employmentType')} value={f.employmentType} onChange={set('employmentType')}>
          {EMPLOYMENT_TYPES.map((x) => (
            <option key={x} value={x}>
              {label('emp.type.', x)}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('emp.workingMode')} value={f.workingMode} onChange={set('workingMode')}>
          {WORKING_MODES.map((x) => (
            <option key={x} value={x}>
              {label('attendance.mode.', x)}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('c.shift')} value={f.shiftId} onChange={set('shiftId')}>
          <option value="">{employee ? t('c.none') : t('c.select')}</option>
          {shifts.data?.shifts.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('emp.policy')} value={f.attendancePolicyId} onChange={set('attendancePolicyId')}>
          <option value="">{policies.data?.policies.find((p) => p.isDefault)?.name ?? t('pol.default')}</option>
          {policies.data?.policies
            .filter((p) => !p.isDefault)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </SelectField>
      </div>
      <fieldset className="rounded-lg border border-line p-4">
        <legend className="px-1 font-semibold">
          {t('emp.emergency')} <span className="font-normal text-muted">({t('c.optional')})</span>
        </legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label={t('emp.emergencyName')} value={f.ecName} onChange={set('ecName')} maxLength={120} />
          <TextField label={t('emp.emergencyRelation')} value={f.ecRelation} onChange={set('ecRelation')} maxLength={60} />
          <TextField label={t('auth.phone')} type="tel" value={f.ecPhone} onChange={set('ecPhone')} maxLength={20} />
        </div>
      </fieldset>
      {error ? <ErrorAlert error={error} /> : null}
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
        <Button type="submit" loading={busy}>
          {employee ? t('common.save') : t('emp.create')}
        </Button>
      </div>
    </form>
  );
}
