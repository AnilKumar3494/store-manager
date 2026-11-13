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
6. **Choosing what's next (hand-off process).** When a component is done and the user asks what's next:
   - Offer exactly **3 options**, each with what the user would get, and say which one you recommend. Don't start any of them.
   - When the user picks one, reply with a **copy-pasteable prompt for a new agent** (one fenced code block, nothing they need to edit). The user starts a fresh session and pastes it; you do not build it yourself in the old session.
   - The prompt must stand on its own: read `CLAUDE.md` and `AGENTS.md` first; component name and branch (`dev-<name>`, and which branch to cut from); current state of branches and servers; what to build (screens, API routes, DB file, fields, behaviour); where to look (spec PDF section, `initial-build` paths to pull from, existing files to reuse); the hard rules that matter for it; what to verify; what to report back; and that it must describe the plan and wait for go-ahead before building (rule 1).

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
- **Expo dev server: leave it ready for review when a change is done.** The user reviews in Expo Go and the browser from `npx expo start --lan --port 8082` (run in `apps/app`). Ordinary code edits reach it by hot reload, so leave it running. Restart it yourself, without asking, when you finish a change that hot reload can't pick up: packages installed or removed, `app.json` / config edits, a new route file that 404s, or the server is not running. Check the port, stop the old process, start it again, confirm the changed screen loads, and give the user the `exp://<LAN IP>:8082` URL.
- **API server: same idea.** It runs from `npx tsx watch src/index.ts` in `apps/api` (port 3000), so code edits reload by themselves. If it is down, stale (missing routes you just added) or was started without `watch`, restart it yourself when you finish and confirm the new routes answer. After adding a `db/*.sql` file run `pnpm db:migrate`. The database container itself: don't restart or reset unasked.
- Old stack for reference (see `initial-build`): pnpm workspaces, `apps/app` Expo + Router + TanStack Query, `apps/api` Fastify + raw `pg`, `packages/shared`, `db/001_schema.sql`.

## Built components
(list each `dev-*` branch here as it is built/merged)
- `dev-foundation-layout` (built, not merged): Expo app, API health, app shell, central theme.
- `dev-form-inputs` (built, not merged; cut from `dev-foundation-layout` because `main` has no app yet): `lib/form.tsx` (`FormFields`, `SelectField`, `DateRange`, `useValues`), `lib/pickers.tsx` + `lib/pickers.web.tsx` (`DateField`, `TimeField` using the device's own pickers), `Field` in `lib/ui.tsx`, review screen `/form-demo` (remove once real forms exist). Dates are `YYYY-MM-DD` text, times `HH:MM`, empty string = not set.
- `dev-master-data` (built, not merged; cut from `dev-form-inputs`): `db/001_masters.sql` (`master_items`, `audit_log`), `pnpm db:migrate` (applies `db/*.sql` in order, re-runnable), `apps/api/src/masters.ts` (`GET/POST /masters`, `PUT /masters/:id`, every write audit-logged), `MASTER_KINDS` in `packages/shared`, Master data screen (`app/(app)/masters.tsx`), `useMasters` + `MasterSelect` + field type `master` in `lib/form.tsx`. Items are never deleted, only made inactive; inactive items drop out of dropdowns. Extra fields per kind live in the `data` JSON column.
- `dev-inward` (built, not merged; cut from `dev-master-data`): `db/002_inward.sql` (`inward`, `lot_seq`, `stock_ledger` + append-only trigger), `apps/api/src/ledger.ts` (`postLedger`, `balanceOf`, `InsufficientStock` -> 409 handler in `index.ts`), `apps/api/src/inward.ts` (`GET /inward`, `GET /inward/:id` with its ledger rows, `POST /inward`, `PUT /inward/:id`), screens `app/(app)/inward/index.tsx`, `new.tsx`, `[id].tsx`, shared form `lib/inwardForm.tsx`, and `MATERIAL_TYPES`, `GRADES`, `QUALITY_STATUSES`, `MOVE_LABELS`, `inwardNet`, `inwardTotal` in `packages/shared`. Stock rule: after every save `syncStock` compares what the entry should hold (net kg under `raw:<materialId>` while Accepted) with the sum of its own ledger rows (`ref_table='inward'`, `ref_id`) and posts only the difference: first row `inward`, later ones `inward_correction`. A correction that would make stock negative is refused with 409 unless the body carries `override: true` (detail screen offers "Save anyway"; audit action `update (override)`). `total_value` is always calculated by the server (net x rate). Text in a number column is refused with a plain 400 message. The date filter uses the purchase date, or the day of entry (India time) when there is none. Test leftovers: ledger rows 13-23 on `raw:999998` / `raw:999999`, net zero.
- `dev-stock` (built, not merged; cut from `dev-inward`): no DB file. `apps/api/src/stock.ts`: `GET /stock` (every active material and product with its closing balance = sum of its ledger rows, name, unit, `min_stock`, `low` when at or below it; inactive items only while they hold stock; ledger items with no master entry only while their balance is not zero, named "Unknown item (key)"), `GET /stock/ledger?item_key=&from=&to=` (`{ item, opening, closing, rows }`, newest first, each row with a running `balance` over the whole history in stock-date order and a `source` such as "Inward LOT-0001"), `POST /stock/adjust` (`{ item_key, kind, qty, date, reason, override }`; kind `add` = +qty `adjust`, `remove` = -qty `adjust`, `damage` = -qty `damage`, empty = quantity as typed; writes ONE ledger row with `ref_table` null; no item or no quantity = nothing saved, 200 `{ saved: false, message }`; below zero = 409 unless `override: true`; audit entity `stock_ledger`, action `adjust` / `damage`, plus ` (override)` only when the override was what let it through). `postLedger` now returns the row it inserted. Screens `app/(app)/stock/index.tsx` (filter chips, Low / Below zero badges), `ledger.tsx` (history, date range, opening / closing), `adjust.tsx` ("Save anyway" on 409). `ADJUST_KINDS` in `packages/shared`; `FormFields` passes `placeholder` to select fields. Test leftovers: ledger rows 24-27 on `raw:999997` (net zero) and their audit rows 30-33.
- Database: the `oilstore-db` container and its volume still hold the **old prototype's tables and seed data** (28 master items, plus `inward`, `batches`, etc.). New schema files must stay compatible with that or the user must agree to a reset.

## Styling convention
- All colours, sizes and shared styles live in `apps/app/src/lib/theme.ts` (`colors`, `font`, `space`, `radius`, `size`, `styles`). Sizes are written in **rem** and converted with `rem()` (1rem = 16px, change `REM` to scale everything); `em(n, fontRem)` for sizes relative to a font.
- No inline pixel sizes, font sizes, paddings or colours in screens/components. Add a token or a named style to `theme.ts` instead.
- React Native has no CSS units, so rem/em are converted to numbers in `theme.ts`.
- Lists use `DataList` (`lib/ui.tsx`): **phones and tablets (any touch screen) always get cards**, in as many columns as fit; a table only on a mouse-driven screen and only when every column fits (`Col.min` in rem, default `size.colMin` per flex unit). The sidebar is slim below `BREAKPOINT_FULL`.
