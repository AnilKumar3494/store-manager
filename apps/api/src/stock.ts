// Stock: closing balances, movement history, and adjustment / damage entries.
// Closing stock is never stored; it is always the sum of an item's ledger rows.
import type { FastifyInstance } from 'fastify';
import { audit, pool, tx, type Db } from './db.js';
import { INTAKE_REF, SALE_REF, cleanNumber, splitCount } from '@oilstore/shared';
import { TODAY_INDIA, balanceOf, postLedger } from './ledger.js';
import { LOT_JOINS, LOT_NAME } from './intake.js';
import { BATCH_NAME } from './production.js';
import { afterDayId, limitOf, pageOf } from './paging.js';
import { fgLots } from './fgLots.js';

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const isBlank = (v: any) => v === null || v === undefined || String(v).trim() === '';

// A lot's name without its material: "Grade A · 7 Nov 2026 · Sri Lakshmi Traders"
const LOT_SHORT = `NULLIF(concat_ws(' · ', 'Grade ' || i.grade, to_char(i.purchase_date, 'FMDD Mon YYYY'), ls.name), '')`;

/**
 * What is left of each intake lot, per item: the sum of the ledger rows that carry the lot
 * (its intake, the batches that named it as source lot, adjustments made against it).
 * Only lots whose balance is not zero, oldest first. Grade and supplier are the lot's own.
 * The balance counts rows dated up to `asOf` (today in India when not given); `later` is what is dated after it.
 * `itemKey` limits it to one item.
 */
async function stockLots(db: Db = pool, asOf: string | null = null, itemKey: string | null = null) {
  const r = await db.query(
    `SELECT l.item_key, l.lot_id,
            COALESCE(SUM(l.qty_delta) FILTER (WHERE l.entry_date <= COALESCE($2::date, ${TODAY_INDIA})), 0) AS balance,
            COALESCE(SUM(l.qty_delta) FILTER (WHERE l.entry_date > COALESCE($2::date, ${TODAY_INDIA})), 0) AS later,
            COALESCE(SUM(l.qty_delta) FILTER (WHERE l.ref_table = $1), 0) AS received,
            i.lot_no, i.grade, i.moisture_pct, ls.name AS supplier_name, ${LOT_NAME} AS lot_name, ${LOT_SHORT} AS short_name
       FROM stock_ledger l
       LEFT JOIN intake i ON i.id = l.lot_id ${LOT_JOINS}
      WHERE l.lot_id IS NOT NULL AND ($3::text IS NULL OR l.item_key = $3)
      GROUP BY l.item_key, l.lot_id, i.id, lm.name, ls.name
     HAVING COALESCE(SUM(l.qty_delta) FILTER (WHERE l.entry_date <= COALESCE($2::date, ${TODAY_INDIA})), 0) <> 0
      ORDER BY COALESCE(i.purchase_date, (i.created_at AT TIME ZONE 'Asia/Kolkata')::date) NULLS LAST, l.lot_id`,
    [INTAKE_REF, asOf, itemKey]);
  return r.rows.map((x) => ({
    item_key: x.item_key as string,
    lot_id: x.lot_id as number,
    lot_no: x.lot_no as string | null,
    lot_name: x.lot_name as string | null,
    short_name: (x.short_name ?? x.lot_no ?? `Lot #${x.lot_id}`) as string,
    grade: x.grade as string | null,
    moisture_pct: x.moisture_pct == null ? null : Number(x.moisture_pct), // sample moisture at intake
    supplier_name: x.supplier_name as string | null,
    received: Number(x.received), // what its intake entry put into stock
    balance: Number(x.balance),   // what is left of it (today)
    later: Number(x.later),       // rows of this lot dated after today, not counted yet
  }));
}

/**
 * Every raw material and product with its closing balance.
 * Shown: active master items (even at zero), inactive ones that still hold stock,
 * and ledger items with no master entry only while their balance is not zero.
 * Balances count rows dated up to today in India; `later` is what is dated after today (shown apart, not counted yet).
 */
