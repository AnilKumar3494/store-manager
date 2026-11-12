// Shared between app and API: roles, permissions, constants.

export type Role = 'super_admin' | 'admin' | 'store_manager';

/** Super admin behaves exactly like admin everywhere. */
export function effectiveRole(role: Role): 'admin' | 'store_manager' {
  return role === 'store_manager' ? 'store_manager' : 'admin';
}

export type Action =
  | 'inward.create' | 'inward.edit' | 'inward.rate'
  | 'issue.create' | 'output.submit' | 'output.post'
  | 'dispatch.create'
  | 'adjust.request' | 'adjust.approve'
  | 'override.request' | 'override.approve'
  | 'closing.submit' | 'closing.approve'
  | 'master.manage' | 'users.manage' | 'audit.view' | 'financial.view';

const STORE_MANAGER: Action[] = [
  'inward.create', 'issue.create', 'output.submit', 'dispatch.create',
  'adjust.request', 'override.request', 'closing.submit',
];

export function can(role: Role | undefined, action: Action): boolean {
  if (!role) return false;
  if (effectiveRole(role) === 'admin') return true;
  return STORE_MANAGER.includes(action);
}

export const MASTER_KINDS = [
  { kind: 'material', label: 'Raw materials', single: 'Raw material' },
  { kind: 'supplier', label: 'Suppliers', single: 'Supplier' },
  { kind: 'ganuga', label: 'Ganugas', single: 'Ganuga' },
  { kind: 'employee', label: 'Employees', single: 'Employee' },
  { kind: 'bull', label: 'Bulls', single: 'Bull' },
  { kind: 'customer', label: 'Customers', single: 'Customer' },
  { kind: 'product', label: 'Products', single: 'Product' },
  { kind: 'location', label: 'Locations / tanks', single: 'Location' },
] as const;

export type MasterKind = (typeof MASTER_KINDS)[number]['kind'];

export const QUALITY_STATUSES = ['Accepted', 'Pending', 'Rejected'];
export const GRADES = ['A', 'B', 'C'];
export const CHANNELS = ['Online', 'Offline', 'Wholesale'];
export const PAYMENT_STATUSES = ['Paid', 'Unpaid', 'Partial'];
export const PACK_SIZES = ['Bulk', '500 ml', '1 litre', '5 litres'];

export const rawKey = (materialId: number | string) => `raw:${materialId}`;
export const fgKey = (productId: number | string) => `fg:${productId}`;

/** Ledger movement labels shown in the app. */
export const MOVE_LABELS: Record<string, string> = {
  inward: 'Purchase inward',
  issue: 'Issued to Ganuga',
  return: 'Returned',
  output: 'Production output',
  dispatch: 'Dispatch',
  damage: 'Damage',
  adjust: 'Adjustment',
  closing_adjust: 'Closing adjustment',
  opening: 'Opening stock',
};
