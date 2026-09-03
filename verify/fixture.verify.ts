import assert from "node:assert/strict";
import {
	createInitialState,
	FACTORY_FIXTURE,
	SEED_CATALOG,
} from "#/domain/fixture";
import type { Placement } from "#/domain/types";
import { run, test } from "./harness";

const EXPECTED_BASELINE: Placement[] = [
	{ orderId: "DOT-101", machineId: "LINE-A", startMinute: 0, endMinute: 60 },
	{ orderId: "DOT-103", machineId: "LINE-A", startMinute: 60, endMinute: 120 },
	{ orderId: "DOT-106", machineId: "LINE-A", startMinute: 120, endMinute: 195 },
	{ orderId: "DOT-107", machineId: "LINE-A", startMinute: 195, endMinute: 255 },
	{ orderId: "DOT-104", machineId: "LINE-B", startMinute: 0, endMinute: 120 },
	{ orderId: "DOT-105", machineId: "LINE-B", startMinute: 120, endMinute: 165 },
	{ orderId: "DOT-109", machineId: "LINE-B", startMinute: 165, endMinute: 195 },
	{ orderId: "DOT-102", machineId: "LINE-C", startMinute: 0, endMinute: 90 },
	{ orderId: "DOT-108", machineId: "LINE-C", startMinute: 90, endMinute: 180 },
	{ orderId: "DOT-110", machineId: "LINE-C", startMinute: 180, endMinute: 300 },
];

test("fixture: top-level object is frozen", () => {
	assert.equal(Object.isFrozen(FACTORY_FIXTURE), true);
	assert.throws(() => {
		(FACTORY_FIXTURE as unknown as { machines: unknown }).machines = [];
	}, TypeError);
});

test("fixture: nested object mutation throws", () => {
	assert.throws(() => {
		(FACTORY_FIXTURE.orders[0] as unknown as { color: string }).color = "pink";
	}, TypeError);
	assert.throws(() => {
		(
			FACTORY_FIXTURE.baseline.schedule.placements[0] as unknown as {
				startMinute: number;
			}
		).startMinute = 999;
	}, TypeError);
	assert.throws(() => {
		(FACTORY_FIXTURE.calendar as unknown as { shiftEndMinute: number }).shiftEndMinute = 1;
	}, TypeError);
});

test("fixture: nested array mutation throws", () => {
	assert.throws(() => {
		(FACTORY_FIXTURE.orders as unknown as Placement[]).push(
			{} as unknown as Placement,
		);
	}, TypeError);
	assert.throws(() => {
		(
			FACTORY_FIXTURE.baseline.schedule.placements as unknown as Placement[]
		).pop();
	}, TypeError);
	assert.throws(() => {
		(FACTORY_FIXTURE.machines[0].capabilities as unknown as string[]).push(
			"weld",
		);
	}, TypeError);
});

test("fixture: machines, calendar and orders match the frozen spec", () => {
	assert.deepEqual(
		FACTORY_FIXTURE.machines.map((machine) => machine.id),
		["LINE-A", "LINE-B", "LINE-C"],
	);
	for (const machine of FACTORY_FIXTURE.machines) {
		assert.deepEqual(machine.capabilities, ["paint"]);
	}
	assert.deepEqual(FACTORY_FIXTURE.calendar, {
		id: "SHIFT-DAY",
		shiftStartMinute: 0,
		shiftEndMinute: 480,
	});
	assert.deepEqual(
		FACTORY_FIXTURE.orders.map((order) => [
			order.id,
			order.color,
			order.durationMinutes,
			order.dueAtMinute,
			order.protected,
		]),
		[
			["DOT-101", "red", 60, 240, false],
			["DOT-102", "red", 90, 480, false],
			["DOT-103", "blue", 60, 240, false],
			["DOT-104", "white", 120, 480, true],
			["DOT-105", "blue", 45, 240, false],
			["DOT-106", "red", 75, 360, false],
			["DOT-107", "green", 60, 240, false],
			["DOT-108", "green", 90, 240, false],
			["DOT-109", "white", 30, 180, false],
			["DOT-110", "blue", 120, 360, false],
		],
	);
	for (const order of FACTORY_FIXTURE.orders) {
		assert.equal(order.requiredCapability, "paint");
	}
});

test("fixture: DOT-104 is the only protected order", () => {
	const protectedIds = FACTORY_FIXTURE.orders
		.filter((order) => order.protected)
		.map((order) => order.id);
	assert.deepEqual(protectedIds, ["DOT-104"]);
	assert.equal(
		FACTORY_FIXTURE.orders.find((order) => order.id === "DOT-104")?.protected,
		true,
	);
});

test("fixture: baseline revision 1 matches the frozen schedule", () => {
	assert.equal(FACTORY_FIXTURE.baseline.number, 1);
	assert.deepEqual(
		FACTORY_FIXTURE.baseline.schedule.placements,
		EXPECTED_BASELINE,
	);
	for (const placement of FACTORY_FIXTURE.baseline.schedule.placements) {
		const order = FACTORY_FIXTURE.orders.find(
			(candidate) => candidate.id === placement.orderId,
		);
		assert.ok(order, `order ${placement.orderId} exists`);
		assert.equal(
			placement.endMinute - placement.startMinute,
			order.durationMinutes,
		);
	}
});

