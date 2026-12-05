// Dashboard figures for the production charts. Read only: everything comes from the batches table and nothing is written.
// GET /dashboard/production?from=YYYY-MM-DD&to=YYYY-MM-DD (both optional; anything that is not a date = no limit).
// Same day rule as production (DAY). Draft batches (nothing entered) are left out, as in Reports.
// Quantities are summed as entered on the batches, whether or not they are in stock.
// Names come from master data; a missing one is null (the app shows "Not set"). No row limit.
import type { FastifyInstance } from 'fastify';
import { yieldPct } from '@oilstore/shared';
import { pool } from './db.js';
import { BATCH_STATUS, DAY } from './production.js';

const PERIOD = `($1::date IS NULL OR ${DAY} >= $1) AND ($2::date IS NULL OR ${DAY} <= $2) AND ${BATCH_STATUS} <> 'draft'`;

const period = (query: any) =>
  [query?.from, query?.to].map((v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? v : null));

/**
 * One share per item: SUM(value) over the period's batches, grouped by the master item in idCol, biggest first.
 * value is a batches column, or any SQL over b (e.g. hours from total_minutes); batches where it is empty are left out.
 */
const shareOf = (idCol: string, value: string, args: any[]) => pool.query(
  `SELECT b.${idCol} AS id, m.name, SUM(${value}) AS value, count(*)::int AS batches
     FROM batches b LEFT JOIN master_items m ON m.id=b.${idCol}
    WHERE ${PERIOD} AND ${value} IS NOT NULL
    GROUP BY b.${idCol}, m.name ORDER BY SUM(${value}) DESC, m.name NULLS LAST`, args).then((r) => r.rows);

const HOURS = `(NULLIF(b.total_minutes, 0) / 60.0)`;

export function dashboardRoutes(app: FastifyInstance) {
  app.get('/dashboard/production', async (req) => {
    const args = period(req.query);
    const t = (await pool.query(
      `SELECT count(*)::int AS batches, SUM(b.input_qty_kg) AS input_kg, SUM(b.oil_litres) AS oil_litres,
              SUM(b.cake_kg) AS cake_kg, SUM(b.wastage_kg) AS wastage_kg, COALESCE(SUM(b.total_minutes), 0)::int AS total_minutes
         FROM batches b WHERE ${PERIOD}`, args)).rows[0];
    const [oils, materials, ganugas, bulls, bull_hours] = await Promise.all([
      shareOf('oil_product_id', 'b.oil_litres', args), // oil litres per oil product
      shareOf('material_id', 'b.input_qty_kg', args), // input kg per raw material
      shareOf('ganuga_id', 'b.oil_litres', args), // oil litres per Ganuga
      shareOf('bull_id', 'b.oil_litres', args), // oil litres per bull
      shareOf('bull_id', HOURS, args), // hours worked per bull (batches with a start and end time)
    ]);
    // per day, from the first to the last day of the period (or of the batches, when a side is open),
    // with days that have no batch as zero
    const days = (await pool.query(
      `WITH d AS (SELECT ${DAY} AS day, b.input_qty_kg, b.oil_litres FROM batches b WHERE ${PERIOD}),
            span AS (SELECT COALESCE($1::date, MIN(day)) AS a, COALESCE($2::date, MAX(day)) AS z FROM d)
       SELECT to_char(g.day, 'YYYY-MM-DD') AS day,
              COALESCE(SUM(d.input_qty_kg), 0) AS input_kg, COALESCE(SUM(d.oil_litres), 0) AS oil_litres,
              count(d.day)::int AS batches
         FROM span, generate_series(span.a, span.z, interval '1 day') AS g(day)
         LEFT JOIN d ON d.day = g.day::date
        WHERE EXISTS (SELECT 1 FROM d)
        GROUP BY g.day ORDER BY g.day`, args)).rows;
    return {
      totals: { ...t, yield_pct: yieldPct(t.oil_litres, t.input_kg) },
      oils, materials, ganugas, bulls, bull_hours, days,
    };
  });
}
