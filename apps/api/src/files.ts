// Photos attached to an entry (intake invoice / moisture photos, batch moisture photos). Same rules everywhere:
// the picture is sent as base64 text and kept in the database, saved the moment it is picked (before the entry
// itself: the owner id is empty until then, and the entry attaches its photos when it is saved, see attachFiles).
// Removing a photo only archives it; rows are never deleted. Uploads and archiving are audit-logged.
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { audit, pool, tx } from './db.js';

export interface FileSpec {
  base: string;       // route base, e.g. '/intake/files'
  table: string;      // e.g. 'intake_files'
  owner: string;      // owner id column, also the body key, e.g. 'intake_id'
  kinds: string[];    // what a photo may show; the first is used when kind is missing or unknown
}

const cols = (s: FileSpec) => `id, ${s.owner}, kind, file_name, mime, size_bytes, archived_at, created_at`;

/** The entry's photos that are not archived, oldest first. */
export const filesOf = async (s: FileSpec, ownerId: number) =>
  (await pool.query(`SELECT ${cols(s)} FROM ${s.table} WHERE ${s.owner}=$1 AND archived_at IS NULL ORDER BY id`, [ownerId])).rows;

/** Ties photos uploaded before the entry was saved (file_ids of the body) to it. */
export async function attachFiles(c: pg.PoolClient, s: FileSpec, ownerId: number, body: any) {
  const ids = [body?.file_ids].flat().map(Number).filter(Number.isInteger);
  if (ids.length) await c.query(`UPDATE ${s.table} SET ${s.owner}=$1 WHERE id = ANY($2::int[]) AND ${s.owner} IS NULL`, [ownerId, ids]);
}

export function fileRoutes(app: FastifyInstance, s: FileSpec) {
  // { <owner>, kind, file_name, mime, data }
  app.post(s.base, { bodyLimit: 30 * 1024 * 1024 }, async (req) => {
    const b = (req.body ?? {}) as any;
    const bytes = Buffer.from(String(b.data ?? '').replace(/^data:[^,]*,/, ''), 'base64');
    const o = b[s.owner];
    const ownerId = o != null && o !== '' && Number.isInteger(Number(o)) ? Number(o) : null;
    const kind = s.kinds.includes(b.kind) ? b.kind : s.kinds[0];
    return tx(async (c) => {
      const r = await c.query(
        `INSERT INTO ${s.table} (${s.owner}, kind, file_name, mime, size_bytes, bytes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${cols(s)}`,
        [ownerId, kind, b.file_name || null, b.mime || null, bytes.length, bytes]);
      await audit(c, undefined, 'upload', s.table, r.rows[0].id, null, r.rows[0]);
      return r.rows[0];
    });
  });

  // The picture itself
  app.get(`${s.base}/:id`, async (req, reply) => {
    const r = await pool.query(`SELECT mime, bytes FROM ${s.table} WHERE id=$1`, [Number((req.params as any).id)]);
    if (!r.rows[0]) return reply.code(404).send({ error: 'Photo not found' });
    return reply.type(r.rows[0].mime || 'application/octet-stream').send(r.rows[0].bytes);
  });

  // "Delete" for the user: the photo is archived and no longer shown. The row and the picture stay.
  app.delete(`${s.base}/:id`, async (req, reply) => {
    const id = Number((req.params as any).id);
    return tx(async (c) => {
      const old = (await c.query(`SELECT ${cols(s)} FROM ${s.table} WHERE id=$1 FOR UPDATE`, [id])).rows[0];
      if (!old) return reply.code(404).send({ error: 'Photo not found' });
      if (old.archived_at) return old;
      const r = await c.query(`UPDATE ${s.table} SET archived_at=now() WHERE id=$1 RETURNING ${cols(s)}`, [id]);
      await audit(c, undefined, 'archive', s.table, id, old, r.rows[0]);
      return r.rows[0];
    });
  });
}
