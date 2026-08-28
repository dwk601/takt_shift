import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const srcRoot = join(repoRoot, "src");

function walk(dir: string): string[] {
	const entries: string[] = [];
	for (const name of readdirSync(dir).sort()) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) {
			if (name === "node_modules") continue;
			entries.push(...walk(full));
			continue;
		}
		if (/\.(ts|tsx)$/.test(name)) entries.push(full);
	}
	return entries;
}

function read(path: string): string {
	return readFileSync(path, "utf8");
}

function rel(path: string): string {
	return relative(repoRoot, path);
}

function sourceFiles(subdir = ""): string[] {
	return walk(join(srcRoot, subdir)).filter(
		(file) => !file.endsWith("routeTree.gen.ts"),
	);
}

/** Occurrences of a pattern as `file:line` sites. */
function sites(files: string[], pattern: RegExp): string[] {
	const found: string[] = [];
	for (const file of files) {
		const lines = read(file).split("\n");
		lines.forEach((line, index) => {
			const matches = line.match(new RegExp(pattern.source, "g"));
			if (matches) {
				for (let count = 0; count < matches.length; count += 1) {
					found.push(`${rel(file)}:${index + 1}`);
				}
			}
		});
	}
	return found;
}

const ownedFiles = [
	...sourceFiles("domain"),
	...sourceFiles("state"),
	...sourceFiles("components"),
	...sourceFiles("webmcp"),
	join(srcRoot, "routes/index.tsx"),
];

test("contract: approve_and_commit appears at exactly three src sites", () => {
	const found = sites(ownedFiles, /approve_and_commit/);
	assert.equal(
		found.length,
		3,
		`expected 3 approve_and_commit sites, found ${found.length}: ${found.join(", ")}`,
	);
	assert.deepEqual(
		found.map((site) => site.split(":")[0]).sort(),
		[
			"src/components/approval-dialog.tsx",
			"src/state/commands.ts",
			"src/state/reducer.ts",
		],
		`unexpected approve_and_commit locations: ${found.join(", ")}`,
	);
});

test("contract: the only approve_and_commit dispatch is an approve button onClick", () => {
	const dialog = read(join(srcRoot, "components/approval-dialog.tsx"));
	const lines = dialog.split("\n");
	const index = lines.findIndex((line) => line.includes("approve_and_commit"));
	assert.ok(index >= 0, "the dialog dispatches approve_and_commit");
	const window = lines.slice(Math.max(0, index - 6), index + 1).join("\n");
	assert.ok(
		/onClick/.test(window),
		"approve_and_commit must be dispatched from an onClick handler",
	);
	assert.equal(
		/useEffect|setTimeout|setInterval|requestAnimationFrame|onKeyDown|loader/.test(
			dialog,
		),
		false,
		"the approval dialog must not use effects, timers, keyboard shortcuts, or loaders",
	);
});

test("contract: reset_sandbox is not reachable from the approval dialog", () => {
	const dialog = read(join(srcRoot, "components/approval-dialog.tsx"));
	assert.equal(dialog.includes("reset_sandbox"), false);
});

