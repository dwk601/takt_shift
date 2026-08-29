import assert from "node:assert/strict";
import { diffAgainstBaseline } from "#/domain/diff";
import { optimize, placeOrder } from "#/domain/engine";
import type { Revision } from "#/domain/types";
import { run, test } from "./harness";
import {
	baselinePlacements,
	codes,
	draftScenario,
	scheduleOf,
	seedCatalog,
	withPlacement,
} from "./support";

const baselineRevision = (): Revision => ({
	number: 1,
	schedule: scheduleOf(baselinePlacements()),
});

const KPI_KEYS = [
	"makespanMinutes",
	"overtimeMinutes",
	"paintChanges",
	"lateOrders",
	"onTimeOrders",
] as const;

test("diff: every KPI key is present even when the delta is zero", () => {
	const diff = diffAgainstBaseline(
		draftScenario(scheduleOf(baselinePlacements())),
		baselineRevision(),
		seedCatalog(),
	);
	assert.deepEqual(Object.keys(diff.kpis).sort(), [...KPI_KEYS].sort());
	for (const key of KPI_KEYS) {
		const metric = diff.kpis[key];
		assert.deepEqual(
			Object.keys(metric).sort(),
			["after", "before", "delta"],
			`${key} exposes before/after/delta`,
		);
		assert.equal(metric.delta, 0, `${key} delta is present and zero`);
		assert.equal(metric.before, metric.after);
	}
	assert.deepEqual(diff.changes, []);
	assert.deepEqual(diff.violations, []);
});

test("diff: baseline vs baseline reports the spec KPI values", () => {
	const diff = diffAgainstBaseline(
		draftScenario(scheduleOf(baselinePlacements())),
		baselineRevision(),
		seedCatalog(),
	);
	assert.equal(diff.kpis.makespanMinutes.before, 315);
	assert.equal(diff.kpis.overtimeMinutes.before, 0);
	assert.equal(diff.kpis.paintChanges.before, 2);
	assert.equal(diff.kpis.lateOrders.before, 0);
	assert.equal(diff.kpis.onTimeOrders.before, 10);
});

test("diff: delta is after - before", () => {
	const scenario = optimize(
		draftScenario(scheduleOf(baselinePlacements())),
		seedCatalog(),
	).scenario;
	const diff = diffAgainstBaseline(scenario, baselineRevision(), seedCatalog());
	for (const key of KPI_KEYS) {
		const metric = diff.kpis[key];
		assert.equal(
			metric.delta,
			metric.after - metric.before,
			`${key} delta = after - before`,
		);
	}
	assert.ok(
		diff.kpis.paintChanges.delta < 0,
		"fewer paint changes is a negative delta",
	);
});

test("diff: a worse scenario produces a positive overtime delta", () => {
	const scenario = draftScenario(
		scheduleOf(
			withPlacement(baselinePlacements(), "DOT-106", {
				startMinute: 450,
				endMinute: 525,
			}),
		),
	);
	const diff = diffAgainstBaseline(scenario, baselineRevision(), seedCatalog());
	assert.equal(diff.kpis.overtimeMinutes.before, 0);
	assert.equal(diff.kpis.overtimeMinutes.after, 45);
	assert.equal(diff.kpis.overtimeMinutes.delta, 45);
});

test("diff: a moved order is listed with kind moved and both positions", () => {
	const scenario = placeOrder(
		draftScenario(scheduleOf(baselinePlacements())),
		{ orderId: "DOT-101", machineId: "LINE-B", beforeOrderId: null },
		seedCatalog(),
	).scenario;
	const diff = diffAgainstBaseline(scenario, baselineRevision(), seedCatalog());
	const change = diff.changes.find((entry) => entry.orderId === "DOT-101");
	assert.ok(change, "DOT-101 appears in changes");
	assert.equal(change.kind, "moved");
	assert.equal(change.from.machineId, "LINE-A");
	assert.equal(change.to.machineId, "LINE-B");
	assert.equal(change.from.sequenceIndex, 0);
	assert.equal(change.to.sequenceIndex, 3);
	assert.equal(change.to.startMinute, 210);
	assert.equal(change.to.endMinute, 270);
});

test("diff: a resequenced order is listed with kind resequenced", () => {
	const scenario = placeOrder(
		draftScenario(scheduleOf(baselinePlacements())),
		{ orderId: "DOT-106", machineId: "LINE-A", beforeOrderId: "DOT-101" },
		seedCatalog(),
	).scenario;
	const diff = diffAgainstBaseline(scenario, baselineRevision(), seedCatalog());
	const change = diff.changes.find((entry) => entry.orderId === "DOT-106");
	assert.ok(change, "DOT-106 appears in changes");
	assert.equal(change.kind, "resequenced");
	assert.equal(change.from.sequenceIndex, 2);
	assert.equal(change.to.sequenceIndex, 0);
});

