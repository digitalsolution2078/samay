/**
 * Default plan catalogue used ONLY to seed the `plans` / `plan_features` tables.
 * At runtime, plans and entitlements are read from the database so platform admins can
 * change prices, limits, trials and features without a deploy.
 */
export type FeatureKey =
  | 'attendance.gps'
  | 'attendance.qr'
  | 'attendance.web'
  | 'attendance.offline'
  | 'attendance.selfie'
  | 'attendance.face'
  | 'branches.multiple'
  | 'reports.advanced'
  | 'reports.scheduled'
  | 'integrations.api'
  | 'integrations.webhooks'
  | 'devices.biometric'
  | 'idcards'
  | 'certificates'
  | 'sos'
  | 'support.priority'
  | 'branding';

export interface PlanSeed {
  code: 'free' | 'business' | 'enterprise';
  name: string;
  nameNe: string;
  /** Monthly price in paisa (NPR × 100); null = contact sales. */
  monthlyPricePaisa: number | null;
  minEmployees: number;
  /** null = unlimited / negotiated */
  maxEmployees: number | null;
  features: FeatureKey[];
  /** Branch limit; null = unlimited. */
  maxBranches: number | null;
}

const CORE: FeatureKey[] = ['attendance.gps', 'attendance.qr', 'attendance.web', 'attendance.offline', 'idcards', 'sos'];

export const DEFAULT_PLANS: PlanSeed[] = [
  { code: 'free', name: 'Free', nameNe: 'निःशुल्क', monthlyPricePaisa: 0, minEmployees: 1, maxEmployees: 10, maxBranches: 1, features: CORE },
  {
    code: 'business',
    name: 'Business',
    nameNe: 'व्यवसाय',
    monthlyPricePaisa: 999_00,
    minEmployees: 11,
    maxEmployees: 100,
    maxBranches: null,
    features: [...CORE, 'attendance.selfie', 'branches.multiple', 'reports.advanced', 'reports.scheduled', 'integrations.api', 'integrations.webhooks', 'devices.biometric', 'certificates', 'branding'],
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    nameNe: 'इन्टरप्राइज',
    monthlyPricePaisa: null,
    minEmployees: 101,
    maxEmployees: null,
    maxBranches: null,
    features: [...CORE, 'attendance.selfie', 'attendance.face', 'branches.multiple', 'reports.advanced', 'reports.scheduled', 'integrations.api', 'integrations.webhooks', 'devices.biometric', 'certificates', 'branding', 'support.priority'],
  },
];

export interface EntitlementCheck {
  allowed: boolean;
  reason?: 'employee_limit_reached' | 'feature_not_in_plan' | 'subscription_inactive' | 'branch_limit_reached';
  limit?: number | null;
  current?: number;
}

/** Adding employees is blocked at the limit; existing records are never removed or hidden. */
export function canAddEmployees(activeCount: number, toAdd: number, maxEmployees: number | null): EntitlementCheck {
  if (maxEmployees === null) return { allowed: true, limit: null, current: activeCount };
  return activeCount + toAdd <= maxEmployees
    ? { allowed: true, limit: maxEmployees, current: activeCount }
    : { allowed: false, reason: 'employee_limit_reached', limit: maxEmployees, current: activeCount };
}

export function formatNpr(paisa: number, locale: 'en' | 'ne' = 'en'): string {
  const rupees = paisa / 100;
  const s = rupees.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return locale === 'ne' ? `रू ${s.replace(/[0-9]/g, (d) => '०१२३४५६७८९'[Number(d)]!)}` : `NPR ${s}`;
}
