/**
 * Step 1 accept checks for the scaffold cleanup.
 *
 * Run with: npx tsx verify/scaffold.test.ts
 * Exits non-zero when any check fails.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const read = (relPath: string) => readFileSync(join(repoRoot, relPath), "utf8");

const pkg = JSON.parse(read("package.json")) as Record<string, unknown> & {
	scripts?: Record<string, string>;
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
};

const allDeps = (): Record<string, string> => ({
	...(pkg.dependencies ?? {}),
	...(pkg.devDependencies ?? {}),
	...(pkg.optionalDependencies ?? {}),
	...(pkg.peerDependencies ?? {}),
});

/** Substrings that must not appear in any dependency name. */
const FORBIDDEN_DEP_PATTERNS = [
	"clerk",
	"drizzle",
	"sqlite",
	"dotenv",
	"devtools",
];

/** Substrings that must not appear in tracked source text. */
const FORBIDDEN_STRINGS = [
	"clerk",
	"drizzle",
	"sqlite",
	"dotenv",
	"devtools",
];

function walk(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(dir)) {
		if (entry === "node_modules" || entry === ".git") continue;
		const full = join(dir, entry);
		if (statSync(full).isDirectory()) out.push(...walk(full));
		else out.push(full);
	}
	return out;
}

test("1a. package.json has no clerk/drizzle/sqlite/dotenv/devtools packages", () => {
	const names = Object.keys(allDeps());
	const offenders = names.filter((name) =>
		FORBIDDEN_DEP_PATTERNS.some((pattern) =>
			name.toLowerCase().includes(pattern),
		),
	);
	assert.deepEqual(offenders, [], `forbidden packages present: ${offenders}`);
});

test("1b. package.json has no db:* scripts", () => {
	const scripts = Object.keys(pkg.scripts ?? {});
	const offenders = scripts.filter((name) => name.startsWith("db:"));
	assert.deepEqual(offenders, [], `db:* scripts present: ${offenders}`);
});

test("1c. package.json has no pnpm block", () => {
	assert.equal(
		Object.hasOwn(pkg, "pnpm"),
		false,
		"package.json still declares a pnpm block",
	);
});

test("1d. npm is the only lockfile", () => {
	assert.equal(existsSync(join(repoRoot, "package-lock.json")), true);
	for (const other of ["pnpm-lock.yaml", "yarn.lock", "bun.lockb"]) {
		assert.equal(
			existsSync(join(repoRoot, other)),
			false,
			`unexpected lockfile: ${other}`,
		);
	}
});

test("2. dependencies include @mcp-b/global and @mcp-b/react-webmcp", () => {
	const deps = pkg.dependencies ?? {};
	assert.equal(
		typeof deps["@mcp-b/global"],
		"string",
		"@mcp-b/global missing from dependencies",
	);
	assert.equal(
		typeof deps["@mcp-b/react-webmcp"],
		"string",
		"@mcp-b/react-webmcp missing from dependencies",
	);
});

test("3. scaffold files and directories are deleted", () => {
	const removed = [
		"src/db",
		"src/integrations/clerk",
		"src/start.ts",
		"drizzle.config.ts",
		".env.example",
	];
	const survivors = removed.filter((p) => existsSync(join(repoRoot, p)));
	assert.deepEqual(survivors, [], `still present: ${survivors}`);
});

test("4. src/routes/__root.tsx has no Clerk or Devtools strings", () => {
	const source = read("src/routes/__root.tsx").toLowerCase();
	const offenders = ["clerk", "devtools"].filter((s) => source.includes(s));
	assert.deepEqual(offenders, [], `__root.tsx mentions: ${offenders}`);
});

test("5. vite.config.ts has no devtools", () => {
	const source = read("vite.config.ts").toLowerCase();
	assert.equal(
		source.includes("devtools"),
		false,
		"vite.config.ts still references devtools",
	);
});

test("6. forbidden strings absent from src/ and package.json", () => {
	const files = [...walk(join(repoRoot, "src")), join(repoRoot, "package.json")];
	const offenders: string[] = [];
	for (const file of files) {
		const text = readFileSync(file, "utf8").toLowerCase();
		for (const needle of FORBIDDEN_STRINGS) {
			if (text.includes(needle)) {
				offenders.push(`${relative(repoRoot, file)}: ${needle}`);
			}
		}
	}
	assert.deepEqual(offenders, [], `forbidden strings: ${offenders.join(", ")}`);
});

const runner = process.platform === "win32" ? "npx.cmd" : "npx";

test("7a. npx tsc --noEmit exits 0", () => {
	const result = spawnSync(runner, ["tsc", "--noEmit"], {
		cwd: repoRoot,
		encoding: "utf8",
	});
	assert.equal(
		result.status,
		0,
		`tsc failed (${result.status}):\n${result.stdout}${result.stderr}`,
	);
});

test("7b. npm run check exits 0", () => {
	const npm = process.platform === "win32" ? "npm.cmd" : "npm";
	const result = spawnSync(npm, ["run", "check"], {
		cwd: repoRoot,
		encoding: "utf8",
	});
	assert.equal(
		result.status,
		0,
		`npm run check failed (${result.status}):\n${result.stdout}${result.stderr}`,
	);
});
