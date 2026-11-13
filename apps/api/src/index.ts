import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { pool } from './db.js';
import { masterRoutes } from './masters.js';

const app = Fastify({ logger: true });
// Browsers only allow GET/HEAD/POST across origins unless the others are listed here
await app.register(cors, { origin: true, methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] });

app.get('/health', async () => {
  let db = false;
  try { await pool.query('select 1'); db = true; } catch {}
  return { ok: true, db };
});

masterRoutes(app);

await app.listen({ port: Number(process.env.PORT ?? 3000), host: '0.0.0.0' });
