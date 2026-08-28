/**
 * Server-side persistence checks against a throwaway SQLite file.
 *
 * Better Auth is never involved: the repository under test takes a plain
 * `userId` string, exactly as the server function passes it after calling
 * `getSessionUserId()`.
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { createInitialState } from "#/domain/fixture";
import type { SandboxState } from "#/domain/types";
import { validateCommand } from "#/server/validate-command";
import type { Command } from "#/state/commands";
import { reducer } from "#/state/reducer";
import { run, test } from "./harness";

const temporaryRoot = mkdtempSync(join(tmpdir(), "takt-persistence-"));
const databaseFile = join(temporaryRoot, "takt.db");
process.env.DATABASE_URL = `file:${databaseFile}`;

process.on("exit", () => {
	rmSync(temporaryRoot, { recursive: true, force: true });
});

const migrationsFolder = fileURLToPath(new URL("../drizzle/", import.meta.url));
const migrationConnection = new Database(databaseFile);
migrate(drizzle(migrationConnection), { migrationsFolder });
migrationConnection.close();

// DATABASE_URL is read when src/db opens the connection, so the repository must
// be imported after the environment is pointed at the temporary file.
const { dispatchForUser, loadOrSeed } = await import("#/server/sandbox-repo");

interface RawRow {
	user_id: string;
	status: string;
	revision: number;
	committed_json: string;
	revisions_json: string;
	scenarios_json: string;
	active_scenario_id: string | null;
}

/** Reads the row straight off disk with a fresh connection, i.e. a reload. */
function reloadRows(userId: string): RawRow[] {
	const connection = new Database(databaseFile, { readonly: true });
	try {
		return connection
			.prepare("select * from sandboxes where user_id = ?")
			.all(userId) as RawRow[];
	} finally {
		connection.close();
	}
}

function reloadState(userId: string): SandboxState {
	const rows = reloadRows(userId);
	assert.equal(rows.length, 1, `expected one row for ${userId}`);
	const row = rows[0];
	return {
		status: row.status as SandboxState["status"],
		revision: row.revision,
		committed: JSON.parse(row.committed_json) as SandboxState["committed"],
		revisions: JSON.parse(row.revisions_json) as SandboxState["revisions"],
		scenarios: JSON.parse(row.scenarios_json) as SandboxState["scenarios"],
		activeScenarioId: row.active_scenario_id,
	};
}

const newScenario: Command = {
	type: "create_scenario",
	scenarioId: "scenario-1",
	label: "Verify scenario",
};

/** Drives a user from a fresh seed to one committed revision. */
function commitOnce(userId: string): SandboxState {
	for (const command of [
		newScenario,
		{ type: "optimize_scenario", scenarioId: "scenario-1" } as Command,
		{ type: "request_review", scenarioId: "scenario-1" } as Command,
		{ type: "approve_and_commit" } as Command,
	]) {
		const result = dispatchForUser(userId, command);
		assert.deepEqual(
			result.rejections,
			[],
			`${command.type} was rejected: ${JSON.stringify(result.rejections)}`,
		);
	}
	return loadOrSeed(userId);
}

test("persistence: the first load seeds the exact initial fixture state", () => {
	const seeded = loadOrSeed("seed-user");
	assert.deepEqual(seeded, createInitialState());
	assert.equal(
		JSON.stringify(reloadState("seed-user")),
		JSON.stringify(createInitialState()),
		"the seeded row on disk is byte-identical to createInitialState()",
	);
	assert.equal(reloadRows("seed-user").length, 1, "exactly one row per user");
});

test("persistence: seeding happens once and never overwrites a committed revision", () => {
	const userId = "seed-once-user";
	loadOrSeed(userId);
	const committed = commitOnce(userId);
	assert.equal(committed.revision, 2);

	const reloaded = loadOrSeed(userId);
	assert.equal(reloaded.revision, 2, "a later load must not re-seed revision 1");
	assert.deepEqual(reloaded, committed);
	assert.notDeepEqual(
		reloaded.committed,
		createInitialState().committed,
		"the committed schedule stays the optimized one, not the fixture baseline",
	);
	assert.equal(reloadRows(userId).length, 1, "re-loading never inserts a row");
});

