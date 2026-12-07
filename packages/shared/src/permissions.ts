/**
 * Role-based access control for the Control Center.
 * This file is the single definition of who may do what. The API enforces it
 * on every request (server/src/lib/auth.ts); the UI only uses it to hide
 * controls the administrator could not use anyway.
 */
export const ROLES = [
  'owner',
  'super_admin',
  'admin',
  'finance_manager',
  'operations_manager',
  'marketing_manager',
  'vendor_manager',
  'customer_support',
  'developer',
  'analyst',
] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  super_admin: 'Super administrator',
  admin: 'Administrator',
  finance_manager: 'Finance manager',
  operations_manager: 'Operations manager',
  marketing_manager: 'Marketing manager',
  vendor_manager: 'Vendor manager',
  customer_support: 'Customer support',
  developer: 'Developer',
  analyst: 'Read-only analyst',
};

/** Higher rank may manage lower rank. Owners are only managed by owners. */
export const ROLE_RANK: Record<Role, number> = {
  owner: 100,
  super_admin: 90,
  admin: 70,
  finance_manager: 50,
  operations_manager: 50,
  marketing_manager: 50,
  vendor_manager: 50,
  customer_support: 30,
  developer: 40,
  analyst: 10,
};

export const PERMISSIONS = {
  'dashboard.view': 'View the executive dashboard',
  'analytics.view': 'View analytics and reports',
  'reports.export': 'Export reports as CSV',
  'customers.view': 'View customers (contact details masked)',
  'customers.pii': 'See full customer contact details',
  'customers.manage': 'Suspend or restrict customer accounts',
  'vendors.view': 'View vendors and applications',
  'vendors.manage': 'Approve, reject and suspend vendors; change commission',
  'catalog.view': 'View products, categories, hotels and inventory',
  'catalog.manage': 'Moderate products, edit categories and hotels',
  'orders.view': 'View orders, rentals, deliveries and extensions',
  'orders.manage': 'Change rental and fulfilment status',
  'support.view': 'View disputes, tickets and inquiries',
  'support.manage': 'Assign, answer and resolve cases',
  'finance.view': 'View payments, revenue, payouts and refunds',
  'finance.refund': 'Issue refunds',
  'finance.payouts': 'Operate vendor payouts',
  'finance.expenses': 'Record operating expenses and campaign costs',
  'marketing.view': 'View campaigns, promotions and content',
  'marketing.manage': 'Edit promotions, discount codes and campaigns',
  'content.publish': 'Publish website and marketplace content',
  'system.view': 'View system health, integrations, workflows and errors',
  'system.operate': 'Retry workflows and run health checks',
  'database.view': 'Browse permitted database tables',
  'database.export': 'Export database records',
  'audit.view': 'View the audit log',
  'team.view': 'View team members',
  'team.manage': 'Invite members, change roles, revoke sessions',
  'settings.view': 'View platform settings and feature flags',
  'settings.manage': 'Change platform settings and feature flags',
  'privacy.manage': 'Handle privacy and data requests',
} as const;
export type Permission = keyof typeof PERMISSIONS;
const ALL = Object.keys(PERMISSIONS) as Permission[];

const VIEW_CORE: Permission[] = ['dashboard.view', 'analytics.view', 'customers.view', 'vendors.view', 'catalog.view', 'orders.view'];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  owner: ALL,
  super_admin: ALL,
  admin: ALL.filter((p) => !['team.manage', 'settings.manage', 'finance.payouts'].includes(p)),
  finance_manager: [...VIEW_CORE, 'reports.export', 'finance.view', 'finance.refund', 'finance.payouts', 'finance.expenses', 'support.view', 'audit.view', 'marketing.view', 'settings.view'],
  operations_manager: [...VIEW_CORE, 'reports.export', 'catalog.manage', 'orders.manage', 'support.view', 'support.manage', 'customers.pii', 'finance.view', 'system.view', 'settings.view'],
  marketing_manager: ['dashboard.view', 'analytics.view', 'reports.export', 'catalog.view', 'marketing.view', 'marketing.manage', 'content.publish', 'finance.expenses', 'settings.view'],
  vendor_manager: [...VIEW_CORE, 'vendors.manage', 'catalog.manage', 'support.view', 'support.manage'],
  customer_support: ['dashboard.view', 'customers.view', 'customers.pii', 'vendors.view', 'catalog.view', 'orders.view', 'support.view', 'support.manage', 'privacy.manage'],
  developer: ['dashboard.view', 'system.view', 'system.operate', 'database.view', 'audit.view', 'settings.view', 'catalog.view'],
  analyst: [...VIEW_CORE, 'reports.export', 'finance.view', 'marketing.view', 'support.view', 'system.view', 'settings.view'],
};

export function can(role: Role | null | undefined, perm: Permission): boolean {
  return !!role && ROLE_PERMISSIONS[role]?.includes(perm);
}

/** Whether `actor` may assign `target` role to someone (or change someone who has it). */
export function canManageRole(actor: Role, target: Role): boolean {
  if (!can(actor, 'team.manage')) return false;
  if (target === 'owner') return actor === 'owner';
  return ROLE_RANK[actor] > ROLE_RANK[target] || actor === 'owner';
}
