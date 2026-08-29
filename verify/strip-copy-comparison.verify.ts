/**
 * Locks the stripped helper copy in the comparison view.
 *
 * The constraint-OK banner used to spell out its own rule in visible text
 * ("Valid candidate: protected placements are locked and overtime is within
 * the 360-minute cap."). That sentence is now a `title` on the same <p>, and
 * the visible label is just "Valid candidate". These checks keep the deleted
 * sentence deleted, keep the title where it was put, and keep the surrounding
 * facts (counts, statuses, empty state, violation copy) intact.
 *
 * Run with `npx tsx verify/strip-copy-comparison.verify.ts`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ComparisonView } from "#/components/comparison-view";
import { baselineSchedule } from "#/domain/fixture";
import type { Revision, Schedule } from "#/domain/types";
import { run, test } from "./harness";
import { clone, draftScenario, seedCatalog, withPlacement } from "./support";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const COMPARISON_PATH = "src/components/comparison-view.tsx";
const source = readFileSync(join(repoRoot, COMPARISON_PATH), "utf8");

const OK_TITLE =
	"protected placements are locked and overtime is within the 360-minute cap";
const EMPTY_CHANGES = "No order-level changes from the committed revision.";

function baselineRevision(): Revision {
	return { number: 1, schedule: clone(baselineSchedule) };
}

function render(schedule: Schedule): string {
	return renderToStaticMarkup(
		createElement(ComparisonView, {
			scenario: draftScenario(schedule),
			baseline: baselineRevision(),
			catalog: seedCatalog(),
		}),
	);
}

/** Baseline against baseline: no changes, no violations. */
function okMarkup(): string {
	return render(clone(baselineSchedule));
}

/** Moving the protected order trips PROTECTED_ORDER_MOVED. */
function violatingMarkup(): string {
	return render({
		placements: withPlacement(
			clone(baselineSchedule).placements,
			"DOT-104",
			{ machineId: "LINE-C", startMinute: 900 },
		),
	});
}

/** The opening tag of the constraint-OK <p>, i.e. the one carrying border-ok. */
function okParagraphTag(): string {
	const tags = Array.from(source.matchAll(/<p\b[^>]*>/gs)).map(
		(match) => match[0],
	);
	const okTags = tags.filter((tag) => tag.includes("border-ok"));
	assert.equal(
		okTags.length,
		1,
		`expected exactly one constraint-OK <p> (border-ok), got ${okTags.length}`,
	);
	return okTags[0];
}

/* ------------------------------------------------------------------ *
 * the deleted sentence stays deleted
 * ------------------------------------------------------------------ */

test("comparison-view: visible constraint-OK text is exactly \"Valid candidate\"", () => {
	assert.ok(
		source.includes("<span>Valid candidate</span>"),
		"the constraint-OK banner must render <span>Valid candidate</span>",
	);
	assert.ok(
		!source.includes("Valid candidate:"),
		"the trailing \"Valid candidate:\" sentence must stay deleted",
	);
	const markup = okMarkup();
	assert.ok(
		markup.includes("<span>Valid candidate</span>"),
		"the rendered banner must show the bare \"Valid candidate\" label",
	);
	assert.equal(
		markup.includes("Valid candidate:"),
		false,
		"the rendered banner must not restate the rule in visible text",
	);
});

test("comparison-view: the inline <span>360</span> markup is gone", () => {
	assert.ok(
		!/<span[^>]*>\s*360\s*<\/span>/.test(source),
		"the inline 360 <span> must stay deleted from the constraint sentence",
	);
	assert.ok(
		!source.includes("-minute cap."),
		"the \"-minute cap.\" sentence fragment must stay deleted",
	);
	const markup = okMarkup();
	assert.ok(
		!/<span[^>]*>\s*360\s*<\/span>/.test(markup),
		"no 360 span may render inside the constraint-OK banner",
	);
	assert.ok(
		!markup.includes(">360<"),
		"360 must not surface as visible banner text",
	);
});

/* ------------------------------------------------------------------ *
 * the title moved onto the surviving element, and only there
 * ------------------------------------------------------------------ */

test("comparison-view: the OK <p> carries the rule as a title attribute", () => {
	const tag = okParagraphTag();
	assert.ok(
		tag.includes(`title="${OK_TITLE}"`),
		`the constraint-OK <p> must carry title="${OK_TITLE}", got: ${tag}`,
	);
	const markup = okMarkup();
	assert.ok(
		markup.includes(`title="${OK_TITLE}"`),
		"the rendered constraint-OK banner must expose the rule as a title",
	);
	assert.match(
		markup,
		new RegExp(`<p[^>]*border-ok[^>]*title="${OK_TITLE}"[^>]*>`),
		"the title must sit on the border-ok paragraph itself",
	);
});

test("comparison-view: no tooltip component and no extra title= usage", () => {
	const titles = Array.from(source.matchAll(/\btitle=/g));
	assert.equal(
		titles.length,
		1,
		`comparison-view must carry exactly one title= attribute, got ${titles.length}`,
	);
	assert.ok(
		!/Tooltip/i.test(source),
		"no tooltip component may be introduced for this copy",
	);
	assert.ok(
		!source.includes("aria-describedby"),
		"the stripped copy stays a plain title, not a described-by relationship",
	);
});

/* ------------------------------------------------------------------ *
 * facts that were supposed to survive
 * ------------------------------------------------------------------ */

test("comparison-view: the empty-changes sentence survives", () => {
	assert.ok(
		source.includes(EMPTY_CHANGES),
		`"${EMPTY_CHANGES}" must stay in the source`,
	);
	const markup = okMarkup();
	assert.ok(
		markup.includes(EMPTY_CHANGES),
		"an unchanged scenario must still explain that nothing changed",
	);
	assert.ok(
		markup.includes("Order changes"),
		"the \"Order changes\" heading must survive",
	);
	assert.ok(
		markup.includes("(0)"),
		"the order-change count must still render, and read 0 here",
	);
});

test("comparison-view: revision and constraint-check chrome survives", () => {
	const markup = okMarkup();
	assert.ok(
		markup.includes("Branched from revision"),
		"the branched-from-revision line must survive",
	);
	assert.match(
		markup,
		/Branched from revision[\s\S]{0,120}>1</,
		"the branched-from revision number must still render",
	);
	assert.ok(
		markup.includes("Constraint check"),
		"the \"Constraint check\" heading must survive",
	);
	for (const label of [
		"Makespan",
		"Overtime",
		"Paint changes",
		"Late orders",
		"On time",
	]) {
		assert.ok(
			markup.includes(`>${label}<`),
			`the ${label} KPI label must survive the copy strip`,
		);
	}
});

test("comparison-view: violation copy is untouched by the strip", () => {
	const markup = violatingMarkup();
	assert.ok(
		!markup.includes("Valid candidate"),
		"a violating scenario must not render the OK banner",
	);
	assert.ok(
		!markup.includes(`title="${OK_TITLE}"`),
		"the OK title belongs to the OK branch only",
	);
	assert.ok(
		markup.includes("PROTECTED_ORDER_MOVED"),
		"violation codes must still render verbatim",
	);
	assert.ok(
		markup.includes(
			"Protected order DOT-104 must keep its machine, start time, and sequence position.",
		),
		"violation messages must still render in full",
	);
});

await run("strip-copy-comparison");