test("contract: dialog visibility is derived from in_review status", () => {
	const dialog = read(join(srcRoot, "components/approval-dialog.tsx"));
	assert.ok(
		dialog.includes('"in_review"'),
		"visibility is derived from the in_review status",
	);
	assert.equal(
		/useState\s*[<(]/.test(dialog),
		false,
		"dialog visibility must not be mirrored in useState",
	);
	assert.ok(
		dialog.includes("diffAgainstBaseline"),
		"the dialog renders the diff against the committed baseline",
	);
	assert.ok(
		/disabled=\{/.test(dialog),
		"the approve control is disabled until the diff has rendered",
	);
});

test("contract: the reset control is disabled while a review is open", () => {
	const controls = read(join(srcRoot, "components/controls.tsx"));
	const lines = controls.split("\n");
	const resetIndex = lines.findIndex((line) => line.includes("reset_sandbox"));
	assert.ok(resetIndex >= 0, "controls dispatch reset_sandbox");
	const button = lines
		.slice(Math.max(0, resetIndex - 8), resetIndex + 2)
		.join("\n");
	assert.ok(
		/disabled=\{[^}]*in_review/.test(button),
		`the reset button must be disabled when status is in_review:\n${button}`,
	);
});

test("contract: the page behind the dialog is inert while in_review", () => {
	const page = read(join(srcRoot, "components/sandbox-page.tsx"));
	assert.ok(
		/inert=\{[^}]*in_review/.test(page),
		"the main page must be inert when status is in_review",
	);
});

test("contract: the optimizer signals reach the UI from the dispatch result", () => {
	const page = read(join(srcRoot, "components/sandbox-page.tsx"));
	assert.ok(page.includes("result.improved"), "UI reads improved from result");
	assert.ok(
		page.includes("result.boundExhausted"),
		"UI reads boundExhausted from result",
	);
});

test("contract: webmcp parse failures use INVALID_INPUT", () => {
	const source = read(join(srcRoot, "webmcp/tools.tsx"));
	const rejectionCodes = [
		...source.matchAll(/rejection\(\s*\n?\s*"([A-Z_]+)"/g),
	].map((match) => match[1]);
	assert.ok(rejectionCodes.length > 0, "parse failures produce rejections");
	assert.deepEqual(
		[...new Set(rejectionCodes)],
		["INVALID_INPUT"],
		`parse failures must use INVALID_INPUT, found ${rejectionCodes.join(", ")}`,
	);
	assert.equal(
		source.includes('"ILLEGAL_IN_STATUS"'),
		false,
		"webmcp must not fabricate ILLEGAL_IN_STATUS for bad input",
	);
});

test("contract: INVALID_INPUT is a declared violation code", () => {
	const types = read(join(srcRoot, "domain/types.ts"));
	assert.ok(
		/ViolationCode[\s\S]*?"INVALID_INPUT"/.test(types),
		"INVALID_INPUT belongs to the ViolationCode union",
	);
});

test("contract: the overtime cap is the exported constant, not a literal", () => {
	const types = read(join(srcRoot, "domain/types.ts"));
	assert.ok(
		/export const OVERTIME_CAP_MINUTES\s*=\s*360/.test(types),
		"types.ts exports OVERTIME_CAP_MINUTES = 360",
	);
	const validation = read(join(srcRoot, "domain/validation.ts"));
	assert.ok(
		/OVERTIME_CAP_MINUTES/.test(validation),
		"validation.ts uses the exported cap constant",
	);
	// The cap may only appear as a literal where the constant is declared.
	// (Fixture due-dates such as `dueAtMinute: 360` are unrelated data.)
	const capLiterals = sites(
		sourceFiles("domain"),
		/[<>]=?\s*360\b|\b360 minutes/,
	).filter((site) => !site.startsWith("src/domain/types.ts"));
	assert.deepEqual(
		capLiterals,
		[],
		`hard-coded overtime cap at ${capLiterals.join(", ")}`,
	);
});

test("contract: src/webmcp exposes no approve or commit tool name", () => {
	const files = sourceFiles("webmcp");
	assert.ok(files.length > 0, "src/webmcp has source files");
	for (const file of files) {
		const source = read(file);
		assert.equal(
			source.includes("approve_and_commit"),
			false,
			`${rel(file)} must not reference approve_and_commit`,
		);
		const names = [...source.matchAll(/\bname:\s*"([^"]+)"/g)].map(
			(match) => match[1],
		);
		const commandTypes = [...source.matchAll(/\btype:\s*"([^"]+)"/g)].map(
			(match) => match[1],
		);
		for (const identifier of [...names, ...commandTypes]) {
			assert.equal(
				/approve|commit|confirm/i.test(identifier),
				false,
				`${rel(file)} exposes forbidden identifier "${identifier}"`,
			);
		}
	}
});

test("contract: the registered tool names are exactly the seven agreed tools", () => {
	const source = read(join(srcRoot, "webmcp/tools.tsx"));
	const names = [...source.matchAll(/\bname:\s*"([^"]+)"/g)]
		.map((match) => match[1])
		.sort();
	assert.deepEqual(names, [
		"compare_to_baseline",
		"create_scenario",
		"get_scenario",
		"list_factory",
		"move_order",
		"optimize_scenario",
		"request_review",
	]);
});

test("contract: no force or skipReview parameter anywhere in src", () => {
	assert.deepEqual(sites(ownedFiles, /skipReview|force\s*:|forceCommit/), []);
});

test("contract: tool descriptions state the safety rules", () => {
	const source = read(join(srcRoot, "webmcp/tools.tsx"));
	const descriptions = [...source.matchAll(/description:\s*\n?\s*"([^"]+)"/g)]
		.map((match) => match[1])
		.filter((description) => /Protected|overtime|review/i.test(description));
	assert.ok(descriptions.length > 0, "tool descriptions exist");
	assert.ok(
		/Protected orders cannot move/i.test(source),
		"descriptions must state that protected orders cannot move",
	);
	assert.ok(
		/360 minutes/.test(source),
		"descriptions must state the 360 minute overtime cap",
	);
	assert.ok(
		/requesting review is not committing/i.test(source),
		"descriptions must state that requesting review is not committing",
	);
});

test("contract: @mcp-b/global is imported dynamically, never statically", () => {
	const source = read(join(srcRoot, "webmcp/tools.tsx"));
	assert.equal(
		/^\s*import\s+[^\n]*"@mcp-b\/global"/m.test(source),
		false,
		"@mcp-b/global must not be statically imported",
	);
	assert.ok(
		/import\(\s*"@mcp-b\/global"\s*\)/.test(source),
		"@mcp-b/global must be imported dynamically inside an effect",
	);
	assert.ok(
		/useEffect/.test(source),
		"bootstrap happens in an effect, not during render",
	);
});

test("contract: the route mounts webmcp inside ClientOnly and a ScenarioProvider", () => {
	const source = read(join(srcRoot, "routes/index.tsx"));
	assert.ok(source.includes("ScenarioProvider"));
	assert.ok(source.includes("ClientOnly"));
	const clientOnlyIndex = source.indexOf("<ClientOnly");
	const bootstrapIndex = source.indexOf("<WebMcpBootstrap");
	assert.ok(clientOnlyIndex >= 0 && bootstrapIndex > clientOnlyIndex);
});

test("contract: src/domain has no react, router, node or network imports", () => {
	const found = sites(sourceFiles("domain"), /react|@tanstack|node:|fetch\(/);
	assert.deepEqual(found, [], `impure domain imports at ${found.join(", ")}`);
});

test("contract: src/domain has no non-deterministic primitives", () => {
	const found = sites(
		sourceFiles("domain"),
		/Math\.random|Date\.now|performance\.now|crypto|localeCompare/,
	);
	assert.deepEqual(found, [], `non-determinism at ${found.join(", ")}`);
});

test("contract: the reducer and commands are free of non-determinism", () => {
	const files = [
		join(srcRoot, "state/reducer.ts"),
		join(srcRoot, "state/commands.ts"),
	];
	const found = sites(
		files,
		/Math\.random|Date\.now|performance\.now|crypto|localeCompare|new Map\(|new Set\(/,
	);
	assert.deepEqual(found, [], `non-determinism at ${found.join(", ")}`);
});

test("contract: the reducer imports only from the domain layer and ./commands", () => {
	const source = read(join(srcRoot, "state/reducer.ts"));
	const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map(
		(match) => match[1],
	);
	for (const specifier of imports) {
		assert.ok(
			specifier.includes("domain/") || specifier === "./commands",
			`reducer must not import ${specifier}`,
		);
	}
});

test("contract: the reducer switch is exhaustive over all seven commands", () => {
	const commands = read(join(srcRoot, "state/commands.ts"));
	const types = [...commands.matchAll(/type:\s*"([a-z_]+)"/g)]
		.map((match) => match[1])
		.sort();
	assert.deepEqual(types, [
		"approve_and_commit",
		"create_scenario",
		"move_order",
		"optimize_scenario",
		"reject_review",
		"request_review",
		"reset_sandbox",
	]);

	const reducer = read(join(srcRoot, "state/reducer.ts"));
	for (const commandType of types) {
		assert.ok(
			reducer.includes(`case "${commandType}"`),
			`reducer handles ${commandType}`,
		);
	}
	assert.ok(
		/:\s*never\s*=/.test(reducer),
		"the default branch asserts never so a removed member breaks the build",
	);
});

test("contract: countPaintChanges has exactly one implementation", () => {
	const definitions = sites(
		ownedFiles,
		/function countPaintChanges|const countPaintChanges/,
	);
	assert.deepEqual(
		definitions.map((site) => site.split(":")[0]),
		["src/domain/kpi.ts"],
		`paint-change counting is defined at ${definitions.join(", ")}`,
	);
});

test("contract: the engine reuses the KPI module instead of duplicating it", () => {
	const engine = read(join(srcRoot, "domain/engine.ts"));
	assert.ok(
		/from "\.\/kpi"/.test(engine),
		"engine imports the shared KPI helpers",
	);
});

test("contract: components never mirror scenario data in useState", () => {
	const forbidden =
		/state\.|snapshot|scenario\.|committed|schedule|placements|kpis|computeKpis|diffAgainstBaseline/;
	for (const file of sourceFiles("components")) {
		const source = read(file);
		for (const match of source.matchAll(/useState[^\n]*/g)) {
			assert.equal(
				forbidden.test(match[0]),
				false,
				`${rel(file)} mirrors scenario data: ${match[0].trim()}`,
			);
		}
	}
});

test("contract: state uses useSyncExternalStore, not useReducer", () => {
	const context = read(join(srcRoot, "state/scenario-context.tsx"));
	assert.ok(context.includes("useSyncExternalStore"));
	const found = sites([...sourceFiles("state"), ...sourceFiles("components")], /useReducer/);
	assert.deepEqual(found, [], `useReducer found at ${found.join(", ")}`);
});

test("contract: only the reducer writes the revision number", () => {
	const found = sites(ownedFiles, /revision\s*[+]=|revision:\s*state\.revision\s*\+/);
	for (const site of found) {
		assert.ok(
			site.startsWith("src/state/reducer.ts"),
			`revision written outside the reducer at ${site}`,
		);
	}
	const reducer = read(join(srcRoot, "state/reducer.ts"));
	const increments = reducer.match(/state\.revision\s*\+\s*1/g) ?? [];
	assert.equal(
		increments.length,
		1,
		`expected exactly one revision increment, found ${increments.length}`,
	);
});

test("contract: the domain layer has no auth or persistence imports", () => {
	const found = sites(
		sourceFiles("domain"),
		/@clerk|drizzle|better-sqlite3/,
	);
	assert.deepEqual(found, [], `domain boundary crossed at ${found.join(", ")}`);
});

test("contract: commands never carry a user id", () => {
	const commands = read(join(srcRoot, "state/commands.ts"));
	assert.equal(/userId|user_id/.test(commands), false);
});

test("contract: createServerFn appears only under src/server", () => {
	const serverRoot = `${srcRoot}/server/`;
	const found = sites(
		sourceFiles().filter((file) => !file.startsWith(serverRoot)),
		/createServerFn/,
	);
	assert.deepEqual(found, [], `server function outside src/server at ${found.join(", ")}`);
});

await run("contract");
