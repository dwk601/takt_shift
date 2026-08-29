import { baselineSchedule } from "./fixture";
import { computeKpis } from "./kpi";
import type {
	FactoryCatalog,
	Order,
	Placement,
	Scenario,
	Schedule,
	Violation,
} from "./types";
import {
	createValidationContext,
	validateCatalogSchedule,
	validateSchedule,
} from "./validation";

export interface PlaceOrderInput {
	orderId: string;
	machineId: string;
	beforeOrderId: string | null;
}

export interface PlaceOrderResult {
	scenario: Scenario;
	violations: Violation[];
}

export interface OptimizeResult {
	scenario: Scenario;
	improved: boolean;
	boundExhausted: boolean;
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
	schedule: Schedule,
	machineId: string,
): Placement[] {
	return schedule.placements
		.filter((placement) => placement.machineId === machineId)
		.slice()
		.sort(comparePlacements);
}

function findOrder(
	orderId: string,
	catalog: FactoryCatalog,
): Order | undefined {
	return catalog.orders.find((order) => order.id === orderId);
}

function findPlacement(
	schedule: Schedule,
	orderId: string,
): Placement | undefined {
	return schedule.placements.find((placement) => placement.orderId === orderId);
}

function copyPlacement(placement: Placement): Placement {
	return { ...placement };
}

function requestViolation(
	code: "UNKNOWN_ORDER" | "UNKNOWN_MACHINE",
	id: string,
	message: string,
): Violation {
	return code === "UNKNOWN_ORDER"
		? { code, orderId: id, message }
		: { code, machineId: id, message };
}

function sameSchedule(left: Schedule, right: Schedule): boolean {
	if (left.placements.length !== right.placements.length) return false;
	return left.placements.every((placement, index) => {
		const other = right.placements[index];
		return (
			other?.orderId === placement.orderId &&
			other.machineId === placement.machineId &&
			other.startMinute === placement.startMinute &&
			other.endMinute === placement.endMinute
		);
	});
}

function repackMachine(
	sequence: Placement[],
	catalog: FactoryCatalog,
): Placement[] {
	let minute = catalog.calendar.shiftStartMinute;
	return sequence.map((placement) => {
		const order = findOrder(placement.orderId, catalog);
		const duration = order?.durationMinutes ?? 0;
		const repacked = {
			orderId: placement.orderId,
			machineId: placement.machineId,
			startMinute: minute,
			endMinute: minute + duration,
		};
		minute = repacked.endMinute;
		return repacked;
	});
}

function replaceAffectedMachines(
	schedule: Schedule,
	replacements: { machineId: string; placements: Placement[] }[],
): Schedule {
	const output: Placement[] = [];
	const insertedMachineIds: string[] = [];

	for (const placement of schedule.placements) {
		const replacement = replacements.find(
			(candidate) => candidate.machineId === placement.machineId,
		);
		if (!replacement) {
			output.push(copyPlacement(placement));
			continue;
		}
		if (!insertedMachineIds.includes(replacement.machineId)) {
			output.push(...replacement.placements.map(copyPlacement));
			insertedMachineIds.push(replacement.machineId);
		}
	}

	for (const replacement of replacements) {
		if (!insertedMachineIds.includes(replacement.machineId)) {
			output.push(...replacement.placements.map(copyPlacement));
			insertedMachineIds.push(replacement.machineId);
		}
	}

	return { placements: output };
}

