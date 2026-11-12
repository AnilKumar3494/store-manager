import type { FastifyInstance } from 'fastify';
import argon2 from 'argon2';
import { can, effectiveRole, fgKey, rawKey } from '@oilstore/shared';
import { audit, insertRow, pick, pool, tx, updateRow } from './db.js';
import { USER_NAME_SQL, requireAuth, requireCan } from './auth.js';
import { InsufficientStock } from './ledger.js';
import {
  INWARD_EDITABLE, createBatch, createDispatch, createInward, maybePostInward,
  postAdjustment, postBatchOutput, postClosing, saveBatchOutput,
} from './ops.js';

const dateFilter = (col: string, q: any, params: any[]) => {
  let sql = '';
  if (q.from) { params.push(q.from); sql += ` AND ${col} >= $${params.length}`; }
  if (q.to) { params.push(q.to); sql += ` AND ${col} <= $${params.length}`; }
  return sql;
};

export async function routes(app: FastifyInstance) {
  app.setErrorHandler((err: any, _req, reply) => {
    if (err instanceof InsufficientStock) {
      return reply.code(409).send({
        code: 'INSUFFICIENT_STOCK', error: err.message,
        available: err.available, requested: err.requested, item_key: err.itemKey,
      });
    }
    app.log.error(err);
    reply.code(err.statusCode ?? 500).send({ error: err.message ?? 'Server error' });
  });

  app.get('/health', async () => ({ ok: true }));

  // ---------------------------------------------------------------- auth
  app.post('/auth/login', async (req, reply) => {
    const { username, password } = (req.body as any) ?? {};
    const r = await pool.query(`SELECT * FROM users WHERE lower(username)=lower($1) AND active`, [username ?? '']);
    const u = r.rows[0];
    if (!u || !(await argon2.verify(u.password_hash, password ?? '').catch(() => false))) {
      return reply.code(401).send({ error: 'Wrong username or password' });
    }
    const token = app.jwt.sign(
      { id: u.id, username: u.username, name: u.name, role: u.role },
      { expiresIn: '7d' },
    );
    await audit(pool, u.id, 'login', 'users', u.id, null, null);
    // The client only ever sees the effective role, so super admin is never exposed.
    return { token, user: { id: u.id, username: u.username, name: u.name, role: effectiveRole(u.role) } };
  });

  app.get('/auth/me', { preHandler: requireAuth }, async (req) => {
    const u = req.user;
    return { id: u.id, username: u.username, name: u.name, role: effectiveRole(u.role) };
  });

  // ------------------------------------------------------------- masters
  app.get('/masters', { preHandler: requireAuth }, async (req) => {
    const { kind, all } = req.query as any;
    const r = await pool.query(
      `SELECT * FROM master_items WHERE ($1::text IS NULL OR kind=$1) AND ($2::boolean OR active) ORDER BY name`,
      [kind ?? null, all === '1'],
    );
    return r.rows;
  });

  app.post('/masters', { preHandler: requireCan('master.manage') }, async (req) => {
    const b = req.body as any;
    return tx(async (c) => {
      const rec = await insertRow(c, 'master_items', { kind: b.kind, name: b.name ?? null, data: b.data ?? {} });
      await audit(c, req.user.id, 'create', 'master_items', rec.id, null, rec);
      return rec;
    });
  });

  app.put('/masters/:id', { preHandler: requireCan('master.manage') }, async (req) => {
    const id = Number((req.params as any).id);
    const b = req.body as any;
    return tx(async (c) => {
      const old = (await c.query(`SELECT * FROM master_items WHERE id=$1`, [id])).rows[0];
      const rec = await updateRow(c, 'master_items', id, pick(b, ['name', 'data', 'active']));
      await audit(c, req.user.id, 'update', 'master_items', id, old, rec);
      return rec;
    });
  });

  // --------------------------------------------------------------- users
  app.get('/users', { preHandler: requireCan('users.manage') }, async () => {
    const r = await pool.query(
      `SELECT id, username, name, role, active, created_at FROM users WHERE role <> 'super_admin' ORDER BY id`,
    );
    return r.rows;
  });

  app.post('/users', { preHandler: requireCan('users.manage') }, async (req, reply) => {
    const b = req.body as any;
    if (!b.username || !b.password) return reply.code(400).send({ error: 'Username and password are needed' });
    const role = b.role === 'admin' ? 'admin' : 'store_manager';
    const hash = await argon2.hash(b.password);
    try {
      return await tx(async (c) => {
        const rec = await insertRow(c, 'users', { username: b.username, password_hash: hash, name: b.name ?? null, role });
        await audit(c, req.user.id, 'create', 'users', rec.id, null, { username: rec.username, role });
        const { password_hash, ...safe } = rec;
        return safe;
      });
    } catch (e: any) {
      if (e.code === '23505') return reply.code(409).send({ error: 'That username is already taken' });
      throw e;
    }
  });

  app.put('/users/:id', { preHandler: requireCan('users.manage') }, async (req, reply) => {
    const id = Number((req.params as any).id);
    const b = req.body as any;
    const row: any = pick(b, ['name', 'active']);
    if (b.role === 'admin' || b.role === 'store_manager') row.role = b.role;
    if (b.password) row.password_hash = await argon2.hash(b.password);
    return tx(async (c) => {
      const old = (await c.query(`SELECT id, username, name, role, active FROM users WHERE id=$1`, [id])).rows[0];
      if (!old || old.role === 'super_admin') return reply.code(404).send({ error: 'User not found' });
      const rec = await updateRow(c, 'users', id, row);
      await audit(c, req.user.id, b.password ? 'update (password)' : 'update', 'users', id, old, {
        name: rec.name, role: rec.role, active: rec.active,
      });
      const { password_hash, ...safe } = rec;
      return safe;
    });
  });

  // -------------------------------------------------------------- inward
  app.get('/inward', { preHandler: requireAuth }, async (req) => {
    const params: any[] = [];
    const where = dateFilter('i.purchase_date', req.query, params);
    const r = await pool.query(
      `SELECT i.*, m.name AS material_name, s.name AS supplier_name, l.name AS location_name
         FROM inward i
         LEFT JOIN master_items m ON m.id=i.material_id
         LEFT JOIN master_items s ON s.id=i.supplier_id
         LEFT JOIN master_items l ON l.id=i.location_id
        WHERE true ${where} ORDER BY i.id DESC LIMIT 500`, params);
    return r.rows;
  });

  app.post('/inward', { preHandler: requireCan('inward.create') }, async (req) =>
    tx((c) => createInward(c, req.body, req.user.id)));

  app.put('/inward/:id', { preHandler: requireCan('inward.edit') }, async (req) => {
    const id = Number((req.params as any).id);
    const b = req.body as any;
    return tx(async (c) => {
      const old = (await c.query(`SELECT * FROM inward WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      let rec = await updateRow(c, 'inward', id, pick(b, INWARD_EDITABLE));
      // Quality can change to Accepted later; that is what finally adds stock.
      if (b.quality_status && b.quality_status !== old.quality_status && !old.posted) {
        rec = await updateRow(c, 'inward', id, { quality_status: b.quality_status });
        rec = await maybePostInward(c, rec, req.user.id);
      }
      await audit(c, req.user.id, 'update', 'inward', id, old, rec);
      return rec;
    });
  });

  // ------------------------------------------------------------- batches
  app.get('/batches', { preHandler: requireAuth }, async (req) => {
    const params: any[] = [];
    const where = dateFilter('b.production_date', req.query, params);
    const r = await pool.query(
      `SELECT b.*, g.name AS ganuga_name, e.name AS employee_name, bu.name AS bull_name,
              m.name AS material_name, op.name AS oil_product_name, cp.name AS cake_product_name,
              i.lot_no
         FROM batches b
         LEFT JOIN master_items g ON g.id=b.ganuga_id
         LEFT JOIN master_items e ON e.id=b.employee_id
         LEFT JOIN master_items bu ON bu.id=b.bull_id
         LEFT JOIN master_items m ON m.id=b.material_id
         LEFT JOIN master_items op ON op.id=b.oil_product_id
         LEFT JOIN master_items cp ON cp.id=b.cake_product_id
         LEFT JOIN inward i ON i.id=b.lot_id
        WHERE true ${where} ORDER BY b.id DESC LIMIT 500`, params);
    return r.rows;
  });

  app.get('/batches/:id', { preHandler: requireAuth }, async (req, reply) => {
    const id = Number((req.params as any).id);
    const r = await pool.query(
      `SELECT b.*, g.name AS ganuga_name, e.name AS employee_name, bu.name AS bull_name,
              m.name AS material_name, op.name AS oil_product_name, cp.name AS cake_product_name,
              i.lot_no, s.name AS supplier_name
         FROM batches b
         LEFT JOIN master_items g ON g.id=b.ganuga_id
         LEFT JOIN master_items e ON e.id=b.employee_id
         LEFT JOIN master_items bu ON bu.id=b.bull_id
         LEFT JOIN master_items m ON m.id=b.material_id
         LEFT JOIN master_items op ON op.id=b.oil_product_id
         LEFT JOIN master_items cp ON cp.id=b.cake_product_id
         LEFT JOIN inward i ON i.id=b.lot_id
         LEFT JOIN master_items s ON s.id=i.supplier_id
        WHERE b.id=$1`, [id]);
    if (!r.rows[0]) return reply.code(404).send({ error: 'Batch not found' });
    return r.rows[0];
  });

  // Issue material to a Ganuga (creates the batch). Admin may pass override:true.
  app.post('/batches', { preHandler: requireCan('issue.create') }, async (req) => {
    const b = req.body as any;
    const override = !!b.override && can(req.user.role, 'override.approve');
    return tx((c) => createBatch(c, b, req.user.id, override));
  });

  // Save output. Admin posts it straight away; store manager's goes for approval.
  app.put('/batches/:id/output', { preHandler: requireCan('output.submit') }, async (req, reply) => {
    const id = Number((req.params as any).id);
    return tx(async (c) => {
      const cur = (await c.query(`SELECT * FROM batches WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!cur) return reply.code(404).send({ error: 'Batch not found' });
      if (cur.output_status === 'posted') return reply.code(409).send({ error: 'Output is already posted and locked' });
      let rec = await saveBatchOutput(c, id, req.body);
      if (can(req.user.role, 'output.post')) {
        rec = await postBatchOutput(c, id, req.user.id);
      } else {
        rec = await updateRow(c, 'batches', id, { output_status: 'pending' });
        await c.query(
          `UPDATE approvals SET status='rejected', note='Superseded by a newer submission', decided_at=now()
            WHERE type='output' AND ref_id=$1 AND status='pending'`, [id]);
        await insertRow(c, 'approvals', { type: 'output', ref_table: 'batches', ref_id: id, requested_by: req.user.id,
          payload: { batch_no: cur.batch_no } });
      }
      await audit(c, req.user.id, 'save output', 'batches', id, cur, rec);
      return rec;
    });
  });

  // ---------------------------------------------------------- dispatches
  app.get('/dispatches', { preHandler: requireAuth }, async (req) => {
    const params: any[] = [];
    const where = dateFilter('d.sales_date', req.query, params);
    const r = await pool.query(
      `SELECT d.*, c.name AS customer_name, p.name AS product_name
         FROM dispatches d
         LEFT JOIN master_items c ON c.id=d.customer_id
         LEFT JOIN master_items p ON p.id=d.product_id
        WHERE true ${where} ORDER BY d.id DESC LIMIT 500`, params);
    return r.rows;
  });

  app.post('/dispatches', { preHandler: requireCan('dispatch.create') }, async (req) => {
    const b = req.body as any;
    const override = !!b.override && can(req.user.role, 'override.approve');
    return tx((c) => createDispatch(c, b, req.user.id, override));
  });

  // --------------------------------------------------------------- stock
  async function stockItems() {
    const r = await pool.query(
      `SELECT m.id, m.kind, m.name, m.data,
              CASE WHEN m.kind='material' THEN 'raw:'||m.id ELSE 'fg:'||m.id END AS item_key,
              COALESCE((SELECT SUM(qty_delta) FROM stock_ledger s
                         WHERE s.item_key = CASE WHEN m.kind='material' THEN 'raw:'||m.id ELSE 'fg:'||m.id END),0) AS balance
         FROM master_items m
        WHERE m.kind IN ('material','product') AND m.active
        ORDER BY m.kind DESC, m.name`);
    return r.rows.map((x) => {
      const min = x.data?.min_stock != null && x.data.min_stock !== '' ? Number(x.data.min_stock) : null;
      return {
        item_key: x.item_key, id: x.id, kind: x.kind, name: x.name, unit: x.data?.unit ?? (x.kind === 'material' ? 'kg' : ''),
        balance: Number(x.balance), min_stock: min, low: min != null && Number(x.balance) <= min,
      };
    });
  }

  app.get('/stock', { preHandler: requireAuth }, async () => stockItems());

  app.get('/stock/ledger', { preHandler: requireAuth }, async (req) => {
    const { item_key, from, to } = req.query as any;
    const params: any[] = [item_key];
    let where = 'l.item_key=$1';
    if (from) { params.push(from); where += ` AND l.entry_date >= $${params.length}`; }
    if (to) { params.push(to); where += ` AND l.entry_date <= $${params.length}`; }
    const r = await pool.query(
      `SELECT l.id, l.ts, l.entry_date, l.qty_delta, l.move_type, l.note, ${USER_NAME_SQL('u')} AS user_name
         FROM stock_ledger l LEFT JOIN users u ON u.id=l.user_id
        WHERE ${where} ORDER BY l.id DESC LIMIT 300`, params);
    return r.rows;
  });

  app.get('/dashboard', { preHandler: requireAuth }, async () => {
    const items = await stockItems();
    const t = await pool.query(
      `SELECT
         (SELECT count(*) FROM inward WHERE purchase_date=current_date) AS inward_count,
         (SELECT COALESCE(SUM(COALESCE(net_kg,qty_kg)),0) FROM inward WHERE purchase_date=current_date AND posted) AS inward_kg,
         (SELECT COALESCE(SUM(input_qty_kg),0) FROM batches WHERE production_date=current_date) AS issued_kg,
         (SELECT count(*) FROM batches WHERE production_date=current_date) AS batch_count,
         (SELECT COALESCE(SUM(oil_litres),0) FROM batches WHERE production_date=current_date AND output_status='posted') AS oil_litres,
         (SELECT COALESCE(SUM(cake_kg),0) FROM batches WHERE production_date=current_date AND output_status='posted') AS cake_kg,
         (SELECT count(*) FROM dispatches WHERE COALESCE(dispatch_date,sales_date)=current_date) AS dispatch_count,
         (SELECT count(*) FROM approvals WHERE status='pending') AS pending_approvals`);
    return {
      raw: items.filter((i) => i.kind === 'material'),
      finished: items.filter((i) => i.kind === 'product'),
      low: items.filter((i) => i.low),
      today: t.rows[0],
    };
  });

  // ----------------------------------------------------------- approvals
  const approvalSelect = `
    SELECT a.*, ${USER_NAME_SQL('ru')} AS requested_by_name, ${USER_NAME_SQL('du')} AS decided_by_name
      FROM approvals a
      LEFT JOIN users ru ON ru.id=a.requested_by
      LEFT JOIN users du ON du.id=a.decided_by`;

  app.get('/approvals', { preHandler: requireAuth }, async (req) => {
    const { status, type } = req.query as any;
    const admin = can(req.user.role, 'adjust.approve');
    const r = await pool.query(
      `${approvalSelect}
        WHERE ($1::text IS NULL OR a.status=$1) AND ($2::text IS NULL OR a.type=$2)
          AND ($3::boolean OR a.requested_by=$4)
        ORDER BY a.id DESC LIMIT 300`,
      [status ?? null, type ?? null, admin, req.user.id]);
    return r.rows;
  });

  // Store manager requests: adjustment/damage, or an override of a blocked issue/dispatch.
  app.post('/approvals', { preHandler: requireCan('adjust.request') }, async (req, reply) => {
    const b = req.body as any;
    if (b.type !== 'adjustment' && b.type !== 'override') return reply.code(400).send({ error: 'Unknown request type' });
    return tx(async (c) => {
      const rec = await insertRow(c, 'approvals', {
        type: b.type, requested_by: req.user.id, payload: b.payload ?? {}, note: b.note ?? null,
      });
      await audit(c, req.user.id, 'request', 'approvals', rec.id, null, rec);
      // Admin requests are approved on the spot.
      if (can(req.user.role, 'adjust.approve')) return decide(c, rec.id, 'approved', req.user.id, null);
      return rec;
    });
  });

  async function decide(c: any, id: number, decision: 'approved' | 'rejected', userId: number, note: string | null) {
    const a = (await c.query(`SELECT * FROM approvals WHERE id=$1 FOR UPDATE`, [id])).rows[0];
    if (!a) throw Object.assign(new Error('Request not found'), { statusCode: 404 });
    if (a.status !== 'pending') throw Object.assign(new Error('Already decided'), { statusCode: 409 });
    if (decision === 'approved') {
      const p = a.payload ?? {};
      if (a.type === 'output') await postBatchOutput(c, a.ref_id, a.requested_by ?? userId);
      else if (a.type === 'adjustment') await postAdjustment(c, p, a.requested_by ?? userId);
      else if (a.type === 'closing') await postClosing(c, a.ref_id, userId);
      else if (a.type === 'override') {
        if (p.kind === 'issue') await createBatch(c, p.body, a.requested_by ?? userId, true);
        else if (p.kind === 'dispatch') await createDispatch(c, p.body, a.requested_by ?? userId, true);
      }
      if (a.type === 'closing') await c.query(`UPDATE daily_closings SET status='approved', approved_by=$2 WHERE id=$1`, [a.ref_id, userId]);
    } else {
      if (a.type === 'output') await c.query(`UPDATE batches SET output_status='rejected' WHERE id=$1`, [a.ref_id]);
      if (a.type === 'closing') await c.query(`UPDATE daily_closings SET status='rejected', approved_by=$2 WHERE id=$1`, [a.ref_id, userId]);
    }
    const rec = await updateRow(c, 'approvals', id, { status: decision, decided_by: userId, decided_at: new Date(), note });
    await audit(c, userId, decision, 'approvals', id, { status: 'pending' }, { status: decision, type: a.type });
    return rec;
  }

  app.post('/approvals/:id/decide', { preHandler: requireCan('adjust.approve') }, async (req) => {
    const id = Number((req.params as any).id);
    const { decision, note } = req.body as any;
    return tx((c) => decide(c, id, decision === 'rejected' ? 'rejected' : 'approved', req.user.id, note ?? null));
  });

  // -------------------------------------------------------- daily closing
  app.get('/closing/preview', { preHandler: requireAuth }, async (req) => {
    const date = (req.query as any).date ?? new Date().toISOString().slice(0, 10);
    const items = await stockItems();
    const r = await pool.query(
      `SELECT item_key,
              COALESCE(SUM(qty_delta) FILTER (WHERE entry_date < $1),0) AS opening,
              COALESCE(SUM(qty_delta) FILTER (WHERE entry_date = $1 AND qty_delta > 0),0) AS qty_in,
              COALESCE(SUM(qty_delta) FILTER (WHERE entry_date = $1 AND qty_delta < 0),0) AS qty_out,
              COALESCE(SUM(qty_delta) FILTER (WHERE entry_date <= $1),0) AS book
         FROM stock_ledger GROUP BY item_key`, [date]);
    const byKey = new Map(r.rows.map((x) => [x.item_key, x]));
    return items.map((i) => {
      const x: any = byKey.get(i.item_key);
      return {
        item_key: i.item_key, name: i.name, unit: i.unit,
        opening: Number(x?.opening ?? 0), qty_in: Number(x?.qty_in ?? 0),
        qty_out: Number(x?.qty_out ?? 0), book: Number(x?.book ?? 0),
      };
    });
  });

  app.get('/closings', { preHandler: requireAuth }, async () => {
    const r = await pool.query(
      `SELECT d.*, ${USER_NAME_SQL('u')} AS submitted_by_name FROM daily_closings d
         LEFT JOIN users u ON u.id=d.submitted_by ORDER BY d.id DESC LIMIT 100`);
    return r.rows;
  });

  app.post('/closings', { preHandler: requireCan('closing.submit') }, async (req) => {
    const b = req.body as any;
    return tx(async (c) => {
      const rec = await insertRow(c, 'daily_closings', {
        closing_date: b.closing_date ?? null, lines: JSON.stringify(b.lines ?? []),
        counted_by: b.counted_by ?? null, verified_by: b.verified_by ?? null,
        remarks: b.remarks ?? null, submitted_by: req.user.id,
      });
      const ap = await insertRow(c, 'approvals', {
        type: 'closing', ref_table: 'daily_closings', ref_id: rec.id, requested_by: req.user.id,
        payload: { closing_date: rec.closing_date },
      });
      await audit(c, req.user.id, 'submit', 'daily_closings', rec.id, null, { closing_date: rec.closing_date });
      if (can(req.user.role, 'closing.approve')) await decide(c, ap.id, 'approved', req.user.id, null);
      return (await c.query(`SELECT * FROM daily_closings WHERE id=$1`, [rec.id])).rows[0];
    });
  });

  // ------------------------------------------------------------- reports
  app.get('/reports/ganuga', { preHandler: requireAuth }, async (req) => {
    const params: any[] = [];
    const where = dateFilter('b.production_date', req.query, params);
    const r = await pool.query(
      `SELECT g.name AS ganuga_name, e.name AS employee_name, bu.name AS bull_name,
              count(*) AS batches, COALESCE(SUM(b.input_qty_kg),0) AS input_kg,
              COALESCE(SUM(b.oil_litres) FILTER (WHERE b.output_status='posted'),0) AS oil_litres,
              COALESCE(SUM(b.cake_kg) FILTER (WHERE b.output_status='posted'),0) AS cake_kg,
              COALESCE(SUM(b.wastage_kg),0) AS wastage_kg
         FROM batches b
         LEFT JOIN master_items g ON g.id=b.ganuga_id
         LEFT JOIN master_items e ON e.id=b.employee_id
         LEFT JOIN master_items bu ON bu.id=b.bull_id
        WHERE true ${where}
        GROUP BY g.name, e.name, bu.name ORDER BY g.name`, params);
    return r.rows;
  });

  // --------------------------------------------------------------- audit
  app.get('/audit', { preHandler: requireCan('audit.view') }, async () => {
    const r = await pool.query(
      `SELECT a.id, a.ts, a.action, a.entity, a.entity_id, a.old_value, a.new_value,
              ${USER_NAME_SQL('u')} AS user_name
         FROM audit_log a LEFT JOIN users u ON u.id=a.user_id
        ORDER BY a.id DESC LIMIT 300`);
    return r.rows;
  });
}
