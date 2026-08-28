# verify/

Test-only scripts for the scheduling sandbox. No test runner, no `test` script,
no changes to `src/**`, `package.json`, or config.

```bash
npx tsx verify/run-all.ts        # everything, exits non-zero on failure
npx tsx verify/engine.verify.ts  # one suite
```

| File | Covers |
| --- | --- |
| `fixture.verify.ts` | deep freeze, `createInitialState()` cloning, frozen dataset values |
| `validation.verify.ts` | overtime cap, protected order, overlap, unknown ids, never throws |
| `kpi.verify.ts` | `countPaintChanges`, `computeKpis` baseline numbers, no rounding |
| `engine.verify.ts` | `placeOrder` rejection semantics, optimizer determinism/idempotence, protected lock |
| `diff.verify.ts` | stable KPI keys, `delta = after - before`, protected order in changes |
| `reducer.verify.ts` | status matrix, revision increment, reset, store dispatch result |
| `contract.verify.ts` | file-level contracts (approve sites, tool names, domain purity) |
| `format.verify.ts` | `biome check` on implementation-owned paths |
| `typecheck.verify.ts` | `tsc --noEmit`, ignoring the leftover `drizzle.config.ts` scaffold |

`harness.ts` is a ~50-line collector (`test` / `run` / `summary`); `support.ts`
holds fixture-derived builders.
