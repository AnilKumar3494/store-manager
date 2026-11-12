import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { pool } from './db.js';

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });

app.get('/health', async () => {
  let db = false;
  try { await pool.query('select 1'); db = true; } catch {}
  return { ok: true, db };
});

await app.listen({ port: Number(process.env.PORT ?? 3000), host: '0.0.0.0' });
