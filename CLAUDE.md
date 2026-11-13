# Oil Store prototype: project guide for Claude

Store Manager module for a bull-driven (Ganuga) cold-pressed oil unit. Source spec: `179415504527.._261108215419.pdf` in this folder.
Users are in India, on phones, Android tablets, mobile web, laptops and desktops.

## Current state
- `main` was **stripped to an empty skeleton** (only docs, spec PDF, `.gitignore`). We rebuild from scratch, **one component at a time**.
- `initial-build` branch = the full old prototype (API, DB schema, Expo app, no auth). Use it as reference/source to pull from (`git show initial-build:<path>`, `git checkout initial-build -- <path>`). Do not delete.
- `auth-roles` branch = old prototype with login/roles/approvals. Do not delete or touch unless asked.

## Workflow (the user's rules)
1. Before building, tell the user what the component will include (files, behaviour). Wait for their go-ahead.
2. Build **one component/unit at a time**. Never batch several.
3. Each component gets its own branch off `main`: `dev-<component-name>` (e.g. `dev-inward`). Do the work there.
4. The user reviews it and reports back. Merge to `main` only when they say so. Don't commit/push unless asked.
5. Don't re-ask decisions already made; pick sensible defaults and say what you chose.

## Hard rules (carried over)
- **No field is required or mandatory.** No validation, limits or restrictions unless asked. Business DB columns nullable. Empty entries must save.
- Keep it plain and simple. No new libraries or abstractions unless needed.
- `stock_ledger` append-only; corrections are new rows. Stock can't go negative (409 `INSUFFICIENT_STOCK`) unless user confirms `override: true`, audit-logged.
- Closing stock = sum of ledger. Item keys `raw:<materialId>`, `fg:<productId>`.
- Auth, validation, limits come later.

## Environment notes
- Windows, Node 26 via nvm-windows, pnpm 12, Docker Desktop for Postgres 17 (old setup: host port 15432).
- **Port 8081 is taken** on this machine by an EnterpriseDB web server on 127.0.0.1. Run Expo web on another port (e.g. `--port 8082`).
- Memory can run low; background servers may get auto-stopped.
- **Expo dev server: leave it ready for review when a change is done.** The user reviews in Expo Go and the browser from `npx expo start --lan --port 8082` (run in `apps/app`). Ordinary code edits reach it by hot reload, so leave it running. Restart it yourself, without asking, when you finish a change that hot reload can't pick up: packages installed or removed, `app.json` / config edits, a new route file that 404s, or the server is not running. Check the port, stop the old process, start it again, confirm the changed screen loads, and give the user the `exp://<LAN IP>:8082` URL. Other servers (API, DB): don't restart unasked.
- Old stack for reference (see `initial-build`): pnpm workspaces, `apps/app` Expo + Router + TanStack Query, `apps/api` Fastify + raw `pg`, `packages/shared`, `db/001_schema.sql`.

## Built components
(list each `dev-*` branch here as it is built/merged)
- `dev-foundation-layout` (built, not merged): Expo app, API health, app shell, central theme.
- `dev-form-inputs` (built, not merged; cut from `dev-foundation-layout` because `main` has no app yet): `lib/form.tsx` (`FormFields`, `SelectField`, `DateRange`, `useValues`), `lib/pickers.tsx` + `lib/pickers.web.tsx` (`DateField`, `TimeField` using the device's own pickers), `Field` in `lib/ui.tsx`, review screen `/form-demo` (remove once real forms exist). Dates are `YYYY-MM-DD` text, times `HH:MM`, empty string = not set.

## Styling convention
- All colours, sizes and shared styles live in `apps/app/src/lib/theme.ts` (`colors`, `font`, `space`, `radius`, `size`, `styles`). Sizes are written in **rem** and converted with `rem()` (1rem = 16px, change `REM` to scale everything); `em(n, fontRem)` for sizes relative to a font.
- No inline pixel sizes, font sizes, paddings or colours in screens/components. Add a token or a named style to `theme.ts` instead.
- React Native has no CSS units, so rem/em are converted to numbers in `theme.ts`.
