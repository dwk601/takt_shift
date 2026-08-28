---
name: approval-gate
description: Covers takt_shift's human-in-the-loop boundary — review requests, the approval dialog, commit, schedule-revision increment, reject, and reset. Loads when work mentions approving or rejecting a scenario, "request review", the confirm dialog, committing a schedule, bumping the revision, or restoring the original fixture. Not for optimizer output (scheduling-engine), the diff shown in the dialog (kpi-and-comparison), or agent tool exposure (webmcp-tools).
---

# Approval gate

This is the safety-critical path. Treat changes here as needing explicit justification.

## Sequence

`request review` (agent or human) → scenario enters review status → human sees the diff → **human clicks approve** → commit applies the scenario to the baseline and increments the schedule revision. Reject returns the scenario to editable status without touching the baseline or the revision.

## Non-negotiable

- **Commit is reachable only from a real user event on the approval control.** No commit from a reducer side effect, a `useEffect`, a timer, a route load, a keyboard shortcut, or any WebMCP handler.
- Requesting review **must not** pre-approve, auto-approve after a delay, or default the dialog to a confirmed state.
- The dialog shows the diff against the committed baseline before the approve control is usable. Approving something the human hasn't been shown defeats the whole product.
- **The revision increments exactly once per commit**, inside the commit command. Nothing else may write the revision number.
- Commit refuses a scenario that fails validation (overtime cap, protected orders) — the gate re-checks; it does not trust that optimize already did.
- Reset restores the exact original fixture and the baseline that goes with it. It is a command like any other, and it must be impossible to reach it accidentally from the approval dialog.

## Pitfalls

- Adding a `force`, `skipReview`, or `autoApprove` flag to the commit command "for testing". If tests need to commit, they call the reducer directly; the flag will leak to the tool layer.
- Treating review status as advisory and letting edits land while under review — the human would approve a diff that no longer matches.
- Committing while a stale diff is on screen: recompute against the current baseline at commit time.

verify: `npx tsc --noEmit`, `npm run check`, then in `npm run dev`: drive request-review from the agent side and confirm nothing commits without a click; confirm the revision advances by exactly 1 and only on approve; confirm reject and reset leave the baseline untouched. `TBD — add an automated gate test when a test runner exists.`
