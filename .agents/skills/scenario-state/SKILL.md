---
name: scenario-state
description: Covers takt_shift's command reducer — the single mutation path shared by manual UI controls and WebMCP handlers. Loads when work mentions adding or renaming a command, changing the reducer or dispatch, wiring a button/form/drag interaction to state, scenario status transitions, or "why did the UI and the agent diverge". Not for the pure scheduling math (scheduling-engine), tool registration and schemas (webmcp-tools), or approval/commit semantics (approval-gate).
---

# Scenario state

One reducer owns scenario state. Every mutation — create, place/move, optimize, request review, commit, reset — is a command dispatched to it.

## Contract

- Commands are a **discriminated union** with serializable payloads only. No functions, class instances, or DOM references: an agent must be able to express any command as JSON.
- The reducer is **pure and synchronous**. It calls engine/KPI functions (also pure) and returns new state. Anything async happens before dispatch, not inside it.
- Commands are **validated at the boundary and rejected as data**, not thrown: an invalid command returns an unchanged state plus a structured rejection using the same violation codes as domain validation. Both the button and the tool handler render/forward that result.
- Every command carries enough payload to be replayed against the same starting state and produce the same result.
- **Status transitions live in the reducer.** A command that is illegal in the current status (e.g. editing a scenario already under review) is rejected there — not guarded only in the UI, which the agent bypasses, nor only in the tool layer, which the human bypasses.

## The one rule that matters

A manual control and a WebMCP handler for the same operation must dispatch the **same command with the same payload shape**. Concretely, when you add a command:

1. Add the variant + reducer case.
2. Wire the UI control to dispatch it.
3. Decide explicitly whether it is agent-exposed and, if so, add the tool in `webmcp-tools` calling the *same* dispatch.

If a UI handler contains scheduling logic, KPI math, or a direct state write, that is the bug — move it into the command.

## Pitfalls

- A "quick" local `useState` mirror of scenario data that drifts from the reducer, so the agent's view and the screen disagree.
- Optimistic UI: there is no server, so there is nothing to be optimistic about.
- Deriving KPIs/diffs into stored state instead of computing them from the scenario — stale derived data is indistinguishable from a wrong optimizer.
- Introducing a second store or a mutation helper that bypasses dispatch "just for reset". Reset is a command.

verify: `npx tsc --noEmit` (exhaustive `switch` over the command union catches most regressions), `npm run check`. Reducer behavior tests: `TBD — add when a test runner exists`.
