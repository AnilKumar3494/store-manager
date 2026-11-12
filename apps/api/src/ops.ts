// Domain operations. Every function runs inside a caller-provided transaction.
import type pg from 'pg';
import { audit, insertRow, pick, updateRow } from './db.js';
import { balanceOf, postLedger } from './ledger.js';
import { fgKey, rawKey } from '@oilstore/shared';

const num = (v: any): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

export const INWARD_COLS = [
  'purchase_date', 'invoice_no', 'material_id', 'material_type', 'grade', 'qty_kg', 'moisture_pct',
  'rate_per_kg', 'total_value', 'supplier_id', 'supplier_location', 'vehicle_no', 'gross_kg', 'tare_kg',
  'net_kg', 'quality_status', 'location_id', 'remarks',
];
export const INWARD_EDITABLE = [
  'purchase_date', 'invoice_no', 'material_type', 'grade', 'moisture_pct', 'rate_per_kg', 'total_value',
  'supplier_id', 'supplier_location', 'vehicle_no', 'location_id', 'remarks',
];

export async function createInward(c: pg.PoolClient, body: any, userId: number) {
  const row = pick(body, INWARD_COLS);
  const gross = num(row.gross_kg), tare = num(row.tare_kg);
  if (row.net_kg == null && gross != null && tare != null) row.net_kg = gross - tare;
  if (row.qty_kg == null && row.net_kg != null) row.qty_kg = row.net_kg;
  const qty = num(row.net_kg) ?? num(row.qty_kg);
  if (row.total_value == null && qty != null && num(row.rate_per_kg) != null) {
    row.total_value = +(qty * Number(row.rate_per_kg)).toFixed(2);
  }
  const seq = (await c.query(`SELECT nextval('lot_seq') AS n`)).rows[0].n;
  row.lot_no = `LOT-${String(seq).padStart(4, '0')}`;
  row.created_by = userId;
  const rec = await insertRow(c, 'inward', row);
  await audit(c, userId, 'create', 'inward', rec.id, null, rec);
  return maybePostInward(c, rec, userId);
}

/** Stock increases only for Accepted material, and only once. */
export async function maybePostInward(c: pg.PoolClient, rec: any, userId: number) {
  const qty = num(rec.net_kg) ?? num(rec.qty_kg);
  if (rec.posted || rec.quality_status !== 'Accepted' || rec.material_id == null || qty == null) return rec;
  await postLedger(c, {
    itemKey: rawKey(rec.material_id), qty, moveType: 'inward', refTable: 'inward', refId: rec.id,
    lotId: rec.id, note: rec.lot_no, userId, entryDate: rec.purchase_date,
  });
  return updateRow(c, 'inward', rec.id, { posted: true });
}

export const BATCH_INPUT_COLS = [
  'production_date', 'ganuga_id', 'employee_id', 'bull_id', 'lot_id', 'material_id', 'grade',
  'input_qty_kg', 'input_moisture', 'start_time', 'remarks',
];
export const BATCH_OUTPUT_COLS = [
  'start_time', 'end_time', 'oil_product_id', 'oil_litres', 'cake_product_id', 'cake_kg',
  'wastage_kg', 'damage_qty', 'damage_reason', 'remarks',
];

function minutesBetween(start?: string | null, end?: string | null): number | null {
  const p = (t?: string | null) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const a = p(start), b = p(end);
  if (a == null || b == null) return null;
  return b >= a ? b - a : b + 1440 - a;
}

/** Create a production batch and issue the raw material (reduces raw stock). */
export async function createBatch(c: pg.PoolClient, body: any, userId: number, allowNegative: boolean) {
  const row = pick(body, BATCH_INPUT_COLS);
  if (row.lot_id != null && row.material_id == null) {
    const lot = (await c.query(`SELECT material_id, grade FROM inward WHERE id=$1`, [row.lot_id])).rows[0];
    if (lot) { row.material_id = lot.material_id; row.grade ??= lot.grade; }
  }
  const seq = (await c.query(`SELECT nextval('batch_seq') AS n`)).rows[0].n;
  const d = (row.production_date ?? new Date().toISOString().slice(0, 10)).replaceAll('-', '');
  row.batch_no = `B-${d}-${String(seq).padStart(3, '0')}`;
  row.created_by = userId;
  const rec = await insertRow(c, 'batches', row);
  const qty = num(rec.input_qty_kg);
  if (rec.material_id != null && qty != null && qty !== 0) {
    await postLedger(c, {
      itemKey: rawKey(rec.material_id), qty: -qty, moveType: 'issue', refTable: 'batches', refId: rec.id,
      lotId: rec.lot_id, batchId: rec.id, note: rec.batch_no, userId, entryDate: rec.production_date,
    }, allowNegative);
  }
  await audit(c, userId, allowNegative ? 'create (override)' : 'create', 'batches', rec.id, null, rec);
  return rec;
}

