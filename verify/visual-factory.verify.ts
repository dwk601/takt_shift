/**
 * Visual contract for the factory inspector and the scenario board.
 *
 * These are source-shape assertions, not render tests: the rebuild is a
 * presentation-only change, so what has to hold is the class vocabulary, the
 * preserved DOM primitives (a real table, the three tracks), the exact copy,
 * and the untouched command wiring.
 *
 *   npx tsx verify/visual-factory.verify.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const componentsRoot = join(repoRoot, "src/components");

const inspectorPath = "src/components/factory-inspector.tsx";
// The move form still lives in scenario-board.tsx; the line tracks it used to
// render moved into the shared, presentational schedule-board.tsx.
const boardPath = "src/components/scenario-board.tsx";
const tracksPath = "src/components/schedule-board.tsx";

function read(relPath: string): string {
	return readFileSync(join(repoRoot, relPath), "utf8");
}

const inspector = read(inspectorPath);
const board = read(boardPath);
const tracks = read(tracksPath);

/** Line numbers (1-based) where `pattern` occurs. */
function lineHits(source: string, pattern: RegExp): number[] {
	const hits: number[] = [];
	source.split("\n").forEach((line, index) => {
		if (new RegExp(pattern.source, pattern.flags.replace("g", "")).test(line)) {
			hits.push(index + 1);
		}
	});
	return hits;
}

function assertAbsent(
	relPath: string,
	source: string,
	pattern: RegExp,
	why: string,
): void {
	const hits = lineHits(source, pattern);
	assert.deepEqual(
		hits,
		[],
		`${relPath}: ${why} (${pattern.source} at line ${hits.join(", ")})`,
	);
}

/** All `className="..."` attribute values, including multi-line ones. */
function classLists(source: string): string[] {
	return [...source.matchAll(/className="([^"]*)"/g)].map((match) =>
		match[1].replace(/\s+/g, " ").trim(),
	);
}

/** `className` values of every `<select>` / `<button>` opening tag. */
function focusableClassLists(source: string): { tag: string; list: string }[] {
	const found: { tag: string; list: string }[] = [];
	for (const match of source.matchAll(/<(select|button)\b([^>]*)>/g)) {
		const className = match[2].match(/className="([^"]*)"/);
		assert.ok(className, `<${match[1]}> without a className: ${match[0]}`);
		found.push({
			tag: match[1],
			list: className[1].replace(/\s+/g, " ").trim(),
		});
	}
	return found;
}

/** The lines within `radius` of the first line matching `pattern`. */
function windowAround(source: string, pattern: RegExp, radius: number): string {
	const lines = source.split("\n");
	const index = lines.findIndex((line) => pattern.test(line));
	assert.ok(index >= 0, `expected to find ${pattern.source}`);
	return lines
		.slice(Math.max(0, index - radius), index + radius + 1)
		.join("\n");
}

const EN_OR_EM_DASH = /[\u2013\u2014]/;

// ---------------------------------------------------------------------------
// factory-inspector.tsx
// ---------------------------------------------------------------------------

