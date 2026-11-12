import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import compress from '@fastify/compress';
import jwt from '@fastify/jwt';
import { routes } from './routes.js';

const app = Fastify({ logger: { level: 'info' } });

await app.register(cors, { origin: true });
await app.register(compress);
await app.register(jwt, { secret: process.env.JWT_SECRET ?? 'dev-secret' });
await app.register(routes);

const port = Number(process.env.PORT ?? 3000);
// 0.0.0.0 so phones / tablets on the same Wi-Fi can reach the API during testing.
await app.listen({ port, host: '0.0.0.0' });
