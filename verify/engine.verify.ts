import assert from "node:assert/strict";
import { optimize, placeOrder } from "#/domain/engine";
import { computeKpis } from "#/domain/kpi";
import { baselineSchedule } from "#/domain/fixture";
import type { Schedule, Violation } from "#/domain/types";
import { validateCatalogSchedule } from "#/domain/validation";
import { run, test } from "./harness";
import {
	baselinePlacements,
	clone,
	codes,
	draftScenario,
	placementFor,
	scheduleOf,
	seedCatalog,
	sequenceIndexOf,
	withPlacement,
} from "./support";

const baselineScenario = () => draftScenario(scheduleOf(baselinePlacements()));

/** The seed catalog, with the fixture baseline as the protected reference. */
function validateSeedSchedule(schedule: Schedule): Violation[] {
	return validateCatalogSchedule(schedule, baselineSchedule, seedCatalog());
}

function protectedSignature(schedule: {
	placements: { orderId: string }[];
}): string {
	const placement = placementFor(
		schedule as never,
		"DOT-104",
	) as unknown as Record<string, unknown>;
	return JSON.stringify({
		placement,
		sequenceIndex: sequenceIndexOf(schedule as never, "DOT-104"),
	});
}

test("optimize: two runs from the same input are deep-equal", () => {
	const first = optimize(baselineScenario(), seedCatalog());
	const second = optimize(baselineScenario(), seedCatalog());
	assert.deepEqual(first.scenario, second.scenario);
	assert.equal(first.improved, second.improved);
	assert.deepEqual(first.violations, second.violations);
});

test("optimize: idempotent — optimize(optimize(s)) deep-equals optimize(s)", () => {
	const once = optimize(baselineScenario(), seedCatalog());
	const twice = optimize(once.scenario, seedCatalog());
	assert.deepEqual(twice.scenario, once.scenario);
});

test("optimize: a second pass reports improved false", () => {
	const once = optimize(baselineScenario(), seedCatalog());
	const twice = optimize(once.scenario, seedCatalog());
	assert.equal(twice.improved, false);
	assert.deepEqual(twice.violations, []);
});

test("optimize: OptimizeResult reports boundExhausted as a boolean", () => {
	const result = optimize(baselineScenario(), seedCatalog());
	assert.deepEqual(
		Object.keys(result).sort(),
		["boundExhausted", "improved", "scenario", "violations"],
		"optimize returns scenario, improved, boundExhausted and violations",
	);
	assert.equal(typeof result.boundExhausted, "boolean");
	assert.equal(
		result.boundExhausted,
		false,
		"the bounded search completes for the fixture-sized problem",
	);
});

test("optimize: boundExhausted is reported on every return path", () => {
	const secondPass = optimize(
		optimize(baselineScenario(), seedCatalog()).scenario,
		seedCatalog(),
	);
	assert.equal(typeof secondPass.boundExhausted, "boolean");
	assert.equal(secondPass.improved, false);

	const broken = draftScenario(
		scheduleOf(
			withPlacement(baselinePlacements(), "DOT-101", {
				startMinute: 940,
				endMinute: 1000,
			}),
		),
	);
	const invalid = optimize(broken, seedCatalog());
	assert.equal(typeof invalid.boundExhausted, "boolean");
	assert.equal(invalid.boundExhausted, false);
	assert.equal(invalid.improved, false);
});

test("optimize: the improved and boundExhausted signals are deterministic", () => {
	const first = optimize(baselineScenario(), seedCatalog());
	const second = optimize(baselineScenario(), seedCatalog());
	assert.equal(first.improved, second.improved);
	assert.equal(first.boundExhausted, second.boundExhausted);
});

test("optimize: protected DOT-104 is byte-identical pre/post", () => {
	const input = baselineScenario();
	const before = protectedSignature(input.schedule);
	const result = optimize(input, seedCatalog());
	assert.equal(protectedSignature(result.scenario.schedule), before);

	const placement = placementFor(result.scenario.schedule, "DOT-104");
	assert.deepEqual(placement, {
		orderId: "DOT-104",
		machineId: "LINE-B",
		startMinute: 0,
		endMinute: 120,
	});
	assert.equal(sequenceIndexOf(result.scenario.schedule, "DOT-104"), 0);
});

test("optimize: output is valid and never over the 360 minute cap", () => {
	const result = optimize(baselineScenario(), seedCatalog());
	assert.deepEqual(validateSeedSchedule(result.scenario.schedule), []);
	assert.ok(computeKpis(result.scenario.schedule, seedCatalog()).overtimeMinutes <= 360);
});

test("optimize: does not mutate its input scenario", () => {
	const input = baselineScenario();
	const snapshot = JSON.stringify(input);
	optimize(input, seedCatalog());
	assert.equal(JSON.stringify(input), snapshot);
});

