/**
 * Visual restyle guards for the KPI row and the comparison view.
 *
 * Two layers:
 *  - source assertions (class contract from the visual rebuild brief)
 *  - render assertions (the delta polarity map actually colours deltas)
 *
 * Run with `npx tsx verify/visual-metrics.verify.ts`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ComparisonView } from "#/components/comparison-view";
import { KpiPanel } from "#/components/kpi-panel";
import { diffAgainstBaseline } from "#/domain/diff";
import { computeKpis } from "#/domain/kpi";
import type {
	Placement,
	SandboxState,
	Scenario,
	Schedule,
} from "#/domain/types";
import { run, test } from "./harness";
import { seedCatalog } from "./support";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

function readSource(relativePath: string): string {
	return readFileSync(join(repoRoot, relativePath), "utf8");
}

const KPI_PANEL_PATH = "src/components/kpi-panel.tsx";
const COMPARISON_PATH = "src/components/comparison-view.tsx";
const kpiPanelSource = readSource(KPI_PANEL_PATH);
const comparisonSource = readSource(COMPARISON_PATH);

const KPI_LABELS = [
	"Makespan",
	"Overtime",
	"Paint changes",
	"Late orders",
	"On time",
] as const;

const KPI_KEYS = [
	"makespanMinutes",
	"overtimeMinutes",
	"paintChanges",
	"lateOrders",
	"onTimeOrders",
] as const;

const EN_DASH = "\u2013";
const EM_DASH = "\u2014";

/** Every `className="..."` / `class="..."` literal in a source or markup string. */
function classLists(source: string): string[] {
	return Array.from(source.matchAll(/class(?:Name)?="([^"]*)"/g)).map(
		(match) => match[1],
	);
}

function placement(
	orderId: string,
	machineId: string,
	startMinute: number,
	endMinute: number,
): Placement {
	return { orderId, machineId, startMinute, endMinute };
}

/** Small, on-time, single-machine schedule: 1 order, no overtime, no paint change. */
const LEAN_SCHEDULE: Schedule = {
	placements: [placement("DOT-101", "LINE-A", 0, 60)],
};

/**
 * Strictly "more of everything" schedule: every KPI (including onTimeOrders)
 * moves up versus LEAN_SCHEDULE, which is what makes the polarity map
 * observable - four keys must read danger while onTimeOrders reads ok.
 */
const BUSY_SCHEDULE: Schedule = {
	placements: [
		placement("DOT-101", "LINE-A", 0, 60),
		placement("DOT-103", "LINE-A", 60, 120),
		placement("DOT-109", "LINE-A", 120, 150),
		placement("DOT-105", "LINE-B", 400, 445),
		placement("DOT-110", "LINE-C", 400, 520),
	],
};

function stateOf(
	committedSchedule: Schedule,
	scenarioSchedule: Schedule,
	status: SandboxState["status"] = "draft",
): SandboxState {
	const scenario: Scenario = {
		id: "sandbox-1",
		label: "Verify scenario",
		status: status === "committed" ? "committed" : status,
		branchedFromRevision: 1,
		schedule: scenarioSchedule,
	};
	return {
		catalog: seedCatalog(),
		status,
		revision: 1,
		committed: { number: 1, schedule: committedSchedule },
		revisions: [{ number: 1, schedule: committedSchedule }],
		scenarios: [scenario],
		activeScenarioId: "sandbox-1",
	};
}

function renderComparison(state: SandboxState): string {
	const scenario = state.scenarios[0];
	if (!scenario || state.status === "committed") return "";
	return renderToStaticMarkup(
		createElement(ComparisonView, {
			scenario,
			baseline: state.committed,
			catalog: state.catalog,
		}),
	);
}

/** Markup for the 5-up metric row only, so the constraint block cannot leak tones. */
function metricRowMarkup(markup: string): string {
	const end = markup.indexOf("Order changes");
	return end === -1 ? markup : markup.slice(0, end);
}

