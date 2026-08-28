import assert from "node:assert/strict";
import { computeKpis, countPaintChanges } from "#/domain/kpi";
import { run, test } from "./harness";
import { baselinePlacements, scheduleOf, withPlacement } from "./support";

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
	assert.deepEqual(computeKpis(scheduleOf(baselinePlacements())), {
		makespanMinutes: 315,
		overtimeMinutes: 0,
		paintChanges: 2,
		lateOrders: 0,
		onTimeOrders: 10,
	});
});

test("computeKpis: empty schedule is all zeroes", () => {
	assert.deepEqual(computeKpis({ placements: [] }), {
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
	const kpis = computeKpis(scheduleOf(placements));
	assert.equal(kpis.overtimeMinutes, 4);
	assert.equal(Number.isInteger(kpis.overtimeMinutes), true);
	assert.equal(kpis.makespanMinutes, 483);
});

test("computeKpis: no rounding of odd-minute values", () => {
	const placements = withPlacement(baselinePlacements(), "DOT-106", {
		startMinute: 150,
		endMinute: 227,
	});
	const kpis = computeKpis(scheduleOf(placements));
	for (const value of Object.values(kpis)) {
		assert.equal(Number.isInteger(value), true);
	}
	assert.equal(kpis.makespanMinutes, 315);
	assert.equal(kpis.overtimeMinutes, 0);
});

test("computeKpis: makespan is the maximum placement end", () => {
	const placements = withPlacement(baselinePlacements(), "DOT-101", {
		startMinute: 600,
		endMinute: 660,
	});
	assert.equal(computeKpis(scheduleOf(placements)).makespanMinutes, 660);
});

test("computeKpis: late means endMinute > dueAtMinute", () => {
	// DOT-109 is due at 240; end exactly 240 is on time, 241 is late.
	const onTime = withPlacement(baselinePlacements(), "DOT-109", {
		startMinute: 210,
		endMinute: 240,
	});
	assert.equal(computeKpis(scheduleOf(onTime)).lateOrders, 0);
	assert.equal(computeKpis(scheduleOf(onTime)).onTimeOrders, 10);

	const late = withPlacement(baselinePlacements(), "DOT-109", {
		startMinute: 211,
		endMinute: 241,
	});
	const lateKpis = computeKpis(scheduleOf(late));
	assert.equal(lateKpis.lateOrders, 1);
	assert.equal(lateKpis.onTimeOrders, 9);
});

test("computeKpis: paint changes are counted per machine sequence", () => {
	// Swap DOT-109 (white) and DOT-107 (green) on LINE-B: white, green, white => 2
	let placements = withPlacement(baselinePlacements(), "DOT-107", {
		startMinute: 120,
		endMinute: 180,
	});
	placements = withPlacement(placements, "DOT-109", {
		startMinute: 180,
		endMinute: 210,
	});
	assert.equal(computeKpis(scheduleOf(placements)).paintChanges, 3);
});

test("computeKpis: is pure and deterministic", () => {
	const schedule = scheduleOf(baselinePlacements());
	const snapshot = JSON.stringify(schedule);
	const first = computeKpis(schedule);
	const second = computeKpis(schedule);
	assert.deepEqual(first, second);
	assert.equal(JSON.stringify(schedule), snapshot);
});

await run("kpi");