test("optimize: keeps every order placed exactly once", () => {
	const result = optimize(baselineScenario(), seedCatalog());
	const orderIds = result.scenario.schedule.placements
		.map((placement) => placement.orderId)
		.sort();
	assert.deepEqual(orderIds, [
		"DOT-101",
		"DOT-102",
		"DOT-103",
		"DOT-104",
		"DOT-105",
		"DOT-106",
		"DOT-107",
		"DOT-108",
		"DOT-109",
		"DOT-110",
	]);
});

test("optimize: never worsens the objective KPIs", () => {
	const input = baselineScenario();
	const before = computeKpis(input.schedule, seedCatalog());
	const after = computeKpis(optimize(input, seedCatalog()).scenario.schedule, seedCatalog());
	assert.ok(after.overtimeMinutes <= before.overtimeMinutes);
	assert.ok(after.paintChanges <= before.paintChanges);
	assert.ok(after.lateOrders <= before.lateOrders);
});

test("optimize: preserves scenario identity fields", () => {
	const input = baselineScenario();
	const result = optimize(input, seedCatalog());
	assert.equal(result.scenario.id, input.id);
	assert.equal(result.scenario.label, input.label);
	assert.equal(result.scenario.status, input.status);
	assert.equal(result.scenario.branchedFromRevision, input.branchedFromRevision);
});

test("optimize: an already-optimal schedule is returned untouched with improved false", () => {
	const optimal = optimize(baselineScenario(), seedCatalog()).scenario;
	const again = optimize(clone(optimal), seedCatalog());
	assert.equal(again.improved, false);
	assert.deepEqual(again.scenario, optimal);
});

test("optimize: an invalid input schedule is reported, not repaired", () => {
	// Over the overtime cap: LINE-A last end 1000 => 520 minutes overtime.
	const broken = draftScenario(
		scheduleOf(
			withPlacement(baselinePlacements(), "DOT-101", {
				startMinute: 940,
				endMinute: 1000,
			}),
		),
	);
	const snapshot = JSON.stringify(broken);
	const result = optimize(broken, seedCatalog());
	assert.equal(result.improved, false);
	assert.equal(JSON.stringify(result.scenario), snapshot);
	assert.ok(
		result.violations.some(
			(violation) => violation.code === "OVERTIME_CAP_EXCEEDED",
		),
		`expected OVERTIME_CAP_EXCEEDED, got ${JSON.stringify(codes(result.violations))}`,
	);
});

test("placeOrder: a legal move re-times the target machine and leaves others alone", () => {
	const input = baselineScenario();
	const result = placeOrder(
		input,
		{
			orderId: "DOT-106",
			machineId: "LINE-A",
			beforeOrderId: "DOT-101",
		},
		seedCatalog(),
	);
	assert.deepEqual(result.violations, []);
	assert.deepEqual(placementFor(result.scenario.schedule, "DOT-106"), {
		orderId: "DOT-106",
		machineId: "LINE-A",
		startMinute: 0,
		endMinute: 75,
	});
	assert.deepEqual(placementFor(result.scenario.schedule, "DOT-101"), {
		orderId: "DOT-101",
		machineId: "LINE-A",
		startMinute: 75,
		endMinute: 135,
	});
	// LINE-C untouched.
	assert.deepEqual(placementFor(result.scenario.schedule, "DOT-108"), {
		orderId: "DOT-108",
		machineId: "LINE-C",
		startMinute: 225,
		endMinute: 315,
	});
});

test("placeOrder: beforeOrderId null appends onto the target machine", () => {
	const result = placeOrder(
		baselineScenario(),
		{
			orderId: "DOT-101",
			machineId: "LINE-B",
			beforeOrderId: null,
		},
		seedCatalog(),
	);
	assert.deepEqual(result.violations, []);
	assert.deepEqual(placementFor(result.scenario.schedule, "DOT-101"), {
		orderId: "DOT-101",
		machineId: "LINE-B",
		startMinute: 210,
		endMinute: 270,
	});
	// Source machine repacks from 0 without gaps.
	assert.deepEqual(placementFor(result.scenario.schedule, "DOT-102"), {
		orderId: "DOT-102",
		machineId: "LINE-A",
		startMinute: 0,
		endMinute: 90,
	});
});

test("placeOrder: does not mutate its input scenario", () => {
	const input = baselineScenario();
	const snapshot = JSON.stringify(input);
	placeOrder(
		input,
		{
			orderId: "DOT-101",
			machineId: "LINE-B",
			beforeOrderId: null,
		},
		seedCatalog(),
	);
	assert.equal(JSON.stringify(input), snapshot);
});

