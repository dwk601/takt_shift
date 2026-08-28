import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

function typecheck(): { status: number | null; errors: string[] } {
	const result = spawnSync(
		"node_modules/.bin/tsc",
		["--noEmit", "--pretty", "false"],
		{ cwd: repoRoot, encoding: "utf8" },
	);
	const errors = `${result.stdout ?? ""}${result.stderr ?? ""}`
		.split("\n")
		.map((line) => line.trimEnd())
		.filter((line) => /^\S.*\(\d+,\d+\): error TS\d+/.test(line));
	return { status: result.status, errors };
}

const { status, errors } = typecheck();

test("typecheck: verify/ scripts are type-clean", () => {
	const verifyErrors = errors.filter((line) => line.startsWith("verify/"));
	assert.deepEqual(verifyErrors, [], verifyErrors.join("\n"));
});

test("typecheck: npx tsc --noEmit passes with no exemptions", () => {
	// The drizzle scaffold is gone, so there is nothing left to excuse.
	assert.deepEqual(errors, [], `type errors:\n${errors.join("\n")}`);
	assert.equal(status, 0, "tsc must exit 0");
});

await run("typecheck");
