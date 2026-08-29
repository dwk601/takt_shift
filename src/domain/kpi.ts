import type { FactoryCatalog, Placement, Schedule } from "./types";

export interface ScheduleKpis {
	makespanMinutes: number;
	overtimeMinutes: number;
	paintChanges: number;
	lateOrders: number;
	onTimeOrders: number;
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

function machineIds(schedule: Schedule, catalog: FactoryCatalog): string[] {
	const ids = catalog.machines.map((machine) => machine.id);
	for (const placement of schedule.placements) {
		if (!ids.includes(placement.machineId)) ids.push(placement.machineId);
	}
	return ids.sort(compareStrings);
}

function sequenceForMachine(
	schedule: Schedule,
	machineId: string,
): Placement[] {
	return schedule.placements
		.filter((placement) => placement.machineId === machineId)
		.slice()
		.sort(comparePlacements);
}

function orderForPlacement(placement: Placement, catalog: FactoryCatalog) {
	return catalog.orders.find((order) => order.id === placement.orderId);
}

export function countPaintChanges(sequence: { color: string }[]): number {
	let changes = 0;
	for (let index = 1; index < sequence.length; index += 1) {
		if (sequence[index]?.color !== sequence[index - 1]?.color) {
			changes += 1;
		}
	}
	return changes;
}

export function computeKpis(
	schedule: Schedule,
	catalog: FactoryCatalog,
): ScheduleKpis {
	let makespanMinutes = 0;
	let overtimeMinutes = 0;
	let paintChanges = 0;
	let lateOrders = 0;
	let onTimeOrders = 0;

	for (const placement of schedule.placements) {
		if (placement.endMinute > makespanMinutes) {
			makespanMinutes = placement.endMinute;
		}

		const order = orderForPlacement(placement, catalog);
		if (order) {
			if (placement.endMinute > order.dueAtMinute) {
				lateOrders += 1;
			} else {
				onTimeOrders += 1;
			}
		}
	}

	for (const machineId of machineIds(schedule, catalog)) {
		const sequence = sequenceForMachine(schedule, machineId);
		if (sequence.length > 0) {
			const lastPlacement = sequence[sequence.length - 1];
			overtimeMinutes += Math.max(
				0,
				lastPlacement.endMinute - catalog.calendar.shiftEndMinute,
			);
		}
		paintChanges += countPaintChanges(
			sequence.map((placement) => ({
				color: orderForPlacement(placement, catalog)?.color ?? "",
			})),
		);
	}

	return {
		makespanMinutes,
		overtimeMinutes,
		paintChanges,
		lateOrders,
		onTimeOrders,
	};
}
