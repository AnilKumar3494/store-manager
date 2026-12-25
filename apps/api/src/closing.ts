// Daily closing (dev-daily-closing, 2026-12-24). One day's figures in one place, and an admin's closing of the day:
// the cash counted against the cash the system expects, and a note. Reading writes nothing; closing writes one
// day_closings row (db/013_day_closings.sql) and an audit row, never the stock ledger. Nothing is locked: records of a
// closed day stay editable, and the day page says what changed after it was closed (from the snapshot kept on the
// closing). Days are India days. Every signed-in user reads; only an admin closes or reopens (adminOnly in auth.ts).
// No production money (seed cost, output value, margin) is sent to anyone.
//
// GET  /closing/:day             the day: intake, production, sales, money received, stock movement, still open, closings
// GET  /closing?from=&to=        one row per day with its headline figures, newest first (paged: ?limit=&after=<day>)
// POST /closing/:day             { cash_counted, note } closes the day (again); everything optional
// POST /closing/:day/reopen      { note } marks it not closed
//
// Day rules, the same as each list: intake = purchase date, else the day entered; batches = production date, else the day
// entered; sales = sale date, else the day entered; payments = paid on, else the day entered; stock = the ledger's stock date.
import type { FastifyInstance } from 'fastify';
import { cleanNumber, intakeNet } from '@oilstore/shared';
import { audit, insertRow, pool, tx, type Db } from './db.js';
import { LOT_JOINS, LOT_NAME } from './intake.js';
import { BATCH_NAME, BATCH_STATUS, DAY as BATCH_DAY } from './production.js';
import { DAY as SALE_DAY } from './sales.js';
import { add, add0, groupBy, linesOf, receivedByMode, salesOf } from './salesReports.js';
import { TODAY_INDIA } from './ledger.js';
import { limitOf, pageOf } from './paging.js';

const INTAKE_DAY = `COALESCE(i.purchase_date, (i.created_at AT TIME ZONE 'Asia/Kolkata')::date)`;
const PAY_DAY = `COALESCE(sp.paid_on, (sp.created_at AT TIME ZONE 'Asia/Kolkata')::date)`;
const OPEN_LIST = 20; // still-open lists show this many, with the full count

/** A real YYYY-MM-DD day (not 2026-02-30), else false. */
export const isDay = (s: any) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''))) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const dayOrNull = (v: any) => (isDay(v) ? String(v) : null);
const num = (v: any) => (v == null || v === '' ? null : Number(v));
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const blank = (v: any) => v === undefined || v === null || String(v).trim() === '';

/** Which column of the day's stock table a ledger move belongs to (corrections with their kind). */
const MOVE_GROUP: Record<string, 'received' | 'made' | 'used' | 'sold' | 'adjusted'> = {
  inward: 'received', inward_correction: 'received',
  output: 'made', output_correction: 'made',
  issue: 'used', issue_correction: 'used', return: 'used',
  sale: 'sold', sale_correction: 'sold', dispatch: 'sold',
  adjust: 'adjusted', damage: 'adjusted', closing_adjust: 'adjusted', opening: 'adjusted',
};
const groupOf = (m: string) => MOVE_GROUP[m] ?? 'adjusted';

/**
 * The headline figures of every day from a to z, kept on a closing as its snapshot and compared later to say what changed.
 * Order and labels are what the day page shows. `kind`: count, qty (with unit) or money.
 */
export const FIGURES: { key: string; label: string; kind: 'count' | 'qty' | 'money'; unit?: string }[] = [
  { key: 'sales', label: 'Sales', kind: 'count' },
  { key: 'total_value', label: 'Sales total', kind: 'money' },
  { key: 'received', label: 'Money received', kind: 'money' },
  { key: 'cash_expected', label: 'Cash expected', kind: 'money' },
  { key: 'intake_entries', label: 'Intake entries', kind: 'count' },
  { key: 'intake_kg', label: 'Intake weight', kind: 'qty', unit: 'kg' },
  { key: 'batches', label: 'Batches', kind: 'count' },
  { key: 'input_kg', label: 'Seed used', kind: 'qty', unit: 'kg' },
  { key: 'oil_litres', label: 'Oil made', kind: 'qty', unit: 'L' },
  { key: 'cake_kg', label: 'Oil cake made', kind: 'qty', unit: 'kg' },
  { key: 'stock_rows', label: 'Stock movements', kind: 'count' },
];
type Figures = Record<string, number>;
const zero = (): Figures => Object.fromEntries(FIGURES.map((f) => [f.key, 0]));

