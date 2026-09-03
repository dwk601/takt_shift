/**
 * Server-side persistence checks against a throwaway SQLite file.
 *
 * Better Auth is never involved: the repository under test takes a plain
 * `userId` string, exactly as the server function passes it after calling
 * `getSessionUserId()`.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { createInitialState, SEED_CATALOG } from "#/domain/fixture";
import type { FactoryCatalog, SandboxState } from "#/domain/types";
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
	catalog_json: string;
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
		catalog: JSON.parse(row.catalog_json) as SandboxState["catalog"],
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

test("persistence: several scenarios and the active selection round-trip", () => {
	const userId = "round-trip-user";
	commitOnce(userId);
	for (const [scenarioId, label] of [
		["scenario-a", "Alpha"],
		["scenario-b", "Beta"],
		["scenario-c", "Gamma"],
	] as const) {
		const created = dispatchForUser(userId, {
			type: "create_scenario",
			scenarioId,
			label,
		});
		assert.deepEqual(created.rejections, []);
	}
	const selected = dispatchForUser(userId, {
		type: "select_scenario",
		scenarioId: "scenario-b",
	});
	assert.deepEqual(selected.rejections, []);
	const moved = dispatchForUser(userId, {
		type: "move_order",
		scenarioId: "scenario-b",
		orderId: "DOT-101",
		machineId: "LINE-C",
		beforeOrderId: null,
	});
	assert.deepEqual(moved.rejections, []);

	const reloaded = loadOrSeed(userId);
	assert.deepEqual(reloaded, moved.state, "the reload matches what was written");
	assert.deepEqual(reloaded, reloadState(userId));
	assert.deepEqual(
		reloaded.scenarios.map((scenario) => scenario.id),
		["scenario-a", "scenario-b", "scenario-c"],
		"every scenario survives the round trip in order",
	);
	assert.deepEqual(
		reloaded.scenarios.map((scenario) => scenario.label),
		["Alpha", "Beta", "Gamma"],
	);
	assert.equal(reloaded.activeScenarioId, "scenario-b");
	assert.equal(reloaded.revision, 2);
	assert.deepEqual(
		reloaded.revisions.map((revision) => revision.number),
		[1, 2],
	);

	const newest = reloaded.revisions.at(-1);
	assert.ok(newest);
	assert.deepEqual(
		reloaded.committed,
		newest,
		"committed still deep-equals the newest retained revision",
	);
	assert.notEqual(
		reloaded.committed,
		newest,
		"JSON storage cannot preserve identity, only value",
	);
	assert.equal(reloadRows(userId).length, 1);
});

/** A valid, deliberately non-seed catalog: DOT-104 stays protected. */
function customCatalog(): FactoryCatalog {
	const catalog = JSON.parse(JSON.stringify(SEED_CATALOG)) as FactoryCatalog;
	catalog.machines[0].name = "Line Alpha";
	catalog.calendar.shiftEndMinute = 500;
	const dot101 = catalog.orders.find((order) => order.id === "DOT-101");
	assert.ok(dot101);
	dot101.color = "teal";
	return catalog;
}

function writeCatalogJson(userId: string, catalogJson: string): void {
	const connection = new Database(databaseFile);
	try {
		connection
			.prepare("update sandboxes set catalog_json = ? where user_id = ?")
			.run(catalogJson, userId);
	} finally {
		connection.close();
	}
}

test("persistence: the seeded row stores the seed catalog", () => {
	const userId = "catalog-seed-user";
	const seeded = loadOrSeed(userId);
	assert.deepEqual(seeded.catalog, SEED_CATALOG);
	assert.deepEqual(
		JSON.parse(reloadRows(userId)[0].catalog_json),
		JSON.parse(JSON.stringify(SEED_CATALOG)),
		"catalog_json holds the seed catalog verbatim",
	);
	assert.deepEqual(reloadState(userId).catalog, seeded.catalog);
});

