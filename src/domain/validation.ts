import { baselineSchedule, FACTORY_FIXTURE } from "./fixture";
import type {
	Machine,
	Order,
	Placement,
	Schedule,
	ShiftCalendar,
	Violation,
} from "./types";

export interface ProtectedPlacementSnapshot {
	orderId: string;
	machineId: string;
	startMinute: number;
	sequenceIndex: number;
}

export interface ScheduleValidationContext {
	orders: readonly Order[];
	machines: readonly Machine[];
	calendar: ShiftCalendar;
	protectedPlacements?: readonly ProtectedPlacementSnapshot[];
	protectedPlacementSnapshot?: readonly ProtectedPlacementSnapshot[];
	protectedSchedule?: Schedule;
	referenceSchedule?: Schedule;
	protectedReferenceSchedule?: Schedule;
}

export type FactoryValidationContext = ScheduleValidationContext;
export type ProtectedPlacementReference =
	| Schedule
	| readonly ProtectedPlacementSnapshot[];

function isProtectedPlacementSnapshotList(
	value: ProtectedPlacementReference,
): value is readonly ProtectedPlacementSnapshot[] {
	return Array.isArray(value);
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
	schedule: Schedule,
	machineId: string,
): Placement[] {
	if (!schedule || !Array.isArray(schedule.placements)) return [];
	return schedule.placements
		.filter((placement) => placement.machineId === machineId)
		.slice()
		.sort(comparePlacements);
}

function uniqueSortedMachineIds(
	schedule: Schedule,
	machines: readonly Machine[],
): string[] {
	const ids: string[] = [];
	for (const machine of machines) {
		if (!ids.includes(machine.id)) ids.push(machine.id);
	}
	if (schedule && Array.isArray(schedule.placements)) {
		for (const placement of schedule.placements) {
			if (!ids.includes(placement.machineId)) ids.push(placement.machineId);
		}
	}
	return ids.sort(compareStrings);
}

function findOrder(
	orders: readonly Order[],
	orderId: string,
): Order | undefined {
	return orders.find((order) => order.id === orderId);
}

function pushViolation(violations: Violation[], violation: Violation): void {
	const alreadyPresent = violations.some(
		(existing) =>
			existing.code === violation.code &&
			existing.orderId === violation.orderId &&
			existing.machineId === violation.machineId,
	);
	if (!alreadyPresent) violations.push(violation);
}

export function getProtectedPlacementSnapshot(
	schedule: Schedule,
	factoryOrders: readonly Order[] = FACTORY_FIXTURE.orders,
): ProtectedPlacementSnapshot[] {
	const snapshots: ProtectedPlacementSnapshot[] = [];
	if (!schedule || !Array.isArray(schedule.placements)) return snapshots;

	const machineIds = uniqueSortedMachineIds(schedule, []);
	for (const machineId of machineIds) {
		const sequence = sequenceForMachine(schedule, machineId);
		for (const [sequenceIndex, placement] of sequence.entries()) {
			const order = findOrder(factoryOrders, placement.orderId);
			if (order?.protected) {
				snapshots.push({
					orderId: placement.orderId,
					machineId: placement.machineId,
					startMinute: placement.startMinute,
					sequenceIndex,
				});
			}
		}
	}

	return snapshots.sort((left, right) =>
		compareStrings(left.orderId, right.orderId),
	);
}

export function createFixtureValidationContext(
	protectedReference: ProtectedPlacementReference = baselineSchedule,
): ScheduleValidationContext {
	const protectedPlacements = isProtectedPlacementSnapshotList(
		protectedReference,
	)
		? protectedReference
		: getProtectedPlacementSnapshot(protectedReference, FACTORY_FIXTURE.orders);
	return {
		orders: FACTORY_FIXTURE.orders,
		machines: FACTORY_FIXTURE.machines,
		calendar: FACTORY_FIXTURE.calendar,
		protectedPlacements,
	};
}

function resolveContext(
	context?: ScheduleValidationContext,
): ScheduleValidationContext {
	const fallback = createFixtureValidationContext();
	if (!context) return fallback;

	const protectedPlacements =
		context.protectedPlacements ??
		context.protectedPlacementSnapshot ??
		(context.protectedSchedule
			? getProtectedPlacementSnapshot(context.protectedSchedule, context.orders)
			: context.referenceSchedule
				? getProtectedPlacementSnapshot(
						context.referenceSchedule,
						context.orders,
					)
				: context.protectedReferenceSchedule
					? getProtectedPlacementSnapshot(
							context.protectedReferenceSchedule,
							context.orders,
						)
					: fallback.protectedPlacements);

	return {
		orders: context.orders ?? fallback.orders,
		machines: context.machines ?? fallback.machines,
		calendar: context.calendar ?? fallback.calendar,
		protectedPlacements,
	};
}

