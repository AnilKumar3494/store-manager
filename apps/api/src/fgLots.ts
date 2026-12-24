// Finished goods by batch. Every production batch's oil and oil cake is its own lot of finished goods: the stock rows
// of a product that carry the batch's id (its output, the sales taken from it, adjustments made against it).
// Rows written before sales carried a batch (old sales, the old dispatches, adjustments of the whole item) have no
// batch: they are taken off the oldest batches first when a batch's balance is worked out, so the batches still
// add up to the product's stock. Nothing is stored here; everything is read from the ledger when asked.
import type { Db } from './db.js';
import { pool } from './db.js';
import { SALE_REF, batchLots } from '@oilstore/shared';
import { DAY } from './production.js';
import { LOT_JOINS, LOT_NAME } from './intake.js';
import { TODAY_INDIA } from './ledger.js';

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Every batch with its name, "4 Dec 2026 · Batch 1" (its day, and its place among that day's batches in the order
 * they were entered: the same as BATCH_NAME in production.ts, worked out for all batches at once).
 */
const NAMED = `
  SELECT b.*, ${DAY} AS day,
         to_char(${DAY}, 'FMDD Mon YYYY') || ' · Batch ' || row_number() OVER (PARTITION BY ${DAY} ORDER BY b.id) AS batch_name
    FROM batches b`;

/** One batch's share of a finished good. */
export interface FgLot {
  batch_id: number;
  batch_no: string | null;
  batch_name: string | null;
  day: string | null;
  grade: string | null;
  quality_status: string | null; // Released | On hold | Rejected, null = not checked
  quality_note: string | null;
  lot_id: number | null;         // the batch's main source lot
  lot_name: string | null;
  supplier_name: string | null;  // of the main source lot
  more_lots: number;             // source lots besides the main one
  made: number;                  // what the batch put in
  older: number;                 // taken by stock moves not tied to a batch (old sales and the like), oldest batches first
  balance: number;               // what is left of it
}

/**
 * The batches that hold each finished good, oldest first, and the stock of it not tied to a batch.
 * `keys` limits it to some items (fg:<id>); `exceptSale` leaves that sale's own rows out (to work out a sale again).
 * `all`: every batch that ever held some, not only those with something left.
 * Returns Map item_key -> { batches, unassigned }.
 */
export async function fgLots(db: Db = pool, opts: { keys?: string[]; exceptSale?: number | null; all?: boolean } = {}) {
  const r = await db.query(
    `WITH bn AS (${NAMED}),
     s AS (
       SELECT l.item_key, l.batch_id, SUM(l.qty_delta) AS balance,
              COALESCE(SUM(l.qty_delta) FILTER (WHERE l.ref_table = 'batches' AND l.ref_id = l.batch_id), 0) AS made
         FROM stock_ledger l
        WHERE l.item_key LIKE 'fg:%' AND ($1::text[] IS NULL OR l.item_key = ANY($1))
          AND l.entry_date <= ${TODAY_INDIA} -- like the stock balances: rows dated after today count from that day
          AND ($2::int IS NULL OR l.ref_table IS DISTINCT FROM '${SALE_REF}' OR l.ref_id IS DISTINCT FROM $2)
        GROUP BY l.item_key, l.batch_id)
     SELECT s.*, bn.batch_no, bn.batch_name, bn.day, COALESCE(bn.grade, i.grade) AS grade, bn.quality_status, bn.quality_note, bn.lot_id,
            CASE WHEN jsonb_typeof(bn.extra_lots) = 'array' THEN jsonb_array_length(bn.extra_lots) ELSE 0 END AS more_lots,
            ${LOT_NAME} AS lot_name, ls.name AS supplier_name
       FROM s LEFT JOIN bn ON bn.id = s.batch_id
       LEFT JOIN intake i ON i.id = bn.lot_id ${LOT_JOINS}
      ORDER BY s.item_key, bn.day NULLS LAST, s.batch_id NULLS FIRST`,
    [opts.keys?.length ? opts.keys : null, opts.exceptSale ?? null]);

  const out = new Map<string, { batches: FgLot[]; unassigned: number }>();
  for (const x of r.rows) {
    const item = out.get(x.item_key) ?? { batches: [], unassigned: 0 };
    out.set(x.item_key, item);
    if (x.batch_id == null) { item.unassigned = r3(Number(x.balance)); continue; }
    item.batches.push({
      batch_id: x.batch_id, batch_no: x.batch_no, batch_name: x.batch_name, day: x.day, grade: x.grade,
      quality_status: x.quality_status, quality_note: x.quality_note, lot_id: x.lot_id, lot_name: x.lot_name,
      supplier_name: x.supplier_name, more_lots: Number(x.more_lots) || 0,
      made: r3(Number(x.made)), older: 0, balance: r3(Number(x.balance)),
    });
  }
  for (const item of out.values()) {
    // stock taken out without a batch comes off the oldest batches that still hold some
    if (item.unassigned < 0) {
      let need = -item.unassigned;
      for (const b of item.batches) {
        if (need <= 0) break;
        const t = r3(Math.min(Math.max(b.balance, 0), need));
        if (t > 0) { b.balance = r3(b.balance - t); b.older = t; need = r3(need - t); }
      }
      item.unassigned = r3(-need); // more taken out than the batches ever held
    }
    if (!opts.all) item.batches = item.batches.filter((b) => b.balance !== 0);
  }
  return out;
}

