// Traceability, read only: where a batch's oil and oil cake went (forward), and where a raw material lot went:
// the batches it was crushed in, and the customers who got their oil and oil cake (a recall list).
// Back from a sale to its batches, lots and suppliers is on GET /sales/:id (each line's `batches`).
// Only real links are shown: stock taken out without a batch (sales saved before batches were followed) is counted
// apart as "not linked", never guessed onto a customer.
import type { FastifyInstance } from 'fastify';
import { INTAKE_REF, SALE_REF } from '@oilstore/shared';
import { pool } from './db.js';
import { batchInfo, fgLots } from './fgLots.js';
import { LOT_JOINS, LOT_NAME } from './intake.js';
import { DAY as SALE_DAY } from './sales.js';

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const ITEM = `LEFT JOIN master_items m ON m.id::text = split_part(l.item_key, ':', 2)`;

/** The sales that took finished goods from these batches: one row per batch, product and sale, oldest first. */
async function salesOf(batchIds: number[]) {
  if (!batchIds.length) return [];
  const r = await pool.query(
    `SELECT l.batch_id, l.item_key, m.name AS product_name, m.data->>'unit' AS unit, l.ref_id AS sale_id, s.invoice_no,
            s.customer_id, c.name AS customer_name, ${SALE_DAY} AS day, -SUM(l.qty_delta) AS qty
       FROM stock_ledger l
       JOIN sales s ON s.id = l.ref_id
       LEFT JOIN master_items c ON c.id = s.customer_id ${ITEM}
      WHERE l.batch_id = ANY($1) AND l.ref_table = '${SALE_REF}' AND l.item_key LIKE 'fg:%'
      GROUP BY l.batch_id, l.item_key, m.name, m.data->>'unit', l.ref_id, s.invoice_no, s.customer_id, c.name, ${SALE_DAY}
     HAVING SUM(l.qty_delta) <> 0
      ORDER BY ${SALE_DAY}, l.ref_id`, [batchIds]);
  return r.rows.map((x) => ({ ...x, qty: r3(Number(x.qty)) }));
}

/**
 * Per product, what these batches made, sold (linked to a sale), adjusted, gave to stock moves not tied to a batch
 * (older: old sales and the like, oldest batches first), and still hold.
 */
async function productsOf(batchIds: number[]) {
  if (!batchIds.length) return [];
  const p = await pool.query(
    `SELECT l.item_key, m.name, m.data->>'unit' AS unit,
            COALESCE(SUM(l.qty_delta) FILTER (WHERE l.ref_table = '${SALE_REF}'), 0) AS sold,
            COALESCE(SUM(l.qty_delta) FILTER (WHERE l.ref_table IS NULL), 0) AS adjusted
       FROM stock_ledger l ${ITEM}
      WHERE l.batch_id = ANY($1) AND l.item_key LIKE 'fg:%'
      GROUP BY l.item_key, m.name, m.data->>'unit' ORDER BY m.name NULLS LAST, l.item_key`, [batchIds]);
  const lots = await fgLots(pool, { keys: p.rows.map((x) => x.item_key), all: true });
  return p.rows.map((x) => {
    const mine = (lots.get(x.item_key)?.batches ?? []).filter((b) => batchIds.includes(b.batch_id));
    const sum = (k: 'made' | 'older' | 'balance') => r3(mine.reduce((s, b) => s + b[k], 0));
    return {
      item_key: x.item_key, name: x.name, unit: x.unit ?? '', made: sum('made'), sold: r3(-Number(x.sold)),
      adjusted: r3(Number(x.adjusted)), older: sum('older'), balance: sum('balance'),
    };
  });
}

export function traceRoutes(app: FastifyInstance) {
  // A batch: its source lots (back), and per product what it made and where that went (forward)
  app.get('/trace/batch/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const batch = Number.isInteger(id) ? (await batchInfo(pool, [id])).get(id) : null;
    if (!batch) return reply.code(404).send({ error: 'Batch not found' });
    return { batch, products: await productsOf([id]), sales: await salesOf([id]) };
  });

  // A raw material lot (an intake entry): its stock, the batches it went into, and the customers who got their output
  app.get('/trace/lot/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const lot = Number.isInteger(id) ? (await pool.query(
      `SELECT i.id, i.lot_no, i.purchase_date, i.grade, i.quality_status, i.moisture_pct, i.rate_per_kg, i.material_id,
              lm.name AS material_name, i.supplier_id, ls.name AS supplier_name, ${LOT_NAME} AS lot_name
         FROM intake i ${LOT_JOINS} WHERE i.id = $1`, [id])).rows[0] : null;
    if (!lot) return reply.code(404).send({ error: 'Lot not found' });
    const raw = (await pool.query(
      `SELECT COALESCE(SUM(qty_delta) FILTER (WHERE ref_table = '${INTAKE_REF}'), 0) AS received,
              COALESCE(-SUM(qty_delta) FILTER (WHERE ref_table = 'batches'), 0) AS used,
              COALESCE(SUM(qty_delta) FILTER (WHERE ref_table IS NULL), 0) AS adjusted,
              COALESCE(SUM(qty_delta), 0) AS balance
         FROM stock_ledger WHERE lot_id = $1 AND item_key LIKE 'raw:%'`, [id])).rows[0];
    // the batches that took from it (their stock rows say how much), and batches that name it without any input yet
    const used = await pool.query(
      `SELECT ref_id AS batch_id, -SUM(qty_delta) AS kg FROM stock_ledger
        WHERE lot_id = $1 AND ref_table = 'batches' AND item_key LIKE 'raw:%' GROUP BY ref_id`, [id]);
    const named = await pool.query(
      `SELECT id FROM batches WHERE lot_id = $1
           OR (jsonb_typeof(extra_lots) = 'array' AND extra_lots @> jsonb_build_array(jsonb_build_object('lot_id', $1::int)))`, [id]);
    const kgOf = new Map(used.rows.map((u) => [Number(u.batch_id), r3(Number(u.kg))]));
    const ids = [...new Set([...kgOf.keys(), ...named.rows.map((n) => Number(n.id))])].filter((n) => kgOf.get(n) !== 0 || named.rows.some((x) => x.id === n));
    const info = await batchInfo(pool, ids);
    const batches = ids.map((b) => info.get(b)).filter(Boolean).map((b: any) => {
      const kg = kgOf.get(b.id) ?? 0;
      const input = Number(b.input_qty_kg) || 0;
      return { ...b, kg_from_lot: kg, share_pct: input ? Math.round((kg / input) * 1000) / 10 : null };
    }).sort((a: any, b: any) => String(a.day).localeCompare(String(b.day)) || a.id - b.id);
    const batchIds = batches.map((b: any) => b.id);
    const sales = await salesOf(batchIds);
    // who got it: per customer, the sales and how much of each product
    const customers = new Map<string, any>();
    for (const s of sales) {
      const k = String(s.customer_id ?? 'none');
      const c = customers.get(k) ?? { customer_id: s.customer_id, customer_name: s.customer_name, sales: new Set<number>(), products: new Map<string, any>() };
      c.sales.add(s.sale_id);
      const p = c.products.get(s.item_key) ?? { item_key: s.item_key, name: s.product_name, unit: s.unit ?? '', qty: 0 };
      p.qty = r3(p.qty + s.qty);
      c.products.set(s.item_key, p);
      customers.set(k, c);
    }
    return {
      lot,
      raw: Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, r3(Number(v))])),
      batches, sales,
      customers: [...customers.values()].map((c) => ({ ...c, sales: c.sales.size, products: [...c.products.values()] })),
      products: await productsOf(batchIds),
    };
  });
}
