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
await import("./public-judging-access.verify");
await import("./public-visitor-session.verify");
await import("./pages.verify");
await import("./hero-motion.verify");
await import("./scaffold.test");
await import("./persistence.verify");
await import("./db-open-migrate.verify");
await import("./format.verify");
await import("./typecheck.verify");
await import("./visual-system.verify");
await import("./visual-factory.verify");
await import("./visual-actions.verify");
await import("./visual-metrics.verify");
await import("./theme-css.verify");
await import("./theme-ui.verify");
await import("./coolify-ops.verify");
await import("./strip-copy-sandbox-page.verify");
await import("./strip-copy-controls.verify");
await import("./strip-copy-kpi.verify");
await import("./strip-copy-comparison.verify");
await import("./strip-copy-approval.verify");
await import("./strip-copy-scenario-board.verify");
await import("./strip-copy-scenario-list.verify");
await import("./strip-copy-revisions.verify");

summary();
