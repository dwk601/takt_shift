# verify/

Verification scripts for the scheduling sandbox. There is no test runner and no
`test` npm script; all suites use the small `verify/harness.ts` collector.

```bash
npx tsx verify/run-all.ts
npx tsx verify/persistence.verify.ts
npx tsx verify/smoke.verify.ts # standalone: builds the app and boots server.mjs
```

`smoke.verify.ts` is deliberately **not** in `run-all.ts`: it runs `npm run build`
and spawns the production listener against a temporary SQLite directory.

| File | Covers |
| --- | --- |
| `fixture.verify.ts` | deep freeze, `createInitialState()` cloning, frozen dataset values |
| `validation.verify.ts` | overtime cap, protected order, overlap, unknown ids, never throws |
| `kpi.verify.ts` | `countPaintChanges`, `computeKpis`, baseline numbers, no rounding |
| `engine.verify.ts` | placement, optimizer determinism/idempotence, bounds, protected lock |
| `diff.verify.ts` | stable KPI keys, deltas, protected order changes |
| `reducer.verify.ts` | status matrix, revision increment, reset, optimizer signals, async cache store |
| `contract.verify.ts` | approve sites, tool names, `INVALID_INPUT`, reset/inert gating, purity boundaries, `getSessionUserId()` before store access, auth-free repository |
| `scaffold.test.ts` | Better Auth/SQLite/Drizzle wiring, scripts, migrations, listener, Docker and npm-only checks |
| `persistence.verify.ts` | temp-db seed-once, per-user isolation, rejected commands write nothing, pre-reducer validation, reset round-trip, revision durability |
| `db-open-migrate.verify.ts` | opening the app database (`src/db/index.ts`) migrates a pre-0003 file, backfills `catalog_json`, keeps existing rows, is idempotent, and skips migrating when the cwd has no drizzle journal |
| `format.verify.ts` | Biome configuration and full-repository formatting checks |
| `typecheck.verify.ts` | `tsc --noEmit` with no exemptions |
| `visual-system.verify.ts` | tokens, fonts, dialog sibling of inert main, sandbox shell |
| `visual-factory.verify.ts` | factory inspector and scenario board |
| `visual-actions.verify.ts` | status-aware controls, violations, approval dialog gate |
| `visual-metrics.verify.ts` | KPI and comparison views, domain untouched |
| `theme-css.verify.ts` | light/dark tokens and theme CSS behavior |
| `theme-ui.verify.ts` | theme helper, bootstrap script, toggle wiring |

| `smoke.verify.ts` | standalone: `npm run build`, `node server.mjs`, `GET /` and a hashed `/assets/*` |

`persistence.verify.ts` points `DATABASE_URL` at a temporary directory, applies
the committed `drizzle/` migrations, and exercises the auth-free repository
(`src/server/sandbox-repo.ts`); it never calls `getSessionUserId()`.

`db-open-migrate.verify.ts` covers the other half: it builds a database stuck at
migration 0002 and opens it from a **fresh process** (`verify/db-open-probe.ts`,
spawned with its own `DATABASE_URL`, the way `vite dev` starts), because
`src/db/index.ts` is a process singleton that reads `DATABASE_URL` at import
time. `db-open-probe.ts` is a helper, not a suite, and is not in `run-all.ts`.

Expected migration counts come from `drizzle/meta/_journal.json`, never from a
literal, so adding a migration cannot silently stop being checked. Some probes
run from a cwd with no `drizzle/` folder, which must open the database rather
than throw `Can't find meta/_journal.json`; those spawns set
`TSX_TSCONFIG_PATH` purely so tsx can still resolve `#/*` from outside the repo.