test("diff: a protected order in the changed set surfaces PROTECTED_ORDER_MOVED", () => {
	const scenario = draftScenario(
		scheduleOf(
			withPlacement(baselinePlacements(), "DOT-104", {
				machineId: "LINE-A",
				startMinute: 225,
				endMinute: 345,
			}),
		),
	);
	const diff = diffAgainstBaseline(scenario, baselineRevision(), seedCatalog());
	assert.ok(
		diff.changes.some((change) => change.orderId === "DOT-104"),
		"the protected order is still listed as a change",
	);
	assert.ok(
		diff.violations.some(
			(violation) =>
				violation.code === "PROTECTED_ORDER_MOVED" &&
				violation.orderId === "DOT-104",
		),
		`expected PROTECTED_ORDER_MOVED, got ${JSON.stringify(codes(diff.violations))}`,
	);
});

test("diff: is read-only — no repair, no mutation", () => {
	const scenario = draftScenario(
		scheduleOf(
			withPlacement(baselinePlacements(), "DOT-104", {
				machineId: "LINE-A",
				startMinute: 225,
				endMinute: 345,
			}),
		),
	);
	const baseline = baselineRevision();
	const scenarioSnapshot = JSON.stringify(scenario);
	const baselineSnapshot = JSON.stringify(baseline);
	diffAgainstBaseline(scenario, baseline, seedCatalog());
	assert.equal(JSON.stringify(scenario), scenarioSnapshot);
	assert.equal(JSON.stringify(baseline), baselineSnapshot);
});

test("diff: is deterministic and JSON-serializable", () => {
	const scenario = optimize(
		draftScenario(scheduleOf(baselinePlacements())),
		seedCatalog(),
	).scenario;
	const first = diffAgainstBaseline(scenario, baselineRevision(), seedCatalog());
	const second = diffAgainstBaseline(scenario, baselineRevision(), seedCatalog());
	assert.deepEqual(first, second);
	assert.deepEqual(JSON.parse(JSON.stringify(first)), first);
});

test("diff: KPIs and violations follow the supplied catalog", () => {
	const catalog = seedCatalog();
	catalog.calendar.shiftEndMinute = 200;
	const dot104 = catalog.orders.find((order) => order.id === "DOT-104");
	assert.ok(dot104);
	dot104.protected = false;

	const scenario = draftScenario(
		scheduleOf(
			withPlacement(baselinePlacements(), "DOT-104", {
				machineId: "LINE-A",
				startMinute: 225,
				endMinute: 345,
			}),
		),
	);
	const diff = diffAgainstBaseline(scenario, baselineRevision(), catalog);
	// LINE-A 225 (+25), LINE-B 210 (+10), LINE-C 315 (+115) past minute 200.
	assert.equal(diff.kpis.overtimeMinutes.before, 150);
	assert.equal(diff.kpis.overtimeMinutes.after, 145 + 10 + 115);
	assert.ok(
		diff.changes.some((change) => change.orderId === "DOT-104"),
		"the move is still reported as a change",
	);
	assert.deepEqual(
		codes(diff.violations),
		[],
		"an unprotected DOT-104 in the supplied catalog raises no violation",
	);

	const seedDiff = diffAgainstBaseline(
		scenario,
		baselineRevision(),
		seedCatalog(),
	);
	assert.equal(seedDiff.kpis.overtimeMinutes.before, 0);
	assert.ok(
		seedDiff.violations.some(
			(violation) => violation.code === "PROTECTED_ORDER_MOVED",
		),
		"the seed catalog still protects DOT-104",
	);
});

test("diff: diffs against the passed baseline revision, not the fixture", () => {
	const committedRevision: Revision = {
		number: 2,
		schedule: scheduleOf(
			withPlacement(baselinePlacements(), "DOT-108", {
				startMinute: 225,
				endMinute: 315,
			}),
		),
	};
	const scenario = draftScenario(scheduleOf(baselinePlacements()), {
		branchedFromRevision: 2,
	});
	const diff = diffAgainstBaseline(scenario, committedRevision, seedCatalog());
	assert.equal(scenario.branchedFromRevision, committedRevision.number);
	assert.deepEqual(diff.changes, []);
});

await run("diff");
