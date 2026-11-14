// Stock: closing balances, movement history, and adjustment / damage entries.
// Closing stock is never stored; it is always the sum of an item's ledger rows.
import type { FastifyInstance } from 'fastify';
import { audit, pool, tx, type Db } from './db.js';
import { INTAKE_REF } from '@oilstore/shared';
import { balanceOf, postLedger } from './ledger.js';
import { LOT_JOINS, LOT_NAME } from './intake.js';

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const isBlank = (v: any) => v === null || v === undefined || String(v).trim() === '';

/**
 * Every raw material and product with its closing balance.
 * Shown: active master items (even at zero), inactive ones that still hold stock,
 * and ledger items with no master entry only while their balance is not zero.
 */
async function stockItems(db: Db = pool) {
  const r = await db.query(`
    WITH bal AS (SELECT item_key, SUM(qty_delta) AS b FROM stock_ledger GROUP BY item_key),
         m AS (SELECT id, kind, name, data, active,
                      CASE WHEN kind='material' THEN 'raw:'||id ELSE 'fg:'||id END AS item_key
                 FROM master_items WHERE kind IN ('material','product'))
    SELECT COALESCE(m.item_key, bal.item_key) AS item_key, m.id, m.name, m.data, m.active,
           COALESCE(bal.b, 0) AS balance
      FROM m FULL JOIN bal ON bal.item_key = m.item_key
     WHERE (m.id IS NOT NULL AND (m.active OR COALESCE(bal.b, 0) <> 0))
        OR (m.id IS NULL AND bal.b <> 0)
     ORDER BY (COALESCE(m.item_key, bal.item_key) LIKE 'raw:%') DESC, m.name NULLS LAST, 1`);
  return r.rows.map((x) => {
    const known = x.id != null;
    const min = isBlank(x.data?.min_stock) || !Number.isFinite(Number(x.data.min_stock)) ? null : Number(x.data.min_stock);
    const balance = Number(x.balance);
    return {
      item_key: x.item_key as string,
      group: String(x.item_key).startsWith('raw:') ? 'raw' : 'fg',
      id: x.id as number | null,
      name: known ? (x.name ?? `#${x.id}`) : `Unknown item (${x.item_key})`,
      unit: (x.data?.unit as string) ?? '',
      balance,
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
  if (r.ref_table === 'batches') return `Production ${r.note ?? `#${r.ref_id}`}`; // the note holds the batch number
  if (r.ref_table) return `${REF_LABELS[r.ref_table] ?? r.ref_table}${r.ref_id != null ? ` #${r.ref_id}` : ''}`;
  if (r.move_type === 'adjust' || r.move_type === 'damage') return 'Stock adjustment';
  return '';
}

export function stockRoutes(app: FastifyInstance) {
  app.get('/stock', async () => stockItems());

  // One item's movements, newest first, each with the balance after it.
  // The running balance covers the item's whole history (in stock-date order); from / to only limit what is listed.
  app.get('/stock/ledger', async (req) => {
    const { item_key, from, to } = req.query as any;
    const key = item_key ?? '';
    const r = await pool.query(
      `SELECT * FROM (
         SELECT l.id, l.ts, l.entry_date, l.move_type, l.qty_delta, l.note, l.ref_table, l.ref_id, i.lot_no, ${LOT_NAME} AS lot_name,
                SUM(l.qty_delta) OVER (ORDER BY l.entry_date, l.id) AS balance
           FROM stock_ledger l
           LEFT JOIN intake i ON l.ref_table='${INTAKE_REF}' AND i.id=l.ref_id ${LOT_JOINS}
          WHERE l.item_key=$1) x
        WHERE ($2::date IS NULL OR entry_date >= $2) AND ($3::date IS NULL OR entry_date <= $3)
        ORDER BY entry_date DESC, id DESC LIMIT 1000`,
      [key, from || null, to || null],
    );
    const t = await pool.query(
      `SELECT COALESCE(SUM(qty_delta) FILTER (WHERE $2::date IS NOT NULL AND entry_date < $2), 0) AS opening,
              COALESCE(SUM(qty_delta) FILTER (WHERE $3::date IS NULL OR entry_date <= $3), 0) AS closing
         FROM stock_ledger WHERE item_key=$1`,
      [key, from || null, to || null],
    );
    const item = (await stockItems()).find((i) => i.item_key === key)
      ?? { item_key: key, group: key.startsWith('raw:') ? 'raw' : 'fg', id: null, name: key ? `Unknown item (${key})` : 'No item',
           unit: '', balance: await balanceOf(pool, key), min_stock: null, low: false, active: null, known: false };
    return {
      item,
      opening: Number(t.rows[0].opening), // balance before `from` (0 when there is no from date)
      closing: Number(t.rows[0].closing), // balance at the end of `to` (today's balance when there is no to date)
      rows: r.rows.map((x) => ({ ...x, source: sourceOf(x) })),
    };
  });

  // One adjustment = one ledger row. Nothing is required: with no item or no quantity nothing is saved.
  // kind: add (+qty, adjust) | remove (-qty, adjust) | damage (-qty, damage) | empty (quantity as typed, adjust).
  // Taking stock below zero is refused (409 INSUFFICIENT_STOCK) unless override: true; audit-logged.
  app.post('/stock/adjust', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    const override = b.override === true;
    if (!isBlank(b.qty) && !Number.isFinite(Number(b.qty))) {
      return reply.code(400).send({ error: `Quantity is not a number: "${b.qty}"` });
    }
    let qty = isBlank(b.qty) ? 0 : round3(Number(b.qty));
    if (b.kind === 'add') qty = Math.abs(qty);
    if (b.kind === 'remove' || b.kind === 'damage') qty = -Math.abs(qty);
    if (isBlank(b.item_key) || !qty) {
      return { saved: false, message: 'Nothing saved: pick an item and enter a quantity.' };
    }
    const moveType = b.kind === 'damage' ? 'damage' : 'adjust';
    try {
      return await tx(async (c) => {
        const row = await postLedger(c, {
          itemKey: String(b.item_key), qty, moveType,
          note: isBlank(b.reason) ? null : String(b.reason), entryDate: isBlank(b.date) ? null : b.date,
        }, override);
        const after = await balanceOf(c, row.item_key);
        const before = round3(after - qty);
        // "(override)" only when the override was what let it through
        const forced = override && after < 0;
        await audit(c, undefined, forced ? `${moveType} (override)` : moveType, 'stock_ledger', row.id,
          { balance: before }, { ...row, balance: after });
        return { saved: true, row, balance_before: before, balance: after, override: forced };
      });
    } catch (e: any) {
      if (e?.code === '22007' || e?.code === '22008') return reply.code(400).send({ error: `Date is not a date: "${b.date}"` });
      throw e;
    }
  });
}
