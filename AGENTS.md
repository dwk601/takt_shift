# takt_shift

A client-first TanStack Start + React app: a **WebMCP production-scheduling sandbox**. A browser agent (and a human, through the same UI) can inspect a synthetic factory, create an isolated schedule scenario, optimize it, compare it against the committed baseline, and request human approval.

**It is not** an MES/ERP or a persistence layer. No auth, no database, no server functions, no multi-user features, and no code path that commits a schedule without a human click. If a task seems to need one of those, stop and ask.

## Repo state

Scaffold only, no commits yet. The scaffold still ships **Clerk, Drizzle, better-sqlite3, and TanStack Devtools** wiring (`src/db/`, `src/integrations/clerk/`, `src/start.ts`, `drizzle.config.ts`, `.env.example`, devtools in `src/routes/__root.tsx`, matching deps + `db:*` scripts in `package.json`). All of it is out of scope — delete it when you touch that area; do not build around it or extend it.

`npx tsc --noEmit` is currently red because of `drizzle.config.ts`. That is expected until the scaffold cleanup lands; don't "fix" the drizzle types.

## Invariants

These hold everywhere; the skills explain how to satisfy them, not whether to.

- **Single mutation path.** Manual UI controls and WebMCP handlers dispatch the *same* commands. No handler mutates scenario state directly.
- **An agent can never commit.** An agent may only request review. Commit — and the schedule-revision increment — happens on a human click.
- **Protected orders never move.** `DOT-104` and any order flagged protected must be byte-identical before and after any optimization.
- **Overtime cap: 360 minutes.** Any schedule exceeding it is invalid, not merely warned about.
- **Determinism.** Fixtures and the optimizer are reproducible: same input, same output, always. No `Date.now()`, `Math.random()`, `crypto`, `Map`/`Set` iteration order, or locale-dependent sorting in the domain layer.
- **Reset restores the exact original fixture**, not a re-derived approximation.
- **The domain layer is pure TypeScript** — no React, router, network, or Node imports, so it stays testable and runs identically on both sides of hydration.

## Gates

- **npm only.** `package-lock.json` is authoritative; never introduce another lockfile.
- `src/routeTree.gen.ts` is generated (`npm run generate-routes`) — never edit it manually.
- `npm run check` (Biome: tabs, double quotes) must pass. CTA-generated files are not yet formatted to that standard, so expect churn the first time you touch one.
- `npx tsc --noEmit` must pass once the scaffold cleanup has removed `drizzle.config.ts`.
- No test runner exists yet. Skills say `verify: TBD` where that's the case — do not invent a runner or a `test` script without being asked.

## Skills

Load from `.agents/skills/<name>/SKILL.md`:

| Skill | Load when |
| --- | --- |
| `domain-model` | touching fixtures, orders, machines, calendars, scenario/revision types, or validation in the pure TS layer |
| `scheduling-engine` | changing placement, the deterministic optimizer, or constraint checks (protected orders, overtime cap, paint-change minimization) |
| `kpi-and-comparison` | computing KPIs or diffing a scenario against the committed baseline |
| `scenario-state` | adding or changing a reducer command, or wiring a manual UI control |
| `webmcp-tools` | adding, renaming, or removing a WebMCP tool, changing tool schemas, or touching registration lifecycle |
| `approval-gate` | touching review-request, the approval dialog, commit, revision increment, or reset |

## Maintaining this file

Keep it to what's useful in almost every session. Prune rather than append; when detail belongs to one area, move it into that skill and link. Never restate a rule that already lives in a skill. `CLAUDE.md` is one line (`@AGENTS.md`) — edit this file only.

<!-- intent-skills:start -->
# TanStack Intent - before editing files, run the matching guidance command.
tanstackIntent:
  - id: "@tanstack/react-start#react-start"
    run: "npx @tanstack/intent@latest load @tanstack/react-start#react-start"
    for: "React bindings for TanStack Start: createStart, StartClient, StartServer, React-specific imports, re-exports from @tanstack/react-router, full project setup with React, useServerFn hook."
  - id: "@tanstack/start-client-core#start-core"
    run: "npx @tanstack/intent@latest load @tanstack/start-client-core#start-core"
    for: "Core overview for TanStack Start: tanstackStart() Vite plugin, getRouter() factory, root route document shell (HeadContent, Scripts, Outlet), client/server entry points, routeTree.gen.ts, tsconfig configuration. Entry point for all Start skills."
  - id: "@tanstack/start-client-core#start-core/execution-model"
    run: "npx @tanstack/intent@latest load @tanstack/start-client-core#start-core/execution-model"
    for: "Isomorphic-by-default principle, environment boundary functions (createServerFn, createServerOnlyFn, createClientOnlyFn, createIsomorphicFn), ClientOnly component, useHydrated hook, import protection, dead code elimination, environment variable safety (VITE_ prefix, process.env)."
  - id: "@tanstack/router-core#router-core"
    run: "npx @tanstack/intent@latest load @tanstack/router-core#router-core"
    for: "Framework-agnostic core concepts for TanStack Router: route trees, createRouter, createRoute, createRootRoute, createRootRouteWithContext, addChildren, Register type declaration, route matching, route sorting, file naming conventions. Entry point for all router skills."
  - id: "@tanstack/router-core#router-core/type-safety"
    run: "npx @tanstack/intent@latest load @tanstack/router-core#router-core/type-safety"
    for: "Full type inference philosophy (never cast, never annotate inferred values), Register module declaration, from narrowing on hooks and Link, strict:false for shared components, getRouteApi for code-split typed access, addChildren with object syntax for TS perf, LinkProps and ValidateLinkOptions type utilities, as const satisfies pattern."
  - id: "@tanstack/router-plugin#router-plugin"
    run: "npx @tanstack/intent@latest load @tanstack/router-plugin#router-plugin"
    for: "TanStack Router bundler plugin for route generation and automatic code splitting. Supports Vite, Webpack, Rspack, and esbuild. Configures autoCodeSplitting, routesDirectory, target framework, and code split groupings."
<!-- intent-skills:end -->