test("placeOrder: moving a protected order returns the input scenario plus violations", () => {
	const input = baselineScenario();
	const snapshot = JSON.stringify(input);
	const result = placeOrder(
		input,
		{
			orderId: "DOT-104",
			machineId: "LINE-A",
			beforeOrderId: null,
		},
		seedCatalog(),
	);
	assert.ok(
		result.violations.some(
			(violation) => violation.code === "PROTECTED_ORDER_MOVED",
		),
		`expected PROTECTED_ORDER_MOVED, got ${JSON.stringify(codes(result.violations))}`,
	);
	assert.equal(result.scenario, input, "the input scenario is returned as-is");
	assert.equal(JSON.stringify(result.scenario), snapshot);
});

test("placeOrder: resequencing around a protected order is rejected", () => {
	const input = baselineScenario();
	const result = placeOrder(
		input,
		{
			orderId: "DOT-109",
			machineId: "LINE-B",
			beforeOrderId: "DOT-104",
		},
		seedCatalog(),
	);
	assert.ok(
		result.violations.some(
			(violation) => violation.code === "PROTECTED_ORDER_MOVED",
		),
		`expected PROTECTED_ORDER_MOVED, got ${JSON.stringify(codes(result.violations))}`,
	);
	assert.equal(result.scenario, input);
});

test("placeOrder: unknown order and unknown machine are rejected without change", () => {
	const input = baselineScenario();
	const unknownOrder = placeOrder(
		input,
		{
			orderId: "DOT-999",
			machineId: "LINE-A",
			beforeOrderId: null,
		},
		seedCatalog(),
	);
	assert.equal(unknownOrder.scenario, input);
	assert.ok(
		unknownOrder.violations.some(
			(violation) => violation.code === "UNKNOWN_ORDER",
		),
		`expected UNKNOWN_ORDER, got ${JSON.stringify(codes(unknownOrder.violations))}`,
	);

	const unknownMachine = placeOrder(
		input,
		{
			orderId: "DOT-101",
			machineId: "LINE-Z",
			beforeOrderId: null,
		},
		seedCatalog(),
	);
	assert.equal(unknownMachine.scenario, input);
	assert.ok(
		unknownMachine.violations.some(
			(violation) => violation.code === "UNKNOWN_MACHINE",
		),
		`expected UNKNOWN_MACHINE, got ${JSON.stringify(codes(unknownMachine.violations))}`,
	);
});

test("placeOrder: an unknown beforeOrderId on the target machine is rejected", () => {
	const input = baselineScenario();
	const result = placeOrder(
		input,
		{
			orderId: "DOT-101",
			machineId: "LINE-A",
			beforeOrderId: "DOT-108",
		},
		seedCatalog(),
	);
	assert.ok(result.violations.length > 0, "an off-machine anchor is rejected");
	assert.equal(result.scenario, input);
});

test("optimize: is idempotent from manually edited drafts too", () => {
	const moves: { orderId: string; machineId: string; beforeOrderId: string | null }[] =
		[
			{ orderId: "DOT-101", machineId: "LINE-B", beforeOrderId: null },
			{ orderId: "DOT-110", machineId: "LINE-A", beforeOrderId: "DOT-102" },
			{ orderId: "DOT-108", machineId: "LINE-A", beforeOrderId: null },
			{ orderId: "DOT-103", machineId: "LINE-B", beforeOrderId: null },
			{ orderId: "DOT-105", machineId: "LINE-A", beforeOrderId: "DOT-101" },
		];
	for (const move of moves) {
		const label = `${move.orderId}->${move.machineId}@${move.beforeOrderId}`;
		const moved = placeOrder(baselineScenario(), move, seedCatalog());
		assert.deepEqual(moved.violations, [], `${label} is a legal move`);

		const once = optimize(moved.scenario, seedCatalog());
		const twice = optimize(once.scenario, seedCatalog());
		assert.deepEqual(twice.scenario, once.scenario, `${label} is idempotent`);
		assert.equal(twice.improved, false, `${label} has nothing left to improve`);
		assert.deepEqual(
			validateSeedSchedule(once.scenario.schedule),
			[],
			`${label} optimizes to a valid schedule`,
		);
		assert.equal(
			protectedSignature(once.scenario.schedule),
			protectedSignature(moved.scenario.schedule),
			`${label} keeps DOT-104 fixed`,
		);
	}
});