function metricSegment(markup: string, label: string): string {
	const row = metricRowMarkup(markup);
	const start = row.indexOf(`>${label}<`);
	assert.notEqual(start, -1, `metric label ${label} is missing from the row`);
	const nextStarts = KPI_LABELS.map((other) => row.indexOf(`>${other}<`))
		.filter((index) => index > start)
		.sort((left, right) => left - right);
	return row.slice(start, nextStarts[0] ?? row.length);
}

/** Classes on the element whose text renders the signed delta for `label`. */
function deltaClasses(markup: string, label: string, delta: number): string {
	const segment = metricSegment(markup, label);
	const signedText = delta > 0 ? `+${delta}` : `${delta}`;
	const owners = Array.from(
		segment.matchAll(/class="([^"]*)"[^>]*>([^<]*)/g),
	).filter((match) => match[2].includes(signedText));
	assert.equal(
		owners.length,
		1,
		`expected exactly one element rendering the signed delta ${signedText} for ${label}, got ${owners.length}`,
	);
	return owners[0][1];
}

function assertTone(
	markup: string,
	label: string,
	delta: number,
	expected: "text-ok" | "text-danger",
): void {
	const forbidden = expected === "text-ok" ? "text-danger" : "text-ok";
	const classes = deltaClasses(markup, label, delta);
	assert.ok(
		classes.split(/\s+/).includes(expected),
		`${label} delta ${delta} must render ${expected}, got "${classes}"`,
	);
	assert.ok(
		!classes.split(/\s+/).includes(forbidden),
		`${label} delta ${delta} must not render ${forbidden}, got "${classes}"`,
	);
}

/* ------------------------------------------------------------------ *
 * kpi-panel.tsx
 * ------------------------------------------------------------------ */

test("kpi-panel: still derives values from computeKpis(schedule)", () => {
	assert.match(
		kpiPanelSource,
		/computeKpis\(\s*schedule\s*,\s*catalog\s*,?\s*\)/,
		"kpi-panel must call computeKpis(schedule, catalog)",
	);
	assert.match(
		kpiPanelSource,
		/catalog:\s*FactoryCatalog;/,
		"kpi-panel takes the catalog as a required prop",
	);
	assert.match(
		kpiPanelSource,
		/import\s*\{\s*computeKpis\s*\}\s*from\s*"\.\.\/domain\/kpi"/,
		"kpi-panel must import computeKpis from the domain layer",
	);
});

test("kpi-panel: renders all five KPI labels with domain values", () => {
	const markup = renderToStaticMarkup(
		createElement(KpiPanel, {
			schedule: BUSY_SCHEDULE,
			catalog: seedCatalog(),
		}),
	);
	for (const label of KPI_LABELS) {
		assert.ok(
			markup.includes(`>${label}<`),
			`kpi-panel must render the "${label}" label`,
		);
	}
	const kpis = computeKpis(BUSY_SCHEDULE, seedCatalog());
	for (const [label, value] of [
		["Makespan", kpis.makespanMinutes],
		["Overtime", kpis.overtimeMinutes],
		["Paint changes", kpis.paintChanges],
		["Late orders", kpis.lateOrders],
		["On time", kpis.onTimeOrders],
	] as const) {
		assert.ok(
			metricSegment(markup, label).includes(String(value)),
			`kpi-panel must render ${value} for ${label}`,
		);
	}
});

test("kpi-panel: no island chrome and no dark: variant", () => {
	for (const banned of ["island-kicker", "island-shell", "dark:"]) {
		assert.ok(
			!kpiPanelSource.includes(banned),
			`kpi-panel must not contain "${banned}"`,
		);
	}
});

test("kpi-panel: values use font-mono", () => {
	assert.ok(
		kpiPanelSource.includes("font-mono"),
		"kpi-panel must render domain numbers in font-mono",
	);
	const markup = renderToStaticMarkup(
		createElement(KpiPanel, {
			schedule: LEAN_SCHEDULE,
			catalog: seedCatalog(),
		}),
	);
	const monoClassLists = classLists(markup).filter((list) =>
		list.split(/\s+/).includes("font-mono"),
	);
	assert.ok(
		monoClassLists.length >= KPI_LABELS.length,
		`each of the ${KPI_LABELS.length} KPI values needs font-mono, found ${monoClassLists.length} mono elements`,
	);
});