test("createInitialState: status committed, revision 1, no scenario", () => {
	const state = createInitialState();
	assert.equal(state.status, "committed");
	assert.equal(state.revision, 1);
	assert.equal(state.committed.number, 1);
	assert.deepEqual(state.scenarios, []);
	assert.equal(state.activeScenarioId, null);
	assert.deepEqual(state.committed.schedule.placements, EXPECTED_BASELINE);
	assert.deepEqual(Object.keys(state).sort(), [
		"activeScenarioId",
		"catalog",
		"committed",
		"revision",
		"revisions",
		"scenarios",
		"status",
	]);
});

test("fixture: SEED_CATALOG is frozen all the way down", () => {
	assert.equal(Object.isFrozen(SEED_CATALOG), true);
	assert.throws(() => {
		(SEED_CATALOG as unknown as { machines: unknown }).machines = [];
	}, TypeError);
	assert.throws(() => {
		(SEED_CATALOG.orders[0] as unknown as { color: string }).color = "pink";
	}, TypeError);
	assert.throws(() => {
		(SEED_CATALOG.machines as unknown as unknown[]).push({});
	}, TypeError);
	assert.throws(() => {
		(
			SEED_CATALOG.calendar as unknown as { shiftEndMinute: number }
		).shiftEndMinute = 1;
	}, TypeError);
	assert.deepEqual(Object.keys(SEED_CATALOG).sort(), [
		"calendar",
		"machines",
		"orders",
	]);
	assert.deepEqual(SEED_CATALOG.machines, FACTORY_FIXTURE.machines);
	assert.deepEqual(SEED_CATALOG.orders, FACTORY_FIXTURE.orders);
	assert.deepEqual(SEED_CATALOG.calendar, FACTORY_FIXTURE.calendar);
});

test("createInitialState: catalog deep-equals SEED_CATALOG without aliasing it", () => {
	const state = createInitialState();
	assert.deepEqual(state.catalog, SEED_CATALOG);
	assert.notEqual(
		state.catalog,
		SEED_CATALOG,
		"the per-user catalog must not be the frozen seed object",
	);
	assert.notEqual(state.catalog.machines, SEED_CATALOG.machines);
	assert.notEqual(state.catalog.orders, SEED_CATALOG.orders);
	assert.notEqual(state.catalog.calendar, SEED_CATALOG.calendar);
	assert.notEqual(state.catalog.machines[0], SEED_CATALOG.machines[0]);
	assert.notEqual(state.catalog.orders[0], SEED_CATALOG.orders[0]);
	assert.equal(Object.isFrozen(state.catalog), false);
	assert.equal(Object.isFrozen(state.catalog.orders[0]), false);

	const second = createInitialState();
	assert.notEqual(state.catalog, second.catalog, "two calls share no catalog");

	state.catalog.orders[0].durationMinutes = 999;
	state.catalog.calendar.shiftEndMinute = 1;
	assert.equal(SEED_CATALOG.orders[0].durationMinutes, 60);
	assert.equal(SEED_CATALOG.calendar.shiftEndMinute, 480);
	assert.deepEqual(createInitialState().catalog, SEED_CATALOG);
});

test("createInitialState: the history is exactly the baseline revision", () => {
	const state = createInitialState();
	assert.equal(state.revisions.length, 1);
	const first = state.revisions[0];
	assert.ok(first);
	assert.equal(first.number, 1);
	assert.deepEqual(
		first,
		state.committed,
		"the only retained revision is the committed one",
	);
	assert.deepEqual(first.schedule.placements, EXPECTED_BASELINE);
	assert.notEqual(
		first.schedule,
		FACTORY_FIXTURE.baseline.schedule,
		"the retained revision must not alias the frozen fixture",
	);
	assert.equal(Object.isFrozen(first.schedule), false);
	assert.equal(Object.isFrozen(first.schedule.placements[0]), false);
});

test("createInitialState: two calls are deep-equal", () => {
	assert.deepEqual(createInitialState(), createInitialState());
});

test("createInitialState: two calls share no object identity", () => {
	const first = createInitialState();
	const second = createInitialState();
	assert.notEqual(first, second);
	assert.notEqual(first.committed, second.committed);
	assert.notEqual(first.revisions, second.revisions);
	assert.notEqual(first.revisions[0], second.revisions[0]);
	assert.notEqual(first.revisions[0], first.committed);
	assert.notEqual(first.committed.schedule, second.committed.schedule);
	assert.notEqual(
		first.committed.schedule.placements,
		second.committed.schedule.placements,
	);
	for (let index = 0; index < first.committed.schedule.placements.length; index += 1) {
		assert.notEqual(
			first.committed.schedule.placements[index],
			second.committed.schedule.placements[index],
		);
	}
});

test("createInitialState: clone is detached from the frozen fixture", () => {
	const state = createInitialState();
	assert.notEqual(
		state,
		FACTORY_FIXTURE,
		"the initial state is never the frozen fixture object itself",
	);
	assert.notEqual(
		state.committed,
		FACTORY_FIXTURE.baseline,
		"committed must not alias the frozen baseline revision",
	);
	assert.notEqual(
		state.committed.schedule,
		FACTORY_FIXTURE.baseline.schedule,
		"committed schedule must not alias the frozen fixture",
	);
	assert.equal(Object.isFrozen(state.committed.schedule), false);
	assert.equal(
		Object.isFrozen(state.committed.schedule.placements[0]),
		false,
	);

	state.committed.schedule.placements[0].startMinute = 42;
	assert.equal(FACTORY_FIXTURE.baseline.schedule.placements[0].startMinute, 0);
	assert.equal(createInitialState().committed.schedule.placements[0].startMinute, 0);
});

test("createInitialState: output is JSON-serializable plain data", () => {
	const state = createInitialState();
	assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
});

await run("fixture");