/** A source lot of a batch, as the trace views show it. */
export interface TraceLot {
  lot_id: number | null; kg: number; lot_no: string | null; lot_name: string | null; supplier_id: number | null;
  supplier_name: string | null; grade: string | null; quality_status: string | null; moisture_pct: number | null;
  rate_per_kg: number | null; purchase_date: string | null;
}

/**
 * What the trace views show of some batches: name, Ganuga, bull, employee, input, output, quality, and each source
 * lot with the kg it gave (main lot = the rest of the input) and its supplier, grade, intake quality and moisture.
 * Returns Map batch id -> info.
 */
export async function batchInfo(db: Db, ids: number[]) {
  const out = new Map<number, any>();
  const want = [...new Set(ids.filter((n) => Number.isInteger(n)))];
  if (!want.length) return out;
  const r = await db.query(
    `WITH bn AS (${NAMED})
     SELECT b.id, b.batch_no, b.batch_name, b.day, b.grade, b.lot_id, b.extra_lots, b.input_qty_kg, b.input_moisture,
            b.oil_litres, b.cake_kg, b.quality_status, b.quality_note, b.oil_product_id, b.cake_product_id,
            g.name AS ganuga_name, bl.name AS bull_name, e.name AS employee_name, m.name AS material_name,
            o.name AS oil_product_name, ck.name AS cake_product_name
       FROM bn b
       LEFT JOIN master_items g ON g.id = b.ganuga_id
       LEFT JOIN master_items bl ON bl.id = b.bull_id
       LEFT JOIN master_items e ON e.id = b.employee_id
       LEFT JOIN master_items m ON m.id = b.material_id
       LEFT JOIN master_items o ON o.id = b.oil_product_id
       LEFT JOIN master_items ck ON ck.id = b.cake_product_id
      WHERE b.id = ANY($1)`, [want]);
  const lotIds = new Set<number>();
  for (const b of r.rows) {
    b.lots = batchLots(b);
    for (const l of b.lots) if (l.lot_id != null) lotIds.add(l.lot_id);
  }
  const lots = new Map<number, any>();
  if (lotIds.size) {
    const lr = await db.query(
      `SELECT i.id, i.lot_no, ${LOT_NAME} AS lot_name, i.supplier_id, ls.name AS supplier_name, i.grade, i.quality_status,
              i.moisture_pct, i.rate_per_kg, i.purchase_date
         FROM intake i ${LOT_JOINS} WHERE i.id = ANY($1)`, [[...lotIds]]);
    for (const l of lr.rows) lots.set(l.id, l);
  }
  for (const b of r.rows) {
    const { extra_lots: _x, ...rest } = b;
    out.set(b.id, {
      ...rest,
      lots: b.lots.map((l: { lot_id: number | null; kg: number }): TraceLot => {
        const i = l.lot_id != null ? lots.get(l.lot_id) : null;
        return {
          lot_id: l.lot_id, kg: l.kg, lot_no: i?.lot_no ?? null, lot_name: i?.lot_name ?? null, supplier_id: i?.supplier_id ?? null,
          supplier_name: i?.supplier_name ?? null, grade: i?.grade ?? null, quality_status: i?.quality_status ?? null,
          moisture_pct: i?.moisture_pct ?? null, rate_per_kg: i?.rate_per_kg ?? null, purchase_date: i?.purchase_date ?? null,
        };
      }),
    });
  }
  return out;
}

/**
 * Sale lines with where their quantity came from: `batches` = [{ batch_id, qty, ...batchInfo }] from the line's
 * batch_split (batch_id null = stock not tied to a batch), and `batch_name` / `batch_no` of the batch picked.
 */
export async function withBatches(db: Db, lines: any[]) {
  const split = (l: any): { batch_id: number | null; qty: number }[] => (Array.isArray(l.batch_split) ? l.batch_split : []);
  const ids = lines.flatMap((l) => [...split(l).map((p) => p.batch_id), l.batch_id]).filter((n): n is number => n != null);
  const info = await batchInfo(db, ids.map(Number));
  return lines.map((l) => ({
    ...l,
    batch_no: l.batch_id != null ? info.get(Number(l.batch_id))?.batch_no ?? null : null,
    batch_name: l.batch_id != null ? info.get(Number(l.batch_id))?.batch_name ?? null : null,
    batches: split(l).map((p) => ({ ...(p.batch_id != null ? info.get(Number(p.batch_id)) : {}), batch_id: p.batch_id, qty: Number(p.qty) })),
  }));
}
