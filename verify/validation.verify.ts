import assert from "node:assert/strict";
import { baselineSchedule, FACTORY_FIXTURE } from "#/domain/fixture";
import type { Schedule, Violation } from "#/domain/types";
import { OVERTIME_CAP_MINUTES } from "#/domain/types";
import {
	validateCatalogSchedule,
	validateSchedule,
} from "#/domain/validation";
import { run, test } from "./harness";
import {
	baselinePlacements,
	codes,
	scheduleOf,
	seedCatalog,
	withPlacement,
} from "./support";

const fixtureContext = {
	orders: FACTORY_FIXTURE.orders,
	machines: FACTORY_FIXTURE.machines,
	calendar: FACTORY_FIXTURE.calendar,
	protectedPlacements: [],
};

/** The seed catalog, with the fixture baseline as the protected reference. */
function validateSeedSchedule(schedule: Schedule): Violation[] {
	return validateCatalogSchedule(schedule, baselineSchedule, seedCatalog());
}

test("validation: OVERTIME_CAP_MINUTES is exported as 360", () => {
	assert.equal(OVERTIME_CAP_MINUTES, 360);
	assert.equal(Number.isInteger(OVERTIME_CAP_MINUTES), true);
});

test("validation: the cap message reports the exported constant", () => {
	const placements = withPlacement(baselinePlacements(), "DOT-101", {
		startMinute: 781,
		endMinute: 841,
	});
	const violation = validateSeedSchedule(scheduleOf(placements)).find(
		(candidate) => candidate.code === "OVERTIME_CAP_EXCEEDED",
	);
	assert.ok(violation, "the cap violation exists");
	assert.ok(
		violation.message.includes(`${OVERTIME_CAP_MINUTES}`),
		`message must quote the cap constant, got: ${violation.message}`,
	);
});

test("validation: the baseline schedule is clean", () => {
	assert.deepEqual(validateSeedSchedule(scheduleOf(baselinePlacements())), []);
});

test("validation: total overtime of exactly 360 is legal", () => {
	// DOT-101 pushed to 780-840 on LINE-A: last end 840 => 360 minutes overtime.
	const placements = withPlacement(baselinePlacements(), "DOT-101", {
		startMinute: 780,
		endMinute: 840,
	});
	const violations = validateSeedSchedule(scheduleOf(placements));
	assert.deepEqual(violations, [], "360 minutes must be at the cap, not over");
});

test("validation: total overtime of 361 yields OVERTIME_CAP_EXCEEDED", () => {
	const placements = withPlacement(baselinePlacements(), "DOT-101", {
		startMinute: 781,
		endMinute: 841,
	});
	const violations = validateSeedSchedule(scheduleOf(placements));
	assert.ok(
		violations.some(
			(violation) => violation.code === "OVERTIME_CAP_EXCEEDED",
		),
		`expected OVERTIME_CAP_EXCEEDED, got ${JSON.stringify(codes(violations))}`,
	);
	assert.ok(violations.length > 0, "an over-cap schedule is invalid, not warned");
});

test("validation: overtime sums across machines", () => {
	// LINE-A last end 680 (+200) and LINE-C last end 680 (+200) => 400 > 360.
	let placements = withPlacement(baselinePlacements(), "DOT-106", {
		startMinute: 620,
		endMinute: 680,
	});
	placements = withPlacement(placements, "DOT-108", {
		startMinute: 590,
		endMinute: 680,
	});
	const violations = validateSeedSchedule(scheduleOf(placements));
	assert.ok(
		violations.some((violation) => violation.code === "OVERTIME_CAP_EXCEEDED"),
		`expected OVERTIME_CAP_EXCEEDED, got ${JSON.stringify(codes(violations))}`,
	);
});

test("validation: protected order changing machine yields PROTECTED_ORDER_MOVED", () => {
	const placements = withPlacement(baselinePlacements(), "DOT-104", {
		machineId: "LINE-A",
		startMinute: 300,
		endMinute: 420,
	});
	const violations = validateSeedSchedule(scheduleOf(placements));
	assert.ok(
		violations.some(
			(violation) =>
				violation.code === "PROTECTED_ORDER_MOVED" &&
				violation.orderId === "DOT-104",
		),
		`expected PROTECTED_ORDER_MOVED, got ${JSON.stringify(codes(violations))}`,
	);
});

