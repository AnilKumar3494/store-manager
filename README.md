# Oil Store prototype

Store Manager module for a cold-pressed oil unit. Expo (React Native + web) app, Fastify API, PostgreSQL.

## Run it (3 terminals, from this folder)

```
pnpm db:up      # Postgres in Docker, on port 15432 (Docker Desktop must be running)
pnpm api        # API on http://localhost:3000
pnpm web        # app in the browser (or `pnpm app` for the QR code / Android)
```

First time only (schema + mock data), from `apps/api`:

```
pnpm db:migrate
pnpm db:seed      # re-running it resets all data
```

## Logins (mock data)

| Username | Password   | Role |
|----------|------------|------|
| admin    | admin123   | Admin (business owner) |
| store    | store123   | Store manager |
| dev      | dev123     | Super admin (same screens as Admin, never shown anywhere in the app) |

## Phone / tablet testing

The phone must be on the same Wi-Fi as this computer. The app finds the API at `http://<this computer's address>:3000`.
If it cannot connect, allow Node.js through Windows Firewall (private networks), or set `EXPO_PUBLIC_API_URL`.

## Layout

- `apps/app` – Expo app (phone, tablet, web). Sidebar on wide screens, bottom tabs on phones.
- `apps/api` – Fastify API (`src/ops.ts` holds the stock rules, `src/ledger.ts` the ledger engine).
- `packages/shared` – roles, permissions and constants used by both.
- `db/001_schema.sql` – database schema. Nothing is required except keys.

## Moving to Neon later

`pg_dump` the local database, restore into Neon, and change `DATABASE_URL` in `apps/api/.env`.
