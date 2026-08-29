---
name: domain-model
description: Defines takt_shift's pure-TypeScript factory domain — orders, machines, shift calendars, scenarios, revisions, and validation. Loads when work mentions fixtures, seed data, "the synthetic factory", order/machine/calendar shape, protected order flags, scenario or revision types, adding a field to the domain, or validating a schedule. Not for placement or optimizer logic (scheduling-engine), KPI math (kpi-and-comparison), reducer commands (scenario-state), SQLite/schema (persistence), or tool schemas (webmcp-tools).
---

# Domain model

The domain layer is the spec. Everything else — reducer, KPIs, WebMCP tools, UI, persistence — reads types from here and adds no domain concepts of its own.

## Rules

- **Pure TypeScript, zero framework imports.** No React, TanStack Router, `fetch`, Node builtins, better-auth, or Drizzle. If something here needs the DOM, a request, a session, or a database, it belongs in a different layer.
- **Fixtures are data, not generators.** The synthetic factory is a literal, checked-in dataset. No seeded RNG "for variety", no timestamps derived from the clock. Dates and durations are literals or offsets from a fixture-defined epoch.
- **The fixture object is frozen and never mutated.** Scenarios hold their own copy. `reset` must restore an object deep-equal to the original fixture — implement it by re-deriving from the frozen source (`createInitialState()`), not by undoing edits. Persistence then writes that restoration; it does not invent a new factory.
- **The factory catalog is per-user state.** Machines, orders, and the shift calendar are seeded from the frozen `FACTORY_FIXTURE` into `SandboxState.catalog`. The fixture remains the seed, reset source, and protected-placement reference, not a runtime machines/orders/calendar lookup; pure functions take the catalog as a parameter. Do not add `userId` to domain types; identity is an auth/persistence concern.
- **Protected orders carry a flag on the order itself** (`DOT-104` is the canonical example), so every consumer can enforce it without a hardcoded list. Do not scatter ID literals through the engine or UI.
- **A scenario is isolated.** Creating one never touches the committed baseline; a scenario carries the revision number it branched from.
- **Validation returns structured results, never throws** — a list of violations `{ code, orderId?, machineId?, message }`. Callers (UI, WebMCP, engine, server functions) all render or forward the same objects, so codes are stable identifiers, not prose.
- **A schedule that exceeds constraints is invalid, not "warned".** Validation must be able to say a candidate schedule cannot be presented for approval.
- Prefer explicit unions over booleans for scenario status; status drives the approval gate, which WebMCP tools are registered, and which commands the reducer accepts.

## Pitfalls

- Adding a mutable field to a fixture type without updating `createInitialState` / `reset` — the sandbox slowly drifts and stops being reproducible.
- Reading machines, orders, or the calendar from `FACTORY_FIXTURE` at runtime instead of using the user's `SandboxState.catalog` — the fixture is only the seed, reset source, and protected-placement reference.
- Sorting orders/machines by `localeCompare` or relying on object key order: use explicit comparators on stable ids.
- Encoding shift calendars as wall-clock strings that need a timezone to interpret. Use minutes-from-shift-start integers; the UI formats.

verify: `npx tsx verify/fixture.verify.ts`, `npx tsx verify/validation.verify.ts`, `npx tsc --noEmit`, `npm run check`.
