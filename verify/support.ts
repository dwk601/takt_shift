import { baselineSchedule, SEED_CATALOG } from "#/domain/fixture";
import type {
	FactoryCatalog,
	Placement,
	SandboxState,
	Scenario,
	Schedule,
} from "#/domain/types";

export function clone<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

/** A mutable clone of the seed catalog, never the frozen fixture itself. */
export function seedCatalog(): FactoryCatalog {
	return clone(SEED_CATALOG) as FactoryCatalog;
}

export function baselinePlacements(): Placement[] {
	return clone(baselineSchedule).placements;
}

export function scheduleOf(placements: Placement[]): Schedule {
	return { placements: clone(placements) };
}

export function draftScenario(
	schedule: Schedule = clone(baselineSchedule),
	overrides: Partial<Scenario> = {},
): Scenario {
	return {
		id: "sandbox-1",
		label: "Verify scenario",
		status: "draft",
		branchedFromRevision: 1,
		schedule: clone(schedule),
		...overrides,
	};
}

export function draftState(schedule: Schedule): SandboxState {
	return {
		catalog: seedCatalog(),
		status: "draft",
		revision: 1,
		committed: { number: 1, schedule: clone(baselineSchedule) },
		revisions: [{ number: 1, schedule: clone(baselineSchedule) }],
		scenarios: [draftScenario(schedule)],
		activeScenarioId: "sandbox-1",
	};
}

/** The no-active-scenario state: committed, nothing drafted. */
export function committedState(): SandboxState {
	const baseline = { number: 1, schedule: clone(baselineSchedule) };
	return {
		catalog: seedCatalog(),
		status: "committed",
		revision: 1,
		committed: baseline,
		revisions: [baseline],
		scenarios: [],
		activeScenarioId: null,
	};
}

/** Replace one order's placement, leaving every other placement untouched. */
export function withPlacement(
	placements: Placement[],
	orderId: string,
	next: Partial<Placement>,
): Placement[] {
	return placements.map((placement) =>
		placement.orderId === orderId ? { ...placement, ...next } : placement,
	);
}

export function placementFor(
	schedule: Schedule,
	orderId: string,
): Placement | undefined {
	return schedule.placements.find((placement) => placement.orderId === orderId);
}

/** Index among that machine's placements, sorted by startMinute then orderId. */
export function sequenceIndexOf(schedule: Schedule, orderId: string): number {
	const placement = placementFor(schedule, orderId);
	if (!placement) return -1;
	return schedule.placements
		.filter((candidate) => candidate.machineId === placement.machineId)
		.slice()
		.sort((left, right) =>
			left.startMinute !== right.startMinute
				? left.startMinute - right.startMinute
				: left.orderId < right.orderId
					? -1
					: left.orderId > right.orderId
						? 1
						: 0,
		)
		.findIndex((candidate) => candidate.orderId === orderId);
}

export function codes(violations: { code: string }[]): string[] {
	return violations.map((violation) => violation.code).sort();
}
