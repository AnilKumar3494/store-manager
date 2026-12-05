// Master data: the lists other forms pick from. Nothing is required; an empty entry saves.
import type { FastifyInstance } from 'fastify';
import { cleanNumber } from '@oilstore/shared';
import { audit, insertRow, pool, tx, updateRow } from './db.js';

const blank = (v: any) => (v === '' || v === undefined ? null : v);

// Number fields kept in data: "₹1,200" or "50 kg" is stored as plain "1200" / "50". Anything else is kept as typed.
const DATA_NUMBERS = ['price', 'min_stock', 'gst_pct', 'pct', 'amount'];
function cleanData(data: any) {
  if (!data || typeof data !== 'object') return data ?? {};
  const out = { ...data };
  for (const k of DATA_NUMBERS) {
    const n = cleanNumber(out[k]);
    if (typeof n === 'number' && typeof out[k] === 'string') out[k] = String(n);
  }
  return out;
}

export function masterRoutes(app: FastifyInstance) {
  // ?kind=supplier limits to one list; ?all=1 also returns inactive items
  app.get('/masters', async (req) => {
    const { kind, all } = req.query as any;
    const r = await pool.query(
      `SELECT * FROM master_items WHERE ($1::text IS NULL OR kind=$1) AND ($2::boolean OR active) ORDER BY name, id`,
      [kind ?? null, all === '1'],
    );
    return r.rows;
  });

  app.post('/masters', async (req) => {
    const b = (req.body ?? {}) as any;
    return tx(async (c) => {
      const rec = await insertRow(c, 'master_items', { kind: blank(b.kind), name: blank(b.name), data: cleanData(b.data) });
      await audit(c, undefined, 'create', 'master_items', rec.id, null, rec);
      return rec;
    });
  });

  // Send only what changes: name, data and/or active
  app.put('/masters/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const b = (req.body ?? {}) as any;
    return tx(async (c) => {
      const old = (await c.query(`SELECT * FROM master_items WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!old) return reply.code(404).send({ error: 'Master item not found' });
      const row: Record<string, any> = {};
      if ('name' in b) row.name = blank(b.name);
      if ('data' in b) row.data = cleanData(b.data);
      if ('active' in b) row.active = !!b.active;
      const rec = await updateRow(c, 'master_items', id, row);
      await audit(c, undefined, 'update', 'master_items', id, old, rec);
      return rec;
    });
  });
}
