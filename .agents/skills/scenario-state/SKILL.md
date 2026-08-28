---
name: scenario-state
description: Covers takt_shift's command reducer — the single mutation path shared by manual UI controls and WebMCP handlers. Loads when work mentions adding or renaming a command, changing the reducer or dispatch, wiring a button/form/drag interaction to state, scenario status transitions, or "why did the UI and the agent diverge". Not for the pure scheduling math (scheduling-engine), SQLite/schema (persistence), Better Auth sessions (`auth-better-auth`), tool registration and schemas (webmcp-tools), or approval/commit semantics (approval-gate).
---

# Scenario state

One reducer owns scenario state. Every mutation — create, place/move, optimize, request review, commit, reset — is a command dispatched to it. Persistence writes the reducer's output; it does not invent a second write path.

## Contract

- Commands are a **discriminated union** with serializable payloads only. No functions, class instances, DOM references, or `userId`: an agent must be able to express any command as JSON, and the server binds identity from `getSessionUserId()`.
- The reducer is **pure and synchronous**. It calls engine/KPI functions (also pure) and returns new state. It imports only from `src/domain/` and `./commands`. Anything async (auth, load, save) happens *around* it, not inside it.
- **The reducer runs in one place per command — the server function.** The client store is a cache: hydrate from a loader, replace the snapshot with the returned state, do not reduce locally *and* on the server. Tests may call the reducer directly.
- Commands are **validated at the boundary and rejected as data**, not thrown: an invalid command returns an unchanged state plus a structured rejection using the same violation codes as domain validation. Rejected commands are not persisted. Both the button and the tool handler render/forward that result.
- Every command carries enough payload to be replayed against the same starting state and produce the same result.
- **Status transitions live in the reducer.** A command that is illegal in the current status (e.g. editing a scenario already under review) is rejected there — not guarded only in the UI, which the agent bypasses, nor only in the tool layer, which the human bypasses.

## The one rule that matters

A manual control and a WebMCP handler for the same operation must dispatch the **same command with the same payload shape**. Concretely, when you add a command:

1. Add the variant + reducer case.
2. Wire the UI control to dispatch it (via the server-backed `dispatchCommand`).
3. Decide explicitly whether it is agent-exposed and, if so, add the tool in `webmcp-tools` calling the *same* dispatch.
4. Do not add a catch-all "run any command" tool — that would let an agent send `approve_and_commit`.

If a UI handler contains scheduling logic, KPI math, a direct state write, or a raw SQL/Drizzle update, that is the bug — move it into the command (and let persistence save the result).

`approve_and_commit` is **constructed only** in the approval dialog `onClick`. See `approval-gate`.

## Client cache

- `useSyncExternalStore` over a small store, not `useReducer` in React, not a mirrored `useState` of the schedule.
- `dispatchCommand` is async once the server is the source of truth. Wait for the result; do not optimistic-update placements.
- Hydrate `ScenarioProvider` from a signed-in loader. An empty in-memory `createInitialState()` is only the seed function — after restore, first paint for a returning user must come from SQLite.

## Pitfalls

- A "quick" local `useState` mirror of scenario data that drifts from the store, so the agent's view and the screen disagree.
- Running the reducer on the client for snappiness and again on the server — split-brain, especially with two tabs.
- Deriving KPIs/diffs into stored state instead of computing them from the scenario — stale derived data is indistinguishable from a wrong optimizer.
- Introducing a second store or a mutation helper that bypasses dispatch "just for reset". Reset is a command.
- Putting `userId` on a command "so the server knows who". The server already knows from `getSessionUserId()`.

verify: `npx tsx verify/reducer.verify.ts`, `npx tsx verify/contract.verify.ts`, `npx tsc --noEmit`, `npm run check`. When server dispatch lands, update the contract test that currently forbids `createServerFn`.
