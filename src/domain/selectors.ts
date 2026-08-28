import type { Revision, SandboxState, Scenario, ScenarioStatus } from "./types";

export function activeScenario(state: SandboxState): Scenario | null {
	if (state.activeScenarioId === null) return null;
	return scenarioById(state, state.activeScenarioId);
}

export function scenarioById(state: SandboxState, id: string): Scenario | null {
	return state.scenarios.find((scenario) => scenario.id === id) ?? null;
}

export function reviewScenario(state: SandboxState): Scenario | null {
	return (
		state.scenarios.find((scenario) => scenario.status === "in_review") ?? null
	);
}

export function deriveStatus(state: SandboxState): ScenarioStatus {
	if (reviewScenario(state)) return "in_review";
	return activeScenario(state) ? "draft" : "committed";
}

export function isStale(scenario: Scenario, state: SandboxState): boolean {
	return scenario.branchedFromRevision !== state.revision;
}

export function revisionByNumber(
	state: SandboxState,
	number: number,
): Revision | null {
	return state.revisions.find((revision) => revision.number === number) ?? null;
}

export function previousRevision(
	state: SandboxState,
	number: number,
): Revision | null {
	return revisionByNumber(state, number - 1);
}

export function asScenario(
	revision: Revision,
	branchedFromRevision: number,
): Scenario {
	return {
		id: `revision-${revision.number}`,
		label: `Revision ${revision.number}`,
		status: "committed",
		branchedFromRevision,
		schedule: revision.schedule,
	};
}
