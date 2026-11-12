import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import compress from '@fastify/compress';
import { DEFAULT_USER } from './auth.js';
import { routes } from './routes.js';

const app = Fastify({ logger: { level: 'info' } });

await app.register(cors, { origin: true });
await app.register(compress);
// No login yet: every request is the Store Manager. (Login lives on the `auth-roles` branch.)
app.decorateRequest('user', null as any);
app.addHook('onRequest', async (req) => { req.user = DEFAULT_USER; });
await app.register(routes);

const port = Number(process.env.PORT ?? 3000);
// 0.0.0.0 so phones / tablets on the same Wi-Fi can reach the API during testing.
await app.listen({ port, host: '0.0.0.0' });
