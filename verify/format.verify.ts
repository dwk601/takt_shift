import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

/** Paths owned by the sandbox implementation; leftover scaffold is excluded. */
const OWNED_PATHS = [
	"src/domain",
	"src/state",
	"src/components",
	"src/webmcp",
	"src/routes/index.tsx",
];

test("biome: owned source paths pass `biome check`", () => {
	const result = spawnSync("node_modules/.bin/biome", ["check", ...OWNED_PATHS], {
		cwd: repoRoot,
		encoding: "utf8",
	});
	assert.equal(
		result.status,
		0,
		`biome check failed for owned paths:\n${result.stdout}\n${result.stderr}`,
	);
});

await run("format");
