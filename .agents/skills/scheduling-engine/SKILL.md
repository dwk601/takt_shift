---
name: scheduling-engine
description: Covers takt_shift's deterministic placement and optimizer plus constraint enforcement — protected orders, the 360-minute overtime cap, and paint-change minimization. Loads when work mentions optimizing a scenario, placing or moving an order onto a machine, sequencing, changeovers, feasibility or constraint checks, or anything that could make scheduling output non-reproducible. Not for domain types and fixtures (domain-model), KPI/diff math (kpi-and-comparison), how an optimize request reaches the engine (scenario-state), or SQLite (persistence).
---

# Scheduling engine

Pure functions over a scenario and explicit catalog: `(scenario, catalog) -> scenario | result`. The engine never dispatches, never touches React state, never talks to better-auth or SQLite, never logs to the UI.

## Hard constraints

The optimizer must produce a schedule that satisfies these, or it must return "no feasible improvement" and leave the scenario untouched. It must never emit a schedule that violates one.

1. **Protected orders are immovable.** Machine, start, and sequence position for any protected order (`DOT-104`) are identical pre- and post-optimize. Treat them as fixed obstacles the optimizer schedules *around*, not as a post-hoc filter that puts them back.
2. **Overtime ≤ 360 minutes** across the schedule (`OVERTIME_CAP_MINUTES`). A candidate exceeding it is rejected during search, not repaired afterwards.
3. **Paint-change minimization** is an objective, not a constraint — it may be traded off, but never against 1 or 2.

## Determinism

Non-determinism here is the most damaging bug in this repo: the agent and the human must see the same result for the same scenario, including after a round-trip through SQLite.

- No `Math.random()`, `Date.now()`, `performance.now()`, or `crypto`. Seeded RNG counts as a smell — prefer an exhaustive or greedy deterministic search.
- Never iterate a `Set`/`Map`/object built from unordered input to drive decisions; sort by a stable key first.
- Every sort comparator must be **total** — add an id tiebreaker to any comparator on cost, duration, or due date, or `Array.prototype.sort` stability will hide a real ambiguity.
- Float accumulation order changes results: work in integer minutes.
- Optimizing an already-optimized scenario must be a no-op (idempotent), and running it twice from the same input must produce deep-equal output. Treat those two as the acceptance bar for any engine change.

## Pitfalls

- Mutating the input scenario in place. The engine returns new state; the reducer decides whether to keep it; persistence writes only what the reducer returned.
- Local repair loops that "usually" converge — bound every loop and return the bound-exhausted case explicitly.
- Reporting improvement by recomputing objectives differently from `kpi-and-comparison`. KPIs come from that module; the engine's internal cost function is not a KPI.
- Importing `src/db` or `getSessionUserId()` "to skip invalid users". The engine has no identity.

verify: `npx tsx verify/engine.verify.ts`, `npx tsc --noEmit`, `npm run check`.
