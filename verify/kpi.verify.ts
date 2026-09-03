import assert from "node:assert/strict";
import { computeKpis, countPaintChanges } from "#/domain/kpi";
import { run, test } from "./harness";
import {
	baselinePlacements,
	scheduleOf,
	seedCatalog,
	withPlacement,
} from "./support";

test("countPaintChanges: empty and single-item sequences have no changes", () => {
	assert.equal(countPaintChanges([]), 0);
	assert.equal(countPaintChanges([{ color: "red" }]), 0);
});

test("countPaintChanges: counts adjacent colour differences only", () => {
	assert.equal(countPaintChanges([{ color: "red" }, { color: "red" }]), 0);
	assert.equal(countPaintChanges([{ color: "red" }, { color: "blue" }]), 1);
	assert.equal(
		countPaintChanges([
			{ color: "red" },
			{ color: "blue" },
			{ color: "blue" },
			{ color: "green" },
		]),
		2,
	);
	assert.equal(
		countPaintChanges([
			{ color: "red" },
			{ color: "blue" },
			{ color: "red" },
			{ color: "blue" },
		]),
		3,
	);
	// Baseline LINE-B: white, white, green => 1
	assert.equal(
		countPaintChanges([
			{ color: "white" },
			{ color: "white" },
			{ color: "green" },
		]),
		1,
	);
});

test("computeKpis: baseline matches the spec numbers exactly", () => {
	assert.deepEqual(computeKpis(scheduleOf(baselinePlacements()), seedCatalog()), {
		makespanMinutes: 300,
		overtimeMinutes: 0,
		paintChanges: 7,
		lateOrders: 2,
		onTimeOrders: 8,
	});
});

test("computeKpis: empty schedule is all zeroes", () => {
	assert.deepEqual(computeKpis({ placements: [] }, seedCatalog()), {
		makespanMinutes: 0,
		overtimeMinutes: 0,
		paintChanges: 0,
		lateOrders: 0,
		onTimeOrders: 0,
	});
});

test("computeKpis: overtime is exact, unrounded, and summed per machine", () => {
	// LINE-A last end 481 (+1) and LINE-C last end 483 (+3) => 4 minutes.
	let placements = withPlacement(baselinePlacements(), "DOT-106", {
		startMinute: 406,
		endMinute: 481,
	});
	placements = withPlacement(placements, "DOT-108", {
		startMinute: 393,
		endMinute: 483,
	});
	const kpis = computeKpis(scheduleOf(placements), seedCatalog());
	assert.equal(kpis.overtimeMinutes, 4);
	assert.equal(Number.isInteger(kpis.overtimeMinutes), true);
	assert.equal(kpis.makespanMinutes, 483);
});

test("computeKpis: no rounding of odd-minute values", () => {
	const placements = withPlacement(baselinePlacements(), "DOT-106", {
		startMinute: 150,
		endMinute: 227,
	});
	const kpis = computeKpis(scheduleOf(placements), seedCatalog());
	for (const value of Object.values(kpis)) {
		assert.equal(Number.isInteger(value), true);
	}
	assert.equal(kpis.makespanMinutes, 300);
	assert.equal(kpis.overtimeMinutes, 0);
});

test("computeKpis: makespan is the maximum placement end", () => {
	const placements = withPlacement(baselinePlacements(), "DOT-101", {
		startMinute: 600,
		endMinute: 660,
	});
	assert.equal(computeKpis(scheduleOf(placements), seedCatalog()).makespanMinutes, 660);
});

test("computeKpis: late means endMinute > dueAtMinute", () => {
	// The baseline already runs DOT-107 and DOT-109 past their due minutes.
	// DOT-102 is due at 480; end exactly 480 is on time, 481 is late.
	const onTime = withPlacement(baselinePlacements(), "DOT-102", {
		startMinute: 390,
		endMinute: 480,
	});
	assert.equal(computeKpis(scheduleOf(onTime), seedCatalog()).lateOrders, 2);
	assert.equal(computeKpis(scheduleOf(onTime), seedCatalog()).onTimeOrders, 8);

	const late = withPlacement(baselinePlacements(), "DOT-102", {
		startMinute: 391,
		endMinute: 481,
	});
	const lateKpis = computeKpis(scheduleOf(late), seedCatalog());
	assert.equal(lateKpis.lateOrders, 3);
	assert.equal(lateKpis.onTimeOrders, 7);
});

test("computeKpis: paint changes are counted per machine sequence", () => {
	// Swap DOT-105 (blue) and DOT-109 (white) on LINE-B: white, white, blue => 1
	let placements = withPlacement(baselinePlacements(), "DOT-105", {
		startMinute: 165,
		endMinute: 210,
	});
	placements = withPlacement(placements, "DOT-109", {
		startMinute: 120,
		endMinute: 150,
	});
	assert.equal(computeKpis(scheduleOf(placements), seedCatalog()).paintChanges, 6);
});

test("computeKpis: follows the supplied catalog, not the fixture", () => {
	const catalog = seedCatalog();
	catalog.calendar.shiftEndMinute = 200;
	const first = catalog.orders[0];
	assert.equal(first.id, "DOT-101");
	first.color = "blue";
	first.dueAtMinute = 30;

	const schedule = scheduleOf(baselinePlacements());
	const kpis = computeKpis(schedule, catalog);
	// LINE-A ends 255 (+55), LINE-B 195 (0), LINE-C 300 (+100) past 200.
	assert.equal(kpis.overtimeMinutes, 155);
	// DOT-101 turns blue, so LINE-A loses a change: 3 -> 2, total 7 -> 6.
	assert.equal(kpis.paintChanges, 6);
	// DOT-101 now ends 60 past its due minute, on top of the two baseline-late.
	assert.equal(kpis.lateOrders, 3);
	assert.equal(kpis.onTimeOrders, 7);
	assert.equal(kpis.makespanMinutes, 300);

	assert.deepEqual(
		computeKpis(schedule, seedCatalog()),
		{
			makespanMinutes: 300,
			overtimeMinutes: 0,
			paintChanges: 7,
			lateOrders: 2,
			onTimeOrders: 8,
		},
		"the seed catalog still yields the seed numbers",
	);
});

test("computeKpis: machines with no placements come from the supplied catalog", () => {
	const catalog = seedCatalog();
	catalog.machines = [{ id: "LINE-A", name: "Line A", capabilities: ["paint"] }];
	const kpis = computeKpis(scheduleOf(baselinePlacements()), catalog);
	// Placement machines are still counted, so the seed numbers are unchanged.
	assert.equal(kpis.paintChanges, 7);
	assert.equal(kpis.overtimeMinutes, 0);
});

test("computeKpis: is pure and deterministic", () => {
	const schedule = scheduleOf(baselinePlacements());
	const snapshot = JSON.stringify(schedule);
	const first = computeKpis(schedule, seedCatalog());
	const second = computeKpis(schedule, seedCatalog());
	assert.deepEqual(first, second);
	assert.equal(JSON.stringify(schedule), snapshot);
});

await run("kpi");