export function placeOrder(
	scenario: Scenario,
	input: PlaceOrderInput,
	catalog: FactoryCatalog,
): PlaceOrderResult {
	const currentViolations = validateCatalogSchedule(
		scenario.schedule,
		baselineSchedule,
		catalog,
	);
	if (currentViolations.length > 0) {
		return { scenario, violations: currentViolations };
	}

	const order = findOrder(input.orderId, catalog);
	if (!order) {
		return {
			scenario,
			violations: [
				requestViolation(
					"UNKNOWN_ORDER",
					input.orderId,
					`Order ${input.orderId} is not in the factory catalog.`,
				),
			],
		};
	}

	const machine = catalog.machines.find(
		(candidate) => candidate.id === input.machineId,
	);
	if (!machine) {
		return {
			scenario,
			violations: [
				requestViolation(
					"UNKNOWN_MACHINE",
					input.machineId,
					`Machine ${input.machineId} is not in the factory catalog.`,
				),
			],
		};
	}

	const currentPlacement = findPlacement(scenario.schedule, input.orderId);
	if (!currentPlacement) {
		return {
			scenario,
			violations: [
				requestViolation(
					"UNKNOWN_ORDER",
					input.orderId,
					`Order ${input.orderId} is not currently placed in the scenario.`,
				),
			],
		};
	}

	if (input.beforeOrderId === input.orderId) {
		return { scenario, violations: [] };
	}

	const withoutMoved = scenario.schedule.placements.filter(
		(placement) => placement.orderId !== input.orderId,
	);
	const targetSequence = withoutMoved
		.filter((placement) => placement.machineId === input.machineId)
		.slice()
		.sort(comparePlacements);

	let insertionIndex = targetSequence.length;
	if (input.beforeOrderId !== null) {
		insertionIndex = targetSequence.findIndex(
			(placement) => placement.orderId === input.beforeOrderId,
		);
		if (insertionIndex < 0) {
			return {
				scenario,
				violations: [
					requestViolation(
						"UNKNOWN_ORDER",
						input.beforeOrderId,
						`Order ${input.beforeOrderId} is not on machine ${input.machineId}.`,
					),
				],
			};
		}
	}

	const movedPlacement: Placement = {
		orderId: order.id,
		machineId: input.machineId,
		startMinute: 0,
		endMinute: order.durationMinutes,
	};
	const destinationSequence = targetSequence.slice();
	destinationSequence.splice(insertionIndex, 0, movedPlacement);

	const sourceSequence = sequenceForMachine(
		{ placements: withoutMoved },
		currentPlacement.machineId,
	);
	const replacements = [
		{
			machineId: input.machineId,
			placements: repackMachine(destinationSequence, catalog),
		},
	];
	if (currentPlacement.machineId !== input.machineId) {
		replacements.push({
			machineId: currentPlacement.machineId,
			placements: repackMachine(sourceSequence, catalog),
		});
	}

	const candidateSchedule = replaceAffectedMachines(
		scenario.schedule,
		replacements,
	);
	const violations = validateCatalogSchedule(
		candidateSchedule,
		baselineSchedule,
		catalog,
	);
	if (violations.length > 0) {
		return { scenario, violations };
	}
	if (sameSchedule(candidateSchedule, scenario.schedule)) {
		return { scenario, violations: [] };
	}

	return {
		scenario: { ...scenario, schedule: candidateSchedule },
		violations: [],
	};
}

interface LockedPlacement {
	placement: Placement;
	sequenceIndex: number;
}

interface MachineShape {
	machineId: string;
	locked: LockedPlacement[];
}

function machineShapes(
	schedule: Schedule,
	catalog: FactoryCatalog,
): MachineShape[] {
	return catalog.machines.map((machine) => {
		const sequence = sequenceForMachine(schedule, machine.id);
		const locked: LockedPlacement[] = [];
		for (const [sequenceIndex, placement] of sequence.entries()) {
			if (findOrder(placement.orderId, catalog)?.protected) {
				locked.push({ placement: copyPlacement(placement), sequenceIndex });
			}
		}
		return { machineId: machine.id, locked };
	});
}

function compareColorDurationId(left: Order, right: Order): number {
	const colorComparison = compareStrings(left.color, right.color);
	if (colorComparison !== 0) return colorComparison;
	if (left.durationMinutes !== right.durationMinutes) {
		return left.durationMinutes - right.durationMinutes;
	}
	return compareStrings(left.id, right.id);
}

function compareDueDurationId(left: Order, right: Order): number {
	if (left.dueAtMinute !== right.dueAtMinute) {
		return left.dueAtMinute - right.dueAtMinute;
	}
	if (left.durationMinutes !== right.durationMinutes) {
		return left.durationMinutes - right.durationMinutes;
	}
	return compareStrings(left.id, right.id);
}

