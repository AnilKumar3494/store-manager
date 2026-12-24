// Sales: one sale = one invoice, a header plus lines. Nothing is required; an empty sale saves.
// Stock: each line's quantity leaves finished-goods stock (fg:<productId>) when the sale is saved, taken from a
// production batch: the one picked on the line first, then the oldest others (takeFromBatches in shared).
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { PAYMENT_STATUSES, SALE_REF, cleanNumber, fgKey, paymentState, saleCompute, takeFromBatches } from '@oilstore/shared';
import { audit, insertRow, pick, pool, tx, updateRow } from './db.js';
import { postLedger } from './ledger.js';
import { invoiceHtml } from './invoice.js';
import { afterDayId, limitOf, pageOf } from './paging.js';
import { fgLots, withBatches } from './fgLots.js';
import { currentUser, whoOf } from './auth.js';

// payment_status, payment_mode and amount_paid are not taken from the body: the server works them out from the
// sale's payments (sale_payments, syncPayments below)
const COLS = ['sale_date', 'invoice_no', 'customer_id', 'channel', 'dispatch_date', 'delivery_details', 'remarks', 'extra_discount', 'round_off'];
const PAY_COLS = ['paid_on', 'amount', 'mode', 'note'];
// batch_id: the production batch the line is taken from first (picked on the form, or picked by itself: the oldest)
const LINE_COLS = ['product_id', 'packaging_size', 'qty', 'rate', 'discount', 'discount_pct', 'discount_id', 'gst_pct', 'batch_id'];

// The day a sale belongs to in the date filter: its sale date, else the day it was entered (India time)
export const DAY = `COALESCE(s.sale_date, (s.created_at AT TIME ZONE 'Asia/Kolkata')::date)`;

// Per sale: how many lines, the products in words, and the quantity per unit (litres of oil, kg of cake)
export const LINE_SUMMARY = `
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS line_count,
             string_agg(DISTINCT p.name, ', ') AS products,
             SUM(sl.qty) FILTER (WHERE p.data->>'unit' = 'litre') AS litres,
             SUM(sl.qty) FILTER (WHERE p.data->>'unit' = 'kg') AS kg
        FROM sale_lines sl LEFT JOIN master_items p ON p.id = sl.product_id
       WHERE sl.sale_id = s.id) li ON true`;

// pending_review: the id of a change to this sale waiting for an admin (null when none)
const SELECT = `
  SELECT s.*, ${DAY} AS day, c.name AS customer_name, li.line_count, li.products, li.litres, li.kg,
         (SELECT max(r.id) FROM change_requests r WHERE r.entity = 'sales' AND r.entity_id = s.id AND r.status = 'pending') AS pending_review
    FROM sales s
    LEFT JOIN master_items c ON c.id = s.customer_id ${LINE_SUMMARY}`;

/** ?payment= of a request: Paid | Partial | Unpaid, 'none' (not set), anything else = all. */
const paymentOf = (q: any) => (PAYMENT_STATUSES.includes(q?.payment) || q?.payment === 'none' ? q.payment : null);
const ymdOrNull = (v: any) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? v : null);

// WHERE for the list and the summary: $1 from, $2 to, $3 payment, $4 customer id
const WHERE = `($1::date IS NULL OR ${DAY} >= $1) AND ($2::date IS NULL OR ${DAY} <= $2)
   AND ($3::text IS NULL OR ($3 = 'none' AND s.payment_status IS NULL) OR s.payment_status = $3)
   AND ($4::int IS NULL OR s.customer_id = $4)`;
const whereArgs = (q: any) => [ymdOrNull(q?.from), ymdOrNull(q?.to), paymentOf(q), /^\d+$/.test(String(q?.customer_id ?? '')) ? Number(q.customer_id) : null];

const DATES: Record<string, string> = { sale_date: 'Sale date', dispatch_date: 'Dispatch date' };
const HEAD_NUMBERS: Record<string, string> = { extra_discount: 'Extra discount', round_off: 'Round off' };
/** Dates must be YYYY-MM-DD, the money fields numbers (cleaned like the lines); other text is refused with the field named. */
function notADate(row: Record<string, any>) {
  for (const [k, label] of Object.entries(HEAD_NUMBERS)) {
    if (row[k] == null) continue;
    row[k] = cleanNumber(row[k]);
    if (typeof row[k] !== 'number') return { field: k, error: `${label} is not a number: "${row[k]}"` };
  }
  for (const [k, label] of Object.entries(DATES)) {
    if (row[k] != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(row[k]))) return { field: k, error: `${label} is not a date: "${row[k]}"` };
  }
  return null;
}

