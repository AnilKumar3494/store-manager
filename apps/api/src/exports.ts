// Exports (dev-exports, 2026-12-25): every list and report as a CSV file, and the reports as a printable A4 page.
// Read only: nothing is written and nothing is audit-logged.
//
// GET /export/:name?<the screen's filters>   text/csv, UTF-8 with a BOM (Excel shows ₹ and Telugu names right),
//                                            a file name such as "Sales 2026-12-01 to 2026-12-24.csv"
// GET /print/:name?<filters>[&print=1]       the same rows as a printable A4 HTML page (print=1 opens the print window)
//
// Each export asks the screen's own route for its rows (app.inject, with the caller's token), so the filters, the day
// rules and the role rules are exactly the screen's: an admin-only report is refused with 403 for a manager, and
// production money is already taken out of what a manager gets (stripMoney); its columns are left out of the file too.
// Paged lists are followed page by page, so the file holds every matching row, not only the 50 on screen.
// Cells: numbers as plain numbers (no ₹, units or thousands commas; the unit is in the header, "Oil (L)", "Total (₹)"),
// days as YYYY-MM-DD, times as YYYY-MM-DD HH:MM India time, yes / no as Yes / No, empty as an empty cell.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { MOVE_LABELS, intakeNet } from '@oilstore/shared';
import { pool } from './db.js';
import { withBatches } from './fgLots.js';

type Kind = 'text' | 'num' | 'day' | 'time';
/** A column: header, value of a row, kind (text by default), money: production money (left out for managers),
 *  sum: added up on the printable page's total line. */
interface Col { h: string; v: (r: any) => any; k?: Kind; money?: boolean; sum?: boolean }
interface Spec {
  title: string;
  path: string;                 // the screen's route
  params: string[];             // filters passed on from the export's query
  paged?: boolean;              // { rows, next } lists: followed with ?limit=500&after=
  rows?: (data: any, q: any) => any[] | Promise<any[]>; // the rows out of the route's answer (default: data.rows or data)
  cols: Col[];
  name?: (q: any, data: any) => string; // extra words in the file name
  landscape?: boolean;          // printable page across A4
}

