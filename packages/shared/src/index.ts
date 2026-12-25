// Constants and helpers shared by the API and the app.
export const rawKey = (id: string | number) => `raw:${id}`;
export const fgKey = (id: string | number) => `fg:${id}`;

/** The master data lists. `kind` is what is stored; labels are what the app shows. */
export const MASTER_KINDS = [
  // order = the order of the chips in Master data; a group's chip stands where its first list is.
  // Top row (the user, 2026-12-10): Raw materials · Products · Units & Staff · Sales
  { kind: 'material', label: 'Raw materials', single: 'Raw material' },
  { kind: 'product', label: 'Products', single: 'Product' },
  // group 'units': the mill's ganugas, bulls, people and storage places
  { kind: 'ganuga', label: 'Ganugas', single: 'Ganuga', group: 'units' },
  { kind: 'bull', label: 'Bulls', single: 'Bull', group: 'units' },
  { kind: 'employee', label: 'Employees', single: 'Employee', group: 'units' },
  { kind: 'location', label: 'Locations / tanks', single: 'Location', group: 'units' },
  // group 'sales': customers and suppliers (the user's choice), the business itself, discounts and GST rates
  { kind: 'customer', label: 'Customers', single: 'Customer', group: 'sales' },
  { kind: 'supplier', label: 'Suppliers', single: 'Supplier', group: 'sales' },
  // the seller's own name, address, phone and GSTIN, printed on sales invoices (the first active one is used)
  { kind: 'business', label: 'Our business', single: 'Business', group: 'sales' },
  // named discounts offered on sale lines: data.pct (a %) or data.amount (₹ off a line)
  { kind: 'discount', label: 'Discounts', single: 'Discount', group: 'sales' },
  // GST rates offered as chips on sale lines: data.pct; data.default = 'yes' makes it the one filled in by itself
  { kind: 'gst', label: 'GST rates', single: 'GST rate', group: 'sales' },
] as const;

/** Groups of master data lists shown under one chip (with a second row of chips for the lists in it). */
export const MASTER_GROUPS: Record<string, string> = { units: 'Units & Staff', sales: 'Sales' };

/** GST % filled in on a sale line when neither the product nor an earlier sale gives one and no GST rate in
 * Master data is marked default: 5%, the rate for edible oils. */
export const DEFAULT_GST_PCT = 5;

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
  sale: 'Sale',
  sale_correction: 'Sale correction',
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

/**
 * How a whole-item stock count (no lot picked) is split over the item's lots, so the lots keep adding up to the item.
 * diff = counted - held. A surplus is one row not tied to a lot (nobody knows which purchase it came from).
 * A shortfall is taken first from stock not tied to a lot (while that is above zero), then from the lots in the
 * order given (oldest first), never taking a lot below zero; what is still left over is a row not tied to a lot.
 * When stock not tied to a lot is below zero (stock taken out earlier without saying from which lot), a shortfall
 * also takes that much from the oldest lots and brings "not tied to a lot" back up to zero, so after a count the lots
 * show what is really there. Returns the rows to save: { lot_id (null = no lot), qty } signed, lot rows first;
 * they always add up to diff.
 */
export function splitCount(diff: number, lots: { lot_id: number; balance: number }[], unassigned: number) {
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  diff = r3(diff);
  if (!diff) return [];
  if (diff > 0) return [{ lot_id: null as number | null, qty: diff }];
  const owed = Math.max(-unassigned, 0); // an earlier minus not tied to a lot
  let need = r3(-diff + owed);
  const loose = r3(Math.min(Math.max(unassigned, 0), need)); // taken from stock not tied to a lot
  need = r3(need - loose);
  const rows: { lot_id: number | null; qty: number }[] = [];
  for (const l of lots) {
    if (need <= 0) break;
    const take = r3(Math.min(Math.max(l.balance, 0), need));
    if (take > 0) { rows.push({ lot_id: l.lot_id, qty: -take }); need = r3(need - take); }
  }
  const rest = r3(owed - loose - need); // the row not tied to a lot: what the lots could not cover, less the minus cleared
  if (rest) rows.push({ lot_id: null, qty: rest });
  return rows;
}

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

