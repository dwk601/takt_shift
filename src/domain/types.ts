export type ScenarioStatus = "committed" | "draft" | "in_review";

export const MAX_SCENARIOS = 8;
export const MAX_REVISIONS = 25;
export const OVERTIME_CAP_MINUTES = 360;

export interface Machine {
	id: string;
	name: string;
	capabilities: string[];
}

export interface Order {
	id: string;
	color: string;
	durationMinutes: number;
	dueAtMinute: number;
	protected: boolean;
	requiredCapability: string;
}

export interface ShiftCalendar {
	id: string;
	shiftStartMinute: number;
	shiftEndMinute: number;
}

export interface FactoryCatalog {
	machines: Machine[];
	orders: Order[];
	calendar: ShiftCalendar;
}

export interface Placement {
	orderId: string;
	machineId: string;
	startMinute: number;
	endMinute: number;
}

export interface Schedule {
	placements: Placement[];
}

export interface Revision {
	number: number;
	schedule: Schedule;
}

export interface Scenario {
	id: string;
	label: string;
	status: ScenarioStatus;
	branchedFromRevision: number;
	schedule: Schedule;
}

export type ViolationCode =
	| "OVERTIME_CAP_EXCEEDED"
	| "PROTECTED_ORDER_MOVED"
	| "MACHINE_OVERLAP"
	| "UNKNOWN_ORDER"
	| "UNKNOWN_MACHINE"
	| "CAPABILITY_MISMATCH"
	| "ILLEGAL_IN_STATUS"
	| "UNKNOWN_SCENARIO"
	| "SCENARIO_NOT_ACTIVE"
	| "SCENARIO_LIMIT_REACHED"
	| "INVALID_INPUT";

export interface Violation {
	code: ViolationCode;
	orderId?: string;
	machineId?: string;
	message: string;
}

export interface SandboxState {
	catalog: FactoryCatalog;
	status: ScenarioStatus;
	revision: number;
	committed: Revision;
	revisions: Revision[];
	scenarios: Scenario[];
	activeScenarioId: string | null;
}