async function stockItems(db: Db = pool) {
  const r = await db.query(`
    WITH bal AS (SELECT item_key, COALESCE(SUM(qty_delta) FILTER (WHERE entry_date <= ${TODAY_INDIA}), 0) AS b,
                        COALESCE(SUM(qty_delta) FILTER (WHERE entry_date > ${TODAY_INDIA}), 0) AS later
                   FROM stock_ledger GROUP BY item_key),
         m AS (SELECT id, kind, name, data, active,
                      CASE WHEN kind='material' THEN 'raw:'||id ELSE 'fg:'||id END AS item_key
                 FROM master_items WHERE kind IN ('material','product'))
    SELECT COALESCE(m.item_key, bal.item_key) AS item_key, m.id, m.name, m.data, m.active,
           COALESCE(bal.b, 0) AS balance, COALESCE(bal.later, 0) AS later
      FROM m FULL JOIN bal ON bal.item_key = m.item_key
     WHERE (m.id IS NOT NULL AND (m.active OR COALESCE(bal.b, 0) <> 0 OR COALESCE(bal.later, 0) <> 0))
        OR (m.id IS NULL AND (bal.b <> 0 OR bal.later <> 0))
     ORDER BY (COALESCE(m.item_key, bal.item_key) LIKE 'raw:%') DESC, m.name NULLS LAST, 1`);
  const lots = await stockLots(db);
  const fg = await fgLots(db); // finished goods: the production batches that hold them
  return r.rows.map((x) => {
    const known = x.id != null;
    const min = isBlank(x.data?.min_stock) || !Number.isFinite(Number(x.data.min_stock)) ? null : Number(x.data.min_stock);
    const balance = Number(x.balance);
    const own = lots.filter((l) => l.item_key === x.item_key).map(({ item_key, ...l }) => l);
    return {
      lots: own, // the intake lots that still hold some of this item, oldest first
      unassigned: round3(balance - own.reduce((s, l) => s + l.balance, 0)), // stock not tied to any lot
      // finished goods: the batches that hold some, oldest first, and the stock not tied to a batch (fgLots)
      batches: fg.get(x.item_key)?.batches ?? [],
      batch_unassigned: fg.get(x.item_key)?.unassigned ?? 0,
      item_key: x.item_key as string,
      group: String(x.item_key).startsWith('raw:') ? 'raw' : 'fg',
      id: x.id as number | null,
      name: known ? (x.name ?? `#${x.id}`) : `Unknown item (${x.item_key})`,
      unit: (x.data?.unit as string) ?? '',
      balance, // today's: rows dated up to today
      later: Number(x.later), // rows dated after today, not counted in the balance yet
      min_stock: min,
      low: min != null && balance <= min, // at or below the reorder level
      active: known ? x.active : null,
      known,
    };
  });
}

const REF_LABELS: Record<string, string> = { batches: 'Production batch', dispatches: 'Dispatch', daily_closings: 'Daily closing' };

// Where a ledger row came from, in words
function sourceOf(r: any): string {
  if (r.ref_table === INTAKE_REF) return `Intake: ${r.lot_name ?? r.lot_no ?? `#${r.ref_id}`}`;
  if (r.ref_table === 'batches') return `Production: ${r.batch_name ?? r.note ?? `#${r.ref_id}`}`; // the note holds the batch number
  // "Sale: SI-0003 · Sai Stores" (the invoice and customer as they are now)
  // with the batch it was taken from, when it carries one: "Sale: SI-0003 · Sai Stores · from 4 Dec 2026 · Batch 1"
  if (r.ref_table === SALE_REF) return `Sale: ${[r.sale_invoice, r.sale_customer, r.batch_name && `from ${r.batch_name}`].filter(Boolean).join(' · ') || `#${r.ref_id}`}`;
  if (r.ref_table) return `${REF_LABELS[r.ref_table] ?? r.ref_table}${r.ref_id != null ? ` #${r.ref_id}` : ''}`;
  // an adjustment made against a lot (or a batch of finished goods) says which one
  if (r.move_type === 'adjust' || r.move_type === 'damage') return `Stock adjustment${r.lot_name ? `: ${r.lot_name}` : r.batch_name ? `: ${r.batch_name}` : ''}`;
  return '';
}

