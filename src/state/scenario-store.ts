import type { SandboxState } from "../domain/types";
import type { MutatingServerResult } from "../server/auth-result";
import type { Command } from "./commands";

export type ScenarioDispatchResult = MutatingServerResult;
export type ScenarioDispatchFn = (
	command: Command,
) => Promise<ScenarioDispatchResult>;

export interface ScenarioStore {
	getState: () => SandboxState;
	subscribe: (listener: () => void) => () => void;
	dispatchCommand: (command: Command) => Promise<ScenarioDispatchResult>;
}

export function createScenarioStore(
	initial: SandboxState,
	dispatchFn: ScenarioDispatchFn,
): ScenarioStore {
	let snapshot = initial;
	let dispatchSequence = 0;
	let pendingDispatches: Promise<void> = Promise.resolve();
	const listeners: (() => void)[] = [];

	const getState = (): SandboxState => snapshot;

	const subscribe = (listener: () => void): (() => void) => {
		listeners.push(listener);
		return () => {
			const index = listeners.indexOf(listener);
			if (index >= 0) listeners.splice(index, 1);
		};
	};

	const dispatchCommand = (
		command: Command,
	): Promise<ScenarioDispatchResult> => {
		const sequence = ++dispatchSequence;
		const response = pendingDispatches.then(async () => {
			const result = await dispatchFn(command);
			if (sequence === dispatchSequence && result.ok) {
				snapshot = result.state;
				for (const listener of listeners.slice()) listener();
			}
			return result;
		});
		pendingDispatches = response.then(
			() => undefined,
			() => undefined,
		);
		return response;
	};

	return { getState, subscribe, dispatchCommand };
}