test("inspector: orders stay a real table with no sticky head", () => {
	assert.ok(
		/<table\b/.test(inspector) && /<\/table>/.test(inspector),
		`${inspectorPath}: orders must render as a <table>`,
	);
	assert.ok(
		/<thead\b/.test(inspector) && /<tbody\b/.test(inspector),
		`${inspectorPath}: the table keeps a thead/tbody structure`,
	);
	assertAbsent(
		inspectorPath,
		inspector,
		/sticky/,
		"no sticky table head is allowed",
	);
	assertAbsent(
		inspectorPath,
		inspector,
		/overflow-y|max-h-\[/,
		"the table must not sit in a vertical scroll container",
	);
});

test("inspector: the split grid keeps 1fr / 1.4fr with a mobile fallback", () => {
	const split = classLists(inspector).find((list) =>
		/lg:grid-cols-\[1fr_1\.4fr\]/.test(list),
	);
	assert.ok(
		split,
		`${inspectorPath}: expected a lg:grid-cols-[1fr_1.4fr] split grid`,
	);
	assert.ok(
		/\bgrid-cols-1\b/.test(split),
		`${inspectorPath}: the split grid must declare grid-cols-1 below lg: "${split}"`,
	);
});

test("inspector: slop vocabulary is gone", () => {
	for (const [pattern, why] of [
		[/island-kicker/, "island-kicker is banned outside the sandbox hero"],
		[/island-shell/, "island-shell is banned"],
		[/feature-card/, "feature-card is banned"],
		[/display-title/, "the serif display-title is banned"],
		[/rise-in/, "rise-in is banned"],
		[
			/\bdark:/,
			"dark mode ships via prefers-color-scheme, not dark: utilities",
		],
		[/rounded-3xl/, "rounded-3xl is banned"],
		[/rounded-2xl/, "rounded-2xl is banned"],
		[/rounded-xl/, "rounded-xl is banned"],
		[/rounded-full/, "pills and filled circles are banned"],
		[
			/backdrop-blur|bg-gradient|drop-shadow|#fff\b|#000\b/,
			"no glass, gradient, glow or absolute black/white",
		],
	] as [RegExp, string][]) {
		assertAbsent(inspectorPath, inspector, pattern, why);
	}
});

test("inspector: the Protected guard chip still renders for order.protected", () => {
	assert.ok(
		/order\.protected\s*\?/.test(inspector),
		`${inspectorPath}: the guard cell must branch on order.protected`,
	);
	const guard = windowAround(inspector, /order\.protected\s*\?/, 12);
	assert.ok(
		/>\s*Protected/.test(guard) || /Protected\s*</.test(guard),
		`${inspectorPath}: the protected branch must render the text "Protected":\n${guard}`,
	);
	assert.ok(
		/Open/.test(guard),
		`${inspectorPath}: the unprotected branch keeps the quiet "Open" text`,
	);
	assert.ok(
		/rounded-sm/.test(guard),
		`${inspectorPath}: the Protected chip is a 2px rounded-sm chip, not a pill`,
	);
});

test("inspector: no en-dash or em-dash characters", () => {
	assertAbsent(
		inspectorPath,
		inspector,
		EN_OR_EM_DASH,
		"visible strings use ASCII hyphens only",
	);
});

test("inspector: machine id, duration, due and revision are mono tabular", () => {
	assert.ok(
		/font-mono/.test(inspector),
		`${inspectorPath}: domain numbers must use font-mono`,
	);
	const monoSites: [string, RegExp][] = [
		["machine id", /\{machine\.id\}/],
		["duration", /\{order\.durationMinutes\}/],
		["due", /\{order\.dueAtMinute\}/],
		["revision", /\{state\.revision\}/],
	];
	for (const [label, pattern] of monoSites) {
		const near = windowAround(inspector, pattern, 3);
		assert.ok(
			/font-mono/.test(near),
			`${inspectorPath}: ${label} must render in font-mono:\n${near}`,
		);
		assert.ok(
			/tabular-nums/.test(near),
			`${inspectorPath}: ${label} must render with tabular-nums:\n${near}`,
		);
	}
});

// ---------------------------------------------------------------------------
// scenario-board.tsx
// ---------------------------------------------------------------------------

test("board: the empty line state is exactly `No orders on this line`", () => {
	assert.ok(
		tracks.includes("No orders on this line"),
		`${tracksPath}: expected the exact empty-state string "No orders on this line"`,
	);
	assertAbsent(
		tracksPath,
		tracks,
		/No orders on this line[.!]/,
		"the empty-state string takes no trailing punctuation",
	);
	assert.ok(
		/sequence\.length\s*>\s*0\s*\?/.test(tracks),
		`${tracksPath}: the empty state is driven by the placement count`,
	);
});

test("board: time ranges use an ASCII hyphen and the file has zero long dashes", () => {
	assert.ok(
		/\{placement\.startMinute\}-\{placement\.endMinute\}/.test(tracks),
		`${tracksPath}: expected {start}-{end} with an ASCII hyphen`,
	);
	for (const [relPath, source] of [
		[boardPath, board],
		[tracksPath, tracks],
	] as [string, string][]) {
		assertAbsent(
			relPath,
			source,
			EN_OR_EM_DASH,
			"placement ranges and copy use ASCII hyphens only",
		);
	}
});

test("board: the move_order dispatch still carries beforeOrderId", () => {
	assert.ok(
		/dispatchCommand\(/.test(board),
		`${boardPath}: moves go through dispatchCommand, the single mutation path`,
	);
	const dispatch = windowAround(board, /type:\s*"move_order"/, 4);
	assert.ok(
		/orderId:/.test(dispatch) && /machineId:/.test(dispatch),
		`${boardPath}: move_order keeps orderId and machineId:\n${dispatch}`,
	);
	assert.ok(
		/beforeOrderId:\s*beforeOrderId\s*\|\|\s*null/.test(dispatch),
		`${boardPath}: move_order keeps the beforeOrderId anchor (null when appending):\n${dispatch}`,
	);
	assert.ok(
		/comparePlacements/.test(board),
		`${boardPath}: comparePlacements ordering must be preserved`,
	);
});

test("board: the move submit stays gated on the protected order flag", () => {
	const submit = windowAround(board, /Move order/, 6);
	assert.ok(
		/type="submit"/.test(submit),
		`${boardPath}: "Move order" remains the form submit:\n${submit}`,
	);
	assert.ok(
		/disabled=\{[^}]*selectedOrder\?\.protected[^}]*\}/.test(submit),
		`${boardPath}: the move submit must stay disabled for protected orders:\n${submit}`,
	);
	assert.ok(
		/disabled=\{[^}]*!canEdit[^}]*\}/.test(submit),
		`${boardPath}: the move submit must stay disabled outside draft status:\n${submit}`,
	);
	assert.equal(
		/bg-accent/.test(submit),
		false,
		`${boardPath}: "Move order" is not the page primary, so it must not be accent-filled:\n${submit}`,
	);
});

