/**
 * Opening the app database must migrate it.
 *
 * The bug being locked: `server.mjs` ran the drizzle migrations, but `vite dev`
 * did not, so a developer database that stopped at 0002 had no `catalog_json`
 * and every signed-in load died with "no such column: catalog_json" behind the
 * root `errorComponent`.
 *
 * `verify/persistence.verify.ts` covers what the migration *files* do; it calls
 * `migrate()` itself before importing the repository, so it cannot see whether
 * `src/db/index.ts` migrates on open. This suite covers exactly that: it builds
 * a pre-0003 database on disk, then opens it from a *fresh process* the way a
 * new `vite dev` server would, and checks the database came back usable.
 *
 * The follow-up: migrating on open may only happen when the migrations are
 * actually there. A process whose cwd has no `drizzle/meta/_journal.json` must
 * open the database anyway instead of dying on "Can't find meta/_journal.json".
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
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
import type { SandboxState, Scenario } from "#/domain/types";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const migrationsFolder = fileURLToPath(new URL("../drizzle/", import.meta.url));
const probeScript = fileURLToPath(new URL("./db-open-probe.ts", import.meta.url));

const temporaryRoot = mkdtempSync(join(tmpdir(), "takt-db-open-"));
process.on("exit", () => {
	rmSync(temporaryRoot, { recursive: true, force: true });
});

const MIGRATED_COLUMNS = [
	"active_scenario_id",
	"catalog_json",
	"committed_json",
	"revision",
	"revisions_json",
	"scenarios_json",
	"status",
	"user_id",
];

const PRE_CATALOG_COLUMNS = MIGRATED_COLUMNS.filter(
	(column) => column !== "catalog_json",
);

interface StoredRow {
	user_id: string;
	status: string;
	revision: number;
	catalog_json?: string;
	committed_json: string;
	revisions_json: string;
	scenarios_json: string;
	active_scenario_id: string | null;
}

interface ProbeResult {
	ok: boolean;
	columns?: string[];
	appliedMigrations?: number | null;
	state?: SandboxState;
	error?: string;
}

const journal = JSON.parse(
	readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8"),
) as { entries: { tag: string }[] };

/**
 * The committed journal is the only source of truth for how many migrations a
 * finished migrator run must have recorded. Never hard-code the number: a new
 * migration would then quietly stop being checked.
 */
const EXPECTED_MIGRATIONS = journal.entries.length;

/** The number of migrations that precede the one adding `catalog_json`. */
const PRE_CATALOG_MIGRATIONS = journal.entries.findIndex((entry) =>
	entry.tag.startsWith("0003"),
);