test("persistence: one row per user, and user A's sandbox is not user B's", () => {
	const created = dispatchForUser("tenant-a", newScenario);
	assert.deepEqual(created.rejections, []);
	assert.equal(created.state.status, "draft");

	const other = loadOrSeed("tenant-b");
	assert.deepEqual(
		other,
		createInitialState(),
		"user B is seeded independently of user A",
	);
	assert.deepEqual(other.scenarios, []);
	assert.equal(other.activeScenarioId, null);

	const mine = loadOrSeed("tenant-a");
	assert.equal(mine.status, "draft");
	assert.equal(mine.scenarios[0]?.id, "scenario-1");

	assert.equal(reloadRows("tenant-a").length, 1);
	assert.equal(reloadRows("tenant-b").length, 1);
	assert.notEqual(
		reloadRows("tenant-a")[0].scenarios_json,
		reloadRows("tenant-b")[0].scenarios_json,
	);
});

test("persistence: a command that is illegal in the current status writes nothing", () => {
	const userId = "illegal-user";
	loadOrSeed(userId);
	const before = reloadRows(userId)[0];

	const result = dispatchForUser(userId, { type: "approve_and_commit" });
	assert.deepEqual(
		result.rejections.map((violation) => violation.code),
		["ILLEGAL_IN_STATUS"],
	);
	assert.deepEqual(
		reloadRows(userId)[0],
		before,
		"a rejected command leaves the row byte-identical",
	);
});

test("persistence: a reducer validation failure writes nothing", () => {
	const userId = "protected-user";
	const created = dispatchForUser(userId, newScenario);
	assert.deepEqual(created.rejections, []);
	const before = reloadRows(userId)[0];

	const move: Command = {
		type: "move_order",
		scenarioId: "scenario-1",
		orderId: "DOT-104",
		machineId: "LINE-B",
		beforeOrderId: null,
	};
	const oracle = reducer(created.state, move);
	assert.ok(
		oracle.rejections.length > 0,
		"the reducer rejects moving a protected order",
	);

	const result = dispatchForUser(userId, move);
	assert.deepEqual(
		result.rejections.map((violation) => violation.code),
		oracle.rejections.map((violation) => violation.code),
	);
	assert.deepEqual(
		reloadRows(userId)[0],
		before,
		"a rejected move leaves the row byte-identical",
	);
});

test("persistence: malformed payloads are rejected by the validator, before any db access", () => {
	const userId = "validator-user";
	loadOrSeed(userId);
	const before = reloadRows(userId)[0];

	const badPayloads: unknown[] = [
		null,
		"reset_sandbox",
		[{ type: "reset_sandbox" }],
		{},
		{ type: "drop_everything" },
		{ type: "commit_now" },
		{ type: "reset_sandbox", force: true },
		{ type: "optimize_scenario", skipReview: true },
		{ type: "create_scenario", scenarioId: "s", label: "l", extra: 1 },
		{ type: "create_scenario", scenarioId: "", label: "l" },
		{ type: "move_order", orderId: "DOT-101", machineId: "LINE-B" },
		{
			type: "move_order",
			orderId: "DOT-101",
			machineId: "LINE-B",
			beforeOrderId: 7,
		},
		{ type: "reset_sandbox", userId: "someone-else" },
		{ type: "reset_sandbox", user_id: "someone-else" },
		{ type: "request_review", tenantId: "acme" },
		{ type: "request_review", orgId: "acme" },
		{ type: "create_scenario", scenarioId: "s", label: "l", userId: "u" },
	];

	for (const payload of badPayloads) {
		const parsed = validateCommand(payload);
		assert.equal(
			parsed.ok,
			false,
			`payload must be rejected: ${JSON.stringify(payload)}`,
		);
		if (!parsed.ok) {
			assert.equal(parsed.rejection.code, "INVALID_INPUT");
		}
	}

	assert.deepEqual(
		reloadRows(userId)[0],
		before,
		"validation must not touch the database",
	);
});

