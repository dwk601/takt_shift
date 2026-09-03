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
	...sourceFiles("routes"),
];

/** Routes that mount the store and may dispatch commands. */
const writableRoutes = [
	"routes/workspace.index.tsx",
	"routes/workspace.scenarios.tsx",
];
/** Read-only history routes: loader data only, never the store. */
const readOnlyRoutes = [
	"routes/workspace.revisions.index.tsx",
	"routes/workspace.revisions.$revisionNumber.tsx",
];
/** The public landing is neither: no loader, no store, no dispatch. */
const publicRoutes = ["routes/index.tsx"];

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

test("contract: the retention and scenario bounds are the exported constants", () => {
	const types = read(join(srcRoot, "domain/types.ts"));
	assert.ok(
		/export const MAX_REVISIONS\s*=\s*25/.test(types),
		"types.ts exports MAX_REVISIONS = 25",
	);
	assert.ok(
		/export const MAX_SCENARIOS\s*=\s*8/.test(types),
		"types.ts exports MAX_SCENARIOS = 8",
	);

	// Every surface that states a bound must interpolate the constant, so the
	// UI and the agent can never drift from the reducer.
	const bounded: [string, string][] = [
		["routes/workspace.revisions.index.tsx", "MAX_REVISIONS"],
		["webmcp/tools.tsx", "MAX_REVISIONS"],
		["components/scenario-list.tsx", "MAX_SCENARIOS"],
	];
	for (const [file, constant] of bounded) {
		const source = read(join(srcRoot, file));
		assert.ok(
			new RegExp(
				`import\\s*\\{[^}]*\\b${constant}\\b[^}]*\\}\\s*from\\s*"[^"]*domain/types"`,
			).test(source),
			`src/${file} must import ${constant} from the domain types`,
		);
		assert.ok(
			new RegExp(`[{$]\\{?${constant}\\}`).test(source),
			`src/${file} must render ${constant}, not a copied number`,
		);
	}

	const retention = [
		[
			"routes/workspace.revisions.index.tsx",
			/History keeps the newest \$\{MAX_REVISIONS\} committed revisions/,
		],
		[
			"webmcp/tools.tsx",
			/Only the newest \$\{MAX_REVISIONS\} committed revisions are retained/,
		],
	] as [string, RegExp][];
	for (const [file, pattern] of retention) {
		assert.ok(
			pattern.test(read(join(srcRoot, file))),
			`src/${file} must state retention through MAX_REVISIONS (${pattern.source})`,
		);
	}

	// No file may spell a bound out as a bare number in copy or in code.
	const hardcoded = sites(
		ownedFiles.filter((file) => !file.endsWith("domain/types.ts")),
		/\b\d+\s+(?:committed\s+)?revisions?\b|\bnewest\s+\d+\b|\b\d+\s+scenarios?\b|MAX_REVISIONS\s*=|MAX_SCENARIOS\s*=/,
	);
	assert.deepEqual(
		hardcoded,
		[],
		`a bound is hard-coded or redeclared at ${hardcoded.join(", ")}`,
	);

	// `length > 0` is an emptiness test; anything else is a smuggled bound.
	const comparisons = sites(
		ownedFiles.filter((file) => !file.endsWith("domain/types.ts")),
		/(?:revisions|scenarios)\.length\s*[<>]=?\s*(?!0\b)\d+/,
	);
	assert.deepEqual(
		comparisons,
		[],
		`a bound is compared against a literal at ${comparisons.join(", ")}`,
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

test("contract: src/webmcp exposes no reset tool", () => {
	for (const file of sourceFiles("webmcp")) {
		const source = read(file);
		assert.equal(
			source.includes("reset_sandbox"),
			false,
			`${rel(file)} must not reference reset_sandbox`,
		);
		const identifiers = [
			...[...source.matchAll(/\bname:\s*"([^"]+)"/g)].map((match) => match[1]),
			...[...source.matchAll(/\btype:\s*"([^"]+)"/g)].map((match) => match[1]),
		];
		for (const identifier of identifiers) {
			assert.equal(
				/reset|restore|revert/i.test(identifier),
				false,
				`${rel(file)} exposes forbidden identifier "${identifier}"`,
			);
		}
	}
});

test("contract: the registered tool names are exactly the ten agreed tools", () => {
	const source = read(join(srcRoot, "webmcp/tools.tsx"));
	const names = [...source.matchAll(/\bname:\s*"([^"]+)"/g)]
		.map((match) => match[1])
		.sort();
	assert.deepEqual(names, [
		"compare_to_baseline",
		"create_scenario",
		"get_scenario",
		"list_factory",
		"list_revisions",
		"list_scenarios",
		"move_order",
		"optimize_scenario",
		"request_review",
		"select_scenario",
	]);
});

test("contract: no webmcp tool renames, deletes or commits", () => {
	for (const file of sourceFiles("webmcp")) {
		const names = [...read(file).matchAll(/\bname:\s*"([^"]+)"/g)].map(
			(match) => match[1],
		);
		for (const name of names) {
			assert.equal(
				/^(rename|delete|commit)/.test(name),
				false,
				`${rel(file)} exposes forbidden tool "${name}"`,
			);
		}
	}
});

test("contract: every scenario-scoped tool schema requires scenarioId", () => {
	const source = read(join(srcRoot, "webmcp/tools.tsx"));
	for (const toolName of ["move_order", "optimize_scenario", "request_review"]) {
		const start = source.indexOf(`name: "${toolName}"`);
		assert.ok(start >= 0, `${toolName} is registered`);
		const schemaName = source
			.slice(start)
			.match(/inputSchema:\s*(\w+)/)?.[1];
		assert.ok(schemaName, `${toolName} declares a named input schema`);
		assert.notEqual(
			schemaName,
			"emptyInputSchema",
			`${toolName} must take a scenarioId, not an empty schema`,
		);
		const declaration = source.match(
			new RegExp(`const ${schemaName} = \\{[\\s\\S]*?\\} as const;`),
		);
		assert.ok(declaration, `${schemaName} is declared in tools.tsx`);
		const required = declaration[0].match(/required:\s*\[([^\]]*)\]/);
		assert.ok(required, `${schemaName} declares required fields`);
		assert.ok(
			/"scenarioId"/.test(required[1]),
			`${toolName} must require scenarioId, got required: [${required[1]}]`,
		);
	}
	const approvalDialog = read(join(srcRoot, "components/approval-dialog.tsx"));
	const approve = approvalDialog.slice(
		approvalDialog.indexOf("approve_and_commit"),
	);
	assert.ok(
		/^approve_and_commit"?\s*,?\s*\}/.test(approve.trimStart()),
		`approve_and_commit must stay a zero-field command: ${approve.slice(0, 120)}`,
	);
	const commands = read(join(srcRoot, "state/commands.ts"));
	const approveType = commands.match(
		/ApproveAndCommitCommand = \{[\s\S]*?\};/,
	);
	assert.ok(approveType, "ApproveAndCommitCommand is declared");
	assert.deepEqual(
		[...approveType[0].matchAll(/^\s*(\w+)[?]?:/gm)].map((match) => match[1]),
		["type"],
		`approve_and_commit must carry no fields beyond type: ${approveType[0]}`,
	);
});

test("contract: list_factory reads the per-user catalog, never a committed revision", () => {
	const source = read(join(srcRoot, "webmcp/tools.tsx"));
	const start = source.indexOf('name: "list_factory"');
	assert.ok(start >= 0, "list_factory is registered");
	const next = source.indexOf('name: "', start + 'name: "list_factory"'.length);
	const block = source.slice(start, next < 0 ? source.length : next);

	assert.ok(
		/getState\(\)/.test(block),
		"list_factory must read the sandbox store snapshot",
	);
	assert.ok(
		/\bstate\.catalog\b/.test(block),
		"list_factory must return state.catalog, the per-user catalog",
	);
	for (const forbidden of [
		"committedRevision",
		"committed:",
		"state.committed",
		"baseline",
		"revision",
		"schedule",
	]) {
		assert.equal(
			block.includes(forbidden),
			false,
			`list_factory must not return "${forbidden}"; the committed revision is per-user server state`,
		);
	}
	assert.equal(
		/factoryFixture|FACTORY_FIXTURE|SEED_CATALOG|domain\/fixture/.test(source),
		false,
		"the tool surface must not read the frozen fixture at all",
	);
});

test("contract: every tool is registered behind the public bootstrap", () => {
	const source = read(join(srcRoot, "webmcp/tools.tsx"));
	for (const removed of [/AlwaysTools/, /(?<![A-Za-z])WebMcpBootstrap(?!strap)/]) {
		assert.equal(
			removed.test(source),
			false,
			`an unauthenticated or bootstrap alias surfaced; found ${removed.source}`,
		);
	}
	const exported = [...source.matchAll(/export function (\w+)/g)].map(
		(match) => match[1],
	);
	assert.deepEqual(
		exported,
		["PublicWebMcpBootstrap"],
		`webmcp must export only the public bootstrap, got ${exported.join(", ")}`,
	);

	const bootstrap = source.slice(
		source.indexOf("export function PublicWebMcpBootstrap"),
	);
	assert.ok(
		/if\s*\(!ready\)\s*return null;/.test(bootstrap),
		"no tool is registered until the runtime is ready; no session is required",
	);
	assert.equal(
		/authClient|useSession/.test(source),
		false,
		"webmcp must not gate tool registration on a client session; judging runs signed-out",
	);

	// list_factory is one of the public read tools.
	const readTools = source.slice(
		source.indexOf("function SandboxReadTools"),
		source.indexOf("function CreateScenarioTool"),
	);
	assert.ok(
		readTools.includes('name: "list_factory"'),
		"list_factory belongs to the public read tools",
	);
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

test("contract: every writable route mounts webmcp inside ClientOnly and a ScenarioProvider", () => {
	for (const route of writableRoutes) {
		const source = read(join(srcRoot, route));
		assert.ok(
			source.includes("ScenarioProvider"),
			`src/${route} must mount a ScenarioProvider`,
		);
		assert.ok(
			source.includes("ClientOnly"),
			`src/${route} must mount webmcp inside ClientOnly`,
		);
		const providerIndex = source.indexOf("<ScenarioProvider");
		const clientOnlyIndex = source.indexOf("<ClientOnly");
		const bootstrapIndex = source.indexOf("<PublicWebMcpBootstrap");
		assert.ok(
			clientOnlyIndex >= 0 && bootstrapIndex > clientOnlyIndex,
			`src/${route} must order <PublicWebMcpBootstrap> after <ClientOnly>`,
		);
		assert.ok(
			providerIndex >= 0 && providerIndex < clientOnlyIndex,
			`src/${route} must mount webmcp inside the ScenarioProvider, so tools read the store`,
		);
	}
});

test("contract: the public landing neither loads nor mutates sandbox state", () => {
	for (const route of publicRoutes) {
		const source = read(join(srcRoot, route));
		for (const forbidden of [
			"loadSandbox",
			"getSessionUserId",
			"ScenarioProvider",
			"useScenarioStore",
			"dispatchCommand",
			"AuthenticatedWebMcpBootstrap",
			"PublicWebMcpBootstrap",
		]) {
			assert.equal(
				source.includes(forbidden),
				false,
				`src/${route} is the public landing and must not reference ${forbidden}`,
			);
		}
		assert.equal(
			writableRoutes.includes(route) || readOnlyRoutes.includes(route),
			false,
			`src/${route} must not be treated as a sandbox route`,
		);
	}
});

test("contract: the revision history routes are read-only", () => {
	for (const route of readOnlyRoutes) {
		const source = read(join(srcRoot, route));
		for (const forbidden of [
			"ScenarioProvider",
			"useScenarioStore",
			"dispatchCommand",
			"approve_and_commit",
		]) {
			assert.equal(
				source.includes(forbidden),
				false,
				`src/${route} is read-only and must not reference ${forbidden}`,
			);
		}
	}
});

test("contract: the schedule board is a presentational component", () => {
	const source = read(join(srcRoot, "components/schedule-board.tsx"));
	for (const forbidden of [
		"useScenarioStore",
		"useScenarioSnapshot",
		"dispatchCommand",
	]) {
		assert.equal(
			source.includes(forbidden),
			false,
			`schedule-board.tsx renders a schedule prop and must not reference ${forbidden}`,
		);
	}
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

test("contract: the reducer switch is exhaustive over all ten commands", () => {
	const commands = read(join(srcRoot, "state/commands.ts"));
	const types = [...commands.matchAll(/type:\s*"([a-z_]+)"/g)]
		.map((match) => match[1])
		.sort();
	assert.deepEqual(types, [
		"approve_and_commit",
		"create_scenario",
		"delete_scenario",
		"move_order",
		"optimize_scenario",
		"reject_review",
		"rename_scenario",
		"request_review",
		"reset_sandbox",
		"select_scenario",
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
		/better-auth|drizzle|better-sqlite3/,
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

test("contract: every server function resolves the user before it touches the store", () => {
	const serverFiles = sourceFiles("server");
	const withServerFn = serverFiles.filter((file) =>
		read(file).includes("createServerFn"),
	);
	assert.ok(withServerFn.length > 0, "src/server declares server functions");
	for (const file of withServerFn) {
		const source = read(file);
		assert.ok(
			/import\s*\{[^}]*\bgetSessionUserId\b[^}]*\}\s*from\s*"(\.\/session|#\/server\/session|[^"]*\/server\/session)"/.test(
				source,
			),
			`${rel(file)} must import getSessionUserId from src/server/session.ts`,
		);
		assert.equal(
			/\bawait auth\(\)/.test(source),
			false,
			`${rel(file)} must resolve the user through the session helper, not a bare auth() call`,
		);
		const handlers = source.split(".handler(").slice(1);
		assert.ok(handlers.length > 0, `${rel(file)} declares handlers`);
		for (const handler of handlers) {
			const authIndex = handler.search(/await getSessionUserId\(\)/);
			assert.ok(
				authIndex >= 0,
				`${rel(file)} has a handler that never calls getSessionUserId()`,
			);
			const storeIndex = handler.search(/loadOrSeed|dispatchForUser|db\./);
			assert.ok(
				storeIndex < 0 || authIndex < storeIndex,
				`${rel(file)} touches the store before calling getSessionUserId()`,
			);
			assert.ok(
				/userId/.test(handler.slice(0, authIndex + 40)),
				`${rel(file)} must take userId from getSessionUserId()`,
			);
		}
	}
});

test("contract: the session helper is the only place a user id is derived", () => {
	const session = read(join(srcRoot, "server/session.ts"));
	assert.ok(
		/export\s+(async\s+)?function\s+getSessionUserId|export\s+const\s+getSessionUserId/.test(
			session,
		),
		"src/server/session.ts exports getSessionUserId",
	);
	assert.ok(
		/auth\.api\.getSession\(/.test(session),
		"the helper reads the user id from the Better Auth session",
	);
	// Public judging access: a visitor without a session gets a per-visitor
	// anonymous id carried by a server-set httpOnly cookie, so a refresh keeps
	// its sandbox and two concurrent judges never share a row.
	assert.ok(
		/session\?\.user\.id\s*\?\?\s*anonymousUserId\(\)/.test(session),
		"a missing session falls back to the per-visitor anonymous id, never a client value",
	);
	assert.ok(
		/const\s+ANONYMOUS_COOKIE\s*=\s*"takt_anon_id"/.test(session),
		'the anonymous id round-trips through the "takt_anon_id" cookie',
	);
	assert.ok(
		/getCookie\(\s*ANONYMOUS_COOKIE\s*\)/.test(session),
		"an existing anonymous cookie is reused before a new id is minted",
	);
	assert.ok(
		/crypto\.randomUUID\(\)/.test(session),
		"the anonymous id is minted server-side with crypto, never generated on the client",
	);
	const setCookie = /setCookie\(\s*ANONYMOUS_COOKIE,/.exec(session);
	assert.ok(setCookie, "the anonymous id is delivered by a server-set cookie");
	const reuse = /getCookie\(\s*ANONYMOUS_COOKIE\s*\)/.exec(session);
	assert.ok(
		reuse && reuse.index < setCookie.index,
		"the cookie must be read before it is written, so refreshes keep their sandbox",
	);
	assert.ok(
		/httpOnly:\s*true/.test(session),
		"the anonymous id cookie must be httpOnly",
	);
	assert.equal(
		/Promise<string\s*\|\s*undefined>/.test(session),
		false,
		"getSessionUserId always yields a usable user id; there is no signed-out branch",
	);
	const others = sourceFiles("server").filter(
		(file) => !file.endsWith("session.ts"),
	);
	const found = sites(others, /auth\.api\.getSession\(/);
	assert.deepEqual(
		found,
		[],
		`session lookup outside src/server/session.ts at ${found.join(", ")}`,
	);
	const constantIds = sites(sourceFiles(), /public-demo|PUBLIC_DEMO_USER_ID/);
	assert.deepEqual(
		constantIds,
		[],
		`a shared constant demo id survives at ${constantIds.join(", ")}`,
	);
	const mintSites = sites(sourceFiles(), /crypto\.randomUUID\(/);
	assert.deepEqual(
		mintSites.filter((site) => !site.startsWith("src/server/session.ts")),
		[],
		`id minting must live only in the session helper, found ${mintSites.join(", ")}`,
	);
});

test("contract: the server never reads a user or tenant id off the request payload", () => {
	const found = sites(
		sourceFiles("server"),
		/data\.(userId|user_id|tenantId|orgId)|input\.(userId|user_id|tenantId|orgId)|command\.userId/,
	);
	assert.deepEqual(found, [], `client-supplied tenant key at ${found.join(", ")}`);
});

test("contract: mutating commands are validated before they reach the reducer", () => {
	const source = read(join(srcRoot, "server/sandbox.ts"));
	const validateIndex = source.indexOf("validateCommand(");
	const dispatchIndex = source.indexOf("dispatchForUser(");
	assert.ok(validateIndex >= 0, "the mutating server function validates input");
	assert.ok(dispatchIndex >= 0, "the mutating server function dispatches");
	assert.ok(
		validateIndex < dispatchIndex,
		"validateCommand must run before dispatchForUser",
	);
	const validator = read(join(srcRoot, "server/validate-command.ts"));
	assert.ok(
		/"INVALID_INPUT"/.test(validator),
		"validation failures use INVALID_INPUT",
	);
	for (const key of ["userId", "tenantId", "orgId"]) {
		assert.ok(
			validator.includes(`"${key}"`),
			`the validator must reject a ${key} bearing payload`,
		);
	}
});

test("contract: the repository layer is auth-free and reducer-driven", () => {
	const repo = read(join(srcRoot, "server/sandbox-repo.ts"));
	assert.equal(
		/better-auth/.test(repo),
		false,
		"the repository must take a plain userId, not a session or auth instance",
	);
	assert.equal(
		/getSessionUserId|\.\/session"/.test(repo),
		false,
		"the repository must be handed a userId, never resolve one itself",
	);
	assert.ok(
		/userId:\s*string/.test(repo),
		"the repository takes a plain userId: string",
	);
	assert.ok(repo.includes("reducer("), "the repository calls the reducer");
	assert.ok(
		repo.includes("createInitialState"),
		"seeding uses the frozen fixture initial state",
	);
	assert.ok(
		/rejections\.length\s*>\s*0/.test(repo),
		"a rejected command must return before writing",
	);
});

test("contract: no module-level SandboxState cache on the server", () => {
	const found = sites(
		sourceFiles("server"),
		/^(let|var)\s+\w*[Ss]tate|^let\s+sandbox/,
	);
	assert.deepEqual(found, [], `server-side state cache at ${found.join(", ")}`);
});

test("contract: client modules never import the database layer", () => {
	const clientFiles = [
		...sourceFiles("domain"),
		...sourceFiles("state"),
		...sourceFiles("components"),
		...sourceFiles("webmcp"),
	];
	const found = sites(
		clientFiles,
		/from "[^"]*(better-sqlite3|drizzle|\/db)"|from "\.\.?\/db"/,
	);
	assert.deepEqual(found, [], `database import in a client module at ${found.join(", ")}`);
});

test("contract: the client store caches the server snapshot instead of reducing locally", () => {
	const store = read(join(srcRoot, "state/scenario-store.ts"));
	assert.equal(
		/\breducer\s*\(/.test(store),
		false,
		"the client store must not run the reducer; the server is the writer",
	);
	const context = read(join(srcRoot, "state/scenario-context.tsx"));
	assert.ok(
		/dispatchCommand/.test(context) && /server\/sandbox/.test(context),
		"dispatch goes through the server function",
	);
});

test("contract: one sandbox row is keyed by the session user id", () => {
	const schema = read(join(srcRoot, "db/schema.ts"));
	assert.ok(
		/text\("user_id"\)\.primaryKey\(\)/.test(schema),
		"user_id is the primary key, so there is one row per user",
	);
	for (const column of ["status", "revision", "committed_json"]) {
		assert.ok(schema.includes(`"${column}"`), `schema declares ${column}`);
	}
	assert.equal(
		/kpi|diff|violation/i.test(schema),
		false,
		"derived values must not be persisted",
	);
});

await run("contract");
