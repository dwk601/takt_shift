/**
 * Copy guard for the stripped KPI panel helper line.
 *
 * The panel used to carry a muted "Integer minutes . calculated live" caption
 * beside its heading. That sentence was deleted on purpose, and it must not
 * come back - not as visible text, and not smuggled back in as a `title=`
 * tooltip. What the strip was never allowed to take with it: the "Operating
 * KPIs" heading, the five metric labels, their numbers, and the unit suffixes
 * that make those numbers readable.
 *
 * Run with `npx tsx verify/strip-copy-kpi.verify.ts`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KpiPanel } from "#/components/kpi-panel";
import { baselineSchedule } from "#/domain/fixture";
import { computeKpis } from "#/domain/kpi";
import { run, test } from "./harness";
import { clone, seedCatalog } from "./support";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const KPI_PANEL_PATH = "src/components/kpi-panel.tsx";
const kpiPanelSource = readFileSync(join(repoRoot, KPI_PANEL_PATH), "utf8");

const MIDDLE_DOT = "\u00b7";

/** The exact caption that was removed, plus the fragments it was built from. */
const STRIPPED_COPY = [
	`Integer minutes ${MIDDLE_DOT} calculated live`,
	"Integer minutes",
	"calculated live",
] as const;

const markup = renderToStaticMarkup(
	createElement(KpiPanel, {
		schedule: clone(baselineSchedule),
		catalog: seedCatalog(),
	}),
);

/** Strip tags so text assertions cannot be satisfied by class names or attrs. */
function visibleText(html: string): string {
	return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
}

const visible = visibleText(markup);

/** How many times `pattern` matches, so "none added" is an exact count. */
function countMatches(source: string, pattern: RegExp): number {
	return Array.from(source.matchAll(pattern)).length;
}

/**
 * The implementer added no tooltip affordance to this panel, so every count
 * below is zero. Counting rather than testing a boolean keeps the failure
 * message honest if one ever appears.
 */
const TOOLTIP_AFFORDANCES = [
	["title=", /\btitle\s*=/g],
	["data-tooltip", /\bdata-tooltip\b/g],
	['role="tooltip"', /\brole\s*=\s*["']tooltip["']/g],
	["<Tooltip>", /<\/?Tooltip\b/g],
	["Tooltip import", /\bimport\b[^;]*\bTooltip\b/g],
] as const;

test("kpi-panel: the stripped helper caption is gone from the source", () => {
	for (const copy of STRIPPED_COPY) {
		assert.equal(
			kpiPanelSource.includes(copy),
			false,
			`${KPI_PANEL_PATH} must not reintroduce the deleted copy "${copy}"`,
		);
	}
});

test("kpi-panel: the stripped helper caption renders nowhere", () => {
	for (const copy of STRIPPED_COPY) {
		assert.equal(
			markup.includes(copy),
			false,
			`the rendered KPI panel must not contain "${copy}"`,
		);
	}
	assert.equal(
		markup.includes(MIDDLE_DOT),
		false,
		"the middle-dot separator belonged to the deleted caption",
	);
});

test("kpi-panel: exactly zero title= attributes in source and render", () => {
	assert.equal(
		countMatches(kpiPanelSource, /\btitle\s*=/g),
		0,
		`${KPI_PANEL_PATH} must not add a title= tooltip in place of the deleted copy`,
	);
	assert.equal(
		countMatches(markup, /\stitle\s*=/g),
		0,
		"the rendered KPI panel must not emit a title attribute",
	);
});

test("kpi-panel: no tooltip affordance replaced the deleted caption", () => {
	for (const [name, pattern] of TOOLTIP_AFFORDANCES) {
		assert.equal(
			countMatches(kpiPanelSource, pattern),
			0,
			`${KPI_PANEL_PATH} must not reintroduce the caption as ${name}`,
		);
	}
	for (const rendered of [/\stitle\s*=/g, /data-tooltip/g, /role="tooltip"/g]) {
		assert.equal(
			countMatches(markup, rendered),
			0,
			`the rendered KPI panel must not emit ${rendered.source}`,
		);
	}
});

test("kpi-panel: the Operating KPIs heading survives as an h2", () => {
	assert.match(
		kpiPanelSource,
		/<h2[^>]*>Operating KPIs<\/h2>/,
		`${KPI_PANEL_PATH} must keep the "Operating KPIs" heading as an h2`,
	);
	assert.match(
		markup,
		/<h2[^>]*>Operating KPIs<\/h2>/,
		"the rendered KPI panel must still show the Operating KPIs heading",
	);
});

test("kpi-panel: every metric keeps its unit suffix", () => {
	for (const [label, suffix] of [
		["Makespan", "min"],
		["Overtime", "min"],
		["Paint changes", "changes"],
		["Late orders", "orders"],
		["On time", "orders"],
	] as const) {
		const pair = new RegExp(
			`label="${label}"[\\s\\S]{0,120}?suffix="${suffix}"`,
		);
		assert.match(kpiPanelSource, pair, `${label} must keep suffix="${suffix}"`);
	}
	for (const suffix of ["min", "changes", "orders"]) {
		assert.match(
			markup,
			new RegExp(`<span[^>]*>${suffix}</span>`),
			`the rendered KPI panel must still print the "${suffix}" suffix`,
		);
	}
});

test("kpi-panel: the five labels and their computed numbers still render", () => {
	const kpis = computeKpis(clone(baselineSchedule), seedCatalog());
	for (const [label, value] of [
		["Makespan", kpis.makespanMinutes],
		["Overtime", kpis.overtimeMinutes],
		["Paint changes", kpis.paintChanges],
		["Late orders", kpis.lateOrders],
		["On time", kpis.onTimeOrders],
	] as const) {
		assert.ok(
			markup.includes(`>${label}<`),
			`the "${label}" label must survive the copy strip`,
		);
		const start = visible.indexOf(label);
		assert.notEqual(start, -1, `"${label}" must appear in the visible text`);
		assert.ok(
			visible.slice(start, start + 40).includes(String(value)),
			`${label} must still render its computed value ${value}`,
		);
	}
});

await run("strip-copy-kpi");
