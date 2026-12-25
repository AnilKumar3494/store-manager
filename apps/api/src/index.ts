import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { pool } from './db.js';
import { masterRoutes } from './masters.js';
import { intakeRoutes } from './intake.js';
import { stockRoutes } from './stock.js';
import { productionRoutes } from './production.js';
import { reportRoutes } from './reports.js';
import { dashboardRoutes } from './dashboard.js';
import { salesRoutes } from './sales.js';
import { reviewRoutes } from './reviews.js';
import { salesReportRoutes } from './salesReports.js';
import { traceRoutes } from './trace.js';
import { authRoutes } from './auth.js';
import { activityRoutes } from './activity.js';
import { closingRoutes } from './closing.js';
import { notificationRoutes } from './notifications.js';
import { exportRoutes } from './exports.js';
import { InsufficientStock } from './ledger.js';

// trustProxy: the hosts (Render) put the visitor's address in X-Forwarded-For; used for the sign-in records
const app = Fastify({ logger: true, trustProxy: true });
// Browsers only allow GET/HEAD/POST across origins unless the others are listed here
await app.register(cors, { origin: true, methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'], exposedHeaders: ['content-disposition'] });

app.get('/health', async () => {
  let db = false;
  try { await pool.query('select 1'); db = true; } catch {}
  return { ok: true, db };
});

// Stock would go below zero: tell the app how much there is
app.setErrorHandler((err: any, _req, reply) => {
  if (err instanceof InsufficientStock) {
    return reply.code(409).send({
      code: 'INSUFFICIENT_STOCK', error: err.message,
      available: err.available, requested: err.requested, item_key: err.itemKey,
    });
  }
  // a number too big for its column
  if (err.code === '22003') return reply.code(400).send({ error: 'A number is too large to save. Check the quantities, weights, moisture and rate.' });
  app.log.error(err);
  reply.code(err.statusCode ?? 500).send({ error: err.message ?? 'Server error' });
});

authRoutes(app); // first: every route below needs a signed-in user
activityRoutes(app); // admins only: who did what, read from audit_log
masterRoutes(app);
intakeRoutes(app);
stockRoutes(app);
productionRoutes(app);
reportRoutes(app);
dashboardRoutes(app);
salesRoutes(app);
reviewRoutes(app);
salesReportRoutes(app);
traceRoutes(app);
closingRoutes(app); // daily closing (dev-daily-closing)
notificationRoutes(app); // admin notifications, intake review requests (dev-notifications)
exportRoutes(app); // CSV exports and printable pages of lists and reports (dev-exports)

await app.listen({ port: Number(process.env.PORT ?? 3000), host: '0.0.0.0' });
