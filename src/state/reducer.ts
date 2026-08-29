import { optimize, placeOrder } from "../domain/engine";
import {
	baselineSchedule,
	cloneSchedule,
	createInitialState,
} from "../domain/fixture";
import {
	deriveStatus,
	reviewScenario,
	scenarioById,
} from "../domain/selectors";
import {
	MAX_REVISIONS,
	MAX_SCENARIOS,
	type SandboxState,
	type Scenario,
	type Violation,
} from "../domain/types";
import { validateCatalogSchedule } from "../domain/validation";
import type { Command } from "./commands";

export interface ReducerResult {
	state: SandboxState;
	rejections: Violation[];
	improved?: boolean;
	boundExhausted?: boolean;
}

function illegalInStatus(
	state: SandboxState,
	commandType: string,
): ReducerResult {
	return {
		state,
		rejections: [
			{
				code: "ILLEGAL_IN_STATUS",
				message: `Command ${commandType} is not legal while the sandbox is ${state.status}.`,
			},
		],
	};
}

function unknownScenario(
	state: SandboxState,
	scenarioId: string,
): ReducerResult {
	return {
		state,
		rejections: [
			{
				code: "UNKNOWN_SCENARIO",
				message: `Scenario ${scenarioId} is not in the sandbox.`,
			},
		],
	};
}

function scenarioNotActive(
	state: SandboxState,
	scenarioId: string,
): ReducerResult {
	return {
		state,
		rejections: [
			{
				code: "SCENARIO_NOT_ACTIVE",
				message: `Scenario selection mismatch: expected ${scenarioId}, active is ${state.activeScenarioId ?? "null"}.`,
			},
		],
	};
}

function scenarioLimitReached(state: SandboxState): ReducerResult {
	return {
		state,
		rejections: [
			{
				code: "SCENARIO_LIMIT_REACHED",
				message: `The sandbox already contains the maximum of ${MAX_SCENARIOS} scenarios.`,
			},
		],
	};
}

function withDerivedStatus(state: SandboxState): SandboxState {
	const status = deriveStatus(state);
	return status === state.status ? state : { ...state, status };
}

function replaceScenario(
	state: SandboxState,
	scenario: Scenario,
): SandboxState {
	return withDerivedStatus({
		...state,
		scenarios: state.scenarios.map((candidate) =>
			candidate.id === scenario.id ? scenario : candidate,
		),
	});
}

type ActiveDraftScenario = { scenario: Scenario } | ReducerResult;

function requireActiveDraftScenario(
	state: SandboxState,
	commandType: string,
	scenarioId: string,
): ActiveDraftScenario {
	if (state.status !== "draft") {
		return illegalInStatus(state, commandType);
	}
	const scenario = scenarioById(state, scenarioId);
	if (!scenario) return unknownScenario(state, scenarioId);
	if (state.activeScenarioId !== scenarioId) {
		return scenarioNotActive(state, scenarioId);
	}
	return { scenario };
}

function validScenarioLabel(label: string): boolean {
	return label.trim() !== "" && label.trim().length <= 80;
}

function validScenarioId(scenarioId: string): boolean {
	return /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(scenarioId);
}