test("validation: protected order changing startMinute yields PROTECTED_ORDER_MOVED", () => {
	let placements = withPlacement(baselinePlacements(), "DOT-104", {
		startMinute: 30,
		endMinute: 150,
	});
	placements = withPlacement(placements, "DOT-109", {
		startMinute: 150,
		endMinute: 180,
	});
	placements = withPlacement(placements, "DOT-107", {
		startMinute: 180,
		endMinute: 240,
	});
	const violations = validateSeedSchedule(scheduleOf(placements));
	assert.ok(
		violations.some(
			(violation) =>
				violation.code === "PROTECTED_ORDER_MOVED" &&
				violation.orderId === "DOT-104",
		),
		`expected PROTECTED_ORDER_MOVED, got ${JSON.stringify(codes(violations))}`,
	);
});

test("validation: protected order changing sequence index yields PROTECTED_ORDER_MOVED", () => {
	// Same machine and same startMinute, but DOT-109 now precedes it.
	const placements = withPlacement(baselinePlacements(), "DOT-109", {
		startMinute: -30,
		endMinute: 0,
	});
	const violations = validateSeedSchedule(scheduleOf(placements));
	assert.ok(
		violations.some(
			(violation) =>
				violation.code === "PROTECTED_ORDER_MOVED" &&
				violation.orderId === "DOT-104",
		),
		`expected PROTECTED_ORDER_MOVED, got ${JSON.stringify(codes(violations))}`,
	);
});

test("validation: removing the protected order yields PROTECTED_ORDER_MOVED", () => {
	const placements = baselinePlacements().filter(
		(placement) => placement.orderId !== "DOT-104",
	);
	const violations = validateSeedSchedule(scheduleOf(placements));
	assert.ok(
		violations.some((violation) => violation.code === "PROTECTED_ORDER_MOVED"),
		`expected PROTECTED_ORDER_MOVED, got ${JSON.stringify(codes(violations))}`,
	);
});

test("validation: unmoved protected order never reports PROTECTED_ORDER_MOVED", () => {
	const placements = withPlacement(baselinePlacements(), "DOT-101", {
		machineId: "LINE-C",
		startMinute: 315,
		endMinute: 375,
	});
	const violations = validateSeedSchedule(scheduleOf(placements));
	assert.deepEqual(codes(violations), []);
});

test("validation: overlapping placements on one machine yield MACHINE_OVERLAP", () => {
	const placements = withPlacement(baselinePlacements(), "DOT-102", {
		startMinute: 30,
		endMinute: 120,
	});
	const violations = validateSeedSchedule(scheduleOf(placements));
	assert.ok(
		violations.some((violation) => violation.code === "MACHINE_OVERLAP"),
		`expected MACHINE_OVERLAP, got ${JSON.stringify(codes(violations))}`,
	);
});

test("validation: touching intervals [start, end) do not overlap", () => {
	assert.deepEqual(validateSeedSchedule(scheduleOf(baselinePlacements())), []);
});

test("validation: unknown order and unknown machine ids are reported", () => {
	const unknownOrder = validateSeedSchedule(
		scheduleOf([
			...baselinePlacements(),
			{
				orderId: "DOT-999",
				machineId: "LINE-A",
				startMinute: 400,
				endMinute: 430,
			},
		]),
	);
	assert.ok(
		unknownOrder.some((violation) => violation.code === "UNKNOWN_ORDER"),
		`expected UNKNOWN_ORDER, got ${JSON.stringify(codes(unknownOrder))}`,
	);

	const unknownMachine = validateSeedSchedule(
		scheduleOf(
			withPlacement(baselinePlacements(), "DOT-101", {
				machineId: "LINE-Z",
			}),
		),
	);
	assert.ok(
		unknownMachine.some((violation) => violation.code === "UNKNOWN_MACHINE"),
		`expected UNKNOWN_MACHINE, got ${JSON.stringify(codes(unknownMachine))}`,
	);
});

test("validation: capability mismatch is reported", () => {
	const violations = validateSchedule(scheduleOf(baselinePlacements()), {
		...fixtureContext,
		machines: FACTORY_FIXTURE.machines.map((machine) => ({
			...machine,
			capabilities: ["weld"],
		})),
	});
	assert.ok(
		violations.some((violation) => violation.code === "CAPABILITY_MISMATCH"),
		`expected CAPABILITY_MISMATCH, got ${JSON.stringify(codes(violations))}`,
	);
});