test("persistence: well-formed payloads survive validation with no userId attached", () => {
	const parsed = validateCommand({
		type: "create_scenario",
		scenarioId: "scenario-9",
		label: "Nine",
	});
	assert.equal(parsed.ok, true);
	if (parsed.ok) {
		assert.deepEqual(parsed.command, {
			type: "create_scenario",
			scenarioId: "scenario-9",
			label: "Nine",
		});
		assert.equal(
			Object.hasOwn(parsed.command as Record<string, unknown>, "userId"),
			false,
		);
	}
});

test("persistence: the stored state is exactly what the reducer returned", () => {
	const userId = "oracle-user";
	let expected = loadOrSeed(userId);
	assert.deepEqual(expected, createInitialState());

	for (const command of [
		newScenario,
		{ type: "optimize_scenario", scenarioId: "scenario-1" } as Command,
		{
			type: "move_order",
			scenarioId: "scenario-1",
			orderId: "DOT-104",
			machineId: "LINE-B",
			beforeOrderId: null,
		} as Command,
		{ type: "request_review", scenarioId: "scenario-1" } as Command,
		{ type: "reject_review" } as Command,
		{ type: "request_review", scenarioId: "scenario-1" } as Command,
		{ type: "approve_and_commit" } as Command,
	]) {
		const oracle = reducer(expected, command);
		const result = dispatchForUser(userId, command);
		assert.deepEqual(
			result.rejections,
			oracle.rejections,
			`rejections diverged for ${command.type}`,
		);
		if (oracle.rejections.length === 0) expected = oracle.state;
		assert.equal(
			JSON.stringify(reloadState(userId)),
			JSON.stringify(expected),
			`persisted state diverged for ${command.type}`,
		);
	}
});

test("persistence: the revision increments exactly once per commit and survives reload", () => {
	const userId = "revision-user";
	assert.equal(loadOrSeed(userId).revision, 1);

	commitOnce(userId);
	assert.equal(reloadState(userId).revision, 2);
	assert.equal(reloadState(userId).status, "committed");
	assert.deepEqual(reloadState(userId).scenarios, []);

	// A non-committing round trip must not move the revision.
	dispatchForUser(userId, {
		type: "create_scenario",
		scenarioId: "scenario-2",
		label: "Second",
	});
	dispatchForUser(userId, {
		type: "request_review",
		scenarioId: "scenario-2",
	});
	assert.equal(reloadState(userId).revision, 2, "review does not commit");

	dispatchForUser(userId, { type: "reject_review" });
	assert.equal(reloadState(userId).revision, 2, "reject does not commit");

	const approved = dispatchForUser(userId, {
		type: "request_review",
		scenarioId: "scenario-2",
	});
	assert.deepEqual(approved.rejections, []);
	dispatchForUser(userId, { type: "approve_and_commit" });
	assert.equal(reloadState(userId).revision, 3, "one commit, one increment");
	assert.equal(reloadRows(userId).length, 1);
});

test("persistence: reset restores the exact initial fixture and persists it", () => {
	const userId = "reset-user";
	commitOnce(userId);
	dispatchForUser(userId, {
		type: "create_scenario",
		scenarioId: "scenario-3",
		label: "Third",
	});
	assert.notDeepEqual(loadOrSeed(userId), createInitialState());

	const result = dispatchForUser(userId, { type: "reset_sandbox" });
	assert.deepEqual(result.rejections, []);
	assert.deepEqual(result.state, createInitialState());
	assert.equal(
		JSON.stringify(reloadState(userId)),
		JSON.stringify(createInitialState()),
		"reset persists a byte-identical copy of createInitialState()",
	);
	assert.deepEqual(
		loadOrSeed(userId),
		createInitialState(),
		"reloading after reset returns the original fixture",
	);
	assert.equal(reloadRows(userId).length, 1);
});

await run("persistence");
