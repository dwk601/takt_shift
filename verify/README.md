# verify/

Verification scripts for the scheduling sandbox. There is no test runner and no
`test` npm script; all suites use the small `verify/harness.ts` collector.

```bash
npx tsx verify/run-all.ts
npx tsx verify/scaffold.test.ts
npx tsx verify/smoke.verify.ts # standalone production listener check, when present
```

| File | Covers |
| --- | --- |
| `fixture.verify.ts` | deep freeze, `createInitialState()` cloning, frozen dataset values |
| `validation.verify.ts` | overtime cap, protected order, overlap, unknown ids, never throws |
| `kpi.verify.ts` | `countPaintChanges`, `computeKpis`, baseline numbers, no rounding |
| `engine.verify.ts` | placement, optimizer determinism/idempotence, bounds, protected lock |
| `diff.verify.ts` | stable KPI keys, deltas, protected order changes |
| `reducer.verify.ts` | status matrix, revision increment, reset, optimizer signals, async cache store |
| `contract.verify.ts` | approve sites, tool names, `INVALID_INPUT`, reset/inert gating, purity boundaries |
| `scaffold.test.ts` | Clerk/SQLite/Drizzle wiring, scripts, listener, Docker and npm-only checks |
| `format.verify.ts` | Biome configuration and full-repository formatting checks |
| `typecheck.verify.ts` | `tsc --noEmit` with no exemptions |
| `visual-system.verify.ts` | tokens, fonts, dialog sibling of inert main, sandbox shell |
| `visual-factory.verify.ts` | factory inspector and scenario board |
| `visual-actions.verify.ts` | status-aware controls, violations, approval dialog gate |
| `visual-metrics.verify.ts` | KPI and comparison views, domain untouched |
| `theme-css.verify.ts` | light/dark tokens and theme CSS behavior |
| `theme-ui.verify.ts` | theme helper, bootstrap script, toggle wiring |

Additional persistence and smoke checks may be added as standalone tester suites;
production smoke is intentionally not part of `run-all`.
