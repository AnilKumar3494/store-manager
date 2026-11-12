# AGENTS.md: working on this repo

Read `CLAUDE.md` first (current state, workflow, hard rules).

## Rules for every agent
1. Build one component at a time, on its own branch `dev-<component-name>` cut from `main`.
2. Describe what will be built and wait for the user's go-ahead before starting.
3. The old full prototype lives on branch `initial-build`; pull reference code from there. Never delete `initial-build` or `auth-roles`.
4. Obey the hard rules in `CLAUDE.md` (nothing required, ledger append-only, no auth yet).
5. No commit/push/merge unless the user asks.
6. Don't spawn parallel agents unless the user asks.
7. Check ports before starting servers (8081 is occupied by another program); stop what you started.
8. Report: what changed (paths), what you verified, what you didn't, open issues.