function validateScheduleInternal(
	schedule: Schedule,
	context: ScheduleValidationContext,
): Violation[] {
	const violations: Violation[] = [];
	const placements =
		schedule && Array.isArray(schedule.placements) ? schedule.placements : [];
	const orders = context.orders;
	const machines = context.machines;

	for (const placement of placements) {
		const order = findOrder(orders, placement.orderId);
		const machine = machines.find(
			(candidate) => candidate.id === placement.machineId,
		);

		if (!order) {
			pushViolation(violations, {
				code: "UNKNOWN_ORDER",
				orderId: placement.orderId,
				machineId: placement.machineId,
				message: `Order ${placement.orderId} is not in the factory fixture.`,
			});
		}
		if (!machine) {
			pushViolation(violations, {
				code: "UNKNOWN_MACHINE",
				orderId: placement.orderId,
				machineId: placement.machineId,
				message: `Machine ${placement.machineId} is not in the factory fixture.`,
			});
		}
		if (
			order &&
			machine &&
			!machine.capabilities.includes(order.requiredCapability)
		) {
			pushViolation(violations, {
				code: "CAPABILITY_MISMATCH",
				orderId: placement.orderId,
				machineId: placement.machineId,
				message: `Machine ${placement.machineId} cannot run capability ${order.requiredCapability}.`,
			});
		}
	}

	const machineIds = uniqueSortedMachineIds(schedule, machines);
	let totalOvertime = 0;
	for (const machineId of machineIds) {
		const sequence = sequenceForMachine(schedule, machineId);
		let previous: Placement | undefined;
		for (const placement of sequence) {
			if (previous && placement.startMinute < previous.endMinute) {
				pushViolation(violations, {
					code: "MACHINE_OVERLAP",
					orderId: placement.orderId,
					machineId,
					message: `Orders ${previous.orderId} and ${placement.orderId} overlap on ${machineId}.`,
				});
			}
			if (!previous || placement.endMinute > previous.endMinute) {
				previous = placement;
			}
		}

		const lastPlacement = sequence[sequence.length - 1];
		if (lastPlacement) {
			totalOvertime += Math.max(
				0,
				lastPlacement.endMinute - context.calendar.shiftEndMinute,
			);
		}
	}

	if (totalOvertime > 360) {
		pushViolation(violations, {
			code: "OVERTIME_CAP_EXCEEDED",
			message: `Total overtime is ${totalOvertime} minutes; the cap is 360 minutes.`,
		});
	}

	const protectedPlacements = context.protectedPlacements ?? [];
	for (const snapshot of protectedPlacements) {
		const candidate = placements.find(
			(placement) => placement.orderId === snapshot.orderId,
		);
		const candidateIndex = candidate
			? sequenceForMachine(schedule, candidate.machineId).findIndex(
					(placement) =>
						placement.orderId === candidate.orderId &&
						placement.startMinute === candidate.startMinute &&
						placement.endMinute === candidate.endMinute,
				)
			: -1;

		if (
			!candidate ||
			candidate.machineId !== snapshot.machineId ||
			candidate.startMinute !== snapshot.startMinute ||
			candidateIndex !== snapshot.sequenceIndex
		) {
			pushViolation(violations, {
				code: "PROTECTED_ORDER_MOVED",
				orderId: snapshot.orderId,
				machineId: candidate?.machineId ?? snapshot.machineId,
				message: `Protected order ${snapshot.orderId} must keep its machine, start time, and sequence position.`,
			});
		}
	}

	return violations;
}

export function validateSchedule(
	schedule: Schedule,
	context?: ScheduleValidationContext,
): Violation[] {
	try {
		return validateScheduleInternal(schedule, resolveContext(context));
	} catch {
		return [
			{
				code: "UNKNOWN_ORDER",
				message:
					"The schedule could not be validated against the factory fixture.",
			},
		];
	}
}

export function validateFixtureSchedule(
	schedule: Schedule,
	protectedReference: ProtectedPlacementReference = baselineSchedule,
): Violation[] {
	return validateSchedule(
		schedule,
		createFixtureValidationContext(protectedReference),
	);
}

export function validateScheduleAgainstFixture(
	schedule: Schedule,
	protectedReference: ProtectedPlacementReference = baselineSchedule,
): Violation[] {
	return validateFixtureSchedule(schedule, protectedReference);
}

export function validateCandidateAgainstFixture(
	schedule: Schedule,
	protectedReference: ProtectedPlacementReference = baselineSchedule,
): Violation[] {
	return validateFixtureSchedule(schedule, protectedReference);
}

export function validateAgainstFixture(
	schedule: Schedule,
	protectedReference: ProtectedPlacementReference = baselineSchedule,
): Violation[] {
	return validateFixtureSchedule(schedule, protectedReference);
}