function compareCurrentPlacementOrder(
	left: Order,
	right: Order,
	schedule: Schedule,
): number {
	const leftPlacement = findPlacement(schedule, left.id);
	const rightPlacement = findPlacement(schedule, right.id);
	if (leftPlacement && rightPlacement) {
		const machineComparison = compareStrings(
			leftPlacement.machineId,
			rightPlacement.machineId,
		);
		if (machineComparison !== 0) return machineComparison;
		const placementComparison = comparePlacements(
			leftPlacement,
			rightPlacement,
		);
		if (placementComparison !== 0) return placementComparison;
	}
	if (leftPlacement) return -1;
	if (rightPlacement) return 1;
	return compareStrings(left.id, right.id);
}

function buildMachineSequence(
	machineId: string,
	assignedOrders: Order[],
	locked: LockedPlacement[],
): Placement[] | null {
	const sequence: Placement[] = [];
	let assignedIndex = 0;
	let nonProtectedCount = 0;
	let lockedCount = 0;

	for (const lockedPlacement of locked) {
		const requiredNonProtectedBefore =
			lockedPlacement.sequenceIndex - lockedCount;
		if (requiredNonProtectedBefore < nonProtectedCount) return null;

		while (nonProtectedCount < requiredNonProtectedBefore) {
			const order = assignedOrders[assignedIndex];
			if (!order) return null;
			sequence.push({
				orderId: order.id,
				machineId,
				startMinute: 0,
				endMinute: order.durationMinutes,
			});
			assignedIndex += 1;
			nonProtectedCount += 1;
		}

		sequence.push(copyPlacement(lockedPlacement.placement));
		lockedCount += 1;
	}

	while (assignedIndex < assignedOrders.length) {
		const order = assignedOrders[assignedIndex];
		sequence.push({
			orderId: order.id,
			machineId,
			startMinute: 0,
			endMinute: order.durationMinutes,
		});
		assignedIndex += 1;
	}

	return sequence;
}

function timeMachineSequence(
	sequence: Placement[],
	catalog: FactoryCatalog,
): Placement[] | null {
	let minute = catalog.calendar.shiftStartMinute;
	const timed: Placement[] = [];
	for (const placement of sequence) {
		const order = findOrder(placement.orderId, catalog);
		if (!order) return null;
		if (order.protected) {
			if (placement.startMinute < minute) return null;
			timed.push(copyPlacement(placement));
			minute = placement.endMinute;
			continue;
		}
		const nextPlacement = {
			orderId: placement.orderId,
			machineId: placement.machineId,
			startMinute: minute,
			endMinute: minute + order.durationMinutes,
		};
		timed.push(nextPlacement);
		minute = nextPlacement.endMinute;
	}
	return timed;
}

function buildCandidate(
	machineShapesValue: MachineShape[],
	ordersByAssignment: Order[],
	assignment: number[],
	catalog: FactoryCatalog,
): Schedule | null {
	const assigned: Order[][] = machineShapesValue.map(() => []);
	for (let index = 0; index < ordersByAssignment.length; index += 1) {
		const machineIndex = assignment[index];
		const order = ordersByAssignment[index];
		if (machineIndex === undefined || !order || !assigned[machineIndex]) {
			return null;
		}
		assigned[machineIndex].push(order);
	}

	const placements: Placement[] = [];
	for (let index = 0; index < machineShapesValue.length; index += 1) {
		const shape = machineShapesValue[index];
		const sequence = buildMachineSequence(
			shape.machineId,
			assigned[index] ?? [],
			shape.locked,
		);
		if (!sequence) return null;
		const timedSequence = timeMachineSequence(sequence, catalog);
		if (!timedSequence) return null;
		placements.push(...timedSequence);
	}

	return { placements };
}

