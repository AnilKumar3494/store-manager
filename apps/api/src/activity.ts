// Activity log for admins (dev-activity-log, 2026-12-24): who did what, read from audit_log. Read only: nothing here
// writes, and audit_log is never changed. Each entry is put into words: the person (null = before logins), what was
// done ("changed", "recorded a payment on"), the record's name and where it opens, a one-line summary, and the
// fields that changed as { label, was, now } worked out from old_value vs new_value (ids, timestamps and totals the
// server works out are left out). Admin only (see adminOnly in auth.ts).
import type { FastifyInstance } from 'fastify';
import { ACTIVITY_SCREENS, MASTER_KINDS, MOVE_LABELS } from '@oilstore/shared';
import { pool } from './db.js';
import { LOT_JOINS, LOT_NAME } from './intake.js';
import { BATCH_NAME } from './production.js';
import { afterId, limitOf, pageOf } from './paging.js';

const PAGE = 50;
/** The screen (Activity chip) an entity belongs to. */
const SCREEN_OF: Record<string, string> = Object.fromEntries(ACTIVITY_SCREENS.flatMap((s) => s.entities.map((e) => [e, s.value])));

const IST = `'Asia/Kolkata'`;
const isDay = (s: any) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''))) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const wholeId = (v: any) => (/^\d+$/.test(String(v ?? '')) && Number(v) <= 2147483647 ? Number(v) : null);
/** Never sent: secrets, wherever they appear. */
const SECRET = new Set(['password_hash', 'password', 'token', 'token_hash']);
const scrub = (x: any): any => {
  if (Array.isArray(x)) return x.map(scrub);
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).filter(([k]) => !SECRET.has(k)).map(([k, v]) => [k, scrub(v)]));
  return x;
};

// ---- words for values ----
const blank = (v: any) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const num = (v: any, dp = 3) => {
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('en-IN', { maximumFractionDigits: dp }) : String(v);
};
const money = (v: any) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  const paise = Math.abs(Math.round(n * 100)) % 100 !== 0;
  return `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: paise ? 2 : 0, maximumFractionDigits: 2 })}`;
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayText = (v: any) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v ?? ''));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : String(v);
};
const unitShort = (u: any) => (u === 'litre' ? 'L' : u || '');
const qtyText = (v: any, unit: string) => `${num(v)}${unit ? ` ${unit}` : ''}`;
const KIND_SINGLE: Record<string, string> = Object.fromEntries(MASTER_KINDS.map((m) => [m.kind, m.single]));

/** Lookups for one page: names of master items, lots, batches, sales, users, change requests and photo owners. */
interface Names {
  masters: Map<number, { name: string | null; kind: string; data: any }>;
  lots: Map<number, { name: string | null; lot_no: string | null }>;
  batches: Map<number, { name: string | null; batch_no: string | null }>;
  sales: Map<number, { invoice_no: string | null; customer: string | null }>;
  users: Map<number, string | null>;
  requests: Map<number, { entity: string; entity_id: number; changes: any; snapshot: any }>;
  photos: Map<string, number | null>; // "<table>:<id>" -> owner id as it is now (photos uploaded before the entry was saved had none then)
}
const mName = (n: Names, id: any) => {
  if (blank(id)) return 'Empty';
  const m = n.masters.get(Number(id));
  return m ? (m.name ?? `#${id}`) : `#${id}`;
};
const lotName = (n: Names, id: any) => {
  if (blank(id)) return 'Empty';
  const l = n.lots.get(Number(id));
  return l ? (l.name ?? l.lot_no ?? `Lot #${id}`) : `Lot #${id}`;
};
const batchName = (n: Names, id: any) => {
  if (blank(id)) return 'Empty';
  const b = n.batches.get(Number(id));
  return b ? (b.name ?? b.batch_no ?? `Batch #${id}`) : `Batch #${id}`;
};
const saleName = (n: Names, id: any) => {
  const s = n.sales.get(Number(id));
  return s ? [s.invoice_no ?? `Sale #${id}`, s.customer].filter(Boolean).join(' · ') : `Sale #${id}`;
};
const productUnit = (n: Names, id: any) => unitShort(n.masters.get(Number(id))?.data?.unit);

// ---- comparing two versions of a record ----
type Fmt = (v: any, row: any, n: Names) => string;
type Field = [key: string, label: string, fmt?: Fmt];
const T: Fmt = (v) => String(v).trim();
const M: Fmt = (v, _r, n) => mName(n, v);
const D: Fmt = (v) => dayText(v);
const R: Fmt = (v) => money(v);
const KG: Fmt = (v) => qtyText(v, 'kg');
const L: Fmt = (v) => qtyText(v, 'L');
const PCT: Fmt = (v) => `${num(v, 2)}%`;
const YESNO: Fmt = (v) => (v === true || v === 'true' ? 'Yes' : 'No');

