/**
 * Runs every verify suite. Exits non-zero when any check fails.
 *
 *   npx tsx verify/run-all.ts
 */
import { summary } from "./harness";

await import("./fixture.verify");
await import("./validation.verify");
await import("./kpi.verify");
await import("./engine.verify");
await import("./diff.verify");
await import("./reducer.verify");
await import("./contract.verify");
await import("./format.verify");
await import("./typecheck.verify");

summary();
