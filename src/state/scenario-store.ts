import { createInitialState } from "../domain/fixture";
import type { SandboxState, Violation } from "../domain/types";
import type { Command } from "./commands";
import { reducer } from "./reducer";

export interface ScenarioDispatchResult {
	state: SandboxState;
	rejections: Violation[];
	improved?: boolean;
	boundExhausted?: boolean;
}

export interface ScenarioStore {
	getState: () => SandboxState;
	subscribe: (listener: () => void) => () => void;
	dispatchCommand: (command: Command) => ScenarioDispatchResult;
}

export function createScenarioStore(
	initial: SandboxState = createInitialState(),
): ScenarioStore {
	let snapshot = initial;
	const listeners: (() => void)[] = [];

	const getState = (): SandboxState => snapshot;

	const subscribe = (listener: () => void): (() => void) => {
		listeners.push(listener);
		return () => {
			const index = listeners.indexOf(listener);
			if (index >= 0) listeners.splice(index, 1);
		};
	};

	const dispatchCommand = (command: Command): ScenarioDispatchResult => {
		const result = reducer(snapshot, command);
		snapshot = result.state;
		for (const listener of listeners.slice()) {
			listener();
		}
		return result;
	};

	return { getState, subscribe, dispatchCommand };
}
