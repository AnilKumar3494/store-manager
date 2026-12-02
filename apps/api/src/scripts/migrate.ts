// Applies every db/*.sql file in name order. Files are written to be safe to re-run.
import 'dotenv/config';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pool } from '../db.js';

const dir = join(import.meta.dirname, '..', '..', '..', '..', 'db');
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
for (const f of files) {
  await pool.query(readFileSync(join(dir, f), 'utf8'));
  console.log('applied', f);
}
await pool.end();
