// Mock data for testing. Safe to re-run: wipes data tables first (ledger is truncated, which is fine for dev).
import 'dotenv/config';
import argon2 from 'argon2';
import { pool, tx } from '../db.js';
import { createBatch, createDispatch, createInward, postBatchOutput, saveBatchOutput } from '../ops.js';
import { postLedger } from '../ledger.js';

await pool.query(`
  TRUNCATE users, master_items, inward, batches, dispatches, stock_ledger, approvals, daily_closings, audit_log
  RESTART IDENTITY;
  ALTER SEQUENCE batch_seq RESTART; ALTER SEQUENCE lot_seq RESTART;`);

const users = [
  ['dev', 'dev123', 'Developer', 'super_admin'],
  ['admin', 'admin123', 'Owner', 'admin'],
  ['store', 'store123', 'Ravi (Store Manager)', 'store_manager'],
];
for (const [u, p, n, r] of users) {
  await pool.query(`INSERT INTO users (username,password_hash,name,role) VALUES ($1,$2,$3,$4)`, [u, await argon2.hash(p), n, r]);
}

const ids: Record<string, number> = {};
async function master(kind: string, name: string, data: any = {}) {
  const r = await pool.query(`INSERT INTO master_items (kind,name,data) VALUES ($1,$2,$3) RETURNING id`, [kind, name, data]);
  ids[`${kind}:${name}`] = r.rows[0].id;
  return r.rows[0].id as number;
}

await master('material', 'Groundnut', { unit: 'kg', min_stock: 500 });
await master('material', 'Sesame', { unit: 'kg', min_stock: 300 });
await master('material', 'Coconut (copra)', { unit: 'kg', min_stock: 300 });
await master('supplier', 'Sri Lakshmi Traders', { location: 'Guntur' });
await master('supplier', 'Venkat Agro', { location: 'Kurnool' });
await master('supplier', 'Ramesh Farms', { location: 'Nellore' });
for (let i = 1; i <= 4; i++) await master('ganuga', `Ganuga ${i}`);
await master('employee', 'Suresh');
await master('employee', 'Mahesh');
await master('employee', 'Nagaraju');
await master('bull', 'Raja');
await master('bull', 'Bheem');
await master('bull', 'Shankar');
await master('customer', 'Retail counter');
await master('customer', 'Sai Stores', { location: 'Hyderabad' });
await master('customer', 'Green Basket (online)');
await master('product', 'Groundnut oil', { unit: 'litre', min_stock: 50 });
await master('product', 'Sesame oil', { unit: 'litre', min_stock: 50 });
await master('product', 'Coconut oil', { unit: 'litre', min_stock: 50 });
await master('product', 'Groundnut oil cake', { unit: 'kg', min_stock: 100 });
await master('product', 'Sesame oil cake', { unit: 'kg' });
await master('product', 'Coconut oil cake', { unit: 'kg' });
await master('location', 'Warehouse A');
await master('location', 'Warehouse B');
await master('location', 'Oil tank 1');

const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

await tx(async (c) => {
  const store = 3;
  const lot = async (mat: string, sup: string, kg: number, rate: number, date: string, quality = 'Accepted') =>
    createInward(c, {
      purchase_date: date, invoice_no: `INV-${Math.floor(Math.random() * 9000 + 1000)}`,
      material_id: ids[`material:${mat}`], material_type: 'Seed', grade: 'A', moisture_pct: 7.5,
      rate_per_kg: rate, supplier_id: ids[`supplier:${sup}`], supplier_location: 'Village',
      vehicle_no: 'AP 39 TB 1234', gross_kg: kg + 120, tare_kg: 120, quality_status: quality,
      location_id: ids['location:Warehouse A'],
    }, store);

  const g = await lot('Groundnut', 'Sri Lakshmi Traders', 2500, 78, daysAgo(5));
  const s = await lot('Sesame', 'Venkat Agro', 1200, 130, daysAgo(4));
  await lot('Coconut (copra)', 'Ramesh Farms', 600, 150, daysAgo(3));
  await lot('Groundnut', 'Venkat Agro', 800, 80, today, 'Pending'); // does not add stock yet

  const b1 = await createBatch(c, {
    production_date: daysAgo(3), ganuga_id: ids['ganuga:Ganuga 1'], employee_id: ids['employee:Suresh'],
    bull_id: ids['bull:Raja'], lot_id: g.id, input_qty_kg: 300, input_moisture: 7, start_time: '08:00',
  }, store, false);
  await saveBatchOutput(c, b1.id, {
    end_time: '12:30', oil_product_id: ids['product:Groundnut oil'], oil_litres: 110,
    cake_product_id: ids['product:Groundnut oil cake'], cake_kg: 175, wastage_kg: 15,
  });
  await postBatchOutput(c, b1.id, 2);

  const b2 = await createBatch(c, {
    production_date: daysAgo(1), ganuga_id: ids['ganuga:Ganuga 2'], employee_id: ids['employee:Mahesh'],
    bull_id: ids['bull:Bheem'], lot_id: s.id, input_qty_kg: 200, start_time: '09:00',
  }, store, false);
  await saveBatchOutput(c, b2.id, {
    end_time: '13:00', oil_product_id: ids['product:Sesame oil'], oil_litres: 78,
    cake_product_id: ids['product:Sesame oil cake'], cake_kg: 110, wastage_kg: 8,
  });
  await c.query(`UPDATE batches SET output_status='pending' WHERE id=$1`, [b2.id]);
  await c.query(`INSERT INTO approvals (type, ref_table, ref_id, requested_by, payload) VALUES ('output','batches',$1,$2,$3)`,
    [b2.id, store, { batch_no: b2.batch_no }]);

  await createDispatch(c, {
    sales_date: daysAgo(2), invoice_no: 'SI-0001', customer_id: ids['customer:Sai Stores'],
    product_id: ids['product:Groundnut oil'], channel: 'Wholesale', packaging_size: '5 litres', qty: 40,
    unit_price: 190, gst_rate: 5, dispatch_date: daysAgo(2), payment_status: 'Paid',
  }, store, false);
  await createDispatch(c, {
    sales_date: today, invoice_no: 'SI-0002', customer_id: ids['customer:Retail counter'],
    product_id: ids['product:Groundnut oil'], channel: 'Offline', packaging_size: '1 litre', qty: 15,
    unit_price: 210, gst_rate: 5, dispatch_date: today, payment_status: 'Unpaid',
  }, store, false);

  await postLedger(c, { itemKey: `fg:${ids['product:Groundnut oil']}`, qty: -3, moveType: 'damage', note: 'Bottle leakage', userId: 2 });
});

console.log('seeded. logins: admin/admin123, store/store123, dev/dev123 (hidden super admin)');
await pool.end();
