// Master data: the lists other forms pick from. Nothing is required; an empty entry saves.
import type { FastifyInstance } from 'fastify';
import { ADMIN_KEYS, ADMIN_KINDS, cleanNumber } from '@oilstore/shared';
import { audit, insertRow, pool, tx, updateRow } from './db.js';
import { isAdmin } from './auth.js';

// What only an admin may change (dev-logins): the lists of the sales setup, prices and GST, and active / inactive.
const LABEL: Record<string, string> = { price: 'Prices', gst_pct: 'GST rates' };
/** The first price / GST key a manager is trying to set or change (compared as text; '' and missing are the same). */
function adminKey(sent: any, old: any = {}) {
  if (!sent || typeof sent !== 'object') return null;
  return ADMIN_KEYS.find((k) => k in sent && String(sent[k] ?? '') !== String(old?.[k] ?? '')) ?? null;
}

const blank = (v: any) => (v === '' || v === undefined ? null : v);
/** A name with the spaces around it taken off; only spaces = no name. Nothing else is changed or refused. */
const cleanName = (v: any) => blank(typeof v === 'string' ? v.trim() : v);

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

  app.post('/masters', async (req, reply) => {
    const b = (req.body ?? {}) as any;
    if (!isAdmin(req)) {
      if (ADMIN_KINDS.includes(b.kind)) return reply.code(403).send({ code: 'ADMIN_ONLY', error: 'Only an admin can add to this list.' });
      const k = adminKey(cleanData(b.data));
      if (k) return reply.code(403).send({ code: 'ADMIN_ONLY', field: k, error: `${LABEL[k]} are set by an admin.` });
    }
    return tx(async (c) => {
      const rec = await insertRow(c, 'master_items', { kind: blank(b.kind), name: cleanName(b.name), data: cleanData(b.data) });
      await audit(c, undefined, 'create', 'master_items', rec.id, null, rec);
      return rec;
    });
  });

  // Send only what changes: name, data and/or active.
  // `data` is merged into what is stored (stored || sent): keys not sent stay as they are now, so two people editing
  // different fields of one item at the same time both keep their change. A key sent as '' clears it ('' = not set).
  app.put('/masters/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const b = (req.body ?? {}) as any;
    return tx(async (c) => {
      const old = (await c.query(`SELECT * FROM master_items WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!old) return reply.code(404).send({ error: 'Master item not found' });
      if (!isAdmin(req)) {
        if (ADMIN_KINDS.includes(old.kind)) return reply.code(403).send({ code: 'ADMIN_ONLY', error: 'Only an admin can change this list.' });
        if ('active' in b && !!b.active !== old.active) {
          return reply.code(403).send({ code: 'ADMIN_ONLY', error: 'Only an admin can make items active or inactive.' });
        }
        const k = adminKey(cleanData(b.data), old.data);
        if (k) return reply.code(403).send({ code: 'ADMIN_ONLY', field: k, error: `${LABEL[k]} are set by an admin.` });
      }
      const row: Record<string, any> = {};
      if ('name' in b) row.name = cleanName(b.name);
      // the row is locked (FOR UPDATE) above, so this merge is the same as `data || patch` in SQL
      if (b.data && typeof b.data === 'object' && !Array.isArray(b.data)) row.data = { ...(old.data ?? {}), ...cleanData(b.data) };
      if ('active' in b) row.active = !!b.active;
      if (!Object.keys(row).length) return old; // nothing to change: no audit row
      const rec = await updateRow(c, 'master_items', id, row);
      await audit(c, undefined, 'update', 'master_items', id, old, rec);
      return rec;
    });
  });
}
