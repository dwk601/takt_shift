---
name: approval-gate
description: Covers takt_shift's human-in-the-loop boundary — review requests, the approval dialog, commit, schedule-revision increment, reject, and reset. Loads when work mentions approving or rejecting a scenario, "request review", the confirm dialog, committing a schedule, bumping the revision, or restoring the original fixture. Not for optimizer output (scheduling-engine), the diff shown in the dialog (kpi-and-comparison), agent tool exposure (webmcp-tools), or how the committed row is stored (persistence).
---

# Approval gate

This is the safety-critical path. Treat changes here as needing explicit justification. Persistence and auth do not relax it: a signed-in agent still cannot commit, and a saved draft is not a committed baseline.

## Sequence

`request review` (agent or human) → scenario enters review status → human sees the diff → **human clicks approve** → commit applies the scenario to the baseline, increments the schedule revision, and persistence writes that new `SandboxState`. Reject returns the scenario to editable status without touching the baseline or the revision.

## Non-negotiable

- **Commit is reachable only from a real user event on the approval control.** No commit from a reducer side effect, a `useEffect`, a timer, a route load, a keyboard shortcut, or any WebMCP handler.
- **`approve_and_commit` is constructed only in the approval dialog `onClick`.** A server function may *transport* that payload from that handler (load → reduce → save). No other module builds the command. Do not put it on a generic dispatch the agent can call with `{ type: "approve_and_commit" }`.
- Requesting review **must not** pre-approve, auto-approve after a delay, or default the dialog to a confirmed state. Login must not commit.
- The dialog shows the diff against the committed baseline before the approve control is usable. Approving something the human hasn't been shown defeats the whole product. Recompute against the current baseline at commit time (the row just loaded), not a stale client snapshot.
- **The revision increments exactly once per commit**, inside the commit command in the reducer. Nothing else may write the revision number — not SQL, not a trigger, not a default.
- Commit refuses a scenario that fails validation (overtime cap, protected orders) — the gate re-checks; it does not trust that optimize already did. Failed commit does not write.
- Reset restores the exact original fixture and the baseline that goes with it (`createInitialState()`), then persists. It is a command like any other, it is not a WebMCP tool, and it must be impossible to reach it accidentally from the approval dialog.

## Pitfalls

- Adding a `force`, `skipReview`, or `autoApprove` flag to the commit command "for testing". If tests need to commit, they call the reducer directly; the flag will leak to the tool layer and then to the server function.
- Treating review status as advisory and letting edits land while under review — the human would approve a diff that no longer matches.
- Assuming "the user is signed in, so the agent may confirm". Session authenticates; it does not approve.
- Committing in a loader after `in_review` was persisted across a refresh. Refresh must re-open the dialog, not auto-apply.

verify: `npx tsx verify/contract.verify.ts`, `npx tsx verify/reducer.verify.ts`, `npx tsc --noEmit`, `npm run check`, then in `npm run dev`: drive request-review from the agent side and confirm nothing commits without a click; confirm the revision advances by exactly 1 and only on approve; confirm reject and reset leave the baseline untouched and that the next load from SQLite agrees.
