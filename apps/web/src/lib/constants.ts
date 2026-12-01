import type { Locale } from '@samay/core';

/** Nepal's seven provinces (value stored in English). */
export const PROVINCES: Array<{ value: string; en: string; ne: string }> = [
  { value: 'Koshi', en: 'Koshi', ne: 'कोशी' },
  { value: 'Madhesh', en: 'Madhesh', ne: 'मधेश' },
  { value: 'Bagmati', en: 'Bagmati', ne: 'बागमती' },
  { value: 'Gandaki', en: 'Gandaki', ne: 'गण्डकी' },
  { value: 'Lumbini', en: 'Lumbini', ne: 'लुम्बिनी' },
  { value: 'Karnali', en: 'Karnali', ne: 'कर्णाली' },
  { value: 'Sudurpashchim', en: 'Sudurpashchim', ne: 'सुदूरपश्चिम' },
];

export const provinceLabel = (v: string | null | undefined, l: Locale) => {
  if (!v) return '—';
  const p = PROVINCES.find((x) => x.value === v);
  return p ? p[l] : v;
};

export const EMPLOYMENT_TYPES = ['full_time', 'part_time', 'contract', 'intern', 'temporary'] as const;
export const WORKING_MODES = ['office', 'remote', 'field'] as const;
export const SHIFT_KINDS = ['fixed', 'flexible', 'rotating', 'night', 'split', 'part_time'] as const;
export const ROLE_KEYS = ['hr_admin', 'branch_manager', 'team_manager', 'employee'] as const;
export const CORRECTION_KINDS = ['missed_check_in', 'missed_check_out', 'wrong_status', 'location_failure', 'offline_sync', 'wrong_shift', 'fieldwork', 'other'] as const;
export const VERIFICATION_STATUSES = ['verified', 'pending_sync', 'pending_review', 'rejected', 'corrected'] as const;

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'brand';

/** Day status → badge tone. Exceptions are shown clearly but neutrally (no red for "absent" before the day is over). */
export function statusTone(s: string): Tone {
  switch (s) {
    case 'present':
      return 'success';
    case 'late':
    case 'half_day':
    case 'incomplete':
      return 'warning';
    case 'absent':
      return 'neutral';
    case 'on_leave':
    case 'half_day_leave':
      return 'info';
    case 'holiday':
    case 'weekly_off':
      return 'brand';
    default:
      return 'neutral';
  }
}

export function verificationTone(s: string): Tone {
  switch (s) {
    case 'verified':
      return 'success';
    case 'pending_review':
    case 'pending_sync':
      return 'warning';
    case 'rejected':
      return 'danger';
    case 'corrected':
      return 'info';
    default:
      return 'neutral';
  }
}

export function requestTone(s: string): Tone {
  return s === 'approved' ? 'success' : s === 'rejected' ? 'danger' : s === 'pending' ? 'warning' : 'neutral';
}