/** Headline figures per day for every day from a to z (both YYYY-MM-DD), days with nothing as zeros. */
export async function headline(db: Db, a: string, z: string): Promise<Map<string, Figures>> {
  const out = new Map<string, Figures>();
  const at = (d: string) => { if (!out.has(d)) out.set(d, zero()); return out.get(d)!; };
  const span = [a, z];
  const [intake, batches, sales, pays, ledger] = await Promise.all([
    db.query(`SELECT to_char(${INTAKE_DAY}, 'YYYY-MM-DD') AS d, count(*)::int AS n, SUM(COALESCE(i.net_kg, i.qty_kg)) AS kg
                FROM intake i WHERE ${INTAKE_DAY} BETWEEN $1 AND $2 GROUP BY 1`, span),
    db.query(`SELECT to_char(${BATCH_DAY}, 'YYYY-MM-DD') AS d, count(*)::int AS n, SUM(b.input_qty_kg) AS input_kg,
                     SUM(b.oil_litres) AS oil_litres, SUM(b.cake_kg) AS cake_kg
                FROM batches b WHERE ${BATCH_DAY} BETWEEN $1 AND $2 GROUP BY 1`, span),
    db.query(`SELECT to_char(${SALE_DAY}, 'YYYY-MM-DD') AS d, count(*)::int AS n, SUM(s.total_value) AS total_value
                FROM sales s WHERE ${SALE_DAY} BETWEEN $1 AND $2 GROUP BY 1`, span),
    db.query(`SELECT to_char(${PAY_DAY}, 'YYYY-MM-DD') AS d, SUM(sp.amount) AS received,
                     SUM(sp.amount) FILTER (WHERE sp.mode = 'Cash') AS cash
                FROM sale_payments sp WHERE sp.removed_at IS NULL AND ${PAY_DAY} BETWEEN $1 AND $2 GROUP BY 1`, span),
    db.query(`SELECT to_char(entry_date, 'YYYY-MM-DD') AS d, count(*)::int AS n FROM stock_ledger
               WHERE entry_date BETWEEN $1 AND $2 GROUP BY 1`, span),
  ]);
  for (const r of intake.rows) Object.assign(at(r.d), { intake_entries: r.n, intake_kg: r3(num(r.kg) ?? 0) });
  for (const r of batches.rows) {
    Object.assign(at(r.d), { batches: r.n, input_kg: r3(num(r.input_kg) ?? 0), oil_litres: r3(num(r.oil_litres) ?? 0), cake_kg: r3(num(r.cake_kg) ?? 0) });
  }
  for (const r of sales.rows) Object.assign(at(r.d), { sales: r.n, total_value: r2(num(r.total_value) ?? 0) });
  for (const r of pays.rows) Object.assign(at(r.d), { received: r2(num(r.received) ?? 0), cash_expected: r2(num(r.cash) ?? 0) });
  for (const r of ledger.rows) at(r.d).stock_rows = r.n;
  return out;
}

/** What differs between a closing's snapshot and the figures now: [{ key, label, kind, unit, was, now }]. */
export function changedSince(snap: any, now: Figures) {
  if (!snap || typeof snap !== 'object') return [];
  return FIGURES.filter((f) => f.key in snap && Math.abs(Number(snap[f.key] ?? 0) - Number(now[f.key] ?? 0)) > 0.0005)
    .map((f) => ({ ...f, was: Number(snap[f.key] ?? 0), now: Number(now[f.key] ?? 0) }));
}

const CLOSING_COLS = `dc.id, to_char(dc.day, 'YYYY-MM-DD') AS day, dc.action, dc.cash_counted, dc.cash_expected, dc.figures, dc.note,
  dc.created_at, dc.created_by, u.name AS created_by_name, u.username AS created_by_username`;
/** Every closing / reopening of a day, newest first. */
const closingsOf = async (db: Db, day: string) => (await db.query(
  `SELECT ${CLOSING_COLS} FROM day_closings dc LEFT JOIN users u ON u.id = dc.created_by WHERE dc.day = $1 ORDER BY dc.id DESC`, [day])).rows;