test("persistence: a per-user catalog round-trips through save and load", () => {
	const userId = "catalog-round-trip-user";
	loadOrSeed(userId);
	const catalog = customCatalog();
	writeCatalogJson(userId, JSON.stringify(catalog));

	assert.deepEqual(
		loadOrSeed(userId).catalog,
		catalog,
		"the stored catalog is loaded, not re-derived from the fixture",
	);

	const created = dispatchForUser(userId, newScenario);
	assert.deepEqual(created.rejections, []);
	assert.deepEqual(
		created.state.catalog,
		catalog,
		"the reducer carries the stored catalog through a command",
	);
	assert.deepEqual(
		reloadState(userId).catalog,
		catalog,
		"saving writes the catalog back, it is not silently reseeded",
	);
	assert.notDeepEqual(reloadState(userId).catalog, SEED_CATALOG);

	const moved = dispatchForUser(userId, {
		type: "move_order",
		scenarioId: "scenario-1",
		orderId: "DOT-101",
		machineId: "LINE-C",
		beforeOrderId: null,
	});
	assert.deepEqual(moved.rejections, []);
	assert.deepEqual(reloadState(userId).catalog, catalog);
	assert.deepEqual(loadOrSeed(userId), moved.state);
});

test("persistence: reset_sandbox restores and persists the seed catalog", () => {
	const userId = "catalog-reset-user";
	loadOrSeed(userId);
	writeCatalogJson(userId, JSON.stringify(customCatalog()));
	dispatchForUser(userId, newScenario);
	assert.notDeepEqual(loadOrSeed(userId).catalog, SEED_CATALOG);

	const result = dispatchForUser(userId, { type: "reset_sandbox" });
	assert.deepEqual(result.rejections, []);
	assert.deepEqual(result.state.catalog, SEED_CATALOG);
	assert.deepEqual(result.state, createInitialState());
	assert.deepEqual(
		reloadState(userId).catalog,
		JSON.parse(JSON.stringify(SEED_CATALOG)),
		"reset persists the seed catalog, not just the seed schedule",
	);
	assert.equal(
		JSON.stringify(reloadState(userId)),
		JSON.stringify(createInitialState()),
	);
	assert.equal(reloadRows(userId).length, 1);
});

test("persistence: an unparsable or ill-shaped catalog_json is refused", () => {
	const userId = "catalog-broken-user";
	loadOrSeed(userId);
	for (const catalogJson of [
		"not json at all",
		"null",
		"[]",
		'"a catalog"',
		"{}",
		'{"machines":[],"orders":[],"calendar":{"id":"SHIFT-DAY","shiftStartMinute":0,"shiftEndMinute":480}}',
		'{"machines":[{"id":"LINE-A"}],"orders":[],"calendar":null}',
		JSON.stringify({ ...SEED_CATALOG, calendar: undefined }),
		JSON.stringify({ ...SEED_CATALOG, orders: "DOT-101" }),
	]) {
		writeCatalogJson(userId, catalogJson);
		const before = reloadRows(userId)[0];
		assert.throws(
			() => loadOrSeed(userId),
			/Malformed sandbox state/,
			`loading must refuse catalog_json ${catalogJson.slice(0, 40)}`,
		);
		assert.throws(
			() => dispatchForUser(userId, { type: "reset_sandbox" }),
			/Malformed sandbox state/,
			"dispatching must refuse it before writing",
		);
		assert.deepEqual(
			reloadRows(userId)[0],
			before,
			"a refused row is never rewritten or re-seeded",
		);
		assert.equal(reloadRows(userId).length, 1);
	}

	// The same row loads again once the catalog is well-shaped.
	writeCatalogJson(userId, JSON.stringify(customCatalog()));
	assert.deepEqual(loadOrSeed(userId).catalog, customCatalog());
});

test("persistence: a catalog without a protected DOT-104 is refused", () => {
	const userId = "catalog-unprotected-user";
	loadOrSeed(userId);

	const withoutDot104 = customCatalog();
	withoutDot104.orders = withoutDot104.orders.filter(
		(order) => order.id !== "DOT-104",
	);
	const unprotected = customCatalog();
	const dot104 = unprotected.orders.find((order) => order.id === "DOT-104");
	assert.ok(dot104);
	dot104.protected = false;

	for (const catalog of [withoutDot104, unprotected]) {
		writeCatalogJson(userId, JSON.stringify(catalog));
		const before = reloadRows(userId)[0];
		assert.throws(
			() => loadOrSeed(userId),
			/Malformed sandbox state/,
			"the protected order may not be dropped or unprotected on disk",
		);
		assert.throws(
			() => dispatchForUser(userId, newScenario),
			/Malformed sandbox state/,
			"dispatching must refuse it before writing",
		);
		assert.deepEqual(reloadRows(userId)[0], before);
		assert.equal(reloadRows(userId).length, 1);
	}
});

