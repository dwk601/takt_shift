import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

/**
 * `drizzle.config.ts` is leftover scaffold that AGENTS.md says is expected to be
 * red until scaffold cleanup lands. Every other type error is a product failure.
 */
const EXPECTED_SCAFFOLD_FILE = "drizzle.config.ts";

function typecheck(): string[] {
	const result = spawnSync(
		"node_modules/.bin/tsc",
		["--noEmit", "--pretty", "false"],
		{ cwd: repoRoot, encoding: "utf8" },
	);
	return `${result.stdout ?? ""}${result.stderr ?? ""}`
		.split("\n")
		.map((line) => line.trimEnd())
		.filter((line) => /^\S.*\(\d+,\d+\): error TS\d+/.test(line));
}

const errors = typecheck();

test("typecheck: verify/ scripts are type-clean", () => {
	const verifyErrors = errors.filter((line) => line.startsWith("verify/"));
	assert.deepEqual(verifyErrors, [], verifyErrors.join("\n"));
});

test("typecheck: src/ is type-clean (drizzle scaffold excluded)", () => {
	const productErrors = errors.filter(
		(line) => !line.startsWith(EXPECTED_SCAFFOLD_FILE),
	);
	assert.deepEqual(
		productErrors,
		[],
		`unexpected type errors:\n${productErrors.join("\n")}`,
	);
});

await run("typecheck");