/** The cash difference of a closing: counted - expected (null when no cash was counted). */
const diffOf = (c: any) => (c && c.action === 'close' && c.cash_counted != null ? r2(Number(c.cash_counted) - Number(c.cash_expected ?? 0)) : null);
const closingOut = (c: any) => (c ? { ...c, difference: diffOf(c) } : null);

/** One day in full (GET /closing/:day). */
async function daySummary(day: string) {
  const q = { from: day, to: day };
  const [intakeR, batchR, sales, lines, paidByMode, paysR, stockR, adjR, openB, reviewI, waiting, closings, figs, todayR] = await Promise.all([
    pool.query(
      `SELECT i.id, i.lot_no, ${LOT_NAME} AS lot_name, i.material_id, lm.name AS material_name, ls.name AS supplier_name,
              i.qty_kg, i.net_kg, i.rate_per_kg, i.total_value, i.quality_status
         FROM intake i ${LOT_JOINS} WHERE ${INTAKE_DAY} = $1 ORDER BY i.id`, [day]),
    pool.query(
      `SELECT b.id, b.batch_no, ${BATCH_NAME} AS batch_name, ${BATCH_STATUS} AS status, b.input_qty_kg, b.oil_litres, b.cake_kg, b.wastage_kg,
              b.oil_product_id, op.name AS oil_product_name, op.data->>'unit' AS oil_unit, b.cake_product_id, cp.name AS cake_product_name,
              b.material_id, m.name AS material_name, g.name AS ganuga_name
         FROM batches b
         LEFT JOIN master_items op ON op.id = b.oil_product_id LEFT JOIN master_items cp ON cp.id = b.cake_product_id
         LEFT JOIN master_items m ON m.id = b.material_id LEFT JOIN master_items g ON g.id = b.ganuga_id
        WHERE ${BATCH_DAY} = $1 ORDER BY b.id`, [day]),
    salesOf(q), linesOf(q), receivedByMode(q),
    pool.query(
      `SELECT sp.id, sp.sale_id, sp.amount, sp.mode, sp.note, to_char(${PAY_DAY}, 'YYYY-MM-DD') AS paid_on, sp.paid_on IS NULL AS no_date,
              s.invoice_no, c.name AS customer_name, to_char(${SALE_DAY}, 'YYYY-MM-DD') AS sale_day
         FROM sale_payments sp JOIN sales s ON s.id = sp.sale_id LEFT JOIN master_items c ON c.id = s.customer_id
        WHERE sp.removed_at IS NULL AND ${PAY_DAY} = $1 ORDER BY sp.id`, [day]),
    // every item that moved on the day: the moves by column, and its stock before the day
    pool.query(
      `WITH d AS (SELECT item_key, move_type, qty_delta FROM stock_ledger WHERE entry_date = $1)
       SELECT d.item_key, d.move_type, SUM(d.qty_delta) AS qty, SUM(GREATEST(d.qty_delta, 0)) AS qty_in,
              SUM(LEAST(d.qty_delta, 0)) AS qty_out, count(*)::int AS rows,
              m.name, m.data->>'unit' AS unit, m.kind AS master_kind,
              (SELECT COALESCE(SUM(x.qty_delta), 0) FROM stock_ledger x WHERE x.item_key = d.item_key AND x.entry_date < $1) AS opening
         FROM d LEFT JOIN master_items m ON m.id::text = split_part(d.item_key, ':', 2)
        GROUP BY d.item_key, d.move_type, m.name, m.data, m.kind`, [day]),
    // the day's adjustments and damage (rows saved from Stock > Adjust: no record behind them)
    pool.query(
      `SELECT l.id, l.item_key, l.qty_delta, l.move_type, l.note, l.lot_id, l.batch_id, m.name AS item_name, m.data->>'unit' AS unit,
              ${LOT_NAME} AS lot_name, i.lot_no, bb.batch_no, bn.batch_name, who.name AS who
         FROM stock_ledger l
         LEFT JOIN master_items m ON m.id::text = split_part(l.item_key, ':', 2)
         LEFT JOIN intake i ON i.id = l.lot_id ${LOT_JOINS}
         LEFT JOIN batches bb ON bb.id = l.batch_id
         LEFT JOIN LATERAL (SELECT ${BATCH_NAME} AS batch_name FROM batches b WHERE b.id = l.batch_id) bn ON true
         LEFT JOIN LATERAL (SELECT u.name FROM audit_log a JOIN users u ON u.id = a.user_id
                             WHERE a.entity = 'stock_ledger' AND a.entity_id = l.id ORDER BY a.id LIMIT 1) who ON true
        WHERE l.entry_date = $1 AND l.ref_table IS NULL
        ORDER BY l.id`, [day]),
    // still open, on any day: batches, intake entries waiting for review, changes waiting for an admin
    pool.query(
      `SELECT b.id, b.batch_no, ${BATCH_NAME} AS batch_name, to_char(${BATCH_DAY}, 'YYYY-MM-DD') AS day, b.input_qty_kg,
              m.name AS material_name, g.name AS ganuga_name, count(*) OVER ()::int AS total
         FROM batches b LEFT JOIN master_items m ON m.id = b.material_id LEFT JOIN master_items g ON g.id = b.ganuga_id
        WHERE ${BATCH_STATUS} = 'open' ORDER BY b.id DESC LIMIT ${OPEN_LIST}`),
    pool.query(
      `SELECT i.id, i.lot_no, ${LOT_NAME} AS lot_name, to_char(${INTAKE_DAY}, 'YYYY-MM-DD') AS day, i.qty_kg, i.net_kg,
              count(*) OVER ()::int AS total, (count(*) FILTER (WHERE ${INTAKE_DAY} = $1) OVER ())::int AS on_day
         FROM intake i ${LOT_JOINS} WHERE i.quality_status = 'Needs review' ORDER BY i.id DESC LIMIT ${OPEN_LIST}`, [day]),
    pool.query(
      `SELECT r.id, r.entity, r.entity_id, r.reason, r.requested_at, u.name AS requested_by_name, s.invoice_no, c.name AS customer_name,
              count(*) OVER ()::int AS total
         FROM change_requests r LEFT JOIN users u ON u.id = r.requested_by
         LEFT JOIN sales s ON r.entity = 'sales' AND s.id = r.entity_id LEFT JOIN master_items c ON c.id = s.customer_id
        WHERE r.status = 'pending' ORDER BY r.id DESC LIMIT ${OPEN_LIST}`),
    closingsOf(pool, day),
    headline(pool, day, day),
    pool.query(`SELECT ${TODAY_INDIA}::text AS d`),
  ]);
  const figures = figs.get(day) ?? zero();

  // ---- raw material intake ----
  const intakeRows = intakeR.rows.map((r) => ({ ...r, kg: intakeNet(r) }));
  const byStatus = ['Accepted', 'Needs review', 'Rejected', null].map((st) => {
    const rs = intakeRows.filter((r) => (r.quality_status ?? null) === st);
    return { status: st, entries: rs.length, kg: add(rs, 'kg', 3), value: add(rs, 'total_value') };
  }).filter((s) => s.entries);
  const byMaterial = [...groupBy(intakeRows, (r) => r.material_id)].map(([id, rs]) => ({
    id, name: rs[0].material_name ?? null, entries: rs.length, kg: add(rs, 'kg', 3), value: add(rs, 'total_value'),
    accepted_kg: add(rs.filter((r) => r.quality_status === 'Accepted'), 'kg', 3),
  })).sort((a, b) => (b.kg ?? 0) - (a.kg ?? 0));

  // ---- production (every status; drafts hold nothing) ----
  const bs = batchR.rows;
  const oils = [...groupBy(bs.filter((b) => b.oil_litres != null), (b) => b.oil_product_id)].map(([id, rs]) => ({
    id, name: rs[0].oil_product_name ?? null, batches: rs.length, oil_litres: add(rs, 'oil_litres', 3), input_kg: add(rs, 'input_qty_kg', 3),
  })).sort((a, b) => (b.oil_litres ?? 0) - (a.oil_litres ?? 0));
  const cakes = [...groupBy(bs.filter((b) => b.cake_kg != null), (b) => b.cake_product_id)].map(([id, rs]) => ({
    id, name: rs[0].cake_product_name ?? null, batches: rs.length, cake_kg: add(rs, 'cake_kg', 3),
  })).sort((a, b) => (b.cake_kg ?? 0) - (a.cake_kg ?? 0));

  // ---- sales ----
  const channels = [...groupBy(sales, (s) => s.channel)].map(([channel, ss]) => ({
    channel, sales: ss.length, total_value: add0(ss, 'total_value'),
  })).sort((a, b) => b.total_value - a.total_value);
  const products = [...groupBy(lines.filter((l) => l.product_id != null || num(l.qty)), (l) => l.product_id)].map(([id, ls]) => ({
    id, name: ls[0].product_name ?? null, unit: ls[0].unit ?? null, qty: add(ls, 'qty', 3), amount: add0(ls, 'amount'),
  })).sort((a, b) => b.amount - a.amount);

  // ---- money received on the day (any sale, by payment date) ----
  const pays = paysR.rows;
  const MODE_ORDER = ['Cash', 'Card', 'UPI'];
  const at = (v: any) => (v == null ? 99 : MODE_ORDER.indexOf(v) < 0 ? 98 : MODE_ORDER.indexOf(v));
  const byMode = [...groupBy(pays, (p) => p.mode)].map(([mode, ps]) => ({ mode, payments: ps.length, amount: add0(ps, 'amount') }))
    .sort((a, b) => at(a.mode) - at(b.mode));

  // ---- stock movement by stock date ----
  const items = [...groupBy(stockR.rows, (r) => r.item_key)].map(([item_key, rs]) => {
    const g = { received: 0, made: 0, used: 0, sold: 0, adjusted: 0 };
    for (const r of rs) g[groupOf(r.move_type)] += Number(r.qty);
    const net = rs.reduce((t, r) => t + Number(r.qty), 0);
    const opening = Number(rs[0].opening);
    const kind = String(item_key).split(':')[0];
    return {
      item_key, kind, name: rs[0].name ?? null, unit: rs[0].unit ?? (kind === 'raw' ? 'kg' : null), rows: rs.reduce((t, r) => t + r.rows, 0),
      opening: r3(opening), received: r3(g.received), made: r3(g.made), used: r3(g.used), sold: r3(g.sold), adjusted: r3(g.adjusted),
      qty_in: r3(rs.reduce((t, r) => t + Number(r.qty_in), 0)), qty_out: r3(rs.reduce((t, r) => t + Number(r.qty_out), 0)),
      net: r3(net), closing: r3(opening + net),
    };
  }).sort((a, b) => (a.kind === b.kind ? String(a.name ?? '~').localeCompare(String(b.name ?? '~')) : a.kind === 'raw' ? -1 : 1));

  // ---- still open ----
  const owed = sales.filter((s) => Number(s.not_paid) > 0).map((s) => ({
    id: s.id, invoice_no: s.invoice_no, customer_name: s.customer_name, payment_status: s.payment_status,
    total_value: num(s.total_value), paid: num(s.paid), balance_due: num(s.not_paid),
  }));
  const strip = (rows: any[]) => rows.map(({ total, on_day, ...r }) => r);

  const latest = closings[0] ?? null;
  return {
    day, today: todayR.rows[0].d as string,
    figures,
    intake: {
      entries: intakeRows.length, kg: add(intakeRows, 'kg', 3), value: add(intakeRows, 'total_value'),
      by_status: byStatus, by_material: byMaterial,
      rows: intakeRows.map((r) => ({ id: r.id, lot_no: r.lot_no, lot_name: r.lot_name, material_name: r.material_name, supplier_name: r.supplier_name,
        kg: r.kg, rate_per_kg: num(r.rate_per_kg), total_value: num(r.total_value), quality_status: r.quality_status })),
    },
    production: {
      batches: bs.length,
      counts: Object.fromEntries(['open', 'closed', 'draft'].map((st) => [st, bs.filter((b) => b.status === st).length])),
      input_kg: add(bs, 'input_qty_kg', 3), oil_litres: add(bs, 'oil_litres', 3), cake_kg: add(bs, 'cake_kg', 3), wastage_kg: add(bs, 'wastage_kg', 3),
      oils, cakes,
      rows: bs.map((b) => ({ id: b.id, batch_no: b.batch_no, batch_name: b.batch_name, status: b.status, ganuga_name: b.ganuga_name,
        material_name: b.material_name, input_kg: num(b.input_qty_kg), oil_litres: num(b.oil_litres), oil_product_name: b.oil_product_name,
        cake_kg: num(b.cake_kg), wastage_kg: num(b.wastage_kg) })),
    },
    sales: {
      sales: sales.length, total_value: add0(sales, 'total_value'), gst_total: add0(sales, 'gst_total'), round_off: add0(sales, 'round_off'),
      paid: add0(sales, 'paid'), not_paid: add0(sales, 'not_paid'), litres: add(sales, 'litres', 3), kg: add(sales, 'kg', 3),
      channels, products,
      // the payments recorded against the day's sales, whatever day they were paid (as Reports > Payments "By Payment Type")
      paid_by_mode: paidByMode,
      rows: sales.map((s) => ({ id: s.id, invoice_no: s.invoice_no, customer_name: s.customer_name, channel: s.channel, products: s.products,
        litres: num(s.litres), kg: num(s.kg), total_value: num(s.total_value), payment_status: s.payment_status, balance_due: num(s.not_paid),
        finalized_at: s.finalized_at })).reverse(),
    },
    received: {
      total: add0(pays, 'amount'), payments: pays.length, by_mode: byMode,
      cash_expected: add0(pays.filter((p) => p.mode === 'Cash'), 'amount'),
      rows: pays.map((p) => ({ ...p, amount: num(p.amount), earlier_sale: p.sale_day !== day })),
    },
    stock: {
      items,
      adjustments: adjR.rows.map((r) => ({ ...r, qty_delta: num(r.qty_delta), unit: r.unit ?? (String(r.item_key).startsWith('raw:') ? 'kg' : null) })),
    },
    open: {
      batches: { total: openB.rows[0]?.total ?? 0, rows: strip(openB.rows) },
      needs_review: { total: reviewI.rows[0]?.total ?? 0, on_day: reviewI.rows[0]?.on_day ?? 0,
        rows: strip(reviewI.rows).map((r) => ({ ...r, kg: intakeNet(r) })) },
      owed: { total: owed.length, balance_due: add0(owed, 'balance_due'), rows: owed },
      changes: { total: waiting.rows[0]?.total ?? 0, rows: strip(waiting.rows) },
    },
    closing: {
      status: latest?.action === 'close' ? 'closed' : latest ? 'reopened' : 'not_closed',
      latest: closingOut(latest),
      changed: latest?.action === 'close' ? changedSince(latest.figures, figures) : [],
      history: closings.map(closingOut),
    },
  };
}

