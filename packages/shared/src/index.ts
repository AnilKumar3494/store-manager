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
export const QUALITY_STATUSES = ['Accepted', 'Needs review', 'Rejected'];

/**
 * What a product is, kept on the product in master data as `data.product_type`, next to
 * `data.material_id` (the raw material it is made from). The Production form uses both to offer
 * only the products that fit the batch's material. Neither is required.
 */
export const PRODUCT_TYPES = [
  { value: 'oil', label: 'Oil' },
  { value: 'cake', label: 'Oil cake' },
];

/**
 * What the stock ledger stores for rows written by a raw material intake entry.
 * "inward" is the old name of intake; ledger rows cannot be rewritten, so the stored word stays.
 */
export const INTAKE_REF = 'inward';

/** Stock ledger movement names shown in the app. */
export const MOVE_LABELS: Record<string, string> = {
  inward: 'Raw material intake',
  inward_correction: 'Intake correction',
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

/**
 * Kinds of stock adjustment shown on the form. damage takes stock out; count = the user types what
 * they counted and the system works out the difference; add puts stock in.
 * (The API also still accepts 'remove', and no kind at all = the quantity as typed, with its sign.)
 */
/**
 * Where a production batch stands. Worked out from the batch itself when it is read, never stored:
 * closed = it has an end time, or an oil or oil cake quantity; open = it has a start time or an
 * input quantity and is not closed; draft = neither.
 */
export const BATCH_STATUSES = [
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' },
  { value: 'draft', label: 'Draft' },
];

export const ADJUST_KINDS = [
  { value: 'damage', label: 'Damage' },
  { value: 'count', label: 'Stock count' },
  { value: 'add', label: 'Add stock' },
];

/** Usual reasons for a stock adjustment, offered as chips. Free text is still possible. */
export const ADJUST_REASONS = ['Spillage', 'Wet / moisture', 'Pests', 'Leak', 'Spoiled', 'Count difference'];

const numOrNull = (v: any): number | null =>
  v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v);

/**
 * The weight of an intake entry that counts for stock and value: the measured weight (net_kg),
 * or the supplier weight (qty_kg) while nothing has been measured.
 */
export function intakeNet(r: any): number | null {
  return numOrNull(r?.net_kg) ?? numOrNull(r?.qty_kg);
}

/** Measured weight minus supplier weight. Null until both are entered. */
export function intakeDiff(r: any): number | null {
  const measured = numOrNull(r?.net_kg), supplier = numOrNull(r?.qty_kg);
  return measured != null && supplier != null ? Math.round((measured - supplier) * 1000) / 1000 : null;
}

/** Total purchase value = stock weight x rate per kg. */
export function intakeTotal(r: any): number | null {
  const net = intakeNet(r), rate = numOrNull(r?.rate_per_kg);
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

/**
 * A number as people type it: "15%", "₹1,200", "Rs. 67", "945 kg", "1,20,000" all give a number.
 * Commas are taken only as thousands separators (Indian 1,20,000 or 1,200,000), so "12,5" is NOT read
 * as 12.5 or 125: it stays text and is refused. Anything else that is not a plain decimal number
 * (two dots, "1e3", "0x10", "12-15", words) is returned unchanged, also to be refused.
 * Empty stays empty (null / undefined / '').
 */
export function cleanNumber(v: any): any {
  if (v === null || v === undefined || v === '' || typeof v === 'number') return v;
  let s = String(v).trim().replace(/\s+/g, '');
  if (s === '') return '';
  s = s.replace(/^(₹|rs\.?|inr)/i, '').replace(/(%|kgs?|kilos?)$/i, '');
  if (s.includes(',')) {
    if (!/^-?(\d{1,3}(,\d{3})+|\d{1,2}(,\d{2})*,\d{3})(\.\d+)?$/.test(s)) return v;
    s = s.replace(/,/g, '');
  }
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : v;
}
