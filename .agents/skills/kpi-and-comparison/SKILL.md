---
name: kpi-and-comparison
description: Covers takt_shift KPI computation and scenario-vs-baseline diffing. Loads when work mentions KPIs, metrics, tradeoffs, "compare to baseline", before/after numbers, deltas, or what the comparison view / comparison tool returns. Not for the optimizer's internal cost function (scheduling-engine), domain types (domain-model), what happens after a human approves a comparison (approval-gate), or how the baseline is stored (persistence).
---

# KPIs and comparison

## Rules

- **Baseline means the committed revision**, not the current fixture and not the scenario's pre-optimize state. A scenario records the revision it branched from; diff against that user's committed snapshot so a scenario created before a commit still reports honestly.
- KPIs are **pure functions of a schedule and explicit catalog** — same schedule and catalog in, same numbers out. No reading reducer state, no time-of-day inputs, no better-auth, no SQLite.
- Comparison is read-only. Computing a diff must never normalize, repair, re-place, or persist anything; if the numbers look wrong, the bug is upstream.
- **One definition per KPI, in this module.** The engine's search heuristic and the UI must both call it rather than recomputing. Duplicated arithmetic here is how the agent and the human end up quoting different numbers.
- A diff reports both **KPI deltas and the order-level changes** that produced them (moved / resequenced / retimed), because the human approving needs the cause, not just the score. Protected orders must appear in the changed set exactly never — if one does, surface it as a violation rather than a delta.
- Deltas keep sign conventions explicit in the field name or type (e.g. improvement vs. raw change). Do not leave "lower is better" implicit for a caller to guess.
- Integer minutes and explicit rounding at the display edge only; never round before aggregating.
- **Do not persist derived KPIs.** Recompute from the stored schedule. A stale `makespan` column will disagree with the board.

## Pitfalls

- Diffing two scenarios that branched from different revisions and presenting it as baseline comparison.
- Silently omitting KPIs that are unchanged — the comparison surface should be stable in shape so the agent can rely on the keys.
- Reading another user's committed row because a server function forgot to key by `getSessionUserId()`. That is a persistence/auth bug, but it shows up here as a "wrong baseline".

verify: `npx tsx verify/kpi.verify.ts`, `npx tsx verify/diff.verify.ts`, `npx tsc --noEmit`, `npm run check`.
