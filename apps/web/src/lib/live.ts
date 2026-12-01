export interface LiveRow {
  employeeId: string;
  fullName: string;
  employeeCode: string;
  designation: string | null;
  branchId: string | null;
  branchName: string | null;
  workingMode: string;
  status: string;
  firstIn: string | null;
  lastOut: string | null;
  workedMinutes: number;
  lateMinutes: number;
  notCheckedOut: boolean;
  lastEvent: { type: string; at: string; verificationStatus: string } | null;
  flags: string[];
}

export interface LiveResponse {
  date: string;
  serverTime: string;
  summary: { total: number; present: number; absent: number; late: number; onLeave: number; notCheckedOut: number; holiday: number };
  pendingApprovals: { reviews: number; corrections: number; leaves: number };
  branches: Array<{ branchId: string | null; branchName: string | null; total: number; present: number; absent: number; late: number; onLeave: number }>;
  employees: LiveRow[];
}

export type LiveFilter = 'all' | 'present' | 'absent' | 'late' | 'on_leave' | 'working' | 'pending_review';

export function filterLive(rows: LiveRow[], f: LiveFilter, q = ''): LiveRow[] {
  const needle = q.trim().toLowerCase();
  return rows.filter((r) => {
    if (needle && !r.fullName.toLowerCase().includes(needle) && !r.employeeCode.toLowerCase().includes(needle)) return false;
    switch (f) {
      case 'all':
        return true;
      case 'present':
        return ['present', 'late', 'half_day'].includes(r.status) || !!r.firstIn;
      case 'absent':
        return r.status === 'absent';
      case 'late':
        return r.status === 'late' || r.lateMinutes > 0;
      case 'on_leave':
        return r.status === 'on_leave' || r.status === 'half_day_leave';
      case 'working':
        return r.notCheckedOut;
      case 'pending_review':
        return r.lastEvent?.verificationStatus === 'pending_review';
    }
  });
}

/** Share of expected (non-leave, non-holiday) staff present, 0–100; null when nobody was expected. */
export function presentRate(b: { total: number; present: number; onLeave: number }, holidays = 0): number | null {
  const expected = b.total - b.onLeave - holidays;
  if (expected <= 0) return null;
  return Math.round((b.present / expected) * 1000) / 10;
}
