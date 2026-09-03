---
name: persistence
description: Covers takt_shift's SQLite persistence — Drizzle schema, seed, server-backed dispatch, the on-disk database, and how that file is mounted when the app is Dockerized. Loads when work mentions Drizzle, SQLite, DATABASE_URL, migrations, saving a scenario, hydrating state, better-sqlite3, Docker volumes, or deploying the database file. Not for Better Auth sessions (`auth-better-auth`), the pure reducer (scenario-state), domain types (domain-model), or WebMCP schemas (webmcp-tools).
---

# Persistence

SQLite is the source of truth for each signed-in user's sandbox. Drizzle is the access layer. The reducer still owns mutations; this layer loads, saves, and seeds.

## Stack

The persistence stack (do not bring Devtools back):

- `drizzle-orm`, `drizzle-kit`, `better-sqlite3`, `@types/better-sqlite3`
- `dotenv` for drizzle-kit only (`drizzle.config.ts`)
- `src/db/schema.ts`, `src/db/index.ts`, `drizzle.config.ts`
- `db:generate` / `db:migrate` / `db:push` / `db:studio` scripts
- `DATABASE_URL` (e.g. `file:/data/takt.db`) — `process.env`, never `VITE_`
- Gitignore the sqlite file (`*.db`, `*.db-wal`, `*.db-shm`). Commit migrations, not the database.

**Target runtime: one long-lived Node process on the user's server.** `better-sqlite3` is a native addon. Do not retarget Cloudflare Workers, Vercel serverless, Turso, libsql, D1, or Postgres unless asked.

## Docker: app in the container, file on the host

SQLite is a file, not a network service. Dockerize **the Node app only**.

- **Do not** bake the `.db` into the image. The container filesystem is ephemeral; a rebuild would wipe committed revisions.
- **Do not** run a second container for SQLite, and do not stand up Postgres/Redis/etc. "because Docker." There is no SQLite server to talk to.
- **Do** bind-mount (or named-volume) a **directory** from the host into the container, and point `DATABASE_URL` at a file inside it. Mount the directory, not a single `.db` file — `better-sqlite3` also writes `-wal` and `-shm` siblings.

```
host:  /var/lib/takt_shift/          (owned by the process user, persisted, backed up)
       └─ data/takt.db
container: /data/takt.db             DATABASE_URL=file:/data/takt.db
```

One replica. Do not scale the app to multiple containers against the same file; SQLite is single-writer. Back up the host directory (file + wal, or a clean `VACUUM INTO` / `.backup` while the app is stopped or in WAL checkpoint).

Auth tables (`user`, `session`, `account`, `verification`) live in the **same** SQLite file on the same volume; only `BETTER_AUTH_SECRET` / `BETTER_AUTH_URL` are Better Auth environment values.

## Coolify

Host is a Coolify-managed Ubuntu box. **One application resource, plus a persistent storage mount. Not a Coolify Database resource** (those are Postgres/MySQL/Redis).

- Persistent Storage → Volume or Bind mount. **Destination path: `/data` (a directory).** Never a file mount onto `takt.db` — Coolify file mounts are for config, and SQLite also writes `-wal`/`-shm`.
- Bind mount if you want a known host path to back up (`/var/lib/takt_shift` → `/data`). Named volume is fine if you are willing to back up via `docker volume`.
- `DATABASE_URL=file:/data/takt.db`. Set `BETTER_AUTH_SECRET` as a Coolify secret and `BETTER_AUTH_URL` as a public Coolify environment value.
- **Instances = 1.** Turn off rolling / zero-downtime if it would run two containers on the same file.
- Preview deployments must not mount the production volume.
- A volume is not a backup. Snapshot the host directory (or `VACUUM INTO`) on a schedule.

## What is stored

One row per session user id. The factory catalog is stored as JSON on that user's row, validated on load (including that `DOT-104` remains protected), seeded from the frozen fixture, and rewritten from that fixture on reset.

```
sandboxes
  user_id            text primary key   -- getSessionUserId(), never from the client
  status             text not null      -- committed | draft | in_review
  revision           integer not null
  catalog_json       text not null      -- FactoryCatalog
  committed_json     text not null      -- Revision
  revisions_json     text not null      -- Revision[]
  scenarios_json     text not null      -- Scenario[]
  active_scenario_id text               -- string | null
```

Optional audit columns (`updated_at`) may exist on the row. They must never be read back into `SandboxState` or the reducer.

Do not persist derived KPIs, diffs, or violation lists.

## Dispatch pipeline

Every mutating command, including reset and commit:

1. `getSessionUserId()` — the session user id, or the visitor's per-visitor anonymous id from the server-set httpOnly `takt_anon_id` cookie when there is no session (public judging access). This always yields a usable key; it is never taken from the client.
2. Load that user's row. If none, seed with `createInitialState()` from the frozen fixture and insert.
3. `reducer(state, command)` — pure, in-process.
4. If `rejections.length > 0`, return without writing (state unchanged).
5. Save the returned `SandboxState` to that user's row.
6. Return the same `ReducerResult` the UI and WebMCP already understand.

Load → reduce → save happens inside **one** server function so two tabs serialize on SQLite rather than clobbering via a process-global cache. Do not keep `SandboxState` in a module-level variable.

Read path (loader / `get_scenario` hydration): `getSessionUserId()` → load-or-seed → return state. No reducer. There is no signed-out redirect; anonymous visitors load-or-seed their own cookie-backed row.

## Seed and reset

- **First request for a user** inserts `createInitialState()`. Do not re-seed on boot if a row already exists — that would wipe committed revisions. An anonymous visitor's cookie-backed row behaves like any other user row: seeded once on first visit, then it carries whatever that judge did to it.
- **Reset** is a command. The reducer returns `createInitialState()`; this layer writes it. Reset is not `DROP TABLE` and not a fixture file overwrite.

## Server functions

- Live outside `src/domain/` and outside the reducer. Use `createServerFn` + `getSessionUserId()` from `src/server/session.ts`.
- Keep CSRF middleware enabled for server functions (`src/start.ts`).
- Do not accept `userId` (or any tenant key) from the command payload or the query string.
- Do not expose a generic `dispatch(anyCommand)` to the agent layer. See `webmcp-tools` and `approval-gate`.

## Pitfalls

- Treating `catalog_json` as trusted input without validating its shape and protected `DOT-104` flag before the reducer uses it.
- Using `Date.now()` inside seed in a way that flows into domain fields. Fixture times are literals.
- Adding a `pnpm.onlyBuiltDependencies` block because the CTA had one. This repo is npm; let `better-sqlite3` compile on install.
- Optimistic client writes that later fail to persist — the board would show a schedule the database does not have.
- Putting `local.db` in the image or a named volume that gets deleted with `docker compose down -v`. Committed revisions live on the host path you chose to back up.

verify: `npx tsc --noEmit` (must include `drizzle.config.ts`), `npm run check`, and `npx tsx verify/run-all.ts`. Persistence coverage should include seed-once, per-user isolation, rejected commands do not write, and reset round-trips to the fixture.