export function reducer(state: SandboxState, command: Command): ReducerResult {
	switch (command.type) {
		case "reset_sandbox": {
			const next = createInitialState();
			return { state: withDerivedStatus(next), rejections: [] };
		}

		case "create_scenario": {
			if (state.status === "in_review") {
				return illegalInStatus(state, command.type);
			}
			if (!validScenarioId(command.scenarioId)) {
				return {
					state,
					rejections: [
						{
							code: "INVALID_INPUT",
							message:
								"scenarioId must start with a letter or number and contain only letters, numbers, underscores, or hyphens.",
						},
					],
				};
			}
			if (!validScenarioLabel(command.label)) {
				return {
					state,
					rejections: [
						{
							code: "INVALID_INPUT",
							message:
								"Scenario labels must be 1 to 80 characters after trimming.",
						},
					],
				};
			}
			if (
				state.scenarios.some((scenario) => scenario.id === command.scenarioId)
			) {
				return {
					state,
					rejections: [
						{
							code: "INVALID_INPUT",
							message: `Scenario id ${command.scenarioId} is already in use.`,
						},
					],
				};
			}
			if (state.scenarios.length >= MAX_SCENARIOS) {
				return scenarioLimitReached(state);
			}
			const scenario: Scenario = {
				id: command.scenarioId,
				label: command.label,
				status: "draft",
				branchedFromRevision: state.revision,
				schedule: cloneSchedule(state.committed.schedule),
			};
			const next = {
				...state,
				scenarios: [...state.scenarios, scenario],
				activeScenarioId: scenario.id,
			};
			return { state: withDerivedStatus(next), rejections: [] };
		}

		case "select_scenario": {
			if (state.status === "in_review") {
				return illegalInStatus(state, command.type);
			}
			if (
				command.scenarioId !== null &&
				!scenarioById(state, command.scenarioId)
			) {
				return unknownScenario(state, command.scenarioId);
			}
			const next = { ...state, activeScenarioId: command.scenarioId };
			return { state: withDerivedStatus(next), rejections: [] };
		}

		case "rename_scenario": {
			if (state.status === "in_review") {
				return illegalInStatus(state, command.type);
			}
			const scenario = scenarioById(state, command.scenarioId);
			if (!scenario) return unknownScenario(state, command.scenarioId);
			if (!validScenarioLabel(command.label)) {
				return {
					state,
					rejections: [
						{
							code: "INVALID_INPUT",
							message:
								"Scenario labels must be 1 to 80 characters after trimming.",
						},
					],
				};
			}
			const nextScenario = { ...scenario, label: command.label };
			return { state: replaceScenario(state, nextScenario), rejections: [] };
		}

		case "delete_scenario": {
			if (state.status === "in_review") {
				return illegalInStatus(state, command.type);
			}
			if (!scenarioById(state, command.scenarioId)) {
				return unknownScenario(state, command.scenarioId);
			}
			const next = {
				...state,
				scenarios: state.scenarios.filter(
					(scenario) => scenario.id !== command.scenarioId,
				),
				activeScenarioId:
					state.activeScenarioId === command.scenarioId
						? null
						: state.activeScenarioId,
			};
			return { state: withDerivedStatus(next), rejections: [] };
		}

		case "move_order": {
			const target = requireActiveDraftScenario(
				state,
				command.type,
				command.scenarioId,
			);
			if ("rejections" in target) return target;
			const result = placeOrder(
				target.scenario,
				{
					orderId: command.orderId,
					machineId: command.machineId,
					beforeOrderId: command.beforeOrderId,
				},
				state.catalog,
			);
			if (result.violations.length > 0) {
				return { state, rejections: result.violations };
			}
			if (result.scenario === target.scenario) {
				return { state: withDerivedStatus(state), rejections: [] };
			}
			return {
				state: replaceScenario(state, result.scenario),
				rejections: [],
			};
		}

		case "optimize_scenario": {
			const target = requireActiveDraftScenario(
				state,
				command.type,
				command.scenarioId,
			);
			if ("rejections" in target) return target;
			const result = optimize(target.scenario, state.catalog);
			if (!result.improved) {
				return {
					state: withDerivedStatus(state),
					rejections: result.violations,
					improved: result.improved,
					boundExhausted: result.boundExhausted,
				};
			}
			return {
				state: replaceScenario(state, result.scenario),
				rejections: result.violations,
				improved: result.improved,
				boundExhausted: result.boundExhausted,
			};
		}

		case "request_review": {
			const target = requireActiveDraftScenario(
				state,
				command.type,
				command.scenarioId,
			);
			if ("rejections" in target) return target;
			const violations = validateCatalogSchedule(
				target.scenario.schedule,
				baselineSchedule,
				state.catalog,
			);
			if (violations.length > 0) {
				return { state, rejections: violations };
			}
			return {
				state: replaceScenario(state, {
					...target.scenario,
					status: "in_review",
				}),
				rejections: [],
			};
		}

		case "reject_review": {
			if (state.status !== "in_review") {
				return illegalInStatus(state, command.type);
			}
			const scenario = reviewScenario(state);
			if (!scenario) return illegalInStatus(state, command.type);
			return {
				state: withDerivedStatus({
					...replaceScenario(state, { ...scenario, status: "draft" }),
					activeScenarioId: scenario.id,
				}),
				rejections: [],
			};
		}

		case "approve_and_commit": {
			if (state.status !== "in_review") {
				return illegalInStatus(state, command.type);
			}
			const scenario = reviewScenario(state);
			if (!scenario) return illegalInStatus(state, command.type);
			const violations = validateCatalogSchedule(
				scenario.schedule,
				baselineSchedule,
				state.catalog,
			);
			if (violations.length > 0) {
				return { state, rejections: violations };
			}
			const nextRevision = state.revision + 1;
			const committed = {
				number: nextRevision,
				schedule: cloneSchedule(scenario.schedule),
			};
			const revisions = [
				...state.revisions,
				{
					number: nextRevision,
					schedule: cloneSchedule(scenario.schedule),
				},
			];
			const retainedRevisions =
				revisions.length > MAX_REVISIONS
					? revisions.slice(revisions.length - MAX_REVISIONS)
					: revisions;
			const next = {
				...state,
				revision: nextRevision,
				committed,
				revisions: retainedRevisions,
				scenarios: state.scenarios.filter(
					(candidate) => candidate.id !== scenario.id,
				),
				activeScenarioId:
					state.activeScenarioId === scenario.id
						? null
						: state.activeScenarioId,
			};
			return { state: withDerivedStatus(next), rejections: [] };
		}

		default: {
			const unreachable: never = command;
			return unreachable;
		}
	}
}
