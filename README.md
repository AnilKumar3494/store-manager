# Oil Store prototype

Store Manager module for a cold-pressed oil unit. Expo (React Native + web) app, Fastify API, PostgreSQL.

**Login is switched off on this branch (`main`).** Everyone is the Store Manager and every action posts immediately.
The full version with login, Admin / Store Manager roles, approvals and user management is on the `auth-roles` branch.

## Run it (3 terminals, from this folder)

```
pnpm db:up      # Postgres in Docker, on port 15432 (Docker Desktop must be running)
pnpm api        # API on http://localhost:3000
pnpm web        # app in the browser (or `pnpm app` for the QR code / Android)
```

First time only (schema + mock data), from `apps/api`:

```
cp .env.example .env
pnpm db:migrate
pnpm db:seed      # re-running it resets all data
```

## Phone / tablet testing

The phone must be on the same Wi-Fi as this computer. The app finds the API at `http://<this computer's address>:3000`.
If it cannot connect, allow Node.js through Windows Firewall (private networks), or set `EXPO_PUBLIC_API_URL`.

## Layout

- `apps/app` – Expo app (phone, tablet, web). Sidebar on wide screens, bottom tabs on phones.
- `apps/api` – Fastify API (`src/ops.ts` holds the stock rules, `src/ledger.ts` the ledger engine).
- `packages/shared` – constants used by both.
- `db/001_schema.sql` – database schema. Nothing is required except keys.

## Getting login back later

`git diff main auth-roles` shows exactly what login adds. Either merge `auth-roles` into `main`,
or re-apply the pieces: `apps/api/src/auth.ts`, the `/auth` and `/users` routes, `apps/app/src/lib/auth.tsx`,
the login and users screens, and the approvals screen.

## Moving to Neon later

`pg_dump` the local database, restore into Neon, and change `DATABASE_URL` in `apps/api/.env`.