const LINE_NUMBERS: Record<string, string> = { qty: 'Quantity', rate: 'Rate', discount: 'Discount', discount_pct: 'Discount %', gst_pct: 'GST %' };
const ID_FIELDS: Record<string, string> = { product_id: 'Product', discount_id: 'Discount', batch_id: 'Batch' };

/**
 * The lines as sent: only known fields, '' = empty, fully empty lines dropped, numbers cleaned ("₹1,200" -> 1200).
 * Returns { lines } or { bad: { field, line, error } } for the first number that is still not a number
 * (line = its place in the list as sent, from 0).
 */
function cleanLines(raw: any): { lines: Record<string, any>[]; bad?: undefined } | { bad: { field: string; line: number; error: string } } {
  const lines: Record<string, any>[] = [];
  const list = Array.isArray(raw) ? raw : [];
  for (let i = 0; i < list.length; i++) {
    const l = pick(list[i], LINE_COLS);
    if (LINE_COLS.every((k) => l[k] == null)) continue;
    for (const [k, label] of Object.entries(LINE_NUMBERS)) {
      if (l[k] == null) continue;
      l[k] = cleanNumber(l[k]);
      if (typeof l[k] !== 'number') return { bad: { field: k, line: i, error: `Line ${i + 1}: ${label} is not a number: "${l[k]}"` } };
    }
    for (const [k, label] of Object.entries(ID_FIELDS)) {
      if (l[k] != null && !/^\d+$/.test(String(l[k]))) return { bad: { field: k, line: i, error: `Line ${i + 1}: ${label} is not one from the list` } };
    }
    lines.push({ ...l, line_no: lines.length + 1 });
  }
  return { lines };
}

const linesOf = async (db: pg.PoolClient | typeof pool, saleId: number) => (await db.query(
  `SELECT sl.*, p.name AS product_name, p.data->>'unit' AS unit, d.name AS discount_name
     FROM sale_lines sl LEFT JOIN master_items p ON p.id = sl.product_id
     LEFT JOIN master_items d ON d.id = sl.discount_id
    WHERE sl.sale_id = $1 ORDER BY sl.line_no, sl.id`, [saleId])).rows;

/**
 * A payment as sent: only known fields, '' = empty, the amount cleaned ("₹1,200" -> 1200), the date YYYY-MM-DD.
 * Returns { row } (null when every field is empty) or { bad: { field, error } }. `n` = its place, from 1, for messages.
 */
function cleanPayment(raw: any, n?: number): { row: Record<string, any> | null; bad?: undefined } | { bad: { field: string; error: string } } {
  const row = pick(raw, PAY_COLS);
  if (PAY_COLS.every((k) => row[k] == null)) return { row: null };
  const at = n ? `Payment ${n}: ` : '';
  if (row.amount != null) {
    row.amount = cleanNumber(row.amount);
    if (typeof row.amount !== 'number') return { bad: { field: 'amount', error: `${at}Amount is not a number: "${row.amount}"` } };
  }
  if (row.paid_on != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(row.paid_on))) return { bad: { field: 'paid_on', error: `${at}Date is not a date: "${row.paid_on}"` } };
  return { row };
}

/** The payments as sent with a new sale: { rows } or { bad: { field, payment, error } } (payment = its place, from 0). */
function cleanPayments(raw: any): { rows: Record<string, any>[]; bad?: undefined } | { bad: { field: string; payment: number; error: string } } {
  const rows: Record<string, any>[] = [];
  const list = Array.isArray(raw) ? raw : [];
  for (let i = 0; i < list.length; i++) {
    const r = cleanPayment(list[i], i + 1);
    if (r.bad) return { bad: { ...r.bad, payment: i } };
    if (r.row) rows.push(r.row);
  }
  return { rows };
}

/** The sale's payments that were not removed, oldest first. */
export const paymentsOf = async (db: pg.PoolClient | typeof pool, saleId: number) => (await db.query(
  `SELECT * FROM sale_payments WHERE sale_id = $1 AND removed_at IS NULL ORDER BY paid_on NULLS LAST, id`, [saleId])).rows;

