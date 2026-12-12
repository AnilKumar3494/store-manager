// Dashboard figures for the charts. Read only: nothing is written. Both routes take ?from=YYYY-MM-DD&to=YYYY-MM-DD
// (both optional; anything that is not a date = no limit). Names come from master data; a missing one is null
// (the app shows "Not set"). No row limit.
// GET /dashboard/production: from the batches table, same day rule as production (DAY). Draft batches (nothing
// entered) are left out, as in Reports. Quantities are summed as entered on the batches, whether or not in stock.
// GET /dashboard/sales: from sales / sale_lines / sale_payments as the server stored them, through the same queries
// as the sales reports (salesReports.ts), so its figures match /sales/summary and /reports/sales/overview.
import type { FastifyInstance } from 'fastify';
import { yieldPct } from '@oilstore/shared';
import { pool } from './db.js';
import { BATCH_STATUS, DAY } from './production.js';
import { add, add0, groupBy, linesOf, receivedByMode, salesOf } from './salesReports.js';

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

/** Every day from a to z (YYYY-MM-DD), both included. */
function daysBetween(a: string, z: string) {
  const out: string[] = [];
  for (let d = new Date(`${a}T00:00:00Z`); d <= new Date(`${z}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}
/** Groups biggest value first (ties: by name, Not set last). */
const biggest = <T extends { value: number; name: string | null }>(rows: T[]) =>
  rows.sort((a, b) => b.value - a.value || String(a.name ?? '~').localeCompare(String(b.name ?? '~')));

export function dashboardRoutes(app: FastifyInstance) {
  // Sales: totals (as /sales/summary: not paid = Paid 0, Partial its balance never below 0, else the whole total;
  // paid = total - not paid), per day (value and sales; every day of the period, or from the first / to the last sale
  // when a side is open; empty days are zeros; none when the period has no sale), and shares, each { id, name, value,
  // ... } biggest first: products (the lines' amount with GST, so they add up to the total value minus the round-off),
  // customers and channels (each sale's total value), modes (the money received per payment type, from the payments
  // not removed; as Reports > Payments). A change waiting for review counts once approved. Litres and kg stay apart.
  app.get('/dashboard/sales', async (req) => {
    const [from, to] = period(req.query);
    const q = { from, to }; // every sale, final or not
    const [sales, lines, received] = await Promise.all([salesOf(q), linesOf(q), receivedByMode(q)]);
    const totals = {
      sales: sales.length, total_value: add0(sales, 'total_value'), paid: add0(sales, 'paid'), not_paid: add0(sales, 'not_paid'),
      gst_total: add0(sales, 'gst_total'), round_off: add0(sales, 'round_off'), litres: add(sales, 'litres', 3), kg: add(sales, 'kg', 3),
      received: add0(received, 'paid'),
    };
    const byDay = groupBy(sales, (s) => s.day);
    const known = [...byDay.keys()].sort();
    const days = !sales.length ? [] : daysBetween(from ?? known[0], to ?? known[known.length - 1]).map((day) => {
      const ss = byDay.get(day) ?? [];
      return { day, value: add0(ss, 'total_value'), sales: ss.length };
    });
    const products = biggest([...groupBy(lines, (l) => l.product_id)].map(([id, ls]) => ({
      id, name: ls[0].product_name ?? null, value: add0(ls, 'amount'), unit: ls[0].unit ?? null, qty: add(ls, 'qty', 3),
      sales: new Set(ls.map((l) => l.sale_id)).size,
    })));
    const share = (key: string, name: (ss: any[]) => string | null) => biggest([...groupBy(sales, (s) => s[key])].map(([id, ss]) => ({
      id, name: name(ss), value: add0(ss, 'total_value'), sales: ss.length,
    })));
    const customers = share('customer_id', (ss) => ss[0].customer_name ?? null);
    const channels = share('channel', (ss) => ss[0].channel ?? null);
    const modes = biggest(received.map((r) => ({ id: r.value, name: r.value, value: r.paid, sales: r.sales, payments: r.payments })));
    return { totals, days, products, customers, channels, modes };
  });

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