/** Save output fields on a batch (does not touch stock). */
export async function saveBatchOutput(c: pg.PoolClient, id: number, body: any) {
  const row = pick(body, BATCH_OUTPUT_COLS);
  const cur = (await c.query(`SELECT start_time, end_time FROM batches WHERE id=$1`, [id])).rows[0];
  row.total_minutes = minutesBetween(row.start_time ?? cur?.start_time, row.end_time ?? cur?.end_time);
  return updateRow(c, 'batches', id, row);
}

/** Finished goods increase only when output is approved/posted. */
export async function postBatchOutput(c: pg.PoolClient, id: number, userId: number) {
  const b = (await c.query(`SELECT * FROM batches WHERE id=$1 FOR UPDATE`, [id])).rows[0];
  if (!b) throw new Error('Batch not found');
  if (b.output_status === 'posted') return b;
  if (b.oil_product_id != null && num(b.oil_litres)) {
    await postLedger(c, {
      itemKey: fgKey(b.oil_product_id), qty: Number(b.oil_litres), moveType: 'output',
      refTable: 'batches', refId: id, batchId: id, note: b.batch_no, userId, entryDate: b.production_date,
    });
  }
  if (b.cake_product_id != null && num(b.cake_kg)) {
    await postLedger(c, {
      itemKey: fgKey(b.cake_product_id), qty: Number(b.cake_kg), moveType: 'output',
      refTable: 'batches', refId: id, batchId: id, note: b.batch_no, userId, entryDate: b.production_date,
    });
  }
  const rec = await updateRow(c, 'batches', id, { output_status: 'posted' });
  await audit(c, userId, 'post output', 'batches', id, { output_status: b.output_status }, { output_status: 'posted' });
  return rec;
}

export const DISPATCH_COLS = [
  'sales_date', 'invoice_no', 'customer_id', 'product_id', 'channel', 'packaging_size', 'qty',
  'unit_price', 'discount', 'gst_rate', 'total_value', 'dispatch_date', 'delivery_details',
  'payment_status', 'remarks',
];

export async function createDispatch(c: pg.PoolClient, body: any, userId: number, allowNegative: boolean) {
  const row = pick(body, DISPATCH_COLS);
  const qty = num(row.qty), price = num(row.unit_price);
  if (row.total_value == null && qty != null && price != null) {
    const base = qty * price - (num(row.discount) ?? 0);
    row.total_value = +(base * (1 + (num(row.gst_rate) ?? 0) / 100)).toFixed(2);
  }
  row.created_by = userId;
  const rec = await insertRow(c, 'dispatches', row);
  if (rec.product_id != null && qty != null && qty !== 0) {
    await postLedger(c, {
      itemKey: fgKey(rec.product_id), qty: -qty, moveType: 'dispatch', refTable: 'dispatches', refId: rec.id,
      note: rec.invoice_no, userId, entryDate: rec.dispatch_date ?? rec.sales_date,
    }, allowNegative);
  }
  await audit(c, userId, allowNegative ? 'create (override)' : 'create', 'dispatches', rec.id, null, rec);
  return rec;
}

/** Damage / manual adjustment. qty is signed (negative removes stock). */
export async function postAdjustment(c: pg.PoolClient, p: any, userId: number) {
  const qty = Number(p.qty);
  if (!p.item_key || !qty) throw new Error('Item and quantity are needed to post an adjustment');
  await postLedger(c, {
    itemKey: p.item_key, qty, moveType: p.kind === 'damage' ? 'damage' : 'adjust',
    note: p.reason ?? null, userId, entryDate: p.date ?? null,
  });
}

/** Closing approval: variance (physical - book) is posted so the ledger matches the count. */
export async function postClosing(c: pg.PoolClient, closingId: number, userId: number) {
  const cl = (await c.query(`SELECT * FROM daily_closings WHERE id=$1 FOR UPDATE`, [closingId])).rows[0];
  for (const l of cl.lines as any[]) {
    const physical = num(l.physical), book = num(l.book);
    if (physical == null || book == null) continue;
    const delta = +(physical - book).toFixed(3);
    if (delta !== 0) {
      await postLedger(c, {
        itemKey: l.item_key, qty: delta, moveType: 'closing_adjust', refTable: 'daily_closings',
        refId: closingId, note: l.reason ?? 'Stock count variance', userId, entryDate: cl.closing_date,
      }, true);
    }
  }
}

export { balanceOf };