/**
 * Work out the sale's amount_paid, payment_status and payment_mode from its payments (paymentState in shared; the
 * type is that of the latest payment with one) and store them. Run after every change to the payments or the total.
 */
async function syncPayments(c: pg.PoolClient, rec: any) {
  const pays = await paymentsOf(c, rec.id);
  const { paid, status } = paymentState(rec.total_value, pays);
  const mode = [...pays].sort((a, b) => b.id - a.id).find((p) => p.mode)?.mode ?? null; // the latest payment that has a type
  return updateRow(c, 'sales', rec.id, { amount_paid: paid, payment_status: status, payment_mode: mode });
}

/**
 * Replace the sale's lines with these, with their money worked out (each line's own discount, its share of the sale's
 * extra discount, GST, amount), and store the sale's totals. `head` is the sale as saved (extra_discount, round_off).
 * A % discount is kept as the % and as the ₹ it comes to (null while qty or rate is missing).
 */
async function writeLines(c: pg.PoolClient, head: any, lines: Record<string, any>[]) {
  const { lines: money, totals } = saleCompute(lines, head);
  await c.query(`DELETE FROM sale_lines WHERE sale_id = $1`, [head.id]);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], m = money[i];
    await insertRow(c, 'sale_lines', {
      ...l, sale_id: head.id, discount: l.discount_pct != null ? m.discount : l.discount ?? null,
      extra_share: m.extra_share, taxable: m.taxable, gst_amount: m.gst_amount, amount: m.amount,
    });
  }
  const { before_round: _b, ...stored } = totals;
  return updateRow(c, 'sales', head.id, stored);
}

/** A saved line back as it was sent (the money columns are worked out again). */
const asSent = (l: any) => Object.fromEntries(LINE_COLS.map((k) => [k, l[k] ?? null]).concat([['line_no', l.line_no]]));

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Make the ledger agree with the sale. Each line takes its quantity from a production batch of its product
 * (takeFromBatches in shared: the batch picked on the line, then stock not tied to a batch, then the oldest other
 * batches that are not on hold or rejected), worked out against the stock as it is without this sale's own rows.
 * Compares what the sale should hold per product and batch with the ledger rows already written for it, and adds a
 * row only for each difference; saving twice adds nothing. Removals first, so a refused one stops the save before
 * anything is added back. Each line's batch_split records where its quantity came from.
 * A sale saved before sales were followed by batch keeps its rows not tied to a batch, until a batch is picked.
 */
async function syncStock(c: pg.PoolClient, rec: any, lines: any[], allowNegative = false) {
  type Slot = { key: string; batch: number | null; qty: number };
  const slot = (key: string, batch: number | null) => `${key}|${batch ?? ''}`;
  const have = new Map<string, Slot>();
  const keysBefore = new Set<string>(); // products this sale already moved
  const tied = new Set<string>();       // products whose earlier rows carry a batch
  const r = await c.query(
    `SELECT item_key, batch_id, SUM(qty_delta) AS q FROM stock_ledger WHERE ref_table=$2 AND ref_id=$1 GROUP BY item_key, batch_id`, [rec.id, SALE_REF]);
  for (const row of r.rows) {
    keysBefore.add(row.item_key);
    if (row.batch_id != null) tied.add(row.item_key);
    have.set(slot(row.item_key, row.batch_id), { key: row.item_key, batch: row.batch_id, qty: Number(row.q) });
  }
  const keys = [...new Set([...lines.filter((l) => l.product_id != null).map((l) => fgKey(l.product_id)), ...keysBefore])].sort();
  // the per-product lock postLedger takes, held from here: two sales cannot take the same batch at once
  for (const k of keys) await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [k]);
  const avail = await fgLots(c, { keys, exceptSale: rec.id });
  const left = new Map(keys.map((k) => [k, {
    batches: (avail.get(k)?.batches ?? []).map((b) => ({ ...b })), loose: avail.get(k)?.unassigned ?? 0,
  }]));

  const want = new Map<string, Slot>();
  const splits: { line_no: number; parts: { batch_id: number | null; qty: number }[] | null }[] = [];
  for (const l of lines) {
    const n = Number(l.qty);
    if (l.product_id == null || l.qty == null || !n) { splits.push({ line_no: l.line_no, parts: null }); continue; }
    const key = fgKey(l.product_id);
    const p = left.get(key)!;
    const legacy = (l.batch_id == null || l.batch_id === '') && keysBefore.has(key) && !tied.has(key);
    const parts = legacy ? [{ batch_id: null, qty: round3(n) }] : takeFromBatches(n, p.batches, p.loose, l.batch_id);
    for (const part of parts) {
      // what this line takes is no longer there for the next one
      if (part.batch_id == null) p.loose = round3(p.loose - part.qty);
      else {
        const b = p.batches.find((x) => x.batch_id === part.batch_id);
        if (b) b.balance = round3(b.balance - part.qty);
      }
      const s = slot(key, part.batch_id);
      want.set(s, { key, batch: part.batch_id, qty: round3((want.get(s)?.qty ?? 0) - part.qty) });
    }
    splits.push({ line_no: l.line_no, parts });
  }

  const slots = [...new Set([...want.keys(), ...have.keys()])].sort();
  const diffs = slots.map((s) => ({ ...(want.get(s) ?? have.get(s))!, diff: round3((want.get(s)?.qty ?? 0) - (have.get(s)?.qty ?? 0)) }))
    .filter((d) => d.diff !== 0).sort((a, b) => a.diff - b.diff);
  for (const d of diffs) {
    await postLedger(c, {
      itemKey: d.key, qty: d.diff, moveType: keysBefore.has(d.key) ? 'sale_correction' : 'sale', batchId: d.batch,
      refTable: SALE_REF, refId: rec.id, note: rec.invoice_no, entryDate: rec.dispatch_date ?? rec.sale_date,
    }, allowNegative);
  }
  for (const sp of splits) {
    await c.query(`UPDATE sale_lines SET batch_split = $1 WHERE sale_id = $2 AND line_no = $3`,
      [sp.parts ? JSON.stringify(sp.parts) : null, rec.id, sp.line_no]);
  }
  const posted = [...want.values()].some((w) => w.qty !== 0);
  return posted === rec.posted ? rec : updateRow(c, 'sales', rec.id, { posted });
}