/** The earliest day anything was recorded on (for a list with no From date). */
async function firstDay(): Promise<string | null> {
  const r = await pool.query(
    `SELECT to_char(LEAST(
       (SELECT MIN(${INTAKE_DAY}) FROM intake i), (SELECT MIN(${BATCH_DAY}) FROM batches b), (SELECT MIN(${SALE_DAY}) FROM sales s),
       (SELECT MIN(${PAY_DAY}) FROM sale_payments sp WHERE sp.removed_at IS NULL), (SELECT MIN(entry_date) FROM stock_ledger),
       (SELECT MIN(day) FROM day_closings)), 'YYYY-MM-DD') AS d`);
  return r.rows[0].d ?? null;
}
const shift = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const daysBack = (z: string, a: string, max: number) => { // z, z-1, ... down to a, at most max days
  const out: string[] = [];
  for (let d = z; d >= a && out.length < max; d = shift(d, -1)) out.push(d);
  return out;
};
const daysCount = (a: string, z: string) => (z < a ? 0 : Math.round((Date.parse(`${z}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1);

export function closingRoutes(app: FastifyInstance) {
  // The list of days: every day from `to` (default: today, or the last day with a record when later) down to `from`
  // (default: the first day with a record), days with nothing included, newest first. Each with its headline figures,
  // the cash expected vs counted on its latest closing, its status and whether anything changed after it was closed.
  // ?limit= and ?after=<day> page it (paging.ts); without ?limit= at most 500 days as a plain list.
  app.get('/closing', async (req) => {
    const qy = req.query as any;
    const today = (await pool.query(`SELECT ${TODAY_INDIA}::text AS d`)).rows[0].d as string;
    const from: string = dayOrNull(qy?.from) ?? (await firstDay()) ?? today;
    let to = dayOrNull(qy?.to);
    if (!to) {
      const last = (await pool.query(`SELECT to_char(GREATEST((SELECT MAX(${SALE_DAY}) FROM sales s), (SELECT MAX(${BATCH_DAY}) FROM batches b),
        (SELECT MAX(${INTAKE_DAY}) FROM intake i), (SELECT MAX(entry_date) FROM stock_ledger)), 'YYYY-MM-DD') AS d`)).rows[0].d;
      to = last && last > today ? String(last) : today;
    }
    const end: string = to;
    const limit = limitOf(qy);
    const after = dayOrNull(qy?.after);
    const top = after && after <= end ? shift(after, -1) : end;
    const days = daysBack(top, from, (limit ?? 500) + 1);
    const total = after == null ? daysCount(from, end) : null;
    if (!days.length) return limit == null ? [] : { rows: [], next: null, total };
    const shown = days.slice(0, limit ?? 500);
    const lo = shown[shown.length - 1], hi = shown[0];
    const [figs, closings] = await Promise.all([
      headline(pool, lo, hi),
      pool.query(`SELECT DISTINCT ON (dc.day) ${CLOSING_COLS} FROM day_closings dc LEFT JOIN users u ON u.id = dc.created_by
                   WHERE dc.day BETWEEN $1 AND $2 ORDER BY dc.day, dc.id DESC`, [lo, hi]),
    ]);
    const latestOf = new Map(closings.rows.map((c) => [c.day, c]));
    const rows = days.map((day) => {
      const f = figs.get(day) ?? zero();
      const c = latestOf.get(day) ?? null;
      const closed = c?.action === 'close';
      return {
        day, ...f,
        status: closed ? 'closed' : c ? 'reopened' : 'not_closed',
        cash_counted: closed ? num(c.cash_counted) : null,
        cash_expected_then: closed ? num(c.cash_expected) : null,
        // against the cash expected now (a payment added after the closing shows up here)
        difference: closed && c.cash_counted != null ? r2(Number(c.cash_counted) - f.cash_expected) : null,
        closed_at: c?.created_at ?? null, closed_by: c ? (c.created_by_name ?? c.created_by_username ?? null) : null,
        note: c?.note ?? null,
        changed: closed ? changedSince(c.figures, f).length : 0,
        future: day > today,
      };
    });
    if (limit == null) return rows.slice(0, 500);
    return pageOf(rows, limit, (r) => r.day, total);
  });

  app.get('/closing/:day', async (req, reply) => {
    const day = (req.params as any).day;
    if (!isDay(day)) return reply.code(400).send({ field: 'day', error: `Not a day: "${day}". Use YYYY-MM-DD.` });
    return daySummary(day);
  });

  // Close a day (or close it again): { cash_counted, note }, both optional. The cash expected and the day's headline
  // figures are kept with it. Audit-logged: old value = the day's closing before this one (or none).
  const save = (action: 'close' | 'reopen') => async (req: any, reply: any) => {
    const day = req.params.day;
    if (!isDay(day)) return reply.code(400).send({ field: 'day', error: `Not a day: "${day}". Use YYYY-MM-DD.` });
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    let cash: any = action === 'close' && !blank(b.cash_counted) ? cleanNumber(b.cash_counted) : null;
    if (cash != null && typeof cash !== 'number') return reply.code(400).send({ field: 'cash_counted', error: `Cash counted is not a number: "${b.cash_counted}"` });
    if (typeof cash === 'number' && !Number.isFinite(cash)) cash = null;
    const note = blank(b.note) ? null : String(b.note).trim();
    return tx(async (c) => {
      await c.query(`SELECT pg_advisory_xact_lock(hashtext('day_closing:' || $1))`, [day]);
      const before = (await closingsOf(c, day))[0] ?? null;
      const figures = (await headline(c, day, day)).get(day) ?? zero();
      const rec = await insertRow(c, 'day_closings', {
        day, action, cash_counted: cash, cash_expected: figures.cash_expected, figures: JSON.stringify(figures), note,
      });
      const out = { ...rec, day, difference: diffOf({ ...rec, action }) };
      await audit(c, undefined, action, 'day_closings', rec.id,
        before ? { day, action: before.action, cash_counted: before.cash_counted, cash_expected: before.cash_expected, note: before.note } : null,
        { day, action, cash_counted: rec.cash_counted, cash_expected: rec.cash_expected, difference: out.difference, note: rec.note, figures });
      return out;
    });
  };
  app.post('/closing/:day', save('close'));
  app.post('/closing/:day/reopen', save('reopen'));
}