test("validation: the overtime cap is measured against the supplied calendar", () => {
	const schedule = scheduleOf(baselinePlacements());
	assert.deepEqual(validateSeedSchedule(schedule), []);

	const catalog = seedCatalog();
	catalog.calendar.shiftEndMinute = 100;
	// LINE-A 225 (+125), LINE-B 210 (+110), LINE-C 315 (+215) => 450 > 360.
	const violations = validateCatalogSchedule(
		schedule,
		baselineSchedule,
		catalog,
	);
	assert.ok(
		violations.some(
			(violation) => violation.code === "OVERTIME_CAP_EXCEEDED",
		),
		`expected OVERTIME_CAP_EXCEEDED, got ${JSON.stringify(codes(violations))}`,
	);
});

test("validation: the protected set comes from the supplied catalog", () => {
	const movedProtected = scheduleOf(
		withPlacement(baselinePlacements(), "DOT-104", {
			machineId: "LINE-A",
			startMinute: 300,
			endMinute: 420,
		}),
	);
	const unprotected = seedCatalog();
	const dot104 = unprotected.orders.find((order) => order.id === "DOT-104");
	assert.ok(dot104);
	dot104.protected = false;
	assert.deepEqual(
		codes(
			validateCatalogSchedule(movedProtected, baselineSchedule, unprotected),
		),
		[],
		"an unprotected DOT-104 in the supplied catalog moves freely",
	);
	assert.ok(
		validateSeedSchedule(movedProtected).some(
			(violation) => violation.code === "PROTECTED_ORDER_MOVED",
		),
		"the seed catalog still protects DOT-104",
	);

	const movedOther = scheduleOf(
		withPlacement(baselinePlacements(), "DOT-101", {
			machineId: "LINE-C",
			startMinute: 315,
			endMinute: 375,
		}),
	);
	const protectedFirst = seedCatalog();
	const dot101 = protectedFirst.orders.find((order) => order.id === "DOT-101");
	assert.ok(dot101);
	dot101.protected = true;
	const violations = validateCatalogSchedule(
		movedOther,
		baselineSchedule,
		protectedFirst,
	);
	assert.ok(
		violations.some(
			(violation) =>
				violation.code === "PROTECTED_ORDER_MOVED" &&
				violation.orderId === "DOT-101",
		),
		`expected PROTECTED_ORDER_MOVED for DOT-101, got ${JSON.stringify(codes(violations))}`,
	);
	assert.deepEqual(
		codes(validateSeedSchedule(movedOther)),
		[],
		"the same move is clean under the seed catalog",
	);
});

test("validation: membership is checked against the supplied catalog", () => {
	const schedule = scheduleOf(baselinePlacements());
	const catalog = seedCatalog();
	catalog.orders = catalog.orders.filter((order) => order.id !== "DOT-110");
	catalog.machines = catalog.machines.filter(
		(machine) => machine.id !== "LINE-C",
	);
	const violations = validateCatalogSchedule(
		schedule,
		baselineSchedule,
		catalog,
	);
	assert.ok(
		violations.some(
			(violation) =>
				violation.code === "UNKNOWN_ORDER" && violation.orderId === "DOT-110",
		),
		`expected UNKNOWN_ORDER for DOT-110, got ${JSON.stringify(codes(violations))}`,
	);
	assert.ok(
		violations.some(
			(violation) =>
				violation.code === "UNKNOWN_MACHINE" &&
				violation.machineId === "LINE-C",
		),
		`expected UNKNOWN_MACHINE for LINE-C, got ${JSON.stringify(codes(violations))}`,
	);
	assert.deepEqual(validateSeedSchedule(schedule), []);
});

test("validation: never throws on malformed input", () => {
	const malformed: unknown[] = [
		undefined,
		null,
		{},
		{ placements: null },
		{ placements: "nope" },
		{ placements: [null] },
		{ placements: [{ orderId: 1, machineId: 2 }] },
		{ placements: [{ orderId: "DOT-101" }] },
	];
	for (const input of malformed) {
		assert.doesNotThrow(() => {
			const result = validateSeedSchedule(input as Schedule);
			assert.ok(Array.isArray(result), "validateSchedule returns an array");
		}, `validateSchedule threw for ${JSON.stringify(input)}`);
	}
});

test("validation: does not mutate the schedule it validates", () => {
	const schedule = scheduleOf(baselinePlacements());
	const before = JSON.stringify(schedule);
	validateSeedSchedule(schedule);
	assert.equal(JSON.stringify(schedule), before);
});

await run("validation");
