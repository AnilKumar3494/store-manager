// Changes waiting for an admin: a change to a finalised record is kept in change_requests and applied only when
// approved. Sales use it now; another kind of record joins by adding its entry to APPLY and NAME.
// No logins yet: anyone who opens Approvals can decide. Every decision is audit-logged.
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { audit, pool, tx, updateRow } from './db.js';
import { updateSale } from './sales.js';

/** How an approved change is saved, per entity. `allowNegative`: the admin chose "Approve anyway". */
const APPLY: Record<string, (c: pg.PoolClient, id: number, changes: any, requestId: number, allowNegative: boolean) => Promise<any>> = {
  sales: (c, id, changes, requestId, allowNegative) => updateSale(c, id, changes, { approved: requestId, allowNegative }),
};

/** The record's name for the list: SQL giving `record_name` for a request r. */
const NAME = `CASE r.entity WHEN 'sales' THEN
    (SELECT concat_ws(' · ', s.invoice_no, c.name) FROM sales s LEFT JOIN master_items c ON c.id = s.customer_id WHERE s.id = r.entity_id)
  END`;

const STATUSES = ['pending', 'approved', 'rejected', 'replaced'];

export function reviewRoutes(app: FastifyInstance) {
  // ?status=pending|approved|rejected|replaced (anything else = all), ?entity=sales, ?entity_id=; newest first.
  // counts: per status, whatever ?status= is (for the filter chips).
  app.get('/reviews', async (req) => {
    const q = req.query as any;
    const status = STATUSES.includes(q?.status) ? q.status : null;
    const entity = typeof q?.entity === 'string' && q.entity ? q.entity : null;
    const entityId = /^\d+$/.test(String(q?.entity_id ?? '')) ? Number(q.entity_id) : null;
    const rows = (await pool.query(
      `SELECT r.*, ${NAME} AS record_name,
              (SELECT COALESCE(u.name, u.username) FROM users u WHERE u.id = r.requested_by) AS requested_by_name,
              (SELECT COALESCE(u.name, u.username) FROM users u WHERE u.id = r.decided_by) AS decided_by_name
         FROM change_requests r
        WHERE ($1::text IS NULL OR r.status = $1) AND ($2::text IS NULL OR r.entity = $2) AND ($3::int IS NULL OR r.entity_id = $3)
        ORDER BY r.id DESC LIMIT 500`, [status, entity, entityId])).rows;
    const counts: Record<string, number> = { all: 0, pending: 0, approved: 0, rejected: 0, replaced: 0 };
    for (const c of (await pool.query(
      `SELECT status, count(*)::int AS n FROM change_requests r
        WHERE ($1::text IS NULL OR r.entity = $1) AND ($2::int IS NULL OR r.entity_id = $2) GROUP BY status`, [entity, entityId])).rows) {
      counts[c.status] = c.n;
      counts.all += c.n;
    }
    return { rows, counts };
  });

  /** Load a request that is still waiting, for update; else send the reason it cannot be decided. */
  const waiting = async (c: pg.PoolClient, id: number) => {
    const r = Number.isInteger(id) ? (await c.query(`SELECT * FROM change_requests WHERE id=$1 FOR UPDATE`, [id])).rows[0] : null;
    if (!r) return { status: 404, error: 'Request not found' };
    if (r.status !== 'pending') return { status: 409, error: `This request was already ${r.status}.` };
    return { r };
  };

  // Apply the change and mark it approved. Body: { note, override } (override: stock may go below zero; without it a
  // shortage is refused with 409 INSUFFICIENT_STOCK and nothing changes).
  app.post('/reviews/:id/approve', async (req, reply) => {
    const id = Number((req.params as any).id);
    const body = (req.body ?? {}) as any;
    return tx(async (c) => {
      const w = await waiting(c, id);
      if (!w.r) return reply.code(w.status!).send({ error: w.error });
      const apply = APPLY[w.r.entity];
      if (!apply) return reply.code(400).send({ error: `Changes to ${w.r.entity} cannot be applied yet.` });
      const record = await apply(c, w.r.entity_id, w.r.changes, w.r.id, body.override === true);
      const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;
      const rec = await updateRow(c, 'change_requests', w.r.id, { status: 'approved', decided_at: new Date(), decision_note: note });
      await audit(c, undefined, body.override === true ? 'approve (override)' : 'approve', 'change_requests', w.r.id,
        { status: 'pending' }, { status: 'approved', note });
      return { ...rec, record };
    });
  });

  // Mark it rejected; the record is left as it is. Body: { note }.
  app.post('/reviews/:id/reject', async (req, reply) => {
    const id = Number((req.params as any).id);
    const body = (req.body ?? {}) as any;
    return tx(async (c) => {
      const w = await waiting(c, id);
      if (!w.r) return reply.code(w.status!).send({ error: w.error });
      const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;
      const rec = await updateRow(c, 'change_requests', w.r.id, { status: 'rejected', decided_at: new Date(), decision_note: note });
      await audit(c, undefined, 'reject', 'change_requests', w.r.id, { status: 'pending' }, { status: 'rejected', note });
      return rec;
    });
  });
}