test("board: the three machine tracks are a responsive 1 / 3 column grid", () => {
	const trackGrid = classLists(tracks).find((list) =>
		/\blg:grid-cols-3\b/.test(list),
	);
	assert.ok(trackGrid, `${tracksPath}: expected a lg:grid-cols-3 track grid`);
	assert.ok(
		/\bgrid-cols-1\b/.test(trackGrid),
		`${tracksPath}: the track grid must declare grid-cols-1 below lg: "${trackGrid}"`,
	);
	assert.ok(
		/border border-line/.test(tracks) && /\brounded\b/.test(tracks),
		`${tracksPath}: tracks are bordered rounded (4px) columns`,
	);
	assert.ok(
		/catalog\.machines\.map/.test(tracks),
		`${tracksPath}: one track per machine in the supplied catalog`,
	);
});

test("board: the sequence index is a mono numeral, never a filled circle", () => {
	assertAbsent(
		tracksPath,
		tracks,
		/rounded-full/,
		"filled index circles and pills are banned",
	);
	const index = windowAround(tracks, /\{index \+ 1\}/, 2);
	assert.ok(
		/font-mono/.test(index) && /tabular-nums/.test(index),
		`${tracksPath}: the sequence numeral is mono tabular:\n${index}`,
	);
	assert.equal(
		/bg-accent|bg-fg\b/.test(index),
		false,
		`${tracksPath}: the sequence numeral must not be a filled badge:\n${index}`,
	);
});

test("board: the scenario board renders the shared schedule board", () => {
	assert.ok(
		/import\s*\{\s*ScheduleBoard\s*\}\s*from\s*"\.\/schedule-board"/.test(
			board,
		),
		`${boardPath}: the line tracks come from the shared schedule board`,
	);
	assert.ok(
		/<ScheduleBoard\s+catalog=\{catalog\}\s+schedule=\{scenario\.schedule\}/.test(
			board,
		),
		`${boardPath}: the board must render the active scenario's schedule against the catalog it is handed`,
	);
	assert.ok(
		/export function ScheduleBoard/.test(tracks),
		`${tracksPath}: exports the shared ScheduleBoard`,
	);
});

test("board: focusable controls use outline-hidden, never outline-none", () => {
	assertAbsent(
		boardPath,
		board,
		/outline-none/,
		"Tailwind v4 removes the outline-none utility; use outline-hidden",
	);
	const controls = focusableClassLists(board);
	assert.ok(
		controls.length >= 4,
		`${boardPath}: expected the three move selects and the submit button, found ${controls.length}`,
	);
	for (const { tag, list } of controls) {
		assert.ok(
			/(?:^|\s|:)outline-hidden(?:\s|$)/.test(list),
			`${boardPath}: <${tag}> must suppress the native outline with outline-hidden: "${list}"`,
		);
		assert.ok(
			/focus-visible:ring-2/.test(list) &&
				/focus-visible:ring-accent/.test(list),
			`${boardPath}: <${tag}> must keep a visible accent focus ring: "${list}"`,
		);
	}
});