function compareObjective(
	left: ReturnType<typeof computeKpis>,
	right: ReturnType<typeof computeKpis>,
): number {
	const fields: (keyof ReturnType<typeof computeKpis>)[] = [
		"overtimeMinutes",
		"paintChanges",
		"makespanMinutes",
		"lateOrders",
	];
	for (const field of fields) {
		if (left[field] < right[field]) return -1;
		if (left[field] > right[field]) return 1;
	}
	return 0;
}

function placementDump(schedule: Schedule): string {
	return schedule.placements
		.slice()
		.sort((left, right) => {
			const machineComparison = compareStrings(left.machineId, right.machineId);
			if (machineComparison !== 0) return machineComparison;
			return comparePlacements(left, right);
		})
		.map(
			(placement) =>
				`${placement.machineId}:${placement.orderId}:${placement.startMinute}:${placement.endMinute}`,
		)
		.join("|");
}

export function optimize(
	scenario: Scenario,
	catalog: FactoryCatalog,
): OptimizeResult {
	const currentViolations = validateCatalogSchedule(
		scenario.schedule,
		baselineSchedule,
		catalog,
	);
	if (currentViolations.length > 0) {
		return {
			scenario,
			improved: false,
			boundExhausted: false,
			violations: currentViolations,
		};
	}

	const currentKpis = computeKpis(scenario.schedule, catalog);
	const shapes = machineShapes(scenario.schedule, catalog);
	const nonProtectedOrders = catalog.orders.filter((order) => !order.protected);
	const orderings = [
		nonProtectedOrders.slice().sort(compareColorDurationId),
		nonProtectedOrders.slice().sort(compareDueDurationId),
		nonProtectedOrders
			.slice()
			.sort((left, right) =>
				compareCurrentPlacementOrder(left, right, scenario.schedule),
			),
	];
	const validationContext = createValidationContext(baselineSchedule, catalog);
	const assignment = new Array<number>(nonProtectedOrders.length).fill(0);
	const maximumCandidates = 60_000;
	let exploredCandidates = 0;
	let boundExhausted = false;
	let bestSchedule: Schedule | null = null;
	let bestKpis: ReturnType<typeof computeKpis> | null = null;
	let bestDump = "";

	const evaluateOrdering = (ordering: Order[], index: number): void => {
		if (exploredCandidates >= maximumCandidates) {
			boundExhausted = true;
			return;
		}
		if (index === ordering.length) {
			exploredCandidates += 1;
			if (exploredCandidates >= maximumCandidates) {
				boundExhausted = true;
			}
			const candidate = buildCandidate(shapes, ordering, assignment, catalog);
			if (!candidate) return;

			const violations = validateSchedule(candidate, validationContext);
			if (violations.length > 0) return;

			const candidateKpis = computeKpis(candidate, catalog);
			const candidateDump = placementDump(candidate);
			if (!bestKpis) {
				bestSchedule = candidate;
				bestKpis = candidateKpis;
				bestDump = candidateDump;
				return;
			}

			const objectiveComparison = compareObjective(candidateKpis, bestKpis);
			if (
				objectiveComparison < 0 ||
				(objectiveComparison === 0 && candidateDump < bestDump)
			) {
				bestSchedule = candidate;
				bestKpis = candidateKpis;
				bestDump = candidateDump;
			}
			return;
		}

		for (
			let machineIndex = 0;
			machineIndex < shapes.length;
			machineIndex += 1
		) {
			if (exploredCandidates >= maximumCandidates) {
				boundExhausted = true;
				return;
			}
			assignment[index] = machineIndex;
			evaluateOrdering(ordering, index + 1);
		}
	};

	for (const ordering of orderings) {
		if (exploredCandidates >= maximumCandidates) {
			boundExhausted = true;
			break;
		}
		evaluateOrdering(ordering, 0);
	}

	if (
		!bestSchedule ||
		!bestKpis ||
		compareObjective(bestKpis, currentKpis) >= 0
	) {
		return {
			scenario,
			improved: false,
			boundExhausted,
			violations: [],
		};
	}

	return {
		scenario: { ...scenario, schedule: bestSchedule },
		improved: true,
		boundExhausted,
		violations: [],
	};
}
