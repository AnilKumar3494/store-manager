// Constants and helpers shared by the API and the app.
export const rawKey = (id: string | number) => `raw:${id}`;
export const fgKey = (id: string | number) => `fg:${id}`;

/** The master data lists. `kind` is what is stored; labels are what the app shows. */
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
