import { FACTORY_FIXTURE } from "./fixture";
import { computeKpis } from "./kpi";
import type { Placement, Revision, Scenario, Violation } from "./types";
import { validateFixtureSchedule } from "./validation";

export interface KpiDelta {
	before: number;
	after: number;
	delta: number;
}

export interface OrderPosition {
	machineId: string;
	startMinute: number;
	endMinute: number;
	sequenceIndex: number;
}

export type OrderChangeKind = "moved" | "resequenced" | "retimed";

export interface OrderChange {
	orderId: string;
	kind: OrderChangeKind;
	from: OrderPosition;
	to: OrderPosition;
}

export interface ScheduleDiff {
	kpis: {
		makespanMinutes: KpiDelta;
		overtimeMinutes: KpiDelta;
		paintChanges: KpiDelta;
		lateOrders: KpiDelta;
		onTimeOrders: KpiDelta;
	};
	changes: OrderChange[];
	violations: Violation[];
}

function compareStrings(left: string, right: string): number {
	if (left < right) return -1;
	if (left > right) return 1;
	return 0;
}

function comparePlacements(left: Placement, right: Placement): number {
	if (left.startMinute !== right.startMinute) {
		return left.startMinute - right.startMinute;
	}
	const orderComparison = compareStrings(left.orderId, right.orderId);
	if (orderComparison !== 0) return orderComparison;
	if (left.endMinute !== right.endMinute) {
		return left.endMinute - right.endMinute;
	}
	return compareStrings(left.machineId, right.machineId);
}

function sequenceForMachine(
	placements: Placement[],
	machineId: string,
): Placement[] {
	return placements
		.filter((placement) => placement.machineId === machineId)
		.slice()
		.sort(comparePlacements);
}

function machineIds(placements: Placement[]): string[] {
	const ids = FACTORY_FIXTURE.machines.map((machine) => machine.id);
	for (const placement of placements) {
		if (!ids.includes(placement.machineId)) ids.push(placement.machineId);
	}
	return ids.sort(compareStrings);
}

function positionForPlacement(
	placements: Placement[],
	placement: Placement,
): OrderPosition {
	const sequence = sequenceForMachine(placements, placement.machineId);
	const sequenceIndex = sequence.findIndex(
		(candidate) =>
			candidate.orderId === placement.orderId &&
			candidate.startMinute === placement.startMinute &&
			candidate.endMinute === placement.endMinute,
	);
	return {
		machineId: placement.machineId,
		startMinute: placement.startMinute,
		endMinute: placement.endMinute,
		sequenceIndex,
	};
}

function emptyPosition(): OrderPosition {
	return {
		machineId: "",
		startMinute: 0,
		endMinute: 0,
		sequenceIndex: -1,
	};
}

function addViolationOnce(violations: Violation[], violation: Violation): void {
	const exists = violations.some(
		(existing) =>
			existing.code === violation.code &&
			existing.orderId === violation.orderId &&
			existing.machineId === violation.machineId,
	);
	if (!exists) violations.push(violation);
}

function delta(before: number, after: number): KpiDelta {
	return { before, after, delta: after - before };
}

function positionChanged(left: OrderPosition, right: OrderPosition): boolean {
	return (
		left.machineId !== right.machineId ||
		left.startMinute !== right.startMinute ||
		left.endMinute !== right.endMinute ||
		left.sequenceIndex !== right.sequenceIndex
	);
}

export function diffAgainstBaseline(
	scenario: Scenario,
	baselineRevision: Revision,
): ScheduleDiff {
	const beforeKpis = computeKpis(baselineRevision.schedule);
	const afterKpis = computeKpis(scenario.schedule);
	const violations = validateFixtureSchedule(
		scenario.schedule,
		baselineRevision.schedule,
	);
	const baselinePlacements = baselineRevision.schedule.placements;
	const scenarioPlacements = scenario.schedule.placements;
	const orderIds: string[] = [];

	for (const placement of baselinePlacements) {
		if (!orderIds.includes(placement.orderId)) orderIds.push(placement.orderId);
	}
	for (const placement of scenarioPlacements) {
		if (!orderIds.includes(placement.orderId)) orderIds.push(placement.orderId);
	}
	orderIds.sort(compareStrings);

	const changes: OrderChange[] = [];
	for (const orderId of orderIds) {
		const fromPlacement = baselinePlacements.find(
			(placement) => placement.orderId === orderId,
		);
		const toPlacement = scenarioPlacements.find(
			(placement) => placement.orderId === orderId,
		);
		if (!fromPlacement && !toPlacement) continue;

		const from = fromPlacement
			? positionForPlacement(baselinePlacements, fromPlacement)
			: emptyPosition();
		const to = toPlacement
			? positionForPlacement(scenarioPlacements, toPlacement)
			: emptyPosition();
		if (!positionChanged(from, to)) continue;

		let kind: OrderChangeKind = "retimed";
		if (from.machineId !== to.machineId) {
			kind = "moved";
		} else if (from.sequenceIndex !== to.sequenceIndex) {
			kind = "resequenced";
		}
		changes.push({ orderId, kind, from, to });

		const order = FACTORY_FIXTURE.orders.find(
			(candidate) => candidate.id === orderId,
		);
		if (order?.protected) {
			addViolationOnce(violations, {
				code: "PROTECTED_ORDER_MOVED",
				orderId,
				machineId: to.machineId || from.machineId,
				message: `Protected order ${orderId} appears in the changed set.`,
			});
		}
	}

	return {
		kpis: {
			makespanMinutes: delta(
				beforeKpis.makespanMinutes,
				afterKpis.makespanMinutes,
			),
			overtimeMinutes: delta(
				beforeKpis.overtimeMinutes,
				afterKpis.overtimeMinutes,
			),
			paintChanges: delta(beforeKpis.paintChanges, afterKpis.paintChanges),
			lateOrders: delta(beforeKpis.lateOrders, afterKpis.lateOrders),
			onTimeOrders: delta(beforeKpis.onTimeOrders, afterKpis.onTimeOrders),
		},
		changes,
		violations,
	};
}

export function scheduleMachineIds(schedule: {
	placements: Placement[];
}): string[] {
	return machineIds(schedule.placements);
}
