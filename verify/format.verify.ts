import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

const packageJson = JSON.parse(
	readFileSync(join(repoRoot, "package.json"), "utf8"),
) as { scripts?: Record<string, string> };

test("package.json: the check script is exactly `biome check`", () => {
	assert.equal(
		packageJson.scripts?.check,
		"biome check",
		"the check script must not narrow to a file list",
	);
});

test("biome: the whole repository passes `biome check`", () => {
	const result = spawnSync("node_modules/.bin/biome", ["check"], {
		cwd: repoRoot,
		encoding: "utf8",
	});
	assert.equal(
		result.status,
		0,
		`biome check failed:\n${result.stdout}\n${result.stderr}`,
	);
});

test("npm run check exits 0", () => {
	const result = spawnSync("npm", ["run", "check"], {
		cwd: repoRoot,
		encoding: "utf8",
	});
	assert.equal(
		result.status,
		0,
		`npm run check failed:\n${result.stdout}\n${result.stderr}`,
	);
});

await run("format");
