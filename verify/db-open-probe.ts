/**
 * Child-process probe for `verify/db-open-migrate.verify.ts`.
 *
 * `src/db/index.ts` is a process singleton that reads `DATABASE_URL` once, at
 * import time, so "what happens when the connection opens" can only be
 * observed in a fresh process. This file is that fresh process: it is spawned
 * with its own `DATABASE_URL`, exactly the way `vite dev` would start.
 *
 * It is not a suite and is deliberately absent from `run-all.ts`. It reports
 * through a result file rather than stdout so the parent never has to guess
 * which line was the payload.
 *
 *   npx tsx verify/db-open-probe.ts open <resultFile>
 *   npx tsx verify/db-open-probe.ts load <resultFile> <userId>
 */
import { writeFileSync } from "node:fs";

interface ProbeResult {
	ok: boolean;
	columns?: string[];
	appliedMigrations?: number;
	state?: unknown;
	error?: string;
}

const [mode, resultFile, userId] = process.argv.slice(2);
if (!resultFile) throw new Error("the probe needs a result file path");

function emit(result: ProbeResult): void {
	writeFileSync(resultFile as string, JSON.stringify(result));
}

try {
	// Importing the module *is* the behaviour under test: opening the app
	// database must leave it fully migrated.
	const { sqlite } = await import("#/db");

	const columns = (
		sqlite.prepare("pragma table_info(sandboxes)").all() as { name: string }[]
	)
		.map((column) => column.name)
		.sort();
	const appliedMigrations = (
		sqlite.prepare("select count(*) as count from __drizzle_migrations").get() as {
			count: number;
		}
	).count;

	if (mode === "open") {
		emit({ ok: true, columns, appliedMigrations });
	} else if (mode === "load") {
		if (!userId) throw new Error("load mode needs a userId");
		const { loadOrSeed } = await import("#/server/sandbox-repo");
		emit({ ok: true, columns, appliedMigrations, state: loadOrSeed(userId) });
	} else {
		throw new Error(`unknown probe mode: ${String(mode)}`);
	}
} catch (error) {
	emit({
		ok: false,
		error: error instanceof Error ? error.message : String(error),
	});
	process.exitCode = 1;
}
