/** Organization-level permission catalog. Custom roles choose any subset. */
export const PERMISSIONS = {
  'org.read': 'View organization profile',
  'org.manage': 'Edit organization settings',
  'org.security': 'Manage organization security settings',
  'org.export': 'Export organization data',
  'org.transfer': 'Transfer ownership',
  'billing.read': 'View subscription and invoices',
  'billing.manage': 'Change plan and pay',
  'roles.manage': 'Create and assign roles',
  'members.invite': 'Invite members and approve join requests',
  'branches.read': 'View branches',
  'branches.manage': 'Create and edit branches, geofences and QR codes',
  'departments.manage': 'Manage departments and teams',
  'employees.read': 'View employee directory',
  'employees.manage': 'Create, edit, import, deactivate employees',
  'employees.sensitive.read': 'View sensitive employee fields (documents, emergency contacts)',
  'attendance.read': 'View attendance records',
  'attendance.location.read': 'View precise attendance coordinates',
  'attendance.review': 'Review flagged attendance events',
  'attendance.manual': 'Record authorized manual attendance',
  'corrections.approve': 'Approve attendance corrections',
  'shifts.manage': 'Manage shifts, assignments and attendance policies',
  'leave.read': 'View leave requests',
  'leave.approve': 'Approve leave requests',
  'leave.manage': 'Configure leave types, policies and balances',
  'holidays.manage': 'Manage holidays and calendars',
  'reports.read': 'Generate and export reports',
  'idcards.manage': 'Issue and revoke ID cards',
  'certificates.manage': 'Issue and revoke attendance certificates',
  'devices.manage': 'Manage biometric devices',
  'integrations.manage': 'Manage API keys and webhooks',
  'announcements.manage': 'Publish announcements',
  'sos.receive': 'Receive SOS alerts',
  'audit.read': 'View audit logs',
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export type SystemRole = 'owner' | 'hr_admin' | 'branch_manager' | 'team_manager' | 'employee';

/** Scope applied on top of permissions: branch/team managers only see employees they manage. */
export type RoleScope = 'organization' | 'branches' | 'teams' | 'self';

export const SYSTEM_ROLES: Record<SystemRole, { name: string; nameNe: string; scope: RoleScope; permissions: Permission[] }> = {
  owner: { name: 'Owner', nameNe: 'मालिक', scope: 'organization', permissions: ALL_PERMISSIONS },
  hr_admin: {
    name: 'HR Administrator',
    nameNe: 'मानव संसाधन प्रशासक',
    scope: 'organization',
    permissions: [
      'org.read', 'branches.read', 'departments.manage', 'members.invite', 'employees.read', 'employees.manage',
      'employees.sensitive.read', 'attendance.read', 'attendance.location.read', 'attendance.review', 'attendance.manual',
      'corrections.approve', 'shifts.manage', 'leave.read', 'leave.approve', 'leave.manage', 'holidays.manage',
      'reports.read', 'idcards.manage', 'certificates.manage', 'announcements.manage', 'sos.receive',
    ],
  },
  branch_manager: {
    name: 'Branch Manager',
    nameNe: 'शाखा प्रबन्धक',
    scope: 'branches',
    permissions: ['org.read', 'branches.read', 'employees.read', 'attendance.read', 'attendance.review', 'corrections.approve', 'leave.read', 'leave.approve', 'reports.read', 'sos.receive'],
  },
  team_manager: {
    name: 'Team Manager',
    nameNe: 'टोली प्रबन्धक',
    scope: 'teams',
    permissions: ['org.read', 'employees.read', 'attendance.read', 'corrections.approve', 'leave.read', 'leave.approve'],
  },
  employee: { name: 'Employee', nameNe: 'कर्मचारी', scope: 'self', permissions: ['org.read'] },
};

/** Platform (Digital Solution staff) permissions — separate from org permissions. */
export const PLATFORM_PERMISSIONS = [
  'platform.orgs.read',
  'platform.orgs.manage',
  'platform.billing.manage',
  'platform.plans.manage',
  'platform.flags.manage',
  'platform.announcements.manage',
  'platform.support.manage',
  'platform.calendar.manage',
  'platform.audit.read',
  'platform.private_data.access',
] as const;
export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export function isPermission(p: string): p is Permission {
  return p in PERMISSIONS;
}