export function stockRoutes(app: FastifyInstance) {
  app.get('/stock', async () => stockItems());

  // One item's movements, newest first, each with the balance after it.
  // The running balance covers the item's whole history (in stock-date order); from / to only limit what is listed.
  // ?limit= and ?after= (entry date_id of the last row) load the rows a page at a time (paging.ts): the answer then also
  // has next and total (rows within the dates; first page only). Without ?limit= the newest 1000 rows, as before.
  app.get('/stock/ledger', async (req) => {
    const { item_key, from, to } = req.query as any;
    const key = item_key ?? '';
    const limit = limitOf(req.query);
    const [afterDay, afterRow] = afterDayId(req.query);
    // the page is picked from the ledger alone (running balance over the whole history first), and only its rows
    // are then given their lot, batch and sale names
    const r = await pool.query(
      `WITH page AS MATERIALIZED (
         SELECT * FROM (
           SELECT l.*, SUM(l.qty_delta) OVER (ORDER BY l.entry_date, l.id) AS balance FROM stock_ledger l WHERE l.item_key=$1) x
          WHERE ($2::date IS NULL OR entry_date >= $2) AND ($3::date IS NULL OR entry_date <= $3)
            AND ($4::date IS NULL OR (entry_date, id) < ($4::date, $5::int))
          ORDER BY entry_date DESC, id DESC LIMIT $6)
       SELECT l.id, l.ts, l.entry_date, l.move_type, l.qty_delta, l.note, l.ref_table, l.ref_id, l.lot_id, l.batch_id, i.lot_no, ${LOT_NAME} AS lot_name,
              ${BATCH_NAME} AS batch_name, sa.invoice_no AS sale_invoice, sc.name AS sale_customer, l.balance,
              l.entry_date > ${TODAY_INDIA} AS later
         FROM page l
         LEFT JOIN intake i ON i.id = COALESCE(l.lot_id, CASE WHEN l.ref_table='${INTAKE_REF}' THEN l.ref_id END) ${LOT_JOINS}
         LEFT JOIN batches b ON b.id = COALESCE(l.batch_id, CASE WHEN l.ref_table='batches' THEN l.ref_id END)
         LEFT JOIN sales sa ON l.ref_table='${SALE_REF}' AND sa.id = l.ref_id
         LEFT JOIN master_items sc ON sc.id = sa.customer_id
        ORDER BY l.entry_date DESC, l.id DESC`,
      [key, from || null, to || null, afterDay, afterRow, limit == null ? 1000 : limit + 1],
    );
    const rows = r.rows.map((x) => ({ ...x, source: sourceOf(x) }));
    // a later page: only its rows (the item, opening and closing came with the first page)
    if (limit != null && afterDay != null) return { ...pageOf(rows, limit, (x: any) => `${x.entry_date}_${x.id}`, null), item: null };
    const t = await pool.query(
      `SELECT COALESCE(SUM(qty_delta) FILTER (WHERE $2::date IS NOT NULL AND entry_date < $2), 0) AS opening,
              COALESCE(SUM(qty_delta) FILTER (WHERE entry_date <= COALESCE($3::date, ${TODAY_INDIA})), 0) AS closing,
              COALESCE(SUM(qty_delta) FILTER (WHERE entry_date > ${TODAY_INDIA}), 0) AS later,
              count(*) FILTER (WHERE ($2::date IS NULL OR entry_date >= $2) AND ($3::date IS NULL OR entry_date <= $3)) AS listed
         FROM stock_ledger WHERE item_key=$1`,
      [key, from || null, to || null],
    );
    const item = (await stockItems()).find((i) => i.item_key === key)
      ?? { item_key: key, group: key.startsWith('raw:') ? 'raw' : 'fg', id: null, name: key ? `Unknown item (${key})` : 'No item',
           unit: '', balance: await balanceOf(pool, key), later: 0, min_stock: null, low: false, active: null, known: false,
           lots: [], unassigned: 0 };
    return {
      item,
      opening: Number(t.rows[0].opening), // balance before `from` (0 when there is no from date)
      closing: Number(t.rows[0].closing), // balance at the end of `to` (today's balance when there is no to date)
      later: Number(t.rows[0].later),     // rows dated after today, not in today's balance
      ...(limit == null ? { rows } : pageOf(rows, limit, (x: any) => `${x.entry_date}_${x.id}`, Number(t.rows[0].listed))),
    };
  });

  // One adjustment = one ledger row (a whole-item count: one per lot it touches). Nothing is required: with no item or
  // no quantity nothing is saved.
  // kind: add (+qty, adjust) | remove (-qty, adjust) | damage (-qty, damage) | empty (quantity as typed, adjust)
  //     | count (qty is what was counted; the row is the difference from what the system holds, adjust).
  // lot_id (optional) ties the row to an intake lot, so the lot breakdown stays right; a count then counts that lot.
  // A count compares with the stock dated up to the count's date (today when none). A count of the whole item (no lot)
  // of an item that has lots is split over them by splitCount (packages/shared), so the lots keep adding up to the item.
  // batch_id (optional, finished goods) ties it to a production batch the same way; a count then counts that batch.
  // Taking stock below zero is refused (409 INSUFFICIENT_STOCK) unless override: true; audit-logged.
  app.post('/stock/adjust', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    const override = b.override === true;
    b.qty = cleanNumber(b.qty); // "15 kg", "1,200" -> numbers
    if (!isBlank(b.qty) && typeof b.qty !== 'number') {
      return reply.code(400).send({ field: 'qty', error: `Quantity is not a number: "${b.qty}"` });
    }
    if (!isBlank(b.lot_id) && !Number.isInteger(Number(b.lot_id))) {
      return reply.code(400).send({ field: 'lot_id', error: `Lot is not a lot: "${b.lot_id}"` });
    }
    const lotId = isBlank(b.lot_id) ? null : Number(b.lot_id);
    if (!isBlank(b.batch_id) && !Number.isInteger(Number(b.batch_id))) {
      return reply.code(400).send({ field: 'batch_id', error: `Batch is not a batch: "${b.batch_id}"` });
    }
    const batchId = isBlank(b.batch_id) ? null : Number(b.batch_id);
    const count = b.kind === 'count';
    let qty = isBlank(b.qty) ? 0 : round3(Number(b.qty));
    if (b.kind === 'add') qty = Math.abs(qty);
    if (b.kind === 'remove' || b.kind === 'damage') qty = -Math.abs(qty);
    // a count of 0 is a real count; only an empty one is nothing
    if (isBlank(b.item_key) || (count ? isBlank(b.qty) : !qty)) {
      return { saved: false, message: 'Nothing saved: pick an item and enter a quantity.' };
    }
    const itemKey = String(b.item_key);
    const moveType = b.kind === 'damage' ? 'damage' : 'adjust';
    try {
      return await tx(async (c) => {
        const date = isBlank(b.date) ? null : String(b.date);
        const note = isBlank(b.reason) ? null : String(b.reason);
        // same lock postLedger takes, so the stock cannot move between reading it and writing
        await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [itemKey]);
        const before = await balanceOf(c, itemKey);
        let counted: number | null = null;
        let parts: { lot_id: number | null; qty: number }[] = [{ lot_id: lotId, qty }];
        if (count) {
          if (batchId != null) {
            // a finished good counted for one production batch: compared with what that batch holds
            const held = (await fgLots(c, { keys: [itemKey], all: true })).get(itemKey)?.batches.find((x) => x.batch_id === batchId)?.balance ?? 0;
            counted = qty;
            parts = [{ lot_id: lotId, qty: round3(qty - held) }].filter((p) => p.qty);
            if (!parts.length) return { saved: false, message: 'Nothing saved: the count matches the stock.' };
          } else {
            counted = qty;
            if (lotId != null) {
              const held = Number((await c.query(
                `SELECT COALESCE(SUM(qty_delta),0) AS b FROM stock_ledger
                  WHERE item_key=$1 AND lot_id=$2 AND entry_date <= COALESCE($3::date, ${TODAY_INDIA})`, [itemKey, lotId, date])).rows[0].b);
              parts = [{ lot_id: lotId, qty: round3(counted - held) }];
            } else {
              const held = await balanceOf(c, itemKey, date);
              const lots = await stockLots(c, date, itemKey);
              const loose = round3(held - lots.reduce((t, l) => t + l.balance, 0));
              parts = splitCount(counted - held, lots, loose);
            }
            parts = parts.filter((p) => p.qty);
            if (!parts.length) return { saved: false, message: 'Nothing saved: the count matches the stock.' };
          }
        }
        const rows: any[] = [];
        for (const p of parts) {
          const row = await postLedger(c, { itemKey, qty: p.qty, moveType, lotId: p.lot_id, batchId, note, entryDate: date }, override);
          rows.push(row);
        }
        const today = (await c.query(`SELECT ${TODAY_INDIA}::text AS d`)).rows[0].d as string;
        const later = rows[0].entry_date > today; // dated after today: counts from that day, not in today's stock
        const after = await balanceOf(c, itemKey);
        const total = round3(rows.reduce((t, r) => t + Number(r.qty_delta), 0));
        // "(override)" only when the override was what let it through (checked on the row's own day when it is later)
        const forced = override && (after < 0 || (later && (await balanceOf(c, itemKey, rows[0].entry_date)) < 0));
        let run = before; // today's balance before / after each row, for the audit log
        for (const row of rows) {
          const was = run;
          if (!later) run = round3(run + Number(row.qty_delta));
          await audit(c, undefined, forced ? `${moveType} (override)` : moveType, 'stock_ledger', row.id, { balance: was },
            { ...row, balance: run, ...(count ? { counted } : {}), ...(count && lotId == null && parts.length && (rows.length > 1 || row.lot_id != null) ? { split: true } : {}) });
        }
        return { saved: true, row: rows[0], rows, qty: total, balance_before: before, balance: after, later, override: forced };
      });
    } catch (e: any) {
      if (e?.code === '22007' || e?.code === '22008') return reply.code(400).send({ field: 'date', error: `Date is not a date: "${b.date}"` });
      throw e;
    }
  });
}