test("kpi-panel: metric grid declares a single-column fallback and a 5-up md/xl variant", () => {
	const grids = classLists(kpiPanelSource).filter((list) =>
		list.split(/\s+/).includes("grid"),
	);
	assert.ok(grids.length > 0, "kpi-panel must declare a grid container");
	const row = grids.find((list) => /(?:md|lg|xl):grid-cols-5/.test(list));
	assert.ok(
		row,
		`kpi-panel needs a 5-column md/xl grid, saw: ${JSON.stringify(grids)}`,
	);
	assert.ok(
		row.split(/\s+/).includes("grid-cols-1"),
		`the 5-up grid must declare grid-cols-1 in the same className, got "${row}"`,
	);
});

/* ------------------------------------------------------------------ *
 * comparison-view.tsx
 * ------------------------------------------------------------------ */

test("comparison-view: still diffs against the committed baseline", () => {
	assert.match(
		comparisonSource,
		/import\s*\{\s*diffAgainstBaseline\s*\}\s*from\s*"\.\.\/domain\/diff"/,
		"comparison-view must import diffAgainstBaseline from the domain layer",
	);
	// The view is now handed the pair to compare, so a revision page can reuse
	// it; what may not change is that it diffs a scenario against a revision.
	assert.match(
		comparisonSource,
		/diffAgainstBaseline\(\s*scenario\s*,\s*baseline\s*,\s*catalog\s*,?\s*\)/,
		"comparison-view must diff its scenario prop against its baseline prop, using its catalog prop",
	);
	assert.match(
		comparisonSource,
		/scenario:\s*Scenario;[\s\S]{0,80}baseline:\s*Revision;[\s\S]{0,80}catalog:\s*FactoryCatalog;/,
		"the props are a Scenario, the Revision it is measured against, and the catalog they are read through",
	);
	const page = readSource("src/components/sandbox-page.tsx");
	assert.match(
		page,
		/<ComparisonView\s+scenario=\{scenario\}\s+baseline=\{state\.committed\}\s+catalog=\{state\.catalog\}/,
		"the sandbox page must still compare the active scenario to state.committed, through state.catalog",
	);
});

test("comparison-view: nothing renders when no scenario is active", () => {
	// The gate moved to the caller: the page renders the comparison only inside
	// its `scenario ? ... : ...` branch, so a committed sandbox shows nothing.
	const page = readSource("src/components/sandbox-page.tsx");
	const branch = page.indexOf("{scenario ? (");
	assert.notEqual(branch, -1, "the page branches on an active scenario");
	const fallback = page.indexOf(") : (", branch);
	assert.notEqual(fallback, -1, "the page has a no-scenario fallback");
	assert.ok(
		page.slice(branch, fallback).includes("<ComparisonView"),
		"the comparison must render only when a scenario is active",
	);
	assert.equal(
		page.slice(fallback).includes("<ComparisonView"),
		false,
		"a sandbox without a scenario must render no comparison",
	);
	assert.equal(
		renderComparison(stateOf(LEAN_SCHEDULE, BUSY_SCHEDULE, "committed")),
		"",
		"a committed sandbox must render nothing",
	);
	const noScenario: SandboxState = {
		...stateOf(LEAN_SCHEDULE, BUSY_SCHEDULE),
		scenarios: [],
		activeScenarioId: null,
	};
	assert.equal(
		renderComparison(noScenario),
		"",
		"a sandbox without a scenario must render nothing",
	);
});

test("comparison-view: deltas stay printed via signed()", () => {
	assert.ok(
		comparisonSource.includes("signed("),
		"comparison-view must keep printing signed(delta)",
	);
	const markup = renderComparison(stateOf(LEAN_SCHEDULE, BUSY_SCHEDULE));
	assert.ok(
		metricRowMarkup(markup).includes("+460"),
		"the signed makespan delta must be visible text, not colour alone",
	);
	const negative = renderComparison(stateOf(BUSY_SCHEDULE, LEAN_SCHEDULE));
	assert.ok(
		metricRowMarkup(negative).includes("-460"),
		"negative deltas must render with an ASCII minus sign",
	);
});

