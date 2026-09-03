---
name: webmcp-tools
description: Covers takt_shift's WebMCP surface — the tools a browser agent can call, their schemas, and the registration lifecycle. Loads when work mentions adding/renaming/removing a tool, tool descriptions or input schemas, what the agent is allowed to do, registering or unregistering on status change, or hydration-related registration bugs. Not for the reducer commands the tools call (scenario-state), commit/approval semantics (approval-gate), scheduling math (scheduling-engine), Better Auth wiring (`auth-better-auth`), or SQLite (persistence).
---

# WebMCP tools

Tools are a thin adapter: parse input → dispatch an existing command or call a pure read function → return a serializable result. No tool contains domain logic, SQL, or a session lookup of its own — mutating tools go through the same server-backed `dispatchCommand` as the UI, which already resolves the user (session, or the per-visitor anonymous cookie sandbox).

The agent runs in the visitor's browser. With no Better Auth session it acts on that visitor's anonymous cookie sandbox; with a session it acts on the user's sandbox. Session ≠ permission to commit.

## Boundaries

- **No commit tool. Ever.** The agent's terminal action is requesting review; commit is a human click (see `approval-gate`). Do not add a tool that increments the revision, approves, or "confirms" on the human's behalf, and do not add a parameter that skips review.
- **No catch-all `dispatch(command)` tool.** An agent-supplied `type` would let it send `approve_and_commit`. Each mutating tool constructs one specific command.
- Every mutating tool goes through `dispatchCommand`. If a tool needs behavior that no command provides, add the command first.
- Read tools return the same values the UI shows — inspect the factory, the scenario, KPIs, the diff. They must not compute their own numbers, and they must not read another user's row.
- Rejections are **returned as structured results**, not thrown. An agent that receives a violation code can correct itself; an opaque error ends the session. There is no "unauthenticated" rejection: the server always resolves a user.
- **Reset is not a tool.** It is a human control.

## Registration lifecycle

- Registration runs **only after client hydration** — never during render, module init, or SSR. The route mounts this tree inside `<ClientOnly>`. `@mcp-b/global` is imported dynamically inside an effect, never statically.
- **The registered tool set depends on scenario status, not on a session.** Tools that are illegal in the current status are unregistered, not left registered and failing. There is no signed-out tool set: the public bootstrap registers the same tools for every visitor, because the workspace is public. The reducer still rejects illegal commands (defense in depth).
- Registration is effectful and must clean up: unregister on unmount and before re-registering, or React StrictMode double-invocation leaves stale duplicates.
- Tool names are a public contract for the agent. Renaming one is a breaking change: update every registration site in the same edit and don't leave an alias behind.

The agreed mutating + read set:

`list_factory`, `get_scenario`, `compare_to_baseline`, `list_scenarios`, `list_revisions`, `create_scenario`, `select_scenario`, `move_order`, `optimize_scenario`, `request_review`.

Do not add `approve`, `commit`, `confirm`, or `reset` as a tool name.

## Schema and description discipline

- Input schemas accept **domain ids, not indices or labels** — ids are stable across scenarios, positions aren't. Never accept `userId`.
- Descriptions state the constraint the agent will otherwise trip over (protected orders can't move; overtime is capped; review ≠ commit). This is the only place the agent reads those rules, so keep them accurate when the domain changes.
- Payloads must be JSON-serializable both ways; never hand back a class instance, `Map`, or `Date` object.
- Parse failures use `INVALID_INPUT`. Do not fabricate `ILLEGAL_IN_STATUS` in the tool layer — that code is the reducer's.

verify: `npx tsx verify/contract.verify.ts`, `npx tsc --noEmit`, and `npm run check`, then manually in `npm run dev`: hydrate signed-out, confirm the tool list matches the current scenario status, change status, confirm it updates without duplicates.
