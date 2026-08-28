# verify/

Test-only scripts for the scheduling sandbox. No test runner, no `test` script,
no changes to `src/**`, `package.json`, or config.

```bash
npx tsx verify/run-all.ts        # everything, exits non-zero on failure
npx tsx verify/scaffold.test.ts  # scaffold-cleanup checks (node:test)
npx tsx verify/engine.verify.ts  # one suite
```

| File | Covers |
| --- | --- |
| `fixture.verify.ts` | deep freeze, `createInitialState()` cloning, frozen dataset values |
| `validation.verify.ts` | `OVERTIME_CAP_MINUTES`, protected order, overlap, unknown ids, never throws |
| `kpi.verify.ts` | `countPaintChanges`, `computeKpis` baseline numbers, no rounding |
| `engine.verify.ts` | `placeOrder` rejection semantics, optimizer determinism/idempotence, `improved`/`boundExhausted`, protected lock |
| `diff.verify.ts` | stable KPI keys, `delta = after - before`, protected order in changes |
| `reducer.verify.ts` | status matrix, revision increment, reset, optimizer signals, store dispatch result |
| `contract.verify.ts` | file-level contracts (approve sites, tool names, `INVALID_INPUT`, reset/inert gating, domain purity) |
| `format.verify.ts` | `scripts.check === "biome check"`, full-repo `biome check`, `npm run check` |
| `typecheck.verify.ts` | `tsc --noEmit` with no exemptions |
| `scaffold.test.ts` | scaffold cleanup: no clerk/drizzle/sqlite/dotenv/devtools, npm-only lockfile |

`harness.ts` is a ~50-line collector (`test` / `run` / `summary`); `support.ts`
holds fixture-derived builders.