test("comparison-view: polarity map lives in this file and flips for onTimeOrders", () => {
	const keys = KPI_KEYS;
	for (const key of keys) {
		assert.ok(
			comparisonSource.includes(key),
			`comparison-view must handle the ${key} KPI key`,
		);
	}
	for (const tone of ["text-ok", "text-danger"]) {
		assert.ok(
			comparisonSource.includes(tone),
			`comparison-view must be able to render ${tone}`,
		);
	}

	// Either a literal direction/polarity map, or explicit onTimeOrders branching.
	const mapped = new Map<string, string>();
	for (const key of keys) {
		const match = comparisonSource.match(
			new RegExp(`\\b${key}\\s*:\\s*("[^"]*"|'[^']*'|[\\w.]+)`),
		);
		if (match) mapped.set(key, match[1]);
	}
	const branched =
		/onTimeOrders["']?\s*(?:===|==)/.test(comparisonSource) ||
		/case\s+["']onTimeOrders["']/.test(comparisonSource);
	if (!branched) {
		assert.equal(
			mapped.size,
			keys.length,
			`comparison-view needs an explicit polarity entry per KPI key, mapped: ${JSON.stringify([...mapped])}`,
		);
		const lowerBetter = keys
			.filter((key) => key !== "onTimeOrders")
			.map((key) => mapped.get(key));
		assert.equal(
			new Set(lowerBetter).size,
			1,
			`the four lower-is-better KPIs must share one polarity, got ${JSON.stringify(lowerBetter)}`,
		);
		assert.notEqual(
			mapped.get("onTimeOrders"),
			lowerBetter[0],
			"onTimeOrders must carry the opposite polarity to the lower-is-better KPIs",
		);
	}
});

test("comparison-view: rising deltas read danger except onTimeOrders", () => {
	const markup = renderComparison(stateOf(LEAN_SCHEDULE, BUSY_SCHEDULE));
	assertTone(markup, "Makespan", 460, "text-danger");
	assertTone(markup, "Overtime", 40, "text-danger");
	assertTone(markup, "Paint changes", 2, "text-danger");
	assertTone(markup, "Late orders", 1, "text-danger");
	assertTone(markup, "On time", 3, "text-ok");
});

test("comparison-view: falling deltas read ok except onTimeOrders", () => {
	const markup = renderComparison(stateOf(BUSY_SCHEDULE, LEAN_SCHEDULE));
	assertTone(markup, "Makespan", -460, "text-ok");
	assertTone(markup, "Overtime", -40, "text-ok");
	assertTone(markup, "Paint changes", -2, "text-ok");
	assertTone(markup, "Late orders", -1, "text-ok");
	assertTone(markup, "On time", -3, "text-danger");
});

test("comparison-view: zero deltas stay muted", () => {
	const markup = renderComparison(stateOf(BUSY_SCHEDULE, BUSY_SCHEDULE));
	const row = metricRowMarkup(markup);
	assert.ok(
		!row.includes("text-ok") && !row.includes("text-danger"),
		"an unchanged scenario must not colour any delta",
	);
	for (const label of KPI_LABELS) {
		const classes = deltaClasses(markup, label, 0);
		assert.ok(
			classes.split(/\s+/).includes("text-fg-muted"),
			`${label} zero delta must render text-fg-muted, got "${classes}"`,
		);
	}
});

test("comparison-view: no en-dash or em-dash anywhere in the file", () => {
	assert.ok(
		!comparisonSource.includes(EN_DASH),
		`comparison-view must not contain an en-dash (${EN_DASH})`,
	);
	assert.ok(
		!comparisonSource.includes(EM_DASH),
		`comparison-view must not contain an em-dash (${EM_DASH})`,
	);
	const markup = renderComparison(stateOf(LEAN_SCHEDULE, BUSY_SCHEDULE));
	assert.ok(
		!markup.includes(EN_DASH) && !markup.includes(EM_DASH),
		"rendered comparison copy must use ASCII hyphens for placement ranges",
	);
	assert.match(
		markup,
		/\d+-\d+/,
		"placement ranges must render as {start}-{end}",
	);
});

test("comparison-view: no dark: variant and no island-kicker", () => {
	for (const banned of ["island-kicker", "island-shell", "dark:"]) {
		assert.ok(
			!comparisonSource.includes(banned),
			`comparison-view must not contain "${banned}"`,
		);
	}
});

test("comparison-view: grids declare a < md single-column fallback", () => {
	const grids = classLists(comparisonSource).filter((list) =>
		list.split(/\s+/).includes("grid"),
	);
	assert.ok(grids.length > 0, "comparison-view must declare grid containers");
	for (const list of grids) {
		assert.ok(
			list.split(/\s+/).includes("grid-cols-1"),
			`every multi-column grid must declare grid-cols-1 in the same className, got "${list}"`,
		);
	}
	const twoColumn = grids.find((list) => /(?:md|lg|xl):grid-cols-2/.test(list));
	assert.ok(
		twoColumn,
		`the changes / constraint diff must stay two-column above the fallback, saw: ${JSON.stringify(grids)}`,
	);
});

/* ------------------------------------------------------------------ *
 * domain contract the restyle must not have absorbed
 * ------------------------------------------------------------------ */

test("domain: diff.ts keeps delta as the raw after - before", () => {
	const diffSource = readSource("src/domain/diff.ts");
	assert.ok(
		diffSource.includes("after - before"),
		"diff.ts must keep the raw `after - before` delta definition",
	);
	assert.ok(
		!/text-(?:ok|danger|warn)/.test(diffSource),
		"presentation polarity belongs in comparison-view, not in the domain diff",
	);

	const comparison = diffAgainstBaseline(
		{
			id: "sandbox-1",
			label: "Verify scenario",
			status: "draft",
			branchedFromRevision: 1,
			schedule: BUSY_SCHEDULE,
		},
		{ number: 1, schedule: LEAN_SCHEDULE },
		seedCatalog(),
	);
	const before = computeKpis(LEAN_SCHEDULE, seedCatalog());
	const after = computeKpis(BUSY_SCHEDULE, seedCatalog());
	for (const key of KPI_KEYS) {
		const metric = comparison.kpis[key];
		assert.equal(metric.before, before[key], `${key}.before must be unsigned`);
		assert.equal(metric.after, after[key], `${key}.after must be unsigned`);
		assert.equal(
			metric.delta,
			after[key] - before[key],
			`${key}.delta must stay after - before, not a polarity-adjusted value`,
		);
	}
});

test("domain: kpi.ts exports computeKpis and kpi-panel consumes it", () => {
	const kpiSource = readSource("src/domain/kpi.ts");
	assert.match(
		kpiSource,
		/export\s+function\s+computeKpis\s*\(/,
		"kpi.ts must keep exporting computeKpis",
	);
	assert.equal(
		typeof computeKpis,
		"function",
		"computeKpis must be importable from the domain layer",
	);
	assert.match(
		kpiPanelSource,
		/import\s*\{\s*computeKpis\s*\}\s*from\s*"[^"]*domain\/kpi"/,
		"kpi-panel must source its numbers from src/domain/kpi",
	);
});

test("components: the visual layer never imports state or webmcp", () => {
	for (const [path, source] of [
		[KPI_PANEL_PATH, kpiPanelSource],
		[COMPARISON_PATH, comparisonSource],
	] as const) {
		const specifiers = Array.from(
			source.matchAll(/(?:from\s*|import\(\s*)"([^"]+)"/g),
		).map((match) => match[1]);
		const offenders = specifiers.filter((specifier) =>
			/(?:^|\/)(?:state|webmcp)(?:\/|$)/.test(specifier),
		);
		assert.deepEqual(
			offenders,
			[],
			`${path} is presentation only and must not import from src/state or src/webmcp: ${offenders.join(", ")}`,
		);
	}
});

await run("visual-metrics");