test("board: slop vocabulary is gone", () => {
	for (const [relPath, source] of [
		[boardPath, board],
		[tracksPath, tracks],
	] as [string, string][]) {
		for (const [pattern, why] of [
			[/island-kicker/, "island-kicker is banned outside the sandbox hero"],
			[/island-shell/, "island-shell is banned"],
			[
				/\bdark:/,
				"dark mode ships via prefers-color-scheme, not dark: utilities",
			],
			[/rounded-3xl|rounded-2xl|rounded-xl/, "oversized radii are banned"],
			[
				/backdrop-blur|bg-gradient|drop-shadow|#fff\b|#000\b/,
				"no glass, gradient, glow or absolute black/white",
			],
		] as [RegExp, string][]) {
			assertAbsent(relPath, source, pattern, why);
		}
	}
});

// ---------------------------------------------------------------------------
// shared contract across both files
// ---------------------------------------------------------------------------

const bothFiles: [string, string][] = [
	[inspectorPath, inspector],
	[boardPath, board],
	[tracksPath, tracks],
];

test("both: every multi-column grid declares grid-cols-1 for small screens", () => {
	for (const [relPath, source] of bothFiles) {
		for (const list of classLists(source)) {
			if (!/(?:sm|md|lg|xl):grid-cols-/.test(list)) continue;
			assert.ok(
				/\bgrid-cols-1\b/.test(list),
				`${relPath}: responsive grid without a mobile fallback: "${list}"`,
			);
		}
	}
});

test("both: at most one middle dot per line", () => {
	for (const [relPath, source] of bothFiles) {
		source.split("\n").forEach((line, index) => {
			const dots = line.match(/\u00b7/g) ?? [];
			assert.ok(
				dots.length <= 1,
				`${relPath}:${index + 1} has ${dots.length} middle dots: ${line.trim()}`,
			);
		});
	}
});

test("both: lucide icons are semantic and drawn at strokeWidth 1.5", () => {
	for (const [relPath, source] of bothFiles) {
		const imports = [...source.matchAll(/from\s+"lucide-react"/g)];
		if (imports.length === 0) continue;
		const icons = [
			...source.matchAll(/import\s*\{([^}]+)\}\s*from\s*"lucide-react"/g),
		]
			.flatMap((match) => match[1].split(","))
			.map((name) => name.trim())
			.filter(Boolean);
		for (const icon of icons) {
			assert.ok(
				/^(Lock|AlertTriangle|AlertCircle|Check)$/.test(icon),
				`${relPath}: non-semantic lucide icon "${icon}"`,
			);
		}
		const widths = [...source.matchAll(/strokeWidth=\{([^}]+)\}/g)].map(
			(match) => match[1].trim(),
		);
		assert.ok(
			widths.length > 0,
			`${relPath}: lucide icons must set strokeWidth explicitly`,
		);
		for (const width of widths) {
			assert.equal(width, "1.5", `${relPath}: strokeWidth must be 1.5`);
		}
	}
});

test("both: presentation-only rebuild introduced no non-determinism", () => {
	for (const [relPath, source] of bothFiles) {
		assertAbsent(
			relPath,
			source,
			/Math\.random|Date\.now|performance\.now|crypto\.|localeCompare|new Map\(|new Set\(/,
			"the visual layer stays deterministic",
		);
	}
});

test("both: the files live in src/components and read the catalog, not the fixture", () => {
	assert.ok(
		componentsRoot.endsWith("src/components"),
		"components root resolves under src",
	);
	for (const [relPath, source] of bothFiles) {
		assert.equal(
			/from "\.\.\/domain\/fixture"|factoryFixture|FACTORY_FIXTURE|SEED_CATALOG/.test(
				source,
			),
			false,
			`${relPath}: reads the catalog from state/props, not the fixture`,
		);
		assert.ok(
			/state\.catalog\b|\bcatalog\.(machines|orders|calendar)\b/.test(source),
			`${relPath}: renders the catalog it is handed`,
		);
	}
});

await run("visual-factory");