test("persistence: a malformed stored row is refused, not silently repaired", () => {
	const userId = "malformed-user";
	const connection = new Database(databaseFile);
	try {
		connection
			.prepare(
				"insert into sandboxes (user_id, status, revision, catalog_json, committed_json, revisions_json, scenarios_json, active_scenario_id) values (?, ?, ?, ?, ?, ?, ?, ?)",
			)
			.run(
				userId,
				"committed",
				7,
				JSON.stringify(SEED_CATALOG),
				JSON.stringify(createInitialState().committed),
				"[]",
				"[]",
				null,
			);
	} finally {
		connection.close();
	}
	const before = reloadRows(userId)[0];

	assert.throws(
		() => loadOrSeed(userId),
		/Malformed sandbox state/,
		"loading a malformed row must throw",
	);
	assert.throws(
		() => dispatchForUser(userId, { type: "reset_sandbox" }),
		/Malformed sandbox state/,
		"dispatching against a malformed row must throw before writing",
	);
	assert.deepEqual(
		reloadRows(userId)[0],
		before,
		"a refused load must not rewrite or re-seed the row",
	);
	assert.equal(reloadRows(userId).length, 1, "no extra row is inserted");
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

/* ------------------------------------------------------------------ *
 * Migration 0002, on its own database.
 *
 * The main database above was created by running the whole folder, so
 * hand-inserting an old-shape row there proves nothing. This builds a
 * database that stops at 0001, seeds it with legacy rows, and then runs
 * the real folder so 0002 executes against them.
 * ------------------------------------------------------------------ */

interface LegacyBackfilledRow {
	user_id: string;
	status: string;
	revision: number;
	catalog_json?: string;
	committed_json: string;
	revisions_json: string;
	scenarios_json: string;
	active_scenario_id: string | null;
}

function journalEntries(folder: string): { tag: string }[] {
	const journal = JSON.parse(
		readFileSync(join(folder, "meta/_journal.json"), "utf8"),
	) as { entries: { tag: string }[] };
	return journal.entries;
}

/** A copy of the migrations folder truncated to the first `count` entries. */
function truncatedMigrations(root: string, count: number): string {
	const folder = join(root, `migrations-through-${count}`);
	mkdirSync(join(folder, "meta"), { recursive: true });
	const journal = JSON.parse(
		readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8"),
	) as { entries: { tag: string }[] };
	const entries = journal.entries.slice(0, count);
	writeFileSync(
		join(folder, "meta/_journal.json"),
		JSON.stringify({ ...journal, entries }),
	);
	for (const entry of entries) {
		copyFileSync(
			join(migrationsFolder, `${entry.tag}.sql`),
			join(folder, `${entry.tag}.sql`),
		);
	}
	return folder;
}

function columnNames(connection: InstanceType<typeof Database>): string[] {
	return (
		connection.prepare("pragma table_info(sandboxes)").all() as {
			name: string;
		}[]
	)
		.map((column) => column.name)
		.sort();
}

test("migrations: 0003 is immutable and 0004 is appended forward-only", () => {
	assert.deepEqual(
		journalEntries(migrationsFolder).map((entry) => entry.tag),
		[
			"0000_third_purple_man",
			"0001_dizzy_peter_quill",
			"0002_multi_scenario_revisions",
			"0003_thin_puppet_master",
			"0004_realigned_catalog_backfill",
		],
		"0004 must be appended after the restored migration history",
	);

	for (const [migration, expectedSha256] of [
		[
			"0003_thin_puppet_master.sql",
			"d90148667630cc734196bf0ddb9e97df88090ee3156abc0c3350e36f2a22e943",
		],
		[
			"0004_realigned_catalog_backfill.sql",
			"e8c338387ff927d7eab76214ebc766c19e51715ab869c0cfb1a1468b7a1716b2",
		],
	] as const) {
		const actualSha256 = createHash("sha256")
			.update(readFileSync(join(migrationsFolder, migration)))
			.digest("hex");
		assert.equal(
			actualSha256,
			expectedSha256,
			`${migration} is applied history and must never be rewritten`,
		);
	}

	const forwardMigration = readFileSync(
		join(migrationsFolder, "0004_realigned_catalog_backfill.sql"),
		"utf8",
	);
	assert.equal(
		forwardMigration.startsWith(
			"UPDATE `sandboxes` SET `catalog_json` = ",
		),
		true,
		"0004 must be a catalog-only forward update",
	);
	assert.match(
		forwardMigration,
		/\sWHERE `catalog_json` = /,
		"0004 must conditionally realign only rows still carrying the 0003 default",
	);
	assert.equal(
		(forwardMigration.match(/;\s*$/g) ?? []).length,
		1,
		"0004 must contain exactly one terminated statement",
	);
	assert.equal(
		/ALTER\s+TABLE|DROP\s+TABLE|DELETE\s+FROM|UPDATE\s+`sandboxes`\s+SET\s+`(?:committed|revisions|scenarios)_json`/i.test(
			forwardMigration,
		),
		false,
		"0004 must not rewrite schema, schedules, history, or scenarios",
	);
});

test("migration 0004: only the legacy default catalog is realigned", () => {
	const legacyRoot = mkdtempSync(join(tmpdir(), "takt-forward-0004-"));
	const legacyFile = join(legacyRoot, "legacy.db");
	try {
		const through0003 = truncatedMigrations(legacyRoot, 4);
		const connection = new Database(legacyFile);
		migrate(drizzle(connection), { migrationsFolder: through0003 });

		const state = createInitialState();
		const preservedScenario = {
			id: "preserved-scenario",
			label: "Must survive 0004",
			status: "draft",
			branchedFromRevision: state.revision,
			schedule: state.committed.schedule,
		};
		const insertDefault = connection.prepare(
			"insert into sandboxes (user_id, status, revision, committed_json, revisions_json, scenarios_json, active_scenario_id) values (?, ?, ?, ?, ?, ?, ?)",
		);
		insertDefault.run(
			"legacy-default",
			"draft",
			state.revision,
			JSON.stringify(state.committed),
			JSON.stringify(state.revisions),
			JSON.stringify([preservedScenario]),
			preservedScenario.id,
		);
		const custom = customCatalog();
		connection
			.prepare(
				"insert into sandboxes (user_id, status, revision, catalog_json, committed_json, revisions_json, scenarios_json, active_scenario_id) values (?, ?, ?, ?, ?, ?, ?, ?)",
			)
			.run(
				"custom-catalog",
				"committed",
				state.revision,
				JSON.stringify(custom),
				JSON.stringify(state.committed),
				JSON.stringify(state.revisions),
				"[]",
				null,
			);

		const rows = () =>
			connection
				.prepare("select * from sandboxes order by user_id")
				.all() as LegacyBackfilledRow[];
		const before = rows();
		const beforeCustom = before.find((row) => row.user_id === "custom-catalog");
		const beforeLegacy = before.find((row) => row.user_id === "legacy-default");
		assert.ok(beforeCustom && beforeLegacy);
		assert.notDeepEqual(
			JSON.parse(beforeLegacy.catalog_json as string),
			SEED_CATALOG,
			"the through-0003 fixture must carry the historical catalog default",
		);

		migrate(drizzle(connection), { migrationsFolder });
		const after = rows();
		const afterCustom = after.find((row) => row.user_id === "custom-catalog");
		const afterLegacy = after.find((row) => row.user_id === "legacy-default");
		assert.ok(afterCustom && afterLegacy);
		assert.deepEqual(
			afterCustom,
			beforeCustom,
			"0004 must leave a user-customized catalog and its row byte-identical",
		);
		assert.deepEqual(
			JSON.parse(afterLegacy.catalog_json as string),
			JSON.parse(JSON.stringify(SEED_CATALOG)),
			"0004 must realign the untouched 0003 default to the tightened fixture",
		);
		const { catalog_json: beforeCatalog, ...beforeNonCatalog } = beforeLegacy;
		const { catalog_json: afterCatalog, ...afterNonCatalog } = afterLegacy;
		assert.notEqual(afterCatalog, beforeCatalog, "the legacy catalog must change");
		assert.deepEqual(
			afterNonCatalog,
			beforeNonCatalog,
			"0004 must preserve status, schedule history, scenarios, and selection",
		);

		migrate(drizzle(connection), { migrationsFolder });
		assert.deepEqual(
			rows(),
			after,
			"rerunning the full journal after 0004 must be idempotent",
		);
		connection.close();
	} finally {
		rmSync(legacyRoot, { recursive: true, force: true });
	}
});

test("migration 0002: legacy rows are backfilled onto the new columns", () => {
	const legacyRoot = mkdtempSync(join(tmpdir(), "takt-legacy-"));
	const legacyFile = join(legacyRoot, "legacy.db");
	try {
		const tags = journalEntries(migrationsFolder).map((entry) => entry.tag);
		assert.equal(
			tags.length,
			5,
			`expected 0000, 0001, 0002, 0003 and 0004, got ${tags.join(", ")}`,
		);
		assert.ok(
			tags[3].startsWith("0003"),
			`the fourth migration must be 0003, got ${tags[3]}`,
		);

		// 1. A database that stops at 0001: the pre-multi-scenario shape.
		const partial = truncatedMigrations(legacyRoot, 2);
		const legacy = new Database(legacyFile);
		migrate(drizzle(legacy), { migrationsFolder: partial });
		assert.deepEqual(
			columnNames(legacy),
			["committed_json", "revision", "scenario_json", "status", "user_id"],
			"the truncated folder must leave the old single-scenario shape",
		);

		// 2. Two legacy rows: one with no scenario, one mid-draft.
		const committed = createInitialState().committed;
		const legacyScenario = {
			id: "legacy-scenario",
			label: "Legacy draft",
			status: "draft",
			branchedFromRevision: 1,
			schedule: committed.schedule,
		};
		const insert = legacy.prepare(
			"insert into sandboxes (user_id, status, revision, committed_json, scenario_json) values (?, ?, ?, ?, ?)",
		);
		insert.run(
			"legacy-committed",
			"committed",
			1,
			JSON.stringify(committed),
			null,
		);
		insert.run(
			"legacy-draft",
			"draft",
			1,
			JSON.stringify(committed),
			JSON.stringify(legacyScenario),
		);
		legacy.close();

		// 3. The real folder now applies 0002 on top of those rows.
		const upgraded = new Database(legacyFile);
		migrate(drizzle(upgraded), { migrationsFolder });
		assert.deepEqual(
			columnNames(upgraded),
			[
				"active_scenario_id",
				"catalog_json",
				"committed_json",
				"revision",
				"revisions_json",
				"scenarios_json",
				"status",
				"user_id",
			],
			"0002 must add the new columns and drop scenario_json",
		);

		const rows = upgraded
			.prepare("select * from sandboxes order by user_id")
			.all() as LegacyBackfilledRow[];
		upgraded.close();
		assert.equal(rows.length, 2, "both legacy rows survive the migration");
		const [committedRow, draftRow] = rows;

		for (const row of rows) {
			assert.equal(
				Object.hasOwn(row, "scenario_json"),
				false,
				"the legacy scenario_json column is gone",
			);
			assert.deepEqual(
				JSON.parse(row.revisions_json),
				[JSON.parse(row.committed_json)],
				"the retained history is seeded with the committed revision",
			);
			assert.deepEqual(JSON.parse(row.committed_json), committed);
			assert.equal(row.revision, 1);
		}

		assert.equal(committedRow.user_id, "legacy-committed");
		assert.equal(committedRow.status, "committed");
		assert.deepEqual(
			JSON.parse(committedRow.scenarios_json),
			[],
			"a legacy row without a scenario backfills to an empty list",
		);
		assert.equal(committedRow.active_scenario_id, null);

		assert.equal(draftRow.user_id, "legacy-draft");
		assert.equal(draftRow.status, "draft");
		assert.deepEqual(
			JSON.parse(draftRow.scenarios_json),
			[legacyScenario],
			"the single legacy scenario becomes the only entry in the list",
		);
		assert.equal(draftRow.active_scenario_id, "legacy-scenario");
	} finally {
		rmSync(legacyRoot, { recursive: true, force: true });
	}
});

/* ------------------------------------------------------------------ *
 * Migration 0003, on its own database: catalog_json is added and every
 * pre-existing row is backfilled with the seed catalog.
 * ------------------------------------------------------------------ */

test("migration 0003: pre-existing rows are backfilled with the seed catalog", () => {
	const legacyRoot = mkdtempSync(join(tmpdir(), "takt-catalog-"));
	const legacyFile = join(legacyRoot, "legacy.db");
	try {
		const tags = journalEntries(migrationsFolder).map((entry) => entry.tag);
		assert.equal(
			tags.length,
			5,
			`expected 0000, 0001, 0002, 0003 and 0004, got ${tags.join(", ")}`,
		);
		assert.ok(
			tags[3].startsWith("0003"),
			`the fourth migration must be 0003, got ${tags[3]}`,
		);

		// 1. A database that stops at 0002: multi-scenario, but catalog-free.
		const partial = truncatedMigrations(legacyRoot, 3);
		const legacy = new Database(legacyFile);
		migrate(drizzle(legacy), { migrationsFolder: partial });
		assert.deepEqual(
			columnNames(legacy),
			[
				"active_scenario_id",
				"committed_json",
				"revision",
				"revisions_json",
				"scenarios_json",
				"status",
				"user_id",
			],
			"the truncated folder must leave the pre-catalog shape",
		);

		// 2. Two rows in the old shape: one committed, one mid-draft.
		const committed = createInitialState().committed;
		const scenario = {
			id: "pre-catalog-scenario",
			label: "Pre-catalog draft",
			status: "draft",
			branchedFromRevision: 1,
			schedule: committed.schedule,
		};
		const insert = legacy.prepare(
			"insert into sandboxes (user_id, status, revision, committed_json, revisions_json, scenarios_json, active_scenario_id) values (?, ?, ?, ?, ?, ?, ?)",
		);
		insert.run(
			"pre-catalog-committed",
			"committed",
			1,
			JSON.stringify(committed),
			JSON.stringify([committed]),
			"[]",
			null,
		);
		insert.run(
			"pre-catalog-draft",
			"draft",
			1,
			JSON.stringify(committed),
			JSON.stringify([committed]),
			JSON.stringify([scenario]),
			scenario.id,
		);
		legacy.close();

		// 3. The real folder now applies 0003 on top of those rows.
		const upgraded = new Database(legacyFile);
		migrate(drizzle(upgraded), { migrationsFolder });
		assert.deepEqual(
			columnNames(upgraded),
			[
				"active_scenario_id",
				"catalog_json",
				"committed_json",
				"revision",
				"revisions_json",
				"scenarios_json",
				"status",
				"user_id",
			],
			"0003 must add catalog_json and change nothing else",
		);

		const rows = upgraded
			.prepare("select * from sandboxes order by user_id")
			.all() as LegacyBackfilledRow[];
		upgraded.close();
		assert.equal(rows.length, 2, "both rows survive the migration");

		const seedCatalogJson = JSON.parse(JSON.stringify(SEED_CATALOG));
		for (const row of rows) {
			assert.ok(
				typeof row.catalog_json === "string" && row.catalog_json.length > 0,
				`${row.user_id} must have a catalog_json value`,
			);
			assert.deepEqual(
				JSON.parse(row.catalog_json as string),
				seedCatalogJson,
				`${row.user_id} must be backfilled with the seed catalog`,
			);
			assert.deepEqual(JSON.parse(row.committed_json), committed);
			assert.equal(row.revision, 1);
		}

		const [committedRow, draftRow] = rows;
		assert.equal(committedRow.user_id, "pre-catalog-committed");
		assert.deepEqual(JSON.parse(committedRow.scenarios_json), []);
		assert.equal(committedRow.active_scenario_id, null);
		assert.equal(draftRow.user_id, "pre-catalog-draft");
		assert.deepEqual(JSON.parse(draftRow.scenarios_json), [scenario]);
		assert.equal(draftRow.active_scenario_id, scenario.id);
	} finally {
		rmSync(legacyRoot, { recursive: true, force: true });
	}
});

await run("persistence");
