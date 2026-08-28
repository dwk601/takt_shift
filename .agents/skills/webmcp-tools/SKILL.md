---
name: webmcp-tools
description: Covers takt_shift's WebMCP surface — the tools a browser agent can call, their schemas, and the registration lifecycle. Loads when work mentions adding/renaming/removing a tool, tool descriptions or input schemas, what the agent is allowed to do, registering or unregistering on status change, or hydration-related registration bugs. Not for the reducer commands the tools call (scenario-state), commit/approval semantics (approval-gate), or scheduling math (scheduling-engine).
---

# WebMCP tools

Tools are a thin adapter: parse input → dispatch an existing command or call a pure read function → return a serializable result. No tool contains domain logic.

## Boundaries

- **No commit tool. Ever.** The agent's terminal action is requesting review; commit is a human click (see `approval-gate`). Do not add a tool that increments the revision, approves, or "confirms" on the human's behalf, and do not add a parameter that skips review.
- Every mutating tool goes through `dispatch`. If a tool needs behavior that no command provides, add the command first.
- Read tools return the same values the UI shows — inspect the factory, the scenario, KPIs, the diff. They must not compute their own numbers.
- Rejections are **returned as structured results**, not thrown. An agent that receives a violation code can correct itself; an opaque error ends the session.

## Registration lifecycle

- Registration runs **only after client hydration** — never during render, module init, or SSR. Registering in a component body or on the server produces duplicate or ghost tools.
- **The registered tool set depends on scenario status.** Tools that are illegal in the current status are unregistered, not left registered and failing. The reducer still rejects illegal commands (defense in depth) — but the agent should not see a tool it cannot use.
- Registration is effectful and must clean up: unregister on unmount and before re-registering, or React StrictMode double-invocation leaves stale duplicates.
- Tool names are a public contract for the agent. Renaming one is a breaking change: update every registration site in the same edit and don't leave an alias behind.

## Schema and description discipline

- Input schemas accept **domain ids, not indices or labels** — ids are stable across scenarios, positions aren't.
- Descriptions state the constraint the agent will otherwise trip over (protected orders can't move; overtime is capped; review ≠ commit). This is the only place the agent reads those rules, so keep them accurate when the domain changes.
- Payloads must be JSON-serializable both ways; never hand back a class instance, `Map`, or `Date` object.

verify: `npx tsc --noEmit`, `npm run check`, then manually in `npm run dev`: hydrate, confirm the tool list matches the current scenario status, change status, confirm it updates without duplicates. `TBD — add an automated registration test when a test runner exists.`