export function salesRoutes(app: FastifyInstance) {
  // ?from=&to= (YYYY-MM-DD, by sale date; none: the day it was entered), ?payment=Paid|Partial|Unpaid|none, ?customer_id=
  // ?limit= and ?after= (day_id of the last row) load it a page at a time (paging.ts); without ?limit= the newest 500
  app.get('/sales', async (req) => {
    const limit = limitOf(req.query);
    const [afterDay, afterSale] = afterDayId(req.query);
    const args = whereArgs(req.query);
    const r = await pool.query(
      `${SELECT} WHERE ${WHERE} AND ($5::date IS NULL OR (${DAY}, s.id) < ($5::date, $6::int))
        ORDER BY ${DAY} DESC, s.id DESC LIMIT $7`,
      [...args, afterDay, afterSale, (limit ?? 499) + 1],
    );
    if (limit == null) return r.rows;
    const total = afterDay == null ? Number((await pool.query(`SELECT count(*) AS n FROM sales s WHERE ${WHERE}`, args)).rows[0].n) : null;
    return pageOf(r.rows, limit, (x: any) => `${x.day}_${x.id}`, total);
  });

  // Totals of the sales the list shows (same filters, no row limit), and per payment status the count and value
  // of the period whatever ?payment= is (for the filter chips).
  app.get('/sales/summary', async (req) => {
    const args = whereArgs(req.query);
    const t = (await pool.query(
      `SELECT count(*)::int AS sales, COALESCE(SUM(s.total_value), 0) AS total_value, COALESCE(SUM(s.gst_total), 0) AS gst_total,
              COALESCE(SUM(CASE WHEN s.payment_status = 'Paid' THEN 0
                                WHEN s.payment_status = 'Partial' THEN GREATEST(s.total_value - COALESCE(s.amount_paid, 0), 0)
                                ELSE s.total_value END), 0) AS not_paid_value,
              SUM(li.litres) AS litres, SUM(li.kg) AS kg
         FROM sales s ${LINE_SUMMARY} WHERE ${WHERE}`, args)).rows[0];
    const counts: Record<string, number> = { all: 0, Paid: 0, Partial: 0, Unpaid: 0, none: 0 };
    for (const c of (await pool.query(
      `SELECT COALESCE(s.payment_status, 'none') AS p, count(*)::int AS n FROM sales s WHERE ${WHERE} GROUP BY 1`,
      [args[0], args[1], null, args[3]])).rows) {
      counts[c.p] = (counts[c.p] ?? 0) + c.n;
      counts.all += c.n;
    }
    return { totals: t, counts };
  });

  // What earlier sales say, for pre-filling a new one: per customer + product the last line (rate, GST %, pack size),
  // per product the last line to anyone, and per customer the last channel and payment type.
  app.get('/sales/recent', async () => {
    const byCustomer = await pool.query(
      `SELECT DISTINCT ON (s.customer_id, sl.product_id) s.customer_id, sl.product_id, sl.rate, sl.gst_pct, sl.packaging_size,
              s.invoice_no, ${DAY} AS day
         FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id
        WHERE s.customer_id IS NOT NULL AND sl.product_id IS NOT NULL
        ORDER BY s.customer_id, sl.product_id, s.id DESC, sl.line_no DESC`);
    const byProduct = await pool.query(
      `SELECT DISTINCT ON (sl.product_id) sl.product_id, sl.rate, sl.gst_pct, sl.packaging_size
         FROM sale_lines sl JOIN sales s ON s.id = sl.sale_id
        WHERE sl.product_id IS NOT NULL ORDER BY sl.product_id, s.id DESC, sl.line_no DESC`);
    const last = (col: string) => pool.query(
      `SELECT DISTINCT ON (customer_id) customer_id, ${col} AS value FROM sales
        WHERE customer_id IS NOT NULL AND ${col} IS NOT NULL ORDER BY customer_id, id DESC`);
    const channels = (await last('channel')).rows.map((r) => ({ customer_id: r.customer_id, channel: r.value }));
    const modes = (await last('payment_mode')).rows.map((r) => ({ customer_id: r.customer_id, payment_mode: r.value }));
    return { customer_lines: byCustomer.rows, product_lines: byProduct.rows, channels, modes };
  });

  // One sale, with its lines and the stock ledger rows it caused
  app.get('/sales/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isInteger(id)) return reply.code(404).send({ error: 'Sale not found' });
    const rec = (await pool.query(`${SELECT} WHERE s.id=$1`, [id])).rows[0];
    if (!rec) return reply.code(404).send({ error: 'Sale not found' });
    const ledger = await pool.query(
      `SELECT l.id, l.ts, l.entry_date, l.item_key, l.qty_delta, l.move_type, l.batch_id, m.name AS item_name, m.data->>'unit' AS unit
         FROM stock_ledger l
         LEFT JOIN master_items m ON m.id::text = split_part(l.item_key, ':', 2)
        WHERE l.ref_table=$2 AND l.ref_id=$1 ORDER BY l.id`, [id, SALE_REF]);
    // each line with the batches its quantity came from, and their seed lots and suppliers (the trace)
    const lines = await withBatches(pool, await linesOf(pool, id));
    // batch_stock: per product of this sale, its batches as a re-save sees them (this sale's own stock rows left out),
    // so the form previews the same split the server will make
    const keys = [...new Set([...lines.filter((l: any) => l.product_id != null).map((l: any) => `fg:${l.product_id}`),
      ...ledger.rows.map((r) => r.item_key).filter((k: string) => k.startsWith('fg:'))])];
    const batch_stock = keys.length ? Object.fromEntries(await fgLots(pool, { keys, exceptSale: id })) : {};
    return { ...rec, lines, ledger: ledger.rows, payments: await paymentsOf(pool, id), batch_stock, who: await whoOf(pool, ['sales'], id) };
  });

  // The invoice as a printable page (A4). ?print=1 opens the browser's print window by itself (Save as PDF there).
  app.get('/sales/:id/invoice', async (req, reply) => {
    const id = Number((req.params as any).id);
    const rec = Number.isInteger(id) ? (await pool.query(`${SELECT} WHERE s.id=$1`, [id])).rows[0] : null;
    if (!rec) return reply.code(404).type('text/html').send('<p>Sale not found</p>');
    const customer = rec.customer_id != null
      ? (await pool.query(`SELECT * FROM master_items WHERE id=$1`, [rec.customer_id])).rows[0] : null;
    const business = (await pool.query(
      `SELECT * FROM master_items WHERE kind='business' AND active ORDER BY id LIMIT 1`)).rows[0] ?? null;
    const html = invoiceHtml({ sale: rec, lines: await withBatches(pool, await linesOf(pool, id)), payments: await paymentsOf(pool, id), customer, business, autoPrint: (req.query as any)?.print === '1' });
    return reply.type('text/html; charset=utf-8').send(html);
  });

  // override: true lets stock go below zero; audit-logged. finalize: true finalises the sale once saved.
  // invoice_no left empty: the server gives SI-NNNN. payments: [{ paid_on, amount, mode, note }] received with it.
  app.post('/sales', async (req, reply) => {
    const body = (req.body ?? {}) as any;
    const row = pick(body, COLS);
    const override = body.override === true;
    const bad = notADate(row);
    if (bad) return reply.code(400).send(bad);
    const cl = cleanLines(body.lines);
    if (cl.bad) return reply.code(400).send(cl.bad);
    const cp = cleanPayments(body.payments);
    if (cp.bad) return reply.code(400).send(cp.bad);
    return tx(async (c) => {
      if (row.invoice_no == null || String(row.invoice_no).trim() === '') {
        const seq = (await c.query(`SELECT nextval('sale_seq') AS n`)).rows[0].n;
        row.invoice_no = `SI-${String(seq).padStart(4, '0')}`;
      }
      if (body.finalize === true) row.finalized_at = new Date();
      let rec = await insertRow(c, 'sales', row);
      rec = await writeLines(c, rec, cl.lines);
      rec = await syncStock(c, rec, cl.lines, override);
      for (const p of cp.rows) await insertRow(c, 'sale_payments', { ...p, sale_id: rec.id });
      rec = await syncPayments(c, rec);
      const lines = await linesOf(c, rec.id);
      const payments = await paymentsOf(c, rec.id);
      await audit(c, undefined, override ? 'create (override)' : 'create', 'sales', rec.id, null, { ...rec, lines, payments });
      if (rec.finalized_at) await audit(c, undefined, 'finalize', 'sales', rec.id, null, { finalized_at: rec.finalized_at });
      return { ...rec, lines, payments };
    });
  });

  // Send only what changes. `lines`, when sent, replaces every line; stock is corrected with new ledger rows.
  // finalize: true finalises it after saving. A finalised sale is not saved here: 409 SALE_FINAL (send it for review).
  app.put('/sales/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const body = (req.body ?? {}) as any;
    const checked = checkChange(body);
    if (checked.bad) return reply.code(400).send(checked.bad);
    return tx(async (c) => {
      const old = (await c.query(`SELECT finalized_at FROM sales WHERE id=$1`, [id])).rows[0];
      if (!old) return reply.code(404).send({ error: 'Sale not found' });
      if (old.finalized_at) {
        return reply.code(409).send({ code: 'SALE_FINAL', error: 'This sale is final. Send the change for review: an admin approves it before it is saved.' });
      }
      return updateSale(c, id, body, { finalize: body.finalize === true });
    });
  });

  // Record a payment against a sale: { paid_on, amount, mode, note }, saved straight away, on a final sale too (a payment
  // is not a change to the invoice). The sale's paid amount, payment status and type follow. Returns the sale with its payments.
  app.post('/sales/:id/payments', async (req, reply) => {
    const id = Number((req.params as any).id);
    const r = cleanPayment(req.body ?? {});
    if (r.bad) return reply.code(400).send(r.bad);
    return tx(async (c) => {
      let rec = Number.isInteger(id) ? (await c.query(`SELECT * FROM sales WHERE id=$1 FOR UPDATE`, [id])).rows[0] : null;
      if (!rec) return reply.code(404).send({ error: 'Sale not found' });
      if (!r.row) return { ...rec, payments: await paymentsOf(c, id), saved: false, message: 'Nothing to save: the payment is empty.' };
      const p = await insertRow(c, 'sale_payments', { ...r.row, sale_id: id });
      rec = await syncPayments(c, rec);
      await audit(c, undefined, 'record payment', 'sale_payments', p.id, null, { ...p, payment_status: rec.payment_status, amount_paid: rec.amount_paid });
      return { ...rec, payments: await paymentsOf(c, id), saved: true };
    });
  });

  // Remove a payment entered by mistake: it is kept, marked removed (never deleted). The sale's status follows.
  app.delete('/sales/payments/:pid', async (req, reply) => {
    const pid = Number((req.params as any).pid);
    return tx(async (c) => {
      const p = Number.isInteger(pid) ? (await c.query(`SELECT * FROM sale_payments WHERE id=$1 FOR UPDATE`, [pid])).rows[0] : null;
      if (!p) return reply.code(404).send({ error: 'Payment not found' });
      let rec = (await c.query(`SELECT * FROM sales WHERE id=$1 FOR UPDATE`, [p.sale_id])).rows[0];
      if (!p.removed_at) {
        const gone = (await c.query(`UPDATE sale_payments SET removed_at = now(), removed_by = $2 WHERE id=$1 RETURNING *`, [pid, currentUser()?.id ?? null])).rows[0];
        rec = await syncPayments(c, rec);
        await audit(c, undefined, 'remove payment', 'sale_payments', pid, p, { ...gone, payment_status: rec.payment_status, amount_paid: rec.amount_paid });
      }
      return { ...rec, payments: await paymentsOf(c, rec.id) };
    });
  });

  // Ask for a change to a finalised sale. Nothing on the sale changes: the change is kept in change_requests until an
  // admin approves (then it is saved like a PUT) or rejects it. Body: what PUT takes, plus `reason`. A newer request
  // for the same sale replaces one still waiting.
  app.post('/sales/:id/review', async (req, reply) => {
    const id = Number((req.params as any).id);
    const body = (req.body ?? {}) as any;
    const checked = checkChange(body);
    if (checked.bad) return reply.code(400).send(checked.bad);
    return tx(async (c) => {
      const old = (await c.query(`SELECT * FROM sales WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!old) return reply.code(404).send({ error: 'Sale not found' });
      const changes: Record<string, any> = { ...checked.row };
      if ('lines' in body) changes.lines = checked.lines;
      if (body.override === true) changes.override = true;
      const replaced = await c.query(
        `UPDATE change_requests SET status='replaced', decided_at=now() WHERE entity='sales' AND entity_id=$1 AND status='pending' RETURNING id`, [id]);
      const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim() : null;
      const request = await insertRow(c, 'change_requests', {
        entity: 'sales', entity_id: id, changes, snapshot: { ...old, lines: await linesOf(c, id) }, reason,
      });
      await audit(c, undefined, 'request change', 'change_requests', request.id, null,
        { entity: 'sales', entity_id: id, reason, replaced: replaced.rows.map((r) => r.id) });
      return request;
    });
  });
}

/** A change as sent (PUT or a review request), checked and cleaned: { row, lines } or { bad }. */
function checkChange(body: any): { row: Record<string, any>; lines: Record<string, any>[]; bad?: undefined } | { bad: { field: string; error: string; line?: number } } {
  const row = pick(body, COLS);
  const bad = notADate(row);
  if (bad) return { bad };
  const cl = cleanLines(body.lines);
  if (cl.bad) return { bad: cl.bad };
  return { row, lines: cl.lines };
}

/**
 * Save a change to a sale (inside a transaction): the PUT, and an approved review request (`approved` = its id, named
 * in the audit). `body` is what PUT takes; override in it lets stock go below zero, `allowNegative` too (the admin's
 * "Approve anyway"). Refused input throws an error with statusCode 400.
 */
export async function updateSale(c: pg.PoolClient, id: number, body: any, opts: { finalize?: boolean; approved?: number; allowNegative?: boolean } = {}) {
  const checked = checkChange(body);
  if (checked.bad) throw Object.assign(new Error(checked.bad.error), { statusCode: 400 });
  const { row } = checked;
  const override = body.override === true || opts.allowNegative === true;
  const old = (await c.query(`SELECT * FROM sales WHERE id=$1 FOR UPDATE`, [id])).rows[0];
  if (!old) throw Object.assign(new Error('Sale not found'), { statusCode: 404 });
  const oldLines = await linesOf(c, id);
  if (opts.finalize && !old.finalized_at) row.finalized_at = new Date();
  let rec = await updateRow(c, 'sales', id, row);
  // lines are always worked out again: a new extra discount changes every line's share
  const lines = 'lines' in body ? checked.lines : oldLines.map(asSent);
  rec = await writeLines(c, rec, lines);
  rec = await syncStock(c, rec, lines, override);
  rec = await syncPayments(c, rec); // a new total can turn Paid into Partial and back
  const newLines = await linesOf(c, id);
  const action = (opts.approved ? `update (approved change #${opts.approved})` : 'update') + (override ? ' (override)' : '');
  await audit(c, undefined, action, 'sales', id, { ...old, lines: oldLines }, { ...rec, lines: newLines });
  if (row.finalized_at) await audit(c, undefined, 'finalize', 'sales', id, null, { finalized_at: row.finalized_at });
  return { ...rec, lines: newLines };
}