test("placeOrder: repacks with the supplied catalog's durations", () => {
	const catalog = seedCatalog();
	const dot106 = catalog.orders.find((order) => order.id === "DOT-106");
	assert.ok(dot106);
	dot106.durationMinutes = 10;

	const result = placeOrder(
		baselineScenario(),
		{ orderId: "DOT-106", machineId: "LINE-A", beforeOrderId: "DOT-101" },
		catalog,
	);
	assert.deepEqual(result.violations, []);
	assert.deepEqual(placementFor(result.scenario.schedule, "DOT-106"), {
		orderId: "DOT-106",
		machineId: "LINE-A",
		startMinute: 0,
		endMinute: 10,
	});
	assert.deepEqual(
		placementFor(result.scenario.schedule, "DOT-101"),
		{
			orderId: "DOT-101",
			machineId: "LINE-A",
			startMinute: 10,
			endMinute: 70,
		},
		"the machine repacks behind the supplied duration, not the fixture's 75",
	);
});

test("placeOrder: an order only the supplied catalog knows about is placeable", () => {
	const catalog = seedCatalog();
	catalog.orders = catalog.orders.filter((order) => order.id !== "DOT-110");
	const withoutDot110 = draftScenario(
		scheduleOf(
			baselinePlacements().filter(
				(placement) => placement.orderId !== "DOT-110",
			),
		),
	);
	const result = placeOrder(
		withoutDot110,
		{ orderId: "DOT-110", machineId: "LINE-A", beforeOrderId: null },
		catalog,
	);
	assert.equal(result.scenario, withoutDot110);
	assert.ok(
		result.violations.some(
			(violation) =>
				violation.code === "UNKNOWN_ORDER" && violation.orderId === "DOT-110",
		),
		`expected UNKNOWN_ORDER, got ${JSON.stringify(codes(result.violations))}`,
	);
});

test("optimize: sequences the supplied catalog, not the fixture", () => {
	const catalog = seedCatalog();
	for (const order of catalog.orders) {
		if (order.id === "DOT-104") continue;
		order.durationMinutes = 20;
	}
	const result = optimize(baselineScenario(), catalog);
	assert.equal(
		result.improved,
		true,
		"shrinking every free order leaves a strictly better schedule",
	);
	for (const placement of result.scenario.schedule.placements) {
		if (placement.orderId === "DOT-104") continue;
		assert.equal(
			placement.endMinute - placement.startMinute,
			20,
			`${placement.orderId} must be timed from the supplied catalog`,
		);
	}
	assert.deepEqual(
		validateCatalogSchedule(
			result.scenario.schedule,
			baselineSchedule,
			catalog,
		),
		[],
		"the optimized schedule is valid under the catalog it was built from",
	);
	assert.deepEqual(
		optimize(baselineScenario(), catalog).scenario,
		result.scenario,
		"a non-seed catalog is optimized deterministically too",
	);
	assert.deepEqual(
		placementFor(result.scenario.schedule, "DOT-104"),
		{
			orderId: "DOT-104",
			machineId: "LINE-B",
			startMinute: 0,
			endMinute: 120,
		},
		"the protected order is still byte-identical",
	);
});

test("optimize: the protected set is read from the supplied catalog", () => {
	const catalog = seedCatalog();
	const dot104 = catalog.orders.find((order) => order.id === "DOT-104");
	assert.ok(dot104);
	dot104.protected = false;
	const result = optimize(baselineScenario(), catalog);
	assert.equal(result.improved, true);
	const moved = placementFor(result.scenario.schedule, "DOT-104");
	assert.ok(moved);
	assert.notDeepEqual(
		moved,
		{
			orderId: "DOT-104",
			machineId: "LINE-B",
			startMinute: 0,
			endMinute: 120,
		},
		"an unprotected DOT-104 is free to be resequenced",
	);
	assert.equal(
		moved.endMinute - moved.startMinute,
		120,
		"its duration still comes from the supplied catalog",
	);
	assert.deepEqual(
		placementFor(
			optimize(baselineScenario(), seedCatalog()).scenario.schedule,
			"DOT-104",
		),
		{
			orderId: "DOT-104",
			machineId: "LINE-B",
			startMinute: 0,
			endMinute: 120,
		},
		"the seed catalog still pins DOT-104",
	);
	assert.deepEqual(
		validateCatalogSchedule(
			result.scenario.schedule,
			baselineSchedule,
			catalog,
		),
		[],
		"the result is valid under the catalog that produced it",
	);
});

test("placeOrder: is deterministic for the same input", () => {
	const first = placeOrder(
		baselineScenario(),
		{
			orderId: "DOT-110",
			machineId: "LINE-A",
			beforeOrderId: "DOT-102",
		},
		seedCatalog(),
	);
	const second = placeOrder(
		baselineScenario(),
		{
			orderId: "DOT-110",
			machineId: "LINE-A",
			beforeOrderId: "DOT-102",
		},
		seedCatalog(),
	);
	assert.deepEqual(first.scenario, second.scenario);
	assert.deepEqual(first.violations, second.violations);
});

await run("engine");
