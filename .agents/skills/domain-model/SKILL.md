---
name: domain-model
description: Defines takt_shift's pure-TypeScript factory domain — orders, machines, shift calendars, scenarios, revisions, and validation. Loads when work mentions fixtures, seed data, "the synthetic factory", order/machine/calendar shape, protected order flags, scenario or revision types, adding a field to the domain, or validating a schedule. Not for placement or optimizer logic (scheduling-engine), KPI math (kpi-and-comparison), reducer commands (scenario-state), or tool schemas (webmcp-tools).
---

# Domain model

The domain layer is the spec. Everything else — reducer, KPIs, WebMCP tools, UI — reads types from here and adds no domain concepts of its own.

## Rules

- **Pure TypeScript, zero framework imports.** No React, TanStack Router, `fetch`, or Node builtins. If something here needs the DOM or a request, it belongs in a different layer.
- **Fixtures are data, not generators.** The synthetic factory is a literal, checked-in dataset. No seeded RNG "for variety", no timestamps derived from the clock. Dates and durations are literals or offsets from a fixture-defined epoch.
- **The fixture object is frozen and never mutated.** Scenarios hold their own copy. `reset` must restore an object deep-equal to the original fixture — implement it by re-deriving from the frozen source, not by undoing edits.
- **Protected orders carry a flag on the order itself** (`DOT-104` is the canonical example), so every consumer can enforce it without a hardcoded list. Do not scatter ID literals through the engine or UI.
- **A scenario is isolated.** Creating one never touches the committed baseline; a scenario carries the revision number it branched from.
- **Validation returns structured results, never throws** — a list of violations `{ code, orderId?, machineId?, message }`. Callers (UI, WebMCP, engine) all render or forward the same objects, so codes are stable identifiers, not prose.
- **A schedule that exceeds constraints is invalid, not "warned".** Validation must be able to say a candidate schedule cannot be presented for approval.
- Prefer explicit unions over booleans for scenario status; status drives both the approval gate and which WebMCP tools are registered, so an ad-hoc boolean will silently break both.

## Pitfalls

- Adding a mutable field to a fixture type without updating `reset` — the sandbox slowly drifts and stops being reproducible.
- Sorting orders/machines by `localeCompare` or relying on object key order: use explicit comparators on stable ids.
- Encoding shift calendars as wall-clock strings that need a timezone to interpret. Use minutes-from-shift-start integers; the UI formats.

verify: `npx tsc --noEmit` — plus `npm run check`. Deep-equality of `reset` output vs. the fixture is the first thing to cover when a test runner is added (TBD).
