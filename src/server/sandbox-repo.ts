import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { db } from "../db";
import { sandboxes } from "../db/schema";
import { createInitialState } from "../domain/fixture";
import { deriveStatus } from "../domain/selectors";
import {
	MAX_REVISIONS,
	MAX_SCENARIOS,
	type Revision,
	type SandboxState,
	type Scenario,
} from "../domain/types";
import type { Command } from "../state/commands";
import { type ReducerResult, reducer } from "../state/reducer";

type DatabaseExecutor = Pick<
	BetterSQLite3Database,
	"select" | "insert" | "update"
>;
type SandboxRow = typeof sandboxes.$inferSelect;

function persistedStateError(userId: string, message: string): never {
	throw new Error(`Malformed sandbox state for user ${userId}: ${message}`);
}

function isRevision(value: unknown): value is Revision {
	if (typeof value !== "object" || value === null) return false;
	const revision = value as Record<string, unknown>;
	return (
		typeof revision.number === "number" &&
		typeof revision.schedule === "object" &&
		revision.schedule !== null &&
		Array.isArray((revision.schedule as Record<string, unknown>).placements)
	);
}

function isScenario(value: unknown): value is Scenario {
	if (typeof value !== "object" || value === null) return false;
	const scenario = value as Record<string, unknown>;
	return (
		typeof scenario.id === "string" &&
		typeof scenario.label === "string" &&
		(scenario.status === "committed" ||
			scenario.status === "draft" ||
			scenario.status === "in_review") &&
		typeof scenario.branchedFromRevision === "number" &&
		typeof scenario.schedule === "object" &&
		scenario.schedule !== null &&
		Array.isArray((scenario.schedule as Record<string, unknown>).placements)
	);
}

function assertPersistedState(userId: string, state: SandboxState): void {
	if (!Array.isArray(state.revisions) || state.revisions.length === 0) {
		persistedStateError(userId, "revisions is empty");
	}
	if (state.revisions.length > MAX_REVISIONS) {
		persistedStateError(userId, "too many revisions are retained");
	}
	if (!Array.isArray(state.scenarios)) {
		persistedStateError(userId, "scenarios is not an array");
	}
	if (state.scenarios.length > MAX_SCENARIOS) {
		persistedStateError(userId, "too many scenarios are retained");
	}
	if (!state.scenarios.every(isScenario)) {
		persistedStateError(userId, "a scenario is malformed");
	}
	if (!isRevision(state.committed)) {
		persistedStateError(userId, "committed is malformed");
	}
	if (!state.revisions.every(isRevision)) {
		persistedStateError(userId, "a retained revision is malformed");
	}

	const lastRevision = state.revisions[state.revisions.length - 1];
	if (!lastRevision) {
		persistedStateError(userId, "revisions is empty");
	}
	if (state.committed.number !== lastRevision.number) {
		persistedStateError(
			userId,
			"committed does not match the newest retained revision number",
		);
	}
	if (state.revision !== lastRevision.number) {
		persistedStateError(
			userId,
			"revision does not match the newest retained revision",
		);
	}
	if (
		JSON.stringify(state.committed.schedule) !==
		JSON.stringify(lastRevision.schedule)
	) {
		persistedStateError(
			userId,
			"committed does not match the newest retained revision schedule",
		);
	}
	for (let index = 1; index < state.revisions.length; index += 1) {
		const previous = state.revisions[index - 1];
		const current = state.revisions[index];
		if (!previous || !current || current.number <= previous.number) {
			persistedStateError(userId, "revisions are not ascending");
		}
	}
	if (
		state.scenarios.some(
			(scenario, index) =>
				state.scenarios.findIndex(
					(candidate) => candidate.id === scenario.id,
				) !== index,
		)
	) {
		persistedStateError(userId, "scenario ids are not unique");
	}
	if (
		state.activeScenarioId !== null &&
		!state.scenarios.some((scenario) => scenario.id === state.activeScenarioId)
	) {
		persistedStateError(userId, "activeScenarioId has no matching scenario");
	}
	if (
		state.scenarios.filter((scenario) => scenario.status === "in_review")
			.length > 1
	) {
		persistedStateError(userId, "more than one scenario is in review");
	}
	if (state.status !== deriveStatus(state)) {
		persistedStateError(userId, "status does not match the derived status");
	}
}

function stateFromRow(row: SandboxRow, userId: string): SandboxState {
	let state: SandboxState;
	try {
		state = {
			status: row.status as SandboxState["status"],
			revision: row.revision,
			committed: JSON.parse(row.committedJson) as SandboxState["committed"],
			revisions: JSON.parse(row.revisionsJson) as SandboxState["revisions"],
			scenarios: JSON.parse(row.scenariosJson) as SandboxState["scenarios"],
			activeScenarioId: row.activeScenarioId,
		};
	} catch {
		persistedStateError(userId, "stored JSON could not be parsed");
	}
	assertPersistedState(userId, state);
	return state;
}

function valuesForState(userId: string, state: SandboxState) {
	return {
		userId,
		status: state.status,
		revision: state.revision,
		committedJson: JSON.stringify(state.committed),
		revisionsJson: JSON.stringify(state.revisions),
		scenariosJson: JSON.stringify(state.scenarios),
		activeScenarioId: state.activeScenarioId,
	};
}

function loadOrSeedWith(
	executor: DatabaseExecutor,
	userId: string,
): SandboxState {
	const existing = executor
		.select()
		.from(sandboxes)
		.where(eq(sandboxes.userId, userId))
		.get();
	if (existing) return stateFromRow(existing, userId);

	const initial = createInitialState();
	executor.insert(sandboxes).values(valuesForState(userId, initial)).run();
	return initial;
}

function saveWith(
	executor: DatabaseExecutor,
	userId: string,
	state: SandboxState,
): void {
	executor
		.update(sandboxes)
		.set({
			status: state.status,
			revision: state.revision,
			committedJson: JSON.stringify(state.committed),
			revisionsJson: JSON.stringify(state.revisions),
			scenariosJson: JSON.stringify(state.scenarios),
			activeScenarioId: state.activeScenarioId,
		})
		.where(eq(sandboxes.userId, userId))
		.run();
}

export function loadOrSeed(userId: string): SandboxState {
	return db.transaction((transaction) => loadOrSeedWith(transaction, userId));
}

export function dispatchForUser(
	userId: string,
	command: Command,
): ReducerResult {
	return db.transaction((transaction) => {
		const state = loadOrSeedWith(transaction, userId);
		const result = reducer(state, command);
		if (result.rejections.length > 0) return result;
		saveWith(transaction, userId, result.state);
		return result;
	});
}