/**
 * Measured weight typed as 0 while a supplier weight above 0 is entered: then 0 kg goes into stock
 * (0 counts as measured). Staff often mean "not weighed yet"; the app warns, nothing is changed or refused.
 */
export function measuredZero(r: any): boolean {
  const net = cleanNumber(r?.net_kg), sup = cleanNumber(r?.qty_kg);
  return net === 0 && typeof sup === 'number' && sup > 0;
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
 * A number as people type it: "15%", "₹1,200", "Rs. 67", "945 kg", "5 L", "5 litres", "1,20,000" all give a number.
 * A unit at the end (kg, kilos, l, lt, ltr, litre(s), liter(s)) is only dropped, never converted.
 * Commas are taken only as thousands separators (Indian 1,20,000 or 1,200,000), so "12,5" is NOT read
 * as 12.5 or 125: it stays text and is refused. Anything else that is not a plain decimal number
 * (two dots, "1e3", "0x10", "12-15", words) is returned unchanged, also to be refused.
 * Empty stays empty (null / undefined / '').
 */
export function cleanNumber(v: any): any {
  if (v === null || v === undefined || v === '' || typeof v === 'number') return v;
  let s = String(v).trim().replace(/\s+/g, '');
  if (s === '') return '';
  s = s.replace(/^(₹|rs\.?|inr)/i, '').replace(/(%|kgs?|kilos?|l|lts?|ltrs?|litres?|liters?)$/i, '');
  if (s.includes(',')) {
    if (!/^-?(\d{1,3}(,\d{3})+|\d{1,2}(,\d{2})*,\d{3})(\.\d+)?$/.test(s)) return v;
    s = s.replace(/,/g, '');
  }
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : v;
}

/** What the stock ledger stores (ref_table) for rows written by a sale. */
export const SALE_REF = 'sales';

export const SALES_CHANNELS = ['Online', 'Offline', 'Wholesale'];
export const PAYMENT_STATUSES = ['Paid', 'Partial', 'Unpaid'];
/** How the customer paid. */
export const PAYMENT_MODES = ['Cash', 'Card', 'UPI'];

/** What is still owed on a sale: nothing when Paid, total - amount paid when Partial, else the whole total. */
export function balanceDue(sale: any): number | null {
  const total = numOrNull(cleanNumber(sale?.total_value));
  if (total == null) return null;
  if (sale?.payment_status === 'Paid') return 0;
  if (sale?.payment_status === 'Partial') return round2(total - (numOrNull(cleanNumber(sale?.amount_paid)) ?? 0));
  return total;
}

/**
 * What the payments of a sale come to: `paid` = their sum (null when none has an amount), `status` = Paid when that
 * covers the total, Partial when it is part of it, Unpaid when nothing is paid and there is a total, null when there
 * is no total either; `due` = total - paid (below 0 = paid more than the total). The server stores status and paid
 * on the sale from its payments (sale_payments), so the app and the server use this one rule.
 */
export function paymentState(total: any, payments: any[] = []) {
  const amounts = payments.map((p) => numOrNull(cleanNumber(p?.amount))).filter((n): n is number => n != null);
  const paid = amounts.length ? round2(amounts.reduce((a, b) => a + b, 0)) : null;
  const t = numOrNull(cleanNumber(total)) ?? 0;
  const status = (paid ?? 0) > 0 ? ((paid as number) >= t ? 'Paid' : 'Partial') : t > 0 ? 'Unpaid' : null;
  return { paid, status, due: round2(t - (paid ?? 0)) };
}

/** Where a change sent for review stands. */
export const REVIEW_STATUSES = [
  { value: 'pending', label: 'Waiting' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'replaced', label: 'Replaced' },
];
/** Usual pack sizes, offered as chips on a sale line. The quantity is still in the product's unit. */
export const PACK_SIZES = ['500 ml', '1 litre', '5 litres', '15 litres', 'Bulk'];

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The money of one sale line: taxable = qty x rate - discount, GST on that, amount = taxable + GST. The discount is
 * discount_pct % of qty x rate when a % is set, else the ₹ typed in discount.
 * A line without quantity or rate has no amount (nulls). Used by the API (which stores it) and the app (live).
 */
export function saleLine(l: any): { gross: number | null; discount: number | null; taxable: number | null; gst_amount: number | null; amount: number | null } {
  const qty = numOrNull(cleanNumber(l?.qty)), rate = numOrNull(cleanNumber(l?.rate));
  if (qty == null || rate == null) return { gross: null, discount: null, taxable: null, gst_amount: null, amount: null };
  const gross = round2(qty * rate);
  const pct = numOrNull(cleanNumber(l?.discount_pct));
  const discount = pct != null ? round2(gross * pct / 100) : numOrNull(cleanNumber(l?.discount));
  const taxable = round2(gross - (discount ?? 0));
  const gst = round2(taxable * (numOrNull(cleanNumber(l?.gst_pct)) ?? 0) / 100);
  return { gross, discount, taxable, gst_amount: gst, amount: round2(taxable + gst) };
}

/**
 * The money of a whole sale. On top of each line's own discount the sale may carry:
 * - extra_discount (₹, before GST): spread over the priced lines in proportion to their value after their own discount
 *   (each line's share rounded to paise, what is left over on the last one), so GST is charged on the lower amount;
 * - round_off (₹, after GST, plus or minus): added to the total as it is.
 * Lines without quantity or rate add nothing. Totals are null while no line is priced (round-off alone still counts).
 */
export function saleCompute(lines: any[] = [], head: any = {}) {
  const extra = numOrNull(cleanNumber(head?.extra_discount)) ?? 0;
  const round = numOrNull(cleanNumber(head?.round_off)) ?? 0;
  const base = lines.map((l) => saleLine(l));
  const priced = base.map((m, i) => i).filter((i) => base[i].amount != null);
  const sumT = priced.reduce((a, i) => a + base[i].taxable!, 0);
  const share: number[] = lines.map(() => 0);
  if (extra && sumT) {
    let given = 0;
    priced.forEach((i, n) => {
      share[i] = n === priced.length - 1 ? round2(extra - given) : round2(extra * base[i].taxable! / sumT);
      given = round2(given + share[i]);
    });
  }
  const out = base.map((m, i) => {
    if (m.amount == null) return { ...m, extra_share: null as number | null };
    const taxable = round2(m.taxable! - share[i]);
    const gst = round2(taxable * (numOrNull(cleanNumber(lines[i]?.gst_pct)) ?? 0) / 100);
    return { ...m, extra_share: share[i] || null, taxable, gst_amount: gst, amount: round2(taxable + gst) };
  });
  let subtotal = 0, discount = 0, gst = 0, total = 0;
  for (const i of priced) {
    subtotal += out[i].gross!; discount += out[i].gross! - out[i].taxable!; gst += out[i].gst_amount!; total += out[i].amount!;
  }
  const any = priced.length > 0 || round !== 0;
  return {
    lines: out,
    totals: any
      ? { subtotal: round2(subtotal), discount_total: round2(discount), gst_total: round2(gst),
          before_round: round2(total), round_off: round || null, total_value: round2(total + round) }
      : { subtotal: null, discount_total: null, gst_total: null, before_round: null, round_off: null, total_value: null },
  };
}

/** Totals of a sale (see saleCompute): subtotal, discount (lines + extra), GST, round-off, total. */
export const saleTotals = (lines: any[] = [], head: any = {}) => saleCompute(lines, head).totals;

/**
 * What it takes to charge exactly `target` for these lines (their own discounts kept):
 * - mode 'discount': an extra discount before GST, worked back through each line's GST rate, plus whatever paise
 *   rounding leaves over as a round-off. A target above the total cannot be a discount, so it becomes a round-off up.
 * - mode 'round': no extra discount, the whole difference as a round-off after GST.
 * Returns { extra_discount, round_off }, or null when the target is not a number.
 */
export function chargeFor(lines: any[] = [], target: any, mode: 'discount' | 'round' = 'discount') {
  const T = numOrNull(cleanNumber(target));
  if (T == null) return null;
  const plain = saleCompute(lines).totals.before_round ?? 0;
  const roundOnly = { extra_discount: null as number | null, round_off: round2(T - plain) || null };
  if (mode === 'round') return roundOnly;
  const base = lines.map((l) => ({ m: saleLine(l), g: (numOrNull(cleanNumber(l?.gst_pct)) ?? 0) / 100 })).filter((x) => x.m.amount != null);
  const sumT = base.reduce((a, x) => a + x.m.taxable!, 0);
  if (!sumT || T >= plain) return roundOnly;
  // each ₹1 of extra discount takes (1 + that line's GST) off the total, weighted by the line's share
  const perRupee = base.reduce((a, x) => a + (x.m.taxable! / sumT) * (1 + x.g), 0);
  const extra = round2((plain - T) / perRupee);
  const got = saleCompute(lines, { extra_discount: extra }).totals.before_round ?? 0;
  return { extra_discount: extra, round_off: round2(T - got) || null };
}

// ---- Finished goods by batch (dev-fg-lots) ----

/**
 * The quality check of a batch's output (its oil and oil cake). Empty = not checked, sold like Released.
 * On hold and Rejected batches are never picked by themselves for a sale; picking one by hand only warns.
 */
export const OUTPUT_QUALITY = ['Released', 'On hold', 'Rejected'];
/** A batch whose output is on hold or rejected: not picked by itself for a sale. */
export const qualityHeld = (q: any) => q === 'On hold' || q === 'Rejected';

/** A batch's lot of a finished good, as the server works it out (GET /stock: item.batches). */
export interface FgBatch { batch_id: number; balance: number; quality_status?: string | null; [k: string]: any }

/**
 * Where a quantity of a finished good is taken from, as { batch_id, qty } parts (batch_id null = stock not tied to a
 * batch; qty positive = taken out). The one rule for the server (which saves it) and the sale form (which shows it):
 * 1. the picked batch, as much as it has (no batch picked: stock not tied to a batch, while above zero);
 * 2. then stock not tied to a batch, while above zero;
 * 3. then the other batches, oldest first, leaving out those on hold or rejected;
 * 4. what is still missing stays on the picked batch (no batch picked: the last batch it took from, else not tied to
 *    a batch), so that batch shows below zero. Never taken from a batch on hold or rejected that was not picked: the
 *    sale form warns before saving, and the save is refused when the product as a whole would go below zero.
 * A quantity of 0 or less (a return) goes back to the picked batch as it is.
 * `batches` = the product's batches oldest first, `loose` = its stock not tied to a batch. Neither is changed.
 */
export function takeFromBatches(qty: number, batches: FgBatch[], loose: number, picked?: number | null) {
  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const pick = picked == null || (picked as any) === '' ? null : Number(picked);
  const parts: { batch_id: number | null; qty: number }[] = [];
  const add = (batch_id: number | null, q: number) => {
    if (!q) return;
    const p = parts.find((x) => x.batch_id === batch_id);
    if (p) p.qty = r3(p.qty + q); else parts.push({ batch_id, qty: r3(q) });
  };
  qty = r3(Number(qty) || 0);
  if (qty <= 0) { add(pick, qty); return parts; }
  let need = qty;
  let last: number | null = null; // the last batch taken from
  const take = (batch_id: number | null, have: number) => {
    const t = r3(Math.min(Math.max(have, 0), need));
    if (t > 0) { add(batch_id, t); need = r3(need - t); if (batch_id != null) last = batch_id; }
  };
  if (pick != null) take(pick, batches.find((b) => b.batch_id === pick)?.balance ?? 0);
  take(null, loose);
  for (const b of batches) {
    if (need <= 0) break;
    if (b.batch_id === pick || qualityHeld(b.quality_status)) continue;
    take(b.batch_id, b.balance);
  }
  if (need > 0) add(pick ?? last, need);
  return parts;
}

/**
 * The source lots of a production batch and the kg each gave: the extra lots as typed, and the main lot (lot_id)
 * with the rest of the input quantity (never below 0 when there are extra lots). Lines with no kg are left out.
 */
export function batchLots(b: { lot_id?: any; input_qty_kg?: any; extra_lots?: any }) {
  const extras = (Array.isArray(b?.extra_lots) ? b.extra_lots : [])
    .map((e: any) => ({ lot_id: e?.lot_id == null || e.lot_id === '' ? null : Number(e.lot_id), kg: Number(cleanNumber(e?.kg)) || 0 }))
    .filter((e: { kg: number }) => e.kg);
  const extraKg = extras.reduce((s: number, e: { kg: number }) => s + e.kg, 0);
  const input = Number(cleanNumber(b?.input_qty_kg)) || 0;
  // with no extra lots the main lot takes the input as typed (a minus included, as before)
  const kg = extras.length ? Math.max(input - extraKg, 0) : input;
  const main = { lot_id: b?.lot_id == null || b.lot_id === '' ? null : Number(b.lot_id), kg: Math.round(kg * 1000) / 1000 };
  return [...(main.kg ? [main] : []), ...extras] as { lot_id: number | null; kg: number }[];
}

// ---- Logins and roles (dev-logins) ----
/** admin: everything (approvals, users, money, sales reports, stock below zero, prices); manager: the day-to-day work. */
export const ROLES = [
  { value: 'admin', label: 'Admin' },
  { value: 'manager', label: 'Manager' },
] as const;
export type Role = (typeof ROLES)[number]['value'];
export const roleLabel = (r: string | null | undefined) => ROLES.find((x) => x.value === r)?.label ?? (r ? String(r) : 'Not set');
/** Master data only an admin may change: these lists, these keys in an item's data, and active / inactive. */
export const ADMIN_KINDS = ['business', 'discount', 'gst'];
export const ADMIN_KEYS = ['price', 'gst_pct'];

/**
 * The Activity screen's chips (dev-activity-log): which audit_log entities belong to each screen, the old names of
 * renamed ones and the photos of an entry included. GET /activity?entity= takes these lists.
 */
/** Admin notification kinds (dev-notifications), in the order of the chips. */
export const NOTIFICATION_KINDS: { value: string; label: string }[] = [
  { value: 'review', label: 'Review Requests' },
  { value: 'change', label: 'Changes Waiting' },
  { value: 'override', label: 'Below Zero' },
  { value: 'low', label: 'Low Stock' },
  { value: 'owed', label: 'Not Paid' },
  { value: 'unclosed', label: 'Days Not Closed' },
];

export const ACTIVITY_SCREENS: { value: string; label: string; entities: string[] }[] = [
  { value: 'production', label: 'Production', entities: ['batches', 'batch_files'] },
  { value: 'intake', label: 'Intake', entities: ['intake', 'inward', 'intake_files', 'review_requests'] },
  { value: 'sales', label: 'Sales', entities: ['sales', 'dispatches'] },
  { value: 'stock', label: 'Stock', entities: ['stock_ledger'] },
  { value: 'masters', label: 'Master Data', entities: ['master_items'] },
  { value: 'payments', label: 'Payments', entities: ['sale_payments'] },
  { value: 'approvals', label: 'Approvals', entities: ['change_requests'] },
  { value: 'users', label: 'Users', entities: ['users'] },
  { value: 'closing', label: 'Closing', entities: ['day_closings'] }, // dev-daily-closing
];
