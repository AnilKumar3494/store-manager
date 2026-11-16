// Production reports. Read only: everything comes from the batches table and nothing is written.
// Every route takes ?from=YYYY-MM-DD&to=YYYY-MM-DD (both optional) and returns { rows, totals }.
import type { FastifyInstance } from 'fastify';
import { yieldPct } from '@oilstore/shared';
import { pool } from './db.js';
import { BATCH_NAME, DAY } from './production.js';
import { LOT_JOINS, LOT_NAME } from './intake.js';

const PERIOD = `($1::date IS NULL OR ${DAY} >= $1) AND ($2::date IS NULL OR ${DAY} <= $2)`;
const NEWEST = `ORDER BY ${DAY} DESC, b.id DESC`;

/** from / to of the request; anything that is not a date counts as "no limit". */
const period = (query: any) =>
  [query?.from, query?.to].map((v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? v : null));

/** Sum of one column over the rows; empty values count as nothing. */
const sum = (rows: any[], key: string) =>
  Math.round(rows.reduce((t, r) => t + (Number(r[key]) || 0), 0) * 1000) / 1000;

export function reportRoutes(app: FastifyInstance) {
  // Material issue register: what went into each batch
  app.get('/reports/issues', async (req) => {
    const { rows } = await pool.query(
      `SELECT b.id, ${DAY} AS day, b.batch_no, ${BATCH_NAME} AS batch_name, g.name AS ganuga_name, e.name AS employee_name, bl.name AS bull_name,
              m.name AS material_name, b.grade, i.lot_no, ${LOT_NAME} AS lot_name, b.input_qty_kg, b.input_moisture
         FROM batches b
         LEFT JOIN master_items g ON g.id=b.ganuga_id
         LEFT JOIN master_items e ON e.id=b.employee_id
         LEFT JOIN master_items bl ON bl.id=b.bull_id
         LEFT JOIN master_items m ON m.id=b.material_id
         LEFT JOIN intake i ON i.id=b.lot_id ${LOT_JOINS}
        WHERE ${PERIOD} ${NEWEST}`, period(req.query));
    return { rows, totals: { batches: rows.length, input_kg: sum(rows, 'input_qty_kg') } };
  });

  // Ganuga-wise consumption: one row per Ganuga, employee and bull
  app.get('/reports/ganuga', async (req) => {
    const r = await pool.query(
      `SELECT b.ganuga_id, b.employee_id, b.bull_id,
              g.name AS ganuga_name, e.name AS employee_name, bl.name AS bull_name,
              count(*)::int AS batches, SUM(b.input_qty_kg) AS input_kg, SUM(b.oil_litres) AS oil_litres,
              SUM(b.cake_kg) AS cake_kg, SUM(b.wastage_kg) AS wastage_kg, SUM(b.total_minutes)::int AS total_minutes
         FROM batches b
         LEFT JOIN master_items g ON g.id=b.ganuga_id
         LEFT JOIN master_items e ON e.id=b.employee_id
         LEFT JOIN master_items bl ON bl.id=b.bull_id
        WHERE ${PERIOD}
        GROUP BY b.ganuga_id, b.employee_id, b.bull_id, g.name, e.name, bl.name
        ORDER BY g.name NULLS LAST, e.name NULLS LAST, bl.name NULLS LAST`, period(req.query));
    const rows = r.rows.map((x) => ({ ...x, yield_pct: yieldPct(x.oil_litres, x.input_kg) }));
    const totals: Record<string, number | null> = {};
    for (const k of ['batches', 'input_kg', 'oil_litres', 'cake_kg', 'wastage_kg', 'total_minutes']) totals[k] = sum(rows, k);
    totals.yield_pct = yieldPct(totals.oil_litres, totals.input_kg);
    return { rows, totals };
  });

  // Daily oil and oil cake production: what came out of each batch
  app.get('/reports/output', async (req) => {
    const r = await pool.query(
      `SELECT b.id, ${DAY} AS day, b.batch_no, ${BATCH_NAME} AS batch_name, g.name AS ganuga_name, o.name AS oil_product_name, b.oil_litres,
              ck.name AS cake_product_name, b.cake_kg, b.input_qty_kg
         FROM batches b
         LEFT JOIN master_items g ON g.id=b.ganuga_id
         LEFT JOIN master_items o ON o.id=b.oil_product_id
         LEFT JOIN master_items ck ON ck.id=b.cake_product_id
        WHERE ${PERIOD} ${NEWEST}`, period(req.query));
    const rows = r.rows.map((x) => ({ ...x, yield_pct: yieldPct(x.oil_litres, x.input_qty_kg) }));
    const oil = sum(rows, 'oil_litres');
    return {
      rows,
      totals: { batches: rows.length, oil_litres: oil, cake_kg: sum(rows, 'cake_kg'), yield_pct: yieldPct(oil, sum(rows, 'input_qty_kg')) },
    };
  });

  // Wastage and damage entered on batches: only batches that have a figure or a reason
  app.get('/reports/wastage', async (req) => {
    const { rows } = await pool.query(
      `SELECT b.id, ${DAY} AS day, b.batch_no, ${BATCH_NAME} AS batch_name, g.name AS ganuga_name, m.name AS material_name,
              b.wastage_kg, b.damage_qty, b.damage_reason
         FROM batches b
         LEFT JOIN master_items g ON g.id=b.ganuga_id
         LEFT JOIN master_items m ON m.id=b.material_id
        WHERE ${PERIOD}
          AND (COALESCE(b.wastage_kg, 0) <> 0 OR COALESCE(b.damage_qty, 0) <> 0 OR COALESCE(btrim(b.damage_reason), '') <> '')
        ${NEWEST}`, period(req.query));
    return { rows, totals: { batches: rows.length, wastage_kg: sum(rows, 'wastage_kg'), damage_qty: sum(rows, 'damage_qty') } };
  });
}
