import { eq } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { db } from "../db";
import { sandboxes } from "../db/schema";
import { createInitialState } from "../domain/fixture";
import type { SandboxState } from "../domain/types";
import type { Command } from "../state/commands";
import { type ReducerResult, reducer } from "../state/reducer";

type DatabaseExecutor = Pick<
	BetterSQLite3Database,
	"select" | "insert" | "update"
>;
type SandboxRow = typeof sandboxes.$inferSelect;

function stateFromRow(row: SandboxRow): SandboxState {
	return {
		status: row.status as SandboxState["status"],
		revision: row.revision,
		committed: JSON.parse(row.committedJson) as SandboxState["committed"],
		scenario:
			row.scenarioJson === null
				? null
				: (JSON.parse(row.scenarioJson) as SandboxState["scenario"]),
	};
}

function valuesForState(userId: string, state: SandboxState) {
	return {
		userId,
		status: state.status,
		revision: state.revision,
		committedJson: JSON.stringify(state.committed),
		scenarioJson: state.scenario ? JSON.stringify(state.scenario) : null,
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
	if (existing) return stateFromRow(existing);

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
			scenarioJson: state.scenario ? JSON.stringify(state.scenario) : null,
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
