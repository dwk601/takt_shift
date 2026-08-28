import { optimize, placeOrder } from "../domain/engine";
import {
	cloneSchedule,
	createInitialState,
	FACTORY_FIXTURE,
} from "../domain/fixture";
import type { SandboxState, Scenario, Violation } from "../domain/types";
import { validateFixtureSchedule } from "../domain/validation";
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

function withScenarioStatus(
	state: SandboxState,
	scenario: Scenario,
	status: Scenario["status"],
): SandboxState {
	return {
		...state,
		status,
		scenario: { ...scenario, status },
	};
}

export function reducer(state: SandboxState, command: Command): ReducerResult {
	switch (command.type) {
		case "reset_sandbox":
			return { state: createInitialState(), rejections: [] };

		case "create_scenario": {
			if (state.status !== "committed" || state.scenario !== null) {
				return illegalInStatus(state, command.type);
			}
			const scenario: Scenario = {
				id: command.scenarioId,
				label: command.label,
				status: "draft",
				branchedFromRevision: state.revision,
				schedule: cloneSchedule(state.committed.schedule),
			};
			return {
				state: { ...state, status: "draft", scenario },
				rejections: [],
			};
		}

		case "move_order": {
			if (state.status !== "draft" || !state.scenario) {
				return illegalInStatus(state, command.type);
			}
			const result = placeOrder(state.scenario, {
				orderId: command.orderId,
				machineId: command.machineId,
				beforeOrderId: command.beforeOrderId,
			});
			if (result.violations.length > 0) {
				return { state, rejections: result.violations };
			}
			if (result.scenario === state.scenario) {
				return { state, rejections: [] };
			}
			return {
				state: { ...state, scenario: result.scenario },
				rejections: [],
			};
		}

		case "optimize_scenario": {
			if (state.status !== "draft" || !state.scenario) {
				return illegalInStatus(state, command.type);
			}
			const result = optimize(state.scenario);
			if (!result.improved) {
				return {
					state,
					rejections: result.violations,
					improved: result.improved,
					boundExhausted: result.boundExhausted,
				};
			}
			return {
				state: { ...state, scenario: result.scenario },
				rejections: result.violations,
				improved: result.improved,
				boundExhausted: result.boundExhausted,
			};
		}

		case "request_review": {
			if (state.status !== "draft" || !state.scenario) {
				return illegalInStatus(state, command.type);
			}
			const violations = validateFixtureSchedule(
				state.scenario.schedule,
				FACTORY_FIXTURE.baseline.schedule,
			);
			if (violations.length > 0) {
				return { state, rejections: violations };
			}
			return {
				state: withScenarioStatus(state, state.scenario, "in_review"),
				rejections: [],
			};
		}

		case "reject_review": {
			if (state.status !== "in_review" || !state.scenario) {
				return illegalInStatus(state, command.type);
			}
			return {
				state: withScenarioStatus(state, state.scenario, "draft"),
				rejections: [],
			};
		}

		case "approve_and_commit": {
			if (state.status !== "in_review" || !state.scenario) {
				return illegalInStatus(state, command.type);
			}
			const violations = validateFixtureSchedule(
				state.scenario.schedule,
				FACTORY_FIXTURE.baseline.schedule,
			);
			if (violations.length > 0) {
				return { state, rejections: violations };
			}
			const nextRevision = state.revision + 1;
			return {
				state: {
					status: "committed",
					revision: nextRevision,
					committed: {
						number: nextRevision,
						schedule: cloneSchedule(state.scenario.schedule),
					},
					scenario: null,
				},
				rejections: [],
			};
		}

		default: {
			const unreachable: never = command;
			return unreachable;
		}
	}
}