// ---- cells ----
const blank = (v: any) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
const yes = (v: any) => (v ? 'Yes' : 'No');
const n = (key: string) => (r: any) => r[key];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLong = (d: string) => { const [y, m, dd] = d.split('-').map(Number); return `${dd} ${MONTHS[m - 1]} ${y}`; };
/** A timestamp as "YYYY-MM-DD HH:MM" in India time. */
const istTime = (v: any) => {
  if (blank(v)) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 16).replace('T', ' ');
};
function cell(c: Col, r: any): string | number {
  const v = c.v(r);
  if (blank(v)) return '';
  if (c.k === 'num') { const x = Number(v); return Number.isFinite(x) ? Math.round(x * 1000) / 1000 : ''; }
  if (c.k === 'day') return String(v).slice(0, 10);
  if (c.k === 'time') return istTime(v);
  return typeof v === 'string' ? v : String(v);
}
/** RFC 4180: quoted when it holds a comma, quote, line break or starts / ends with a space. */
const csvField = (v: string | number) => {
  const s = String(v);
  return /[",\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const esc = (v: any) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));

// ---- shared columns ----
const statusText = (s: any) => (s === 'not_closed' ? 'Not closed' : s === 'closed' ? 'Closed' : s === 'reopened' ? 'Reopened' : s);
const partText = (p: any) => (p === 'oil' ? 'Oil' : p === 'cake' ? 'Oil cake' : p);
const unitText = (u: any) => (u === 'litre' ? 'L' : u ?? '');
const products = (list: any) => (Array.isArray(list) ? list.map((p: any) => [p.name ?? 'No product', blank(p.qty) ? '' : `${p.qty} ${unitText(p.unit)}`.trim()].filter(Boolean).join(' ')).join('; ') : '');
const salePaid = (r: any) => (r.payment_status === 'Paid' ? r.total_value : r.payment_status === 'Partial' ? r.amount_paid : 0);
const saleDue = (r: any) => (r.payment_status === 'Paid' ? 0 : r.payment_status === 'Partial' ? Math.max(Number(r.total_value ?? 0) - Number(r.amount_paid ?? 0), 0) : r.total_value ?? 0);
const PROD_MONEY: Col[] = [
  { h: 'Output Value (₹)', v: n('output_value'), k: 'num', money: true, sum: true },
  { h: 'Seed Cost (₹)', v: n('seed_cost'), k: 'num', money: true, sum: true },
  { h: 'Margin (₹)', v: n('margin'), k: 'num', money: true, sum: true },
];
const WORK: Col[] = [ // Ganuga-wise and bull-wise
  { h: 'Batches', v: n('batches'), k: 'num', sum: true }, { h: 'Days Worked', v: n('days_worked'), k: 'num' },
  { h: 'Input (kg)', v: n('input_kg'), k: 'num', sum: true }, { h: 'Oil (L)', v: n('oil_litres'), k: 'num', sum: true },
  { h: 'Oil Cake (kg)', v: n('cake_kg'), k: 'num', sum: true }, { h: 'Wastage (kg)', v: n('wastage_kg'), k: 'num', sum: true },
  { h: 'Yield %', v: n('yield_pct'), k: 'num' },
  { h: 'Hours Worked', v: (r) => (blank(r.total_minutes) ? null : Math.round((r.total_minutes / 60) * 100) / 100), k: 'num', sum: true },
  { h: 'Minutes per Batch', v: n('avg_minutes'), k: 'num' }, { h: 'Longest Batch (min)', v: n('longest_minutes'), k: 'num' },
  { h: 'Kg per Hour', v: n('kg_per_hour'), k: 'num' }, { h: 'Share of Time %', v: n('time_share_pct'), k: 'num' },
  { h: 'First Day', v: n('first_day'), k: 'day' }, { h: 'Last Day', v: n('last_day'), k: 'day' },
  ...PROD_MONEY,
];
const SALE_REPORT = ['from', 'to', 'final'];

export const SPECS: Record<string, Spec> = {
  sales: {
    title: 'Sales', path: '/sales', params: ['from', 'to', 'payment', 'customer_id'], paged: true, landscape: true,
    cols: [
      { h: 'Invoice', v: n('invoice_no') }, { h: 'Day', v: n('day'), k: 'day' }, { h: 'Customer', v: n('customer_name') },
      { h: 'Channel', v: n('channel') }, { h: 'Products', v: n('products') }, { h: 'Items', v: n('line_count'), k: 'num' },
      { h: 'Litres (L)', v: n('litres'), k: 'num', sum: true }, { h: 'Kg', v: n('kg'), k: 'num', sum: true },
      { h: 'Subtotal (₹)', v: n('subtotal'), k: 'num', sum: true }, { h: 'Discount (₹)', v: n('discount_total'), k: 'num', sum: true },
      { h: 'Extra Discount (₹)', v: n('extra_discount'), k: 'num', sum: true }, { h: 'GST (₹)', v: n('gst_total'), k: 'num', sum: true },
      { h: 'Round Off (₹)', v: n('round_off'), k: 'num', sum: true }, { h: 'Total (₹)', v: n('total_value'), k: 'num', sum: true },
      { h: 'Paid (₹)', v: salePaid, k: 'num', sum: true }, { h: 'Balance Due (₹)', v: saleDue, k: 'num', sum: true },
      { h: 'Payment Status', v: n('payment_status') }, { h: 'Payment Type', v: n('payment_mode') },
      { h: 'Final', v: (r) => yes(r.finalized_at) }, { h: 'Change Waiting', v: (r) => yes(r.pending_review) },
      { h: 'Dispatch Date', v: n('dispatch_date'), k: 'day' }, { h: 'Delivery Details', v: n('delivery_details') },
      { h: 'Remarks', v: n('remarks') }, { h: 'Entered', v: n('created_at'), k: 'time' },
    ],
  },
  // one row per sale line, for the same sales as the Sales export
  'sale-items': {
    title: 'Sale Items', path: '/sales', params: ['from', 'to', 'payment', 'customer_id'], paged: true, landscape: true,
    rows: async (sales: any[]) => {
      const ids = sales.map((s) => s.id);
      if (!ids.length) return [];
      const head = new Map(sales.map((s) => [s.id, s]));
      const lines = (await pool.query(
        `SELECT sl.*, p.name AS product_name, p.data->>'unit' AS unit, dm.name AS discount_name
           FROM sale_lines sl LEFT JOIN master_items p ON p.id = sl.product_id LEFT JOIN master_items dm ON dm.id = sl.discount_id
          WHERE sl.sale_id = ANY($1) ORDER BY sl.sale_id DESC, sl.line_no, sl.id`, [ids])).rows;
      return (await withBatches(pool, lines)).map((l) => ({ ...l, sale: head.get(l.sale_id) }))
        .sort((a, b) => ids.indexOf(a.sale_id) - ids.indexOf(b.sale_id));
    },
    cols: [
      { h: 'Invoice', v: (r) => r.sale?.invoice_no }, { h: 'Day', v: (r) => r.sale?.day, k: 'day' }, { h: 'Customer', v: (r) => r.sale?.customer_name },
      { h: 'Product', v: n('product_name') }, { h: 'Pack Size', v: n('packaging_size') }, { h: 'Quantity', v: n('qty'), k: 'num' },
      { h: 'Unit', v: (r) => unitText(r.unit) }, { h: 'Rate (₹)', v: n('rate'), k: 'num' },
      { h: 'Discount %', v: n('discount_pct'), k: 'num' }, { h: 'Discount Name', v: n('discount_name') },
      { h: 'Discount (₹)', v: (r) => (blank(r.discount) && blank(r.extra_share) ? null : Number(r.discount ?? 0) + Number(r.extra_share ?? 0)), k: 'num', sum: true },
      { h: 'Taxable (₹)', v: n('taxable'), k: 'num', sum: true }, { h: 'GST %', v: n('gst_pct'), k: 'num' },
      { h: 'GST (₹)', v: n('gst_amount'), k: 'num', sum: true }, { h: 'Amount (₹)', v: n('amount'), k: 'num', sum: true },
      { h: 'Batch', v: (r) => (r.batches?.length
        ? r.batches.map((b: any) => `${b.batch_name ?? 'Not tied to a batch'}: ${b.qty}`).join('; ') : r.batch_name) },
    ],
  },
  intake: {
    title: 'Raw Material Intake', path: '/intake', params: ['from', 'to'], paged: true, landscape: true,
    cols: [
      { h: 'Lot No', v: n('lot_no') }, { h: 'Purchase Date', v: n('purchase_date'), k: 'day' }, { h: 'Invoice No', v: n('invoice_no') },
      { h: 'Supplier', v: n('supplier_name') }, { h: 'Supplier Location', v: n('supplier_location') },
      { h: 'Raw Material', v: n('material_name') }, { h: 'Grade', v: n('grade') },
      { h: 'Supplier Weight (kg)', v: n('qty_kg'), k: 'num', sum: true }, { h: 'Measured Weight (kg)', v: n('net_kg'), k: 'num', sum: true },
      { h: 'Weight for Stock (kg)', v: (r) => intakeNet(r), k: 'num', sum: true }, { h: 'Moisture %', v: n('moisture_pct'), k: 'num' },
      { h: 'Rate per kg (₹)', v: n('rate_per_kg'), k: 'num' }, { h: 'Total Value (₹)', v: n('total_value'), k: 'num', sum: true },
      { h: 'Quality Status', v: n('quality_status') }, { h: 'In Stock', v: (r) => yes(r.posted) },
      { h: 'Storage Location', v: n('location_name') }, { h: 'Review Requested By', v: n('review_asked_by') },
      { h: 'Review Requested At', v: n('review_asked_at'), k: 'time' },
      { h: 'Remarks', v: n('remarks') }, { h: 'Entered', v: n('created_at'), k: 'time' },
    ],
  },
  // the Production list (it shows no money, so neither does its export; money is in the Reports exports)
  production: {
    title: 'Production', path: '/production', params: ['from', 'to', 'status'], paged: true, landscape: true,
    cols: [
      { h: 'Batch', v: n('batch_name') }, { h: 'Batch No', v: n('batch_no') }, { h: 'Production Date', v: n('production_date'), k: 'day' },
      { h: 'Status', v: n('status') }, { h: 'Ganuga', v: n('ganuga_name') }, { h: 'Employee', v: n('employee_name') }, { h: 'Bull', v: n('bull_name') },
      { h: 'Raw Material', v: n('material_name') }, { h: 'Grade', v: n('grade') }, { h: 'Source Lot', v: (r) => r.lot_name ?? r.lot_no },
      { h: 'Input (kg)', v: n('input_qty_kg'), k: 'num', sum: true }, { h: 'Production Moisture %', v: n('input_moisture'), k: 'num' },
      { h: 'Start', v: n('start_time') }, { h: 'End', v: n('end_time') }, { h: 'Minutes', v: n('total_minutes'), k: 'num', sum: true },
      { h: 'Oil Product', v: n('oil_product_name') }, { h: 'Oil (L)', v: n('oil_litres'), k: 'num', sum: true },
      { h: 'Oil Cake Product', v: n('cake_product_name') }, { h: 'Oil Cake (kg)', v: n('cake_kg'), k: 'num', sum: true },
      { h: 'Wastage (kg)', v: n('wastage_kg'), k: 'num', sum: true }, { h: 'Damage Quantity', v: n('damage_qty'), k: 'num' },
      { h: 'Damage Reason', v: n('damage_reason') }, { h: 'Quality', v: n('quality_status') }, { h: 'Remarks', v: n('remarks') },
      { h: 'Entered', v: n('created_at'), k: 'time' },
    ],
  },
  // ?group=raw|fg|low|all as the Stock list's chips (default raw)
  stock: {
    title: 'Stock', path: '/stock', params: [],
    rows: (data: any[], q) => stockGroup(data, q),
    name: (q) => groupName(q),
    cols: [
      { h: 'Item', v: n('name') }, { h: 'Type', v: (r) => (r.group === 'raw' ? 'Raw material' : 'Finished goods') },
      { h: 'Unit', v: (r) => unitText(r.unit) }, { h: 'In Stock', v: n('balance'), k: 'num' },
      { h: 'Dated Later', v: n('later'), k: 'num' }, { h: 'Minimum Stock', v: n('min_stock'), k: 'num' },
      { h: 'Low', v: (r) => yes(r.low) }, { h: 'Active', v: (r) => (r.active == null ? '' : yes(r.active)) },
      { h: 'Not Tied to a Lot / Batch', v: (r) => (r.group === 'raw' ? r.unassigned : r.batch_unassigned), k: 'num' },
    ],
  },
  // what each lot (raw materials) or batch (finished goods) still holds
  'stock-lots': {
    title: 'Stock by Lot and Batch', path: '/stock', params: [],
    rows: (data: any[], q) => stockGroup(data, q).flatMap((it: any) => [
      ...(it.lots ?? []).map((l: any) => ({ item: it, kind: 'Lot', name: l.lot_name ?? l.lot_no, no: l.lot_no, grade: l.grade, supplier: l.supplier_name, in: l.received, left: l.balance, later: l.later, day: null })),
      ...(it.batches ?? []).map((b: any) => ({ item: it, kind: 'Batch', name: b.batch_name, no: b.batch_no, grade: b.grade, supplier: b.supplier_name, in: b.made, left: b.balance, later: null, day: b.day })),
    ]),
    name: (q) => groupName(q),
    cols: [
      { h: 'Item', v: (r) => r.item.name }, { h: 'Type', v: (r) => (r.item.group === 'raw' ? 'Raw material' : 'Finished goods') },
      { h: 'Unit', v: (r) => unitText(r.item.unit) }, { h: 'Lot or Batch', v: n('kind') }, { h: 'Name', v: n('name') }, { h: 'Number', v: n('no') },
      { h: 'Day Made', v: n('day'), k: 'day' }, { h: 'Grade', v: n('grade') }, { h: 'Supplier', v: n('supplier') },
      { h: 'Received or Made', v: n('in'), k: 'num' }, { h: 'Left', v: n('left'), k: 'num' }, { h: 'Dated Later', v: n('later'), k: 'num' },
    ],
  },
  'stock-history': {
    title: 'Stock History', path: '/stock/ledger', params: ['item_key', 'from', 'to'], paged: true,
    name: (_q, data) => data?.item?.name ?? null,
    cols: [
      { h: 'Stock Date', v: n('entry_date'), k: 'day' }, { h: 'Recorded', v: n('ts'), k: 'time' },
      { h: 'Movement', v: (r) => MOVE_LABELS[r.move_type] ?? r.move_type }, { h: 'Source', v: n('source') },
      { h: 'Quantity', v: n('qty_delta'), k: 'num', sum: true }, { h: 'Balance After', v: n('balance'), k: 'num' },
      { h: 'Note', v: n('note') }, { h: 'Dated After Today', v: (r) => yes(r.later) },
    ],
  },
  activity: {
    title: 'Activity', path: '/activity', params: ['user_id', 'entity', 'entity_id', 'action', 'from', 'to'], paged: true, landscape: true,
    cols: [
      { h: 'When', v: (r) => String(r.at ?? '').replace('T', ' ') }, { h: 'Who', v: (r) => r.who ?? (r.no_user === 'system' ? 'System' : 'Before logins') },
      { h: 'Did', v: n('verb') }, { h: 'What', v: n('kind') }, { h: 'Record', v: n('name') }, { h: 'Summary', v: n('summary') },
      { h: 'Changes', v: (r) => (r.changes ?? []).map((c: any) => `${c.group ? `${c.group} · ` : ''}${c.label}: ${c.was ?? ''}${c.was != null && c.now != null ? ' → ' : ''}${c.now ?? ''}`).join('; ') },
      { h: 'Below Zero Allowed', v: (r) => yes(r.override) },
    ],
  },
  closing: {
    title: 'Daily Closing', path: '/closing', params: ['from', 'to'], paged: true, landscape: true,
    cols: [
      { h: 'Day', v: n('day'), k: 'day' }, { h: 'Status', v: (r) => statusText(r.status) },
      { h: 'Sales', v: n('sales'), k: 'num', sum: true }, { h: 'Sales Total (₹)', v: n('total_value'), k: 'num', sum: true },
      { h: 'Money Received (₹)', v: n('received'), k: 'num', sum: true }, { h: 'Cash Expected (₹)', v: n('cash_expected'), k: 'num', sum: true },
      { h: 'Cash Counted (₹)', v: n('cash_counted'), k: 'num', sum: true }, { h: 'Difference (₹)', v: n('difference'), k: 'num', sum: true },
      { h: 'Intake Entries', v: n('intake_entries'), k: 'num', sum: true }, { h: 'Intake (kg)', v: n('intake_kg'), k: 'num', sum: true },
      { h: 'Batches', v: n('batches'), k: 'num', sum: true }, { h: 'Seed Used (kg)', v: n('input_kg'), k: 'num', sum: true },
      { h: 'Oil Made (L)', v: n('oil_litres'), k: 'num', sum: true }, { h: 'Oil Cake Made (kg)', v: n('cake_kg'), k: 'num', sum: true },
      { h: 'Stock Movements', v: n('stock_rows'), k: 'num', sum: true },
      { h: 'Closed By', v: (r) => (r.status === 'not_closed' ? '' : r.closed_by) }, { h: 'Closed At', v: n('closed_at'), k: 'time' },
      { h: 'Note', v: n('note') }, { h: 'Figures Changed Since Closed', v: n('changed'), k: 'num' },
    ],
  },
  // ---- Reports > Production ----
  'report-batches': {
    title: 'Batch Report', path: '/reports/batches', params: ['from', 'to'], landscape: true,
    cols: [
      { h: 'Batch', v: n('batch_name') }, { h: 'Batch No', v: n('batch_no') }, { h: 'Day', v: n('day'), k: 'day' }, { h: 'Status', v: n('status') },
      { h: 'Ganuga', v: n('ganuga_name') }, { h: 'Employee', v: n('employee_name') }, { h: 'Bull', v: n('bull_name') },
      { h: 'Raw Material', v: n('material_name') }, { h: 'Grade', v: n('grade') }, { h: 'Source Lot', v: (r) => r.lot_name ?? r.lot_no },
      { h: 'Input (kg)', v: n('input_qty_kg'), k: 'num', sum: true }, { h: 'Moisture %', v: n('input_moisture'), k: 'num' },
      { h: 'Start', v: n('start_time') }, { h: 'End', v: n('end_time') }, { h: 'Minutes', v: n('total_minutes'), k: 'num', sum: true },
      { h: 'Oil Product', v: n('oil_product_name') }, { h: 'Oil (L)', v: n('oil_litres'), k: 'num', sum: true },
      { h: 'Oil Cake Product', v: n('cake_product_name') }, { h: 'Oil Cake (kg)', v: n('cake_kg'), k: 'num', sum: true },
      { h: 'Wastage (kg)', v: n('wastage_kg'), k: 'num', sum: true }, { h: 'Yield %', v: n('yield_pct'), k: 'num' },
      { h: 'Kg per Hour', v: n('kg_per_hour'), k: 'num' }, ...PROD_MONEY,
    ],
  },
  'report-ganuga': { title: 'Ganuga-wise Report', path: '/reports/ganuga', params: ['from', 'to'], landscape: true, cols: [{ h: 'Ganuga', v: (r) => r.name ?? 'Not set' }, ...WORK] },
  'report-bulls': { title: 'Bull-wise Report', path: '/reports/bulls', params: ['from', 'to'], landscape: true, cols: [{ h: 'Bull', v: (r) => r.name ?? 'Not set' }, ...WORK] },
  'report-products': {
    title: 'Product-wise Report', path: '/reports/products', params: ['from', 'to'],
    cols: [
      { h: 'Product', v: (r) => r.name ?? 'Not set' }, { h: 'Part', v: (r) => partText(r.part) }, { h: 'Batches', v: n('batches'), k: 'num', sum: true },
      { h: 'Quantity', v: n('qty'), k: 'num' }, { h: 'Unit', v: (r) => (r.part === 'oil' ? 'L' : 'kg') },
      { h: 'Price Now (₹)', v: n('price'), k: 'num' }, { h: 'Value (₹)', v: n('value'), k: 'num', sum: true }, { h: 'Share %', v: n('share_pct'), k: 'num' },
    ],
  },
  'report-wastage': {
    title: 'Wastage and Damage Report', path: '/reports/wastage', params: ['from', 'to'],
    cols: [
      { h: 'Batch', v: n('batch_name') }, { h: 'Batch No', v: n('batch_no') }, { h: 'Day', v: n('day'), k: 'day' },
      { h: 'Ganuga', v: n('ganuga_name') }, { h: 'Raw Material', v: n('material_name') }, { h: 'Input (kg)', v: n('input_qty_kg'), k: 'num', sum: true },
      { h: 'Wastage (kg)', v: n('wastage_kg'), k: 'num', sum: true }, { h: 'Wastage %', v: n('wastage_pct'), k: 'num' },
      { h: 'Damage Quantity', v: n('damage_qty'), k: 'num', sum: true }, { h: 'Damage Reason', v: n('damage_reason') },
    ],
  },
  // ---- Reports > Sales (admin only, as the screens) ----
  'sales-overview': {
    title: 'Sales Overview', path: '/reports/sales/overview', params: SALE_REPORT, landscape: true,
    cols: [
      { h: 'Day', v: n('day'), k: 'day' }, { h: 'Sales', v: n('sales'), k: 'num', sum: true }, { h: 'Customers', v: n('customers'), k: 'num' },
      { h: 'Subtotal (₹)', v: n('subtotal'), k: 'num', sum: true }, { h: 'Discounts (₹)', v: n('discount_total'), k: 'num', sum: true },
      { h: 'GST (₹)', v: n('gst_total'), k: 'num', sum: true }, { h: 'Round Off (₹)', v: n('round_off'), k: 'num', sum: true },
      { h: 'Total (₹)', v: n('total_value'), k: 'num', sum: true }, { h: 'Paid (₹)', v: n('paid'), k: 'num', sum: true },
      { h: 'Not Paid (₹)', v: n('not_paid'), k: 'num', sum: true }, { h: 'Litres (L)', v: n('litres'), k: 'num', sum: true }, { h: 'Kg', v: n('kg'), k: 'num', sum: true },
    ],
  },
  'sales-customers': {
    title: 'Sales by Customer', path: '/reports/sales/customers', params: SALE_REPORT, landscape: true,
    cols: [
      { h: 'Customer', v: (r) => r.name ?? 'No customer' }, { h: 'Sales', v: n('sales'), k: 'num', sum: true },
      { h: 'Total (₹)', v: n('total_value'), k: 'num', sum: true }, { h: 'GST (₹)', v: n('gst_total'), k: 'num', sum: true },
      { h: 'Paid (₹)', v: n('paid'), k: 'num', sum: true }, { h: 'Balance Due (₹)', v: n('balance_due'), k: 'num', sum: true },
      { h: 'Unpaid Sales', v: n('unpaid_sales'), k: 'num', sum: true }, { h: 'Litres (L)', v: n('litres'), k: 'num', sum: true }, { h: 'Kg', v: n('kg'), k: 'num', sum: true },
      { h: 'First Day', v: n('first_day'), k: 'day' }, { h: 'Last Day', v: n('last_day'), k: 'day' }, { h: 'Share %', v: n('share_pct'), k: 'num' },
      { h: 'Products', v: (r) => products(r.products) },
    ],
  },
  'sales-products': {
    title: 'Sales by Product', path: '/reports/sales/products', params: SALE_REPORT, landscape: true,
    cols: [
      { h: 'Product', v: (r) => r.name ?? 'No product' }, { h: 'Type', v: (r) => partText(r.product_type) }, { h: 'Unit', v: (r) => unitText(r.unit) },
      { h: 'Quantity', v: n('qty'), k: 'num' }, { h: 'Lines', v: n('lines'), k: 'num', sum: true }, { h: 'Sales', v: n('sales'), k: 'num' },
      { h: 'Customers', v: n('customers'), k: 'num' }, { h: 'Gross (₹)', v: n('gross'), k: 'num', sum: true }, { h: 'Discount (₹)', v: n('discount'), k: 'num', sum: true },
      { h: 'Taxable (₹)', v: n('taxable'), k: 'num', sum: true }, { h: 'GST (₹)', v: n('gst_amount'), k: 'num', sum: true },
      { h: 'Amount (₹)', v: n('amount'), k: 'num', sum: true }, { h: 'Average Rate (₹)', v: n('avg_rate'), k: 'num' },
      { h: 'Net Rate (₹)', v: n('net_rate'), k: 'num' }, { h: 'Share %', v: n('share_pct'), k: 'num' },
    ],
  },
  'sales-channels': {
    title: 'Sales by Channel', path: '/reports/sales/channels', params: SALE_REPORT,
    cols: [
      { h: 'Channel', v: (r) => r.channel ?? 'Not set' }, { h: 'Sales', v: n('sales'), k: 'num', sum: true }, { h: 'Customers', v: n('customers'), k: 'num' },
      { h: 'Total (₹)', v: n('total_value'), k: 'num', sum: true }, { h: 'GST (₹)', v: n('gst_total'), k: 'num', sum: true },
      { h: 'Not Paid (₹)', v: n('not_paid'), k: 'num', sum: true }, { h: 'Litres (L)', v: n('litres'), k: 'num', sum: true }, { h: 'Kg', v: n('kg'), k: 'num', sum: true },
      { h: 'Share %', v: n('share_pct'), k: 'num' },
    ],
  },
  'sales-payments': {
    title: 'Still to Be Paid', path: '/reports/sales/payments', params: SALE_REPORT, landscape: true,
    cols: [
      { h: 'Invoice', v: n('invoice_no') }, { h: 'Day', v: n('day'), k: 'day' }, { h: 'Customer', v: n('customer_name') }, { h: 'Channel', v: n('channel') },
      { h: 'Payment Status', v: n('payment_status') }, { h: 'Payment Type', v: n('payment_mode') },
      { h: 'Total (₹)', v: n('total_value'), k: 'num', sum: true }, { h: 'Paid (₹)', v: n('paid'), k: 'num', sum: true },
      { h: 'Balance Due (₹)', v: n('balance_due'), k: 'num', sum: true }, { h: 'Age (Days)', v: n('age_days'), k: 'num' },
      { h: 'Final', v: (r) => yes(r.finalized_at) },
    ],
  },
  'sales-gst': {
    title: 'Sales by GST Rate', path: '/reports/sales/gst', params: SALE_REPORT,
    cols: [
      { h: 'GST Rate %', v: n('rate'), k: 'num' }, { h: 'Lines', v: n('lines'), k: 'num', sum: true }, { h: 'Sales', v: n('sales'), k: 'num' },
      { h: 'Taxable (₹)', v: n('taxable'), k: 'num', sum: true }, { h: 'GST (₹)', v: n('gst_amount'), k: 'num', sum: true },
      { h: 'Amount (₹)', v: n('amount'), k: 'num', sum: true }, { h: 'Share %', v: n('share_pct'), k: 'num' },
    ],
  },
};

const GROUPS: Record<string, string> = { raw: 'Raw Materials', fg: 'Finished Goods', low: 'Low Stock', all: 'All' };
const groupOf = (q: any) => (q?.group in GROUPS ? q.group : 'raw');
const groupName = (q: any) => GROUPS[groupOf(q)];
function stockGroup(items: any[], q: any) {
  const g = groupOf(q);
  return (items ?? []).filter((x) => (g === 'all' ? true : g === 'low' ? x.low : x.group === g));
}

const isDay = (s: any) => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''));
/** "Sales 2026-12-01 to 2026-12-24.csv" (unsafe characters out). */
function fileName(spec: Spec, q: any, data: any, ext: string) {
  const extra = spec.name?.(q, data);
  const range = isDay(q.from) && isDay(q.to) ? (q.from === q.to ? q.from : `${q.from} to ${q.to}`)
    : isDay(q.from) ? `from ${q.from}` : isDay(q.to) ? `to ${q.to}` : '';
  return `${[spec.title, extra, range].filter(Boolean).join(' ')}.${ext}`.replace(/[\\/:*?"<>|\r\n]+/g, '-');
}

/** The rows of a spec for this request, through the screen's own route. { status, error } when the route refused. */
async function load(app: FastifyInstance, req: FastifyRequest, spec: Spec) {
  const q = (req.query ?? {}) as any;
  const h = String(req.headers.authorization ?? '');
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : String(q.token ?? '');
  const base = new URLSearchParams();
  for (const p of spec.params) if (!blank(q[p])) base.set(p, String(q[p]));
  const get = async (extra: Record<string, string>) => {
    const sp = new URLSearchParams(base);
    for (const [k, v] of Object.entries(extra)) sp.set(k, v);
    const qs = sp.toString();
    const res = await app.inject({ method: 'GET', url: `${spec.path}${qs ? `?${qs}` : ''}`, headers: { authorization: `Bearer ${token}` } });
    return { status: res.statusCode, data: res.json() };
  };
  let first: any = null;
  let rows: any[] = [];
  if (spec.paged) {
    let after: string | null = null;
    for (let i = 0; i < 1000; i++) {
      const r = await get({ limit: '500', ...(after ? { after } : {}) });
      if (r.status !== 200) return { status: r.status, error: r.data };
      first ??= r.data;
      rows.push(...(r.data?.rows ?? []));
      after = r.data?.next ?? null;
      if (!after) break;
    }
  } else {
    const r = await get({});
    if (r.status !== 200) return { status: r.status, error: r.data };
    first = r.data;
  }
  const out = spec.rows ? await spec.rows(spec.paged ? rows : first, q) : spec.paged ? rows : Array.isArray(first) ? first : first?.rows ?? [];
  return { status: 200, rows: out, data: first, totals: first?.totals ?? null };
}

const colsFor = (spec: Spec, req: FastifyRequest) => spec.cols.filter((c) => !c.money || req.user?.role === 'admin');

function csvOf(cols: Col[], rows: any[]) {
  const lines = [cols.map((c) => csvField(c.h)).join(',')];
  for (const r of rows) lines.push(cols.map((c) => csvField(cell(c, r))).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

const filterText = (spec: Spec, q: any) => {
  const parts: string[] = [];
  if (isDay(q.from) || isDay(q.to)) parts.push(`${isDay(q.from) ? dayLong(q.from) : 'the start'} to ${isDay(q.to) ? dayLong(q.to) : 'today'}`);
  else if (spec.params.includes('from')) parts.push('Every day');
  if (q.final === 'yes') parts.push('Final sales'); else if (q.final === 'no') parts.push('Not final');
  if (spec.params.includes('status') && q.status) parts.push(`Status: ${q.status}`);
  if (spec.params.includes('payment') && q.payment) parts.push(`Payment: ${q.payment}`);
  if (spec.path === '/stock') parts.push(groupName(q));
  return parts.join(' · ');
};
const shownNum = (v: any) => (v === '' ? '' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 }));

function printHtml(spec: Spec, cols: Col[], rows: any[], q: any, data: any) {
  const sums = cols.map((c) => (c.sum && c.k === 'num' ? rows.reduce((t, r) => t + (Number(cell(c, r)) || 0), 0) : null));
  const title = [spec.title, spec.name?.(q, data)].filter(Boolean).join(' · ');
  const printed = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 16).replace('T', ' ');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: A4 ${spec.landscape ? 'landscape' : 'portrait'}; margin: 10mm; }
  body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: #1d2b24; font-size: 9pt; margin: 0; }
  h1 { font-size: 15pt; margin: 0 0 2pt; color: #1f5c45; }
  .sub { color: #5b6b63; margin-bottom: 8pt; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 0.5pt solid #c9d3ce; padding: 2.5pt 4pt; vertical-align: top; text-align: left; }
  th { background: #1f5c45; color: #fff; font-weight: 600; }
  td.n, th.n { text-align: right; white-space: nowrap; }
  tr:nth-child(even) td { background: #f4f7f5; }
  tr.total td { font-weight: 700; background: #e6efe9; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
</style></head><body>
<h1>${esc(title)}</h1>
<div class="sub">${esc([filterText(spec, q), `${rows.length} row${rows.length === 1 ? '' : 's'}`, `Printed ${printed}`].filter(Boolean).join(' · '))}</div>
<table><thead><tr>${cols.map((c) => `<th${c.k === 'num' ? ' class="n"' : ''}>${esc(c.h)}</th>`).join('')}</tr></thead><tbody>
${rows.map((r) => `<tr>${cols.map((c) => { const v = cell(c, r); return c.k === 'num' ? `<td class="n">${esc(shownNum(v))}</td>` : `<td>${esc(c.k === 'day' && v ? dayLong(String(v)) : v)}</td>`; }).join('')}</tr>`).join('\n')}
${rows.length && sums.some((s) => s != null) ? `<tr class="total">${cols.map((c, i) => (i === 0 ? '<td>Total</td>' : sums[i] != null ? `<td class="n">${esc(shownNum(Math.round(sums[i]! * 1000) / 1000))}</td>` : '<td></td>')).join('')}</tr>` : ''}
</tbody></table>
${rows.length ? '' : '<p class="sub">Nothing to show for these filters.</p>'}
${q.print === '1' ? '<script>window.onload = () => setTimeout(() => window.print(), 300);</script>' : ''}
</body></html>`;
}

const known = (name: any) => (Object.prototype.hasOwnProperty.call(SPECS, String(name)) ? SPECS[String(name)] : null);
const contentDisposition = (name: string, inline: boolean) =>
  `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`;

export function exportRoutes(app: FastifyInstance) {
  const run = (as: 'csv' | 'print') => async (req: FastifyRequest, reply: FastifyReply) => {
    const spec = known((req.params as any).name);
    if (!spec) return reply.code(404).send({ error: `No export called "${(req.params as any).name}".`, exports: Object.keys(SPECS) });
    const got = await load(app, req, spec);
    if (got.status !== 200) return reply.code(got.status).send(got.error);
    const cols = colsFor(spec, req);
    const q = (req.query ?? {}) as any;
    if (as === 'csv') {
      const name = fileName(spec, q, got.data, 'csv');
      reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', contentDisposition(name, false));
      return csvOf(cols, got.rows!);
    }
    reply.header('content-type', 'text/html; charset=utf-8');
    return printHtml(spec, cols, got.rows!, q, got.data);
  };
  app.get('/export/:name', run('csv'));
  app.get('/print/:name', run('print'));
}

