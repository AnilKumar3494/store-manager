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

export const MATERIAL_TYPES = ['Seed', 'Other material'];
export const GRADES = ['A', 'B', 'C'];
export const QUALITY_STATUSES = ['Accepted', 'Pending', 'Rejected'];

/** Stock ledger movement names shown in the app. */
export const MOVE_LABELS: Record<string, string> = {
  inward: 'Purchase inward',
  inward_correction: 'Inward correction',
  issue: 'Issued to Ganuga',
  issue_correction: 'Issue correction',
  return: 'Returned',
  output: 'Production output',
  output_correction: 'Output correction',
  dispatch: 'Dispatch',
  damage: 'Damage',
  adjust: 'Adjustment',
  closing_adjust: 'Closing adjustment',
  opening: 'Opening stock',
};

/** Kinds of stock adjustment. add puts stock in; remove and damage take it out. */
export const ADJUST_KINDS = [
  { value: 'add', label: 'Add stock (+)' },
  { value: 'remove', label: 'Remove stock (-)' },
  { value: 'damage', label: 'Damage (-)' },
];

const numOrNull = (v: any): number | null =>
  v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v);

/** Net weight of an inward entry: the entered net, else gross - tare, else quantity purchased. */
export function inwardNet(r: any): number | null {
  const gross = numOrNull(r?.gross_kg), tare = numOrNull(r?.tare_kg);
  return numOrNull(r?.net_kg) ?? (gross != null && tare != null ? gross - tare : null) ?? numOrNull(r?.qty_kg);
}

/** Total purchase value = net weight x rate per kg. */
export function inwardTotal(r: any): number | null {
  const net = inwardNet(r), rate = numOrNull(r?.rate_per_kg);
  return net != null && rate != null ? Math.round(net * rate * 100) / 100 : null;
}

/** Minutes from start to end (HH:MM). An end before the start counts as past midnight. Null if either is missing. */
export function batchMinutes(start?: string | null, end?: string | null): number | null {
  const mins = (t?: string | null) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const a = mins(start), b = mins(end);
  if (a == null || b == null) return null;
  return b >= a ? b - a : b + 1440 - a;
}

/** Output per 100 of input, e.g. litres of oil per 100 kg of seed. Null when either is missing or input is zero. */
export function yieldPct(output: any, input: any): number | null {
  const o = numOrNull(output), i = numOrNull(input);
  return o != null && i ? Math.round((o / i) * 10000) / 100 : null;
}