/** A copy of the migrations folder truncated to the first `count` entries. */
function truncatedMigrations(root: string, count: number): string {
	const folder = join(root, `migrations-through-${count}`);
	mkdirSync(join(folder, "meta"), { recursive: true });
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

function readRows(file: string): StoredRow[] {
	const connection = new Database(file, { readonly: true });
	try {
		return connection
			.prepare("select * from sandboxes order by user_id")
			.all() as StoredRow[];
	} finally {
		connection.close();
	}
}

const baseline = createInitialState().committed;
const committedRevisionTwo = { number: 2, schedule: baseline.schedule };
const revisionHistory = [baseline, committedRevisionTwo];
const stuckScenario: Scenario = {
	id: "stuck-scenario",
	label: "Work in progress",
	status: "draft",
	branchedFromRevision: 2,
	schedule: baseline.schedule,
};

/**
 * A database stuck at migration 0002: multi-scenario shape, no `catalog_json`,
 * with rows a developer would not want wiped.
 */
function makePreCatalogDatabase(name: string): string {
	const file = join(temporaryRoot, `${name}.db`);
	const partial = truncatedMigrations(temporaryRoot, PRE_CATALOG_MIGRATIONS);
	const connection = new Database(file);
	migrate(drizzle(connection), { migrationsFolder: partial });
	assert.deepEqual(
		columnNames(connection),
		PRE_CATALOG_COLUMNS,
		"the fixture database must start without catalog_json",
	);

	const insert = connection.prepare(
		"insert into sandboxes (user_id, status, revision, committed_json, revisions_json, scenarios_json, active_scenario_id) values (?, ?, ?, ?, ?, ?, ?)",
	);
	insert.run(
		"stuck-committed",
		"committed",
		2,
		JSON.stringify(committedRevisionTwo),
		JSON.stringify(revisionHistory),
		"[]",
		null,
	);
	insert.run(
		"stuck-draft",
		"draft",
		2,
		JSON.stringify(committedRevisionTwo),
		JSON.stringify(revisionHistory),
		JSON.stringify([stuckScenario]),
		stuckScenario.id,
	);
	connection.close();
	return file;
}

let probeRuns = 0;

/** Opens the database from a fresh process, as `vite dev` would. */
function openInFreshProcess(
	file: string,
	mode: "open" | "load",
	userId?: string,
	cwd: string = repoRoot,
): { result: ProbeResult; status: number | null; output: string } {
	probeRuns += 1;
	const resultFile = join(temporaryRoot, `probe-${probeRuns}.json`);
	const spawned = spawnSync(
		join(repoRoot, "node_modules/.bin/tsx"),
		[probeScript, mode, resultFile, ...(userId ? [userId] : [])],
		{
			cwd,
			encoding: "utf8",
			env: {
				...process.env,
				DATABASE_URL: `file:${file}`,
				// tsx finds tsconfig.json from its own cwd, so a probe spawned
				// outside the repo needs it pointed out. Loader configuration only;
				// `src/db/index.ts` still sees the foreign cwd it is being tested on.
				TSX_TSCONFIG_PATH: join(repoRoot, "tsconfig.json"),
			},
		},
	);
	const output = `${spawned.stdout ?? ""}${spawned.stderr ?? ""}`;
	if (!existsSync(resultFile)) {
		assert.fail(`the probe wrote no result:\n${output}`);
	}
	return {
		result: JSON.parse(readFileSync(resultFile, "utf8")) as ProbeResult,
		status: spawned.status,
		output,
	};
}

/* ------------------------------------------------------------------ *
 * The fixture really is broken before anything opens it.
 * ------------------------------------------------------------------ */

test("db open: the committed journal is what the counts are derived from", () => {
	assert.ok(
		EXPECTED_MIGRATIONS >= 4,
		`the journal must list every migration, saw ${EXPECTED_MIGRATIONS}`,
	);
	assert.ok(
		PRE_CATALOG_MIGRATIONS > 0,
		"the journal must contain the 0003 catalog migration",
	);
	assert.equal(
		new Set(journal.entries.map((entry) => entry.tag)).size,
		EXPECTED_MIGRATIONS,
		"journal tags are unique, so entries.length is the applied-count oracle",
	);
	assert.ok(
		existsSync(join(migrationsFolder, "meta/_journal.json")),
		"the repo root really does ship the journal src/db looks for",
	);
});

test("db open: a database stuck at 0002 cannot serve catalog_json", () => {
	const file = makePreCatalogDatabase("control");
	const connection = new Database(file, { readonly: true });
	try {
		assert.throws(
			() => connection.prepare("select catalog_json from sandboxes").all(),
			/no such column: catalog_json/,
			"the fixture must reproduce the bug before the connection is opened",
		);
	} finally {
		connection.close();
	}
	assert.equal(readRows(file).length, 2);
});

/* ------------------------------------------------------------------ *
 * Opening the app database applies the pending migrations.
 * ------------------------------------------------------------------ */

test("db open: importing src/db applies migration 0003 to a pre-0003 database", () => {
	const file = makePreCatalogDatabase("upgrade");
	const { result, status, output } = openInFreshProcess(file, "open");

	assert.equal(result.ok, true, `the probe failed: ${result.error}\n${output}`);
	assert.equal(status, 0, "opening a stale database must not exit non-zero");
	assert.deepEqual(
		result.columns,
		MIGRATED_COLUMNS,
		"opening the connection must add catalog_json",
	);
	assert.equal(
		result.appliedMigrations,
		EXPECTED_MIGRATIONS,
		"every migration in the journal must be recorded as applied",
	);
	assert.deepEqual(
		columnNames(new Database(file, { readonly: true })),
		MIGRATED_COLUMNS,
		"the upgrade is on disk, not only in the child process",
	);
});

test("db open: existing rows survive and are backfilled, never re-seeded", () => {
	const file = makePreCatalogDatabase("survive");
	const before = readRows(file);
	assert.equal(before.length, 2);

	const { result, output } = openInFreshProcess(file, "open");
	assert.equal(result.ok, true, `the probe failed: ${result.error}\n${output}`);

	const after = readRows(file);
	assert.equal(after.length, 2, "no row is dropped and none is inserted");
	assert.deepEqual(
		after.map((row) => row.user_id),
		["stuck-committed", "stuck-draft"],
		"both users keep their row",
	);

	const seedCatalogJson = JSON.parse(JSON.stringify(SEED_CATALOG));
	for (const [index, row] of after.entries()) {
		const original = before[index];
		assert.ok(original);
		assert.equal(row.status, original.status);
		assert.equal(row.revision, 2, "the stored revision is not reset to 1");
		assert.equal(row.committed_json, original.committed_json);
		assert.equal(row.revisions_json, original.revisions_json);
		assert.equal(row.scenarios_json, original.scenarios_json);
		assert.equal(row.active_scenario_id, original.active_scenario_id);
		assert.ok(
			typeof row.catalog_json === "string" && row.catalog_json.length > 0,
			`${row.user_id} must be backfilled with a catalog`,
		);
		assert.deepEqual(
			JSON.parse(row.catalog_json as string),
			seedCatalogJson,
			`${row.user_id} must be backfilled with the seed catalog`,
		);
	}

	assert.notDeepEqual(
		JSON.parse(after[1].scenarios_json),
		[],
		"the in-progress scenario is not wiped by the upgrade",
	);
	assert.deepEqual(JSON.parse(after[1].scenarios_json), [stuckScenario]);
});

test("db open: loadOrSeed succeeds for a user whose database was stuck at 0002", () => {
	const file = makePreCatalogDatabase("load");
	const { result, status, output } = openInFreshProcess(
		file,
		"load",
		"stuck-draft",
	);

	assert.equal(
		result.error,
		undefined,
		`loading must not throw: ${result.error}`,
	);
	assert.doesNotMatch(
		output,
		/no such column: catalog_json/,
		"the sandbox load must not hit the missing column again",
	);
	assert.equal(result.ok, true, output);
	assert.equal(status, 0);

	const state = result.state;
	assert.ok(state, "the probe returned no state");
	assert.deepEqual(
		state.catalog,
		JSON.parse(JSON.stringify(SEED_CATALOG)),
		"the backfilled catalog is what loads",
	);
	assert.equal(state.status, "draft");
	assert.equal(state.revision, 2, "the user's revision is preserved");
	assert.deepEqual(state.committed, committedRevisionTwo);
	assert.deepEqual(state.revisions, revisionHistory);
	assert.deepEqual(state.scenarios, [stuckScenario]);
	assert.equal(state.activeScenarioId, stuckScenario.id);
	assert.notDeepEqual(
		state,
		createInitialState(),
		"a stale database is upgraded, not replaced by a fresh seed",
	);

	// The committed-only user loads too.
	const other = openInFreshProcess(file, "load", "stuck-committed");
	assert.equal(other.result.ok, true, other.output);
	assert.equal(other.result.state?.status, "committed");
	assert.deepEqual(other.result.state?.scenarios, []);
	assert.equal(readRows(file).length, 2, "loading inserts no extra row");
});

test("db open: a second open is idempotent", () => {
	const file = makePreCatalogDatabase("idempotent");
	const first = openInFreshProcess(file, "open");
	assert.equal(first.result.ok, true, first.output);
	const afterFirst = readRows(file);

	const second = openInFreshProcess(file, "open");
	assert.equal(second.result.ok, true, second.output);
	assert.equal(second.status, 0);
	assert.deepEqual(
		second.result.columns,
		MIGRATED_COLUMNS,
		"re-opening leaves the schema alone",
	);
	assert.equal(
		second.result.appliedMigrations,
		EXPECTED_MIGRATIONS,
		"migrations are not re-applied on a second open",
	);
	assert.deepEqual(
		readRows(file),
		afterFirst,
		"a second open leaves every row byte-identical",
	);

	const third = openInFreshProcess(file, "load", "stuck-draft");
	assert.equal(third.result.ok, true, third.output);
	assert.deepEqual(readRows(file), afterFirst, "loading again writes nothing");
});

/* ------------------------------------------------------------------ *
 * Migrating on open may only happen where the migrations exist.
 * ------------------------------------------------------------------ */

/** A cwd that is emphatically not the repo root: no drizzle/ folder at all. */
function cwdWithoutJournal(name: string): string {
	const folder = join(temporaryRoot, `cwd-${name}`);
	mkdirSync(folder, { recursive: true });
	assert.equal(
		existsSync(join(folder, "drizzle/meta/_journal.json")),
		false,
		"the fixture cwd must not contain a drizzle journal",
	);
	return folder;
}

test("db open: a cwd without drizzle/meta/_journal.json opens instead of throwing", () => {
	const file = makePreCatalogDatabase("foreign-cwd");
	const before = readRows(file);
	const { result, status, output } = openInFreshProcess(
		file,
		"open",
		undefined,
		cwdWithoutJournal("stale"),
	);

	assert.doesNotMatch(
		output,
		/Can't find meta\/_journal\.json/,
		"opening from a journal-less cwd must not explode in the migrator",
	);
	assert.equal(result.ok, true, `the probe failed: ${result.error}\n${output}`);
	assert.equal(status, 0, "a missing migrations folder is not a crash");
	assert.deepEqual(
		result.columns,
		PRE_CATALOG_COLUMNS,
		"with no journal at the cwd, nothing is migrated",
	);
	assert.equal(
		result.appliedMigrations,
		PRE_CATALOG_MIGRATIONS,
		"the applied-migration count is left exactly where it was",
	);
	assert.deepEqual(readRows(file), before, "the skipped open writes nothing");

	// The skip is about the cwd, not about the database: from the repo root the
	// same file still upgrades.
	const fromRepoRoot = openInFreshProcess(file, "open");
	assert.equal(fromRepoRoot.result.ok, true, fromRepoRoot.output);
	assert.deepEqual(fromRepoRoot.result.columns, MIGRATED_COLUMNS);
	assert.equal(fromRepoRoot.result.appliedMigrations, EXPECTED_MIGRATIONS);
});

test("db open: an unmigrated database in a journal-less cwd still opens", () => {
	const folder = cwdWithoutJournal("fresh");
	const file = join(temporaryRoot, "never-migrated.db");
	const { result, status, output } = openInFreshProcess(
		file,
		"open",
		undefined,
		folder,
	);

	assert.doesNotMatch(output, /Can't find meta\/_journal\.json/);
	assert.equal(result.ok, true, `the probe failed: ${result.error}\n${output}`);
	assert.equal(status, 0);
	assert.deepEqual(
		result.columns,
		[],
		"no journal at the cwd means no sandboxes table is created",
	);
	assert.equal(
		result.appliedMigrations,
		null,
		"the migrator never ran, so it recorded nothing",
	);
	assert.ok(existsSync(file), "the connection itself still opened the file");

	// And the very same file migrates once it is opened where the journal is.
	const fromRepoRoot = openInFreshProcess(file, "open");
	assert.equal(fromRepoRoot.result.ok, true, fromRepoRoot.output);
	assert.deepEqual(
		fromRepoRoot.result.columns,
		MIGRATED_COLUMNS,
		"opening from the repo root migrates the same file from scratch",
	);
	assert.equal(fromRepoRoot.result.appliedMigrations, EXPECTED_MIGRATIONS);
});

await run("db-open-migrate");
