import type {
	FactoryCatalog,
	Machine,
	Order,
	Revision,
	SandboxState,
	Schedule,
	ShiftCalendar,
} from "./types";

export function deepFreeze<T>(value: T): T {
	if (value === null || typeof value !== "object") {
		return value;
	}

	if (!Object.isFrozen(value)) {
		Object.freeze(value);
	}

	if (Array.isArray(value)) {
		for (const item of value) {
			deepFreeze(item);
		}
	} else {
		for (const key of Object.keys(value)) {
			deepFreeze((value as Record<string, unknown>)[key]);
		}
	}

	return value;
}

// Day-shift paint cell as a planner would actually hand it over: three booths,
// jobs dumped in roughly arrival order, colors bouncing, two trucks already
// missed. DOT-104 is the locked Honda white fascia for the end-of-shift gate
// and must not move. Reset restores this exact snapshot.
const sourceFixture = {
	machines: [
		{ id: "LINE-A", name: "Bumper booth", capabilities: ["paint"] },
		{ id: "LINE-B", name: "Fascia booth", capabilities: ["paint"] },
		{ id: "LINE-C", name: "Overflow booth", capabilities: ["paint"] },
	] satisfies Machine[],
	calendar: {
		id: "SHIFT-DAY",
		shiftStartMinute: 0,
		shiftEndMinute: 480,
	} satisfies ShiftCalendar,
	orders: [
		{
			id: "DOT-101",
			color: "red",
			durationMinutes: 60,
			dueAtMinute: 240,
			protected: false,
			requiredCapability: "paint",
		},
		{
			id: "DOT-102",
			color: "red",
			durationMinutes: 90,
			dueAtMinute: 480,
			protected: false,
			requiredCapability: "paint",
		},
		{
			id: "DOT-103",
			color: "blue",
			durationMinutes: 60,
			dueAtMinute: 240,
			protected: false,
			requiredCapability: "paint",
		},
		{
			id: "DOT-104",
			color: "white",
			durationMinutes: 120,
			dueAtMinute: 480,
			protected: true,
			requiredCapability: "paint",
		},
		{
			id: "DOT-105",
			color: "blue",
			durationMinutes: 45,
			dueAtMinute: 240,
			protected: false,
			requiredCapability: "paint",
		},
		{
			id: "DOT-106",
			color: "red",
			durationMinutes: 75,
			dueAtMinute: 360,
			protected: false,
			requiredCapability: "paint",
		},
		{
			id: "DOT-107",
			color: "green",
			durationMinutes: 60,
			dueAtMinute: 240,
			protected: false,
			requiredCapability: "paint",
		},
		{
			id: "DOT-108",
			color: "green",
			durationMinutes: 90,
			dueAtMinute: 240,
			protected: false,
			requiredCapability: "paint",
		},
		{
			id: "DOT-109",
			color: "white",
			durationMinutes: 30,
			dueAtMinute: 180,
			protected: false,
			requiredCapability: "paint",
		},
		{
			id: "DOT-110",
			color: "blue",
			durationMinutes: 120,
			dueAtMinute: 360,
			protected: false,
			requiredCapability: "paint",
		},
	] satisfies Order[],
	baseline: {
		number: 1,
		schedule: {
			placements: [
				{
					orderId: "DOT-101",
					machineId: "LINE-A",
					startMinute: 0,
					endMinute: 60,
				},
				{
					orderId: "DOT-103",
					machineId: "LINE-A",
					startMinute: 60,
					endMinute: 120,
				},
				{
					orderId: "DOT-106",
					machineId: "LINE-A",
					startMinute: 120,
					endMinute: 195,
				},
				{
					orderId: "DOT-107",
					machineId: "LINE-A",
					startMinute: 195,
					endMinute: 255,
				},
				{
					orderId: "DOT-104",
					machineId: "LINE-B",
					startMinute: 0,
					endMinute: 120,
				},
				{
					orderId: "DOT-105",
					machineId: "LINE-B",
					startMinute: 120,
					endMinute: 165,
				},
				{
					orderId: "DOT-109",
					machineId: "LINE-B",
					startMinute: 165,
					endMinute: 195,
				},
				{
					orderId: "DOT-102",
					machineId: "LINE-C",
					startMinute: 0,
					endMinute: 90,
				},
				{
					orderId: "DOT-108",
					machineId: "LINE-C",
					startMinute: 90,
					endMinute: 180,
				},
				{
					orderId: "DOT-110",
					machineId: "LINE-C",
					startMinute: 180,
					endMinute: 300,
				},
			],
		} satisfies Schedule,
	} satisfies Revision,
};

export const FACTORY_FIXTURE = deepFreeze(sourceFixture);
export const factoryFixture = FACTORY_FIXTURE;
export const fixture = FACTORY_FIXTURE;
export const baselineRevision = FACTORY_FIXTURE.baseline;
export const baselineSchedule = FACTORY_FIXTURE.baseline.schedule;
export const SEED_CATALOG = deepFreeze({
	machines: FACTORY_FIXTURE.machines,
	orders: FACTORY_FIXTURE.orders,
	calendar: FACTORY_FIXTURE.calendar,
});

function cloneJson<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

export function cloneSchedule(schedule: Schedule): Schedule {
	return cloneJson(schedule);
}

export function cloneCatalog(catalog: FactoryCatalog): FactoryCatalog {
	return cloneJson(catalog);
}

function cloneRevision(revision: Revision): Revision {
	return {
		number: revision.number,
		schedule: cloneSchedule(revision.schedule),
	};
}

export function createInitialState(): SandboxState {
	const baseline = cloneRevision(FACTORY_FIXTURE.baseline);
	return {
		catalog: cloneCatalog(SEED_CATALOG),
		status: "committed",
		revision: baseline.number,
		committed: cloneRevision(baseline),
		revisions: [cloneRevision(baseline)],
		scenarios: [],
		activeScenarioId: null,
	};
}