/** A value as words; empty = "Empty". */
const shown = (f: Field, v: any, row: any, n: Names) => (blank(v) ? 'Empty' : (f[2] ?? T)(v, row, n));
/** Two stored values the same? Numbers by value, dates by day, empty = empty, objects as JSON. */
function alike(a: any, b: any) {
  if (blank(a) || blank(b)) return blank(a) && blank(b);
  if (typeof a === 'object' || typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
  const ymd = /^\d{4}-\d{2}-\d{2}/;
  if (ymd.test(String(a)) && ymd.test(String(b))) return String(a).slice(0, 10) === String(b).slice(0, 10);
  const na = Number(a), nb = Number(b);
  if (String(a).trim() !== '' && String(b).trim() !== '' && !Number.isNaN(na) && !Number.isNaN(nb)) return na === nb;
  return String(a).trim() === String(b).trim();
}
export interface Change { group?: string; label: string; was?: string; now?: string }
function diff(fields: Field[], a: any, b: any, n: Names, group?: string): Change[] {
  const out: Change[] = [];
  for (const f of fields) {
    const [k, label] = f;
    if (!(k in (b ?? {})) && !(k in (a ?? {}))) continue;
    if (!alike(a?.[k], b?.[k])) out.push({ ...(group ? { group } : {}), label, was: shown(f, a?.[k], a, n), now: shown(f, b?.[k], b, n) });
  }
  return out;
}

const INTAKE: Field[] = [
  ['purchase_date', 'Purchase Date', D], ['invoice_no', 'Invoice Number'], ['supplier_id', 'Supplier', M],
  ['supplier_location', 'Supplier Location'], ['material_id', 'Raw Material', M], ['grade', 'Grade'],
  ['rate_per_kg', 'Rate per kg', R], ['location_id', 'Storage Location', M], ['qty_kg', 'Supplier Weight', KG],
  ['net_kg', 'Measured Weight', KG], ['moisture_pct', 'Moisture %', PCT], ['quality_status', 'Quality Status'],
  ['remarks', 'Remarks'],
  // columns of the old inward form (no longer on the form; old entries may change them)
  ['material_type', 'Material Type'], ['vehicle_no', 'Vehicle Number'], ['gross_kg', 'Gross Weight', KG], ['tare_kg', 'Tare Weight', KG],
];
const extraLotsText: Fmt = (v, _r, n) => {
  const list = Array.isArray(v) ? v : [];
  const parts = list.filter((e: any) => !blank(e?.lot_id) || !blank(e?.kg)).map((e: any) => `${lotName(n, e?.lot_id)}: ${blank(e?.kg) ? '-' : qtyText(e.kg, 'kg')}`);
  return parts.length ? parts.join('; ') : 'Empty';
};
const BATCH: Field[] = [
  ['production_date', 'Production Date', D], ['ganuga_id', 'Ganuga', M], ['employee_id', 'Employee', M], ['bull_id', 'Bull', M],
  ['material_id', 'Raw Material', M], ['grade', 'Grade'], ['lot_id', 'Source Lot', (v, _r, n) => lotName(n, v)],
  ['extra_lots', 'Other Lots', extraLotsText], ['input_qty_kg', 'Input Quantity', KG], ['input_moisture', 'Production Moisture %', PCT],
  ['start_time', 'Start Time'], ['end_time', 'End Time'],
  ['oil_product_id', 'Oil Product', M], ['oil_litres', 'Oil', L], ['cake_product_id', 'Oil Cake Product', M], ['cake_kg', 'Oil Cake', KG],
  ['wastage_kg', 'Wastage', KG], ['damage_qty', 'Damage Quantity', (v) => num(v)], ['damage_reason', 'Damage Reason'],
  ['quality_status', 'Quality Status'], ['quality_note', 'Quality Note'], ['remarks', 'Remarks'],
];
const SALE: Field[] = [
  ['sale_date', 'Sale Date', D], ['invoice_no', 'Invoice Number'], ['customer_id', 'Customer', M], ['channel', 'Channel'],
  ['dispatch_date', 'Dispatch Date', D], ['delivery_details', 'Delivery Details'], ['remarks', 'Remarks'],
  ['extra_discount', 'Extra Discount', R], ['round_off', 'Round Off', R],
];
const MASTER_DATA: Record<string, string> = {
  unit: 'Unit', min_stock: 'Minimum Stock Level', price: 'Price', material_id: 'Made From', product_type: 'Type', gst_pct: 'GST %',
  phone: 'Phone', email: 'Email', gstin: 'GSTIN', address1: 'Address Line 1', address2: 'Address Line 2', location: 'Village / City',
  mandal: 'Mandal / Taluk', district: 'District', state: 'State', pin: 'PIN Code', pct: '%', amount: 'Fixed Amount', default: 'Default',
  type: 'Type',
};
function masterLabel(kind: string, key: string) {
  if (key === 'price') return kind === 'material' ? 'Market Price' : 'Selling Price';
  if (key === 'pct') return kind === 'discount' ? 'Discount' : 'GST'; // the value carries the %: "GST 5% → 12%"
  if (key === 'gst_pct') return 'GST';
  return MASTER_DATA[key] ?? humanise(key);
}
function masterFmt(kind: string, key: string): Fmt {
  if (key === 'price' || key === 'amount') return R;
  if (key === 'pct' || key === 'gst_pct') return PCT;
  if (key === 'material_id') return M;
  if (key === 'product_type') return (v) => (v === 'oil' ? 'Oil' : v === 'cake' ? 'Oil cake' : String(v));
  if (key === 'default') return (v) => (v === 'yes' ? 'Default rate' : String(v));
  return T;
}
const USER: Field[] = [['username', 'Username'], ['name', 'Name'], ['phone', 'Phone'],
  ['role', 'Role', (v) => (v === 'admin' ? 'Admin' : v === 'manager' ? 'Manager' : String(v))], ['active', 'Active', YESNO]];
/** Keys never compared: ids, timestamps, who-stamps and what the server works out. */
const NOISE = new Set(['id', 'created_at', 'created_by', 'ts', 'user_id', 'lines', 'payments', 'total_value', 'subtotal', 'discount_total',
  'gst_total', 'taxable', 'gst_amount', 'amount_paid', 'payment_status', 'payment_mode', 'posted', 'finalized_at', 'finalized_by',
  'total_minutes', 'output_status', 'started_at', 'ended_at', 'batch_no', 'lot_no', 'lot_name', 'batch_name', 'material_name',
  'supplier_name', 'location_name', 'last_seen_at', 'removed_at', 'removed_by', 'requested_at', 'requested_by', 'decided_at',
  'decided_by', 'sale_id', 'line_no', 'extra_share', 'batch_split', 'amount', 'unit', 'product_name', 'discount_name']);
const humanise = (k: string) => k.replace(/_id$/, '').split('_').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
/** Any other record: every key that is not noise, by its own name. */
function diffAny(a: any, b: any, n: Names): Change[] {
  const keys = [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].filter((k) => !NOISE.has(k) && !SECRET.has(k));
  return diff(keys.map((k) => [k, humanise(k), k.endsWith('_id') ? M : (v: any) => (typeof v === 'object' ? JSON.stringify(v) : String(v))] as Field), a, b, n);
}

// ---- sale items, compared by their place in the list (as the approval cards do) ----
const discText = (l: any) => (!blank(l?.discount_pct) ? `${num(l.discount_pct, 2)}%` : !blank(l?.discount) ? money(l.discount) : 'None');
const lineQty = (n: Names, l: any) => (blank(l?.qty) ? 'Empty' : qtyText(l.qty, productUnit(n, l.product_id) || unitShort(l.unit)));
const LINE_PARTS: { label: string; text: (l: any, n: Names) => string; same: (a: any, b: any) => boolean }[] = [
  { label: 'Product', text: (l, n) => (blank(l.product_id) ? 'No product' : mName(n, l.product_id)), same: (a, b) => alike(a.product_id, b.product_id) },
  { label: 'Pack Size', text: (l) => (blank(l.packaging_size) ? 'None' : String(l.packaging_size)), same: (a, b) => alike(a.packaging_size, b.packaging_size) },
  { label: 'Quantity', text: (l, n) => lineQty(n, l), same: (a, b) => alike(a.qty, b.qty) },
  { label: 'Rate', text: (l) => (blank(l.rate) ? 'Empty' : money(l.rate)), same: (a, b) => alike(a.rate, b.rate) },
  // a % discount is stored with its ₹ too: compare the ₹ only when no % is set
  { label: 'Discount', text: discText, same: (a, b) => alike(a.discount_pct, b.discount_pct) && (!blank(a.discount_pct) || alike(a.discount, b.discount)) },
  { label: 'GST', text: (l) => (blank(l.gst_pct) ? 'None' : `${num(l.gst_pct, 2)}%`), same: (a, b) => alike(a.gst_pct, b.gst_pct) },
  { label: 'Batch', text: (l, n) => (blank(l.batch_id) ? 'Not picked' : batchName(n, l.batch_id)), same: (a, b) => alike(a.batch_id, b.batch_id) },
];
/** "Coconut oil · 5 litre pack · 15 L x ₹476 · 5% off · GST 5%" */
const describeLine = (l: any, n: Names) => [blank(l.product_id) ? 'No product' : mName(n, l.product_id),
  blank(l.packaging_size) ? '' : `${l.packaging_size} pack`, `${lineQty(n, l)} x ${blank(l.rate) ? '-' : money(l.rate)}`,
  discText(l) === 'None' ? '' : `${discText(l)} off`, blank(l.gst_pct) ? '' : `GST ${num(l.gst_pct, 2)}%`].filter(Boolean).join(' · ');
const emptyLine = (l: any) => ['product_id', 'packaging_size', 'qty', 'rate', 'discount', 'discount_pct', 'gst_pct', 'batch_id'].every((k) => blank(l?.[k]));

function diffSale(a: any, b: any, n: Names, total?: { was: any; now: any }): Change[] {
  const out = diff(SALE, a, b, n);
  if (Array.isArray(b?.lines)) {
    const was = (a?.lines ?? []).filter((l: any) => !emptyLine(l));
    const now = b.lines.filter((l: any) => !emptyLine(l));
    for (let i = 0; i < Math.max(was.length, now.length); i++) {
      const x = was[i], y = now[i];
      if (x && y) {
        const parts = LINE_PARTS.filter((p) => !p.same(x, y));
        if (!parts.length) continue;
        const group = [blank(y.product_id) ? (blank(x.product_id) ? 'No product' : mName(n, x.product_id)) : mName(n, y.product_id),
          blank(y.packaging_size) ? '' : `${y.packaging_size} pack`].filter(Boolean).join(' · ');
        for (const p of parts) out.push({ group, label: p.label, was: p.text(x, n), now: p.text(y, n) });
      } else if (y) out.push({ label: 'Item Added', now: describeLine(y, n) });
      else out.push({ label: 'Item Removed', was: describeLine(x, n) });
    }
  }
  const t = total ?? { was: a?.total_value, now: b?.total_value };
  if ('total_value' in (b ?? {}) || total) {
    if (!alike(t.was, t.now)) out.push({ label: 'Total', was: blank(t.was) ? 'Empty' : money(t.was), now: blank(t.now) ? 'Empty' : money(t.now) });
  }
  return out;
}

// ---- one audit row in words ----
const VERBS: Record<string, string> = {
  create: 'added', update: 'changed', finalize: 'finalised', 'post output': 'posted the output of',
  adjust: 'adjusted stock of', damage: 'recorded damage to', 'record payment': 'recorded a payment on',
  'remove payment': 'removed a payment from', 'request change': 'asked for a change to', approve: 'approved a change to',
  reject: 'rejected a change to', upload: 'added a photo to', archive: 'removed a photo from', 'change password': 'changed their password',
  'reset password': 'reset the password of', 'make active': 'made active', 'make inactive': 'made inactive',
  close: 'closed', reopen: 'reopened', 'request review': 'asked for a review of',
};
/** The plain action: "update (approved change #2) (override)" -> base 'update', approved #2, override. */
function parseAction(action: string) {
  const override = /\(override\)/.test(action);
  const approved = /\(approved change #(\d+)\)/.exec(action);
  const base = action.replace(/\s*\((override|approved change #\d+)\)/g, '').trim();
  return { base, override, approved: approved ? Number(approved[1]) : null };
}

interface Out {
  id: number; ts: string; at: string; day: string; user_id: number | null; who: string | null;
  /** with no person: 'before_logins' (saved before the first login was made) or 'system' (the command line, after) */
  no_user: 'before_logins' | 'system' | null; action: string; verb: string;
  override: boolean; entity: string; entity_id: number | null; screen: string | null; kind: string; name: string;
  link: string | null; summary: string | null; changes: Change[];
}

function describe(r: any, n: Names): Out {
  const { base, override, approved } = parseAction(String(r.action ?? ''));
  const o = scrub(r.old_value ?? null), v = scrub(r.new_value ?? null);
  let verb = VERBS[base] ?? base ?? 'changed';
  let kind = humanise(String(r.entity ?? ''));
  let name = `#${r.entity_id ?? '-'}`;
  let link: string | null = null;
  let summary: string | null = null;
  let changes: Change[] = [];
  const id = r.entity_id;
  switch (r.entity) {
    case 'intake': case 'inward': {
      kind = 'Raw Material Intake';
      const l = n.lots.get(Number(id));
      name = l ? (l.name ?? l.lot_no ?? `Intake #${id}`) : `Intake #${id}`;
      link = `/intake/${id}`;
      if (base === 'create') {
        const x = v ?? {};
        const w = !blank(x.net_kg) ? x.net_kg : x.qty_kg;
        summary = [blank(w) ? '' : qtyText(w, 'kg'), blank(x.rate_per_kg) ? '' : `${money(x.rate_per_kg)} / kg`, x.quality_status ?? '',
          l?.lot_no ?? ''].filter(Boolean).join(' · ') || null;
      } else changes = diff(INTAKE, o, v, n);
      break;
    }
    case 'batches': {
      kind = 'Production Batch';
      const b = n.batches.get(Number(id));
      name = b ? (b.name ?? b.batch_no ?? `Batch #${id}`) : `Batch #${id}`;
      link = `/production/${id}`;
      if (base === 'create' || base === 'post output') {
        const x = v ?? {};
        summary = [blank(x.material_id) ? '' : mName(n, x.material_id), blank(x.input_qty_kg) ? '' : `${qtyText(x.input_qty_kg, 'kg')} in`,
          blank(x.oil_litres) ? '' : `${qtyText(x.oil_litres, 'L')} oil`, blank(x.cake_kg) ? '' : `${qtyText(x.cake_kg, 'kg')} cake`,
          b?.batch_no ?? ''].filter(Boolean).join(' · ') || null;
      } else changes = diff(BATCH, o, v, n);
      break;
    }
    case 'sales': {
      kind = 'Sale';
      name = saleName(n, id);
      link = `/sales/${id}`;
      if (approved) summary = `Approved change #${approved}`;
      if (base === 'create') {
        const x = v ?? {};
        const items = (x.lines ?? []).filter((l: any) => !emptyLine(l));
        const pays = (x.payments ?? []).filter((p: any) => !blank(p?.amount));
        summary = [items.length ? `${items.length} item${items.length === 1 ? '' : 's'}` : 'No items', blank(x.total_value) ? '' : money(x.total_value),
          pays.length ? `${pays.length} payment${pays.length === 1 ? '' : 's'} recorded` : ''].filter(Boolean).join(' · ');
      } else if (base === 'finalize') {
        summary = 'Locked: later changes go to an admin for approval';
      } else changes = diffSale(o, v, n);
      break;
    }
    case 'dispatches': {
      kind = 'Dispatch (Old)';
      name = `Old dispatch #${id}`;
      if (base !== 'create') changes = diffAny(o, v, n);
      break;
    }
    case 'master_items': {
      const m = n.masters.get(Number(id));
      const mk = String(v?.kind ?? o?.kind ?? m?.kind ?? '');
      kind = `Master Data · ${KIND_SINGLE[mk] ?? humanise(mk)}`;
      name = (m?.name ?? v?.name ?? o?.name) || `#${id}`;
      link = mk ? `/masters?kind=${mk}&edit=${id}` : null;
      const dataFields = (a: any, b: any): Field[] => [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])]
        .map((k) => [k, masterLabel(mk, k), masterFmt(mk, k)] as Field);
      if (base === 'create') {
        const d = v?.data ?? {};
        summary = [...dataFields(null, d).filter(([k]) => !blank(d[k])).slice(0, 3)
          .map((f) => `${f[1]} ${shown(f, d[f[0]], d, n)}`)].filter(Boolean).join(' · ') || null;
      } else {
        changes = [...diff([['name', 'Name']], o, v, n), ...diff(dataFields(o?.data, v?.data), o?.data ?? {}, v?.data ?? {}, n)];
        const active = !alike(o?.active, v?.active) && o && v && 'active' in v;
        if (active && !changes.length) verb = v.active ? 'made active' : 'made inactive';
        else if (active) changes.push({ label: 'Status', was: o.active ? 'Active' : 'Inactive', now: v.active ? 'Active' : 'Inactive' });
      }
      break;
    }
    case 'stock_ledger': {
      kind = 'Stock';
      const key = String(v?.item_key ?? o?.item_key ?? '');
      const [k, mid] = key.split(':');
      const m = n.masters.get(Number(mid));
      const unit = unitShort(m?.data?.unit) || (k === 'raw' ? 'kg' : '');
      name = m ? (m.name ?? key) : key ? `Unknown item (${key})` : `Stock row #${id}`;
      link = key ? `/stock/ledger?item_key=${encodeURIComponent(key)}` : null;
      const q = Number(v?.qty_delta);
      if (!blank(v?.counted)) verb = 'counted stock of';
      summary = [Number.isFinite(q) ? `${q < 0 ? 'Took off' : 'Added'} ${qtyText(Math.abs(q), unit)}` : '',
        v?.lot_id ? `Lot: ${lotName(n, v.lot_id)}` : '', v?.batch_id ? `Batch: ${batchName(n, v.batch_id)}` : '',
        blank(v?.entry_date) ? '' : `Dated ${dayText(v.entry_date)}`, blank(v?.note) ? '' : String(v.note),
        v?.split ? 'Split over lots' : ''].filter(Boolean).join(' · ') || (MOVE_LABELS[v?.move_type] ?? null);
      if (!blank(v?.counted)) changes.push({ label: 'Counted', now: qtyText(v.counted, unit) });
      if (!blank(o?.balance) || !blank(v?.balance)) {
        changes.push({ label: 'In Stock', was: blank(o?.balance) ? 'Empty' : qtyText(o.balance, unit), now: blank(v?.balance) ? 'Empty' : qtyText(v.balance, unit) });
      }
      break;
    }
    case 'sale_payments': {
      kind = 'Payment';
      const p = base === 'remove payment' ? (o ?? v) : (v ?? o);
      const sid = p?.sale_id ?? v?.sale_id;
      name = sid ? saleName(n, sid) : `Payment #${id}`;
      link = sid ? `/sales/${sid}` : null;
      summary = [blank(p?.amount) ? 'No amount' : money(p.amount), p?.mode ?? '', blank(p?.paid_on) ? '' : dayText(p.paid_on),
        blank(p?.note) ? '' : String(p.note)].filter(Boolean).join(' · ');
      if (!blank(v?.payment_status)) changes.push({ label: 'Sale Is Now', now: v.payment_status });
      break;
    }
    case 'change_requests': {
      kind = 'Approval';
      const req = n.requests.get(Number(id));
      const sid = req?.entity === 'sales' ? req.entity_id : v?.entity === 'sales' ? v?.entity_id : null;
      name = sid ? saleName(n, sid) : `Request #${id}`;
      link = sid ? `/sales/${sid}` : '/approvals';
      if (base === 'request change') {
        summary = blank(v?.reason) ? 'No reason given' : `Reason: ${v.reason}`;
        if (req?.snapshot && req.changes) {
          const now = { ...req.snapshot, ...req.changes };
          // the stored total is the sale's as it was (the new one is worked out on approval): items and fields only
          changes = diffSale(req.snapshot, now, n).filter((c) => c.label !== 'Total');
        }
      } else {
        summary = blank(v?.note) ? null : `Note: ${v.note}`;
      }
      break;
    }
    case 'users': {
      kind = 'User';
      const uname = v?.username ?? o?.username ?? n.users.get(Number(id)) ?? `#${id}`;
      name = String(uname);
      link = '/users';
      if (base === 'create') summary = [v?.name ?? '', v?.role === 'admin' ? 'Admin' : v?.role === 'manager' ? 'Manager' : ''].filter(Boolean).join(' · ') || null;
      else if (base === 'reset password') summary = 'New password set; signed out on every device';
      else if (base === 'change password') { verb = 'changed the password of'; summary = 'Other devices signed out'; }
      else changes = diff(USER, o, v, n);
      break;
    }
    case 'intake_files': case 'batch_files': {
      const intake = r.entity === 'intake_files';
      kind = 'Photo';
      const owner = n.photos.get(`${r.entity}:${id}`) ?? (intake ? v?.intake_id ?? o?.intake_id : v?.batch_id ?? o?.batch_id) ?? null;
      if (owner) {
        if (intake) { const l = n.lots.get(Number(owner)); name = l ? (l.name ?? l.lot_no ?? `Intake #${owner}`) : `Intake #${owner}`; link = `/intake/${owner}`; }
        else { name = batchName(n, owner); link = `/production/${owner}`; }
      } else name = intake ? 'An intake entry not saved' : 'A batch not saved';
      const p = v ?? o ?? {};
      summary = [p.kind === 'moisture' ? 'Moisture photo' : p.kind === 'invoice' ? 'Invoice photo' : 'Photo', p.file_name ?? ''].filter(Boolean).join(' · ');
      break;
    }
    case 'review_requests': { // dev-notifications: "Request review" on an intake entry
      kind = 'Raw Material Intake';
      const iid = v?.intake_id ?? o?.intake_id;
      const l = n.lots.get(Number(iid));
      name = iid ? (l ? (l.name ?? l.lot_no ?? `Intake #${iid}`) : `Intake #${iid}`) : `Review request #${id}`;
      link = iid ? `/intake/${iid}` : null;
      summary = blank(v?.note) ? 'No note' : `Note: ${v.note}`;
      break;
    }
    case 'day_closings': { // dev-daily-closing: old value = the day's closing before this one
      kind = 'Daily Closing';
      const day = v?.day ?? o?.day;
      name = day ? dayText(day) : `Closing #${id}`;
      link = day ? `/closing/${day}` : '/closing';
      if (base === 'close') {
        const d = Number(v?.difference);
        summary = [blank(v?.cash_counted) ? 'No cash counted' : `Cash counted ${money(v.cash_counted)}`,
          `expected ${money(v?.cash_expected ?? 0)}`,
          blank(v?.difference) ? '' : d === 0 ? 'matches' : d < 0 ? `short by ${money(-d)}` : `over by ${money(d)}`,
          blank(v?.note) ? '' : String(v.note)].filter(Boolean).join(' · ');
        if (o?.action === 'close') {
          verb = 'closed again';
          changes = diff([['cash_counted', 'Cash Counted', R], ['note', 'Note']], o, v, n);
        }
      } else summary = blank(v?.note) ? null : String(v.note);
      break;
    }
    default:
      changes = base === 'create' ? [] : diffAny(o, v, n);
  }
  // a save that changed nothing that is shown (the same values sent again)
  if (base === 'update' && !changes.length && !summary && verb === 'changed') summary = 'Saved with nothing changed';
  return {
    id: r.id, ts: r.ts, at: r.at, day: r.day, user_id: r.user_id ?? null, who: r.user_id == null ? null : (r.who ?? `User #${r.user_id}`),
    no_user: r.user_id != null ? null : r.before_logins === false ? 'system' : 'before_logins',
    action: r.action, verb, override, entity: r.entity, entity_id: r.entity_id ?? null, screen: SCREEN_OF[r.entity] ?? null,
    kind, name, link, summary, changes,
  };
}

/** Everything needed to put a page of rows into words, in a few queries. */
async function namesFor(rows: any[]): Promise<Names> {
  const ids = (list: any[]) => [...new Set(list.filter((x) => !blank(x) && /^\d+$/.test(String(x))).map(Number))];
  const of = (e: string[]) => rows.filter((r) => e.includes(r.entity));
  const vals = (r: any) => [r.old_value, r.new_value].filter(Boolean);
  const reqIds = ids(of(['change_requests']).map((r) => r.entity_id));
  const requests = new Map<number, any>();
  if (reqIds.length) {
    for (const q of (await pool.query(`SELECT id, entity, entity_id, changes, snapshot FROM change_requests WHERE id = ANY($1)`, [reqIds])).rows) requests.set(q.id, q);
  }
  const photos = new Map<string, number | null>();
  for (const [t, owner] of [['intake_files', 'intake_id'], ['batch_files', 'batch_id']] as const) {
    const pid = ids(of([t]).map((r) => r.entity_id));
    if (pid.length) for (const p of (await pool.query(`SELECT id, ${owner} AS owner FROM ${t} WHERE id = ANY($1)`, [pid])).rows) photos.set(`${t}:${p.id}`, p.owner);
  }
  // lots: intake entries, photo owners, batches' lots, stock rows' lots
  const lotIds = ids([
    ...of(['intake', 'inward']).map((r) => r.entity_id),
    ...of(['review_requests']).map((r) => r.new_value?.intake_id),
    ...[...photos].filter(([k]) => k.startsWith('intake_files')).map(([, v]) => v),
    ...of(['batches']).flatMap((r) => vals(r).flatMap((x: any) => [x.lot_id, ...(Array.isArray(x.extra_lots) ? x.extra_lots.map((e: any) => e?.lot_id) : [])])),
    ...of(['stock_ledger']).flatMap((r) => vals(r).map((x: any) => x.lot_id)),
  ]);
  const reqSales = [...requests.values()].filter((q) => q.entity === 'sales');
  const lineBatches = (ls: any) => (Array.isArray(ls) ? ls.map((l: any) => l?.batch_id) : []);
  const batchIds = ids([
    ...of(['batches']).map((r) => r.entity_id),
    ...[...photos].filter(([k]) => k.startsWith('batch_files')).map(([, v]) => v),
    ...of(['stock_ledger']).flatMap((r) => vals(r).map((x: any) => x.batch_id)),
    ...of(['sales']).flatMap((r) => vals(r).flatMap((x: any) => lineBatches(x.lines))),
    ...reqSales.flatMap((q) => [...lineBatches(q.snapshot?.lines), ...lineBatches(q.changes?.lines)]),
  ]);
  const saleIds = ids([
    ...of(['sales']).map((r) => r.entity_id),
    ...of(['sale_payments']).flatMap((r) => vals(r).map((x: any) => x.sale_id)),
    ...reqSales.map((q) => q.entity_id),
    ...of(['change_requests']).map((r) => (r.new_value?.entity === 'sales' ? r.new_value.entity_id : null)),
  ]);
  const [masters, lots, batches, sales, users] = await Promise.all([
    pool.query(`SELECT id, kind, name, data FROM master_items`),
    lotIds.length ? pool.query(`SELECT i.id, ${LOT_NAME} AS name, i.lot_no FROM intake i ${LOT_JOINS} WHERE i.id = ANY($1)`, [lotIds]) : { rows: [] },
    batchIds.length ? pool.query(`SELECT b.id, ${BATCH_NAME} AS name, b.batch_no FROM batches b WHERE b.id = ANY($1)`, [batchIds]) : { rows: [] },
    saleIds.length ? pool.query(`SELECT s.id, s.invoice_no, c.name AS customer FROM sales s LEFT JOIN master_items c ON c.id = s.customer_id WHERE s.id = ANY($1)`, [saleIds]) : { rows: [] },
    pool.query(`SELECT id, username FROM users`),
  ]);
  return {
    masters: new Map(masters.rows.map((m: any) => [m.id, m])),
    lots: new Map(lots.rows.map((l: any) => [l.id, l])),
    batches: new Map(batches.rows.map((b: any) => [b.id, b])),
    sales: new Map(sales.rows.map((s: any) => [s.id, { invoice_no: s.invoice_no, customer: s.customer }])),
    users: new Map(users.rows.map((u: any) => [u.id, u.username])),
    requests, photos,
  };
}

const ENTITY_RE = /^[a-z_]+$/;

export function activityRoutes(app: FastifyInstance) {
  // GET /activity?user_id=<id>|none&entity=<name>[,<name>...]&entity_id=&action=&from=&to=&limit=&after=
  // Newest first, { rows, next, total } (50 a time when no limit is given). With one entity and an entity_id the
  // record's own rows come back with the rows that belong to it: a sale's payments and change requests, an intake
  // entry's photos (and its rows under the old name inward), a batch's photos.
  app.get('/activity', async (req) => {
    const q = (req.query ?? {}) as any;
    const limit = limitOf(q) ?? PAGE;
    const after = afterId(q);
    const where: string[] = [];
    const args: any[] = [];
    const arg = (v: any) => { args.push(v); return `$${args.length}`; };

    if (String(q.user_id ?? '') === 'none') where.push('a.user_id IS NULL');
    else if (wholeId(q.user_id) != null) where.push(`a.user_id = ${arg(wholeId(q.user_id))}`);

    const entities = String(q.entity ?? '').split(',').map((s) => s.trim()).filter((s) => ENTITY_RE.test(s));
    const eid = wholeId(q.entity_id);
    if (entities.length === 1 && eid != null) {
      const e = entities[0], idp = arg(eid);
      if (e === 'sales') {
        where.push(`((a.entity = 'sales' AND a.entity_id = ${idp})
          OR (a.entity = 'sale_payments' AND COALESCE(a.new_value->>'sale_id', a.old_value->>'sale_id') = ${idp}::text)
          OR (a.entity = 'change_requests' AND a.entity_id IN (SELECT id FROM change_requests WHERE entity = 'sales' AND entity_id = ${idp})))`);
      } else if (e === 'intake' || e === 'inward') {
        where.push(`((a.entity IN ('intake', 'inward') AND a.entity_id = ${idp})
          OR (a.entity = 'intake_files' AND a.entity_id IN (SELECT id FROM intake_files WHERE intake_id = ${idp}))
          OR (a.entity = 'review_requests' AND a.new_value->>'intake_id' = ${idp}::text))`);
      } else if (e === 'batches') {
        where.push(`((a.entity = 'batches' AND a.entity_id = ${idp})
          OR (a.entity = 'batch_files' AND a.entity_id IN (SELECT id FROM batch_files WHERE batch_id = ${idp})))`);
      } else where.push(`a.entity = ${arg(e)} AND a.entity_id = ${idp}`);
    } else {
      if (entities.length) where.push(`a.entity = ANY(${arg(entities)})`);
      if (eid != null) where.push(`a.entity_id = ${arg(eid)}`);
    }

    const action = String(q.action ?? '').trim();
    if (action) { const p = arg(action); where.push(`(a.action = ${p} OR a.action LIKE ${p} || ' (%')`); }
    if (isDay(q.from)) where.push(`(a.ts AT TIME ZONE ${IST})::date >= ${arg(q.from)}::date`);
    if (isDay(q.to)) where.push(`(a.ts AT TIME ZONE ${IST})::date <= ${arg(q.to)}::date`);

    const filter = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const pageWhere = after != null ? `${filter ? `${filter} AND` : 'WHERE'} a.id < ${arg(after)}` : filter;
    const rows = (await pool.query(
      `SELECT a.id, a.ts, a.user_id, a.action, a.entity, a.entity_id, a.old_value, a.new_value,
              to_char(a.ts AT TIME ZONE ${IST}, 'YYYY-MM-DD"T"HH24:MI') AS at, (a.ts AT TIME ZONE ${IST})::date::text AS day,
              COALESCE(u.name, u.username) AS who,
              a.ts < (SELECT min(created_at) FROM users WHERE password_hash LIKE 'scrypt$%') AS before_logins
         FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
         ${pageWhere} ORDER BY a.id DESC LIMIT ${limit + 1}`, args)).rows;
    const total = after == null
      ? (await pool.query(`SELECT count(*)::int AS n FROM audit_log a ${filter}`, args)).rows[0].n
      : null;
    const names = await namesFor(rows.slice(0, limit));
    const page = pageOf(rows, limit, (r: any) => String(r.id), total);
    return { ...page, rows: page.rows.map((r) => describe(r, names)) };
  });
}
