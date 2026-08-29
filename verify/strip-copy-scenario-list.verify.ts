/**
 * Locks the helper-copy strip on the /scenarios surface.
 *
 * The scenario list dropped four blocks of explanatory prose. Only one of them
 * survives, and only as the `title` of the create heading. Everything the page
 * still has to state out loud -- the review and limit warnings, the scenario
 * count, the empty state and its escape hatch -- must stay visible text.
 *
 *   npx tsx verify/strip-copy-scenario-list.verify.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const scenarioListPath = join(repoRoot, "src/components/scenario-list.tsx");
const scenarioList = readFileSync(scenarioListPath, "utf8");

/** Source with newlines and runs of whitespace flattened to single spaces. */
const flat = scenarioList.replace(/\s+/g, " ");

/** The tooltip copy that survived, moved off the page and onto an attribute. */
const CREATE_TOOLTIP =
	"Start from the current committed schedule. The catalog stays fixed " +
	"while each draft remains isolated.";

// --- deleted visible copy stays deleted -----------------------------------

test("header: the scheduling-drafts helper paragraph is gone", () => {
	for (const fragment of [
		"Keep independent scheduling drafts separate from the committed",
		"Open one scenario in the workspace when you are ready to edit it.",
	]) {
		assert.equal(
			flat.includes(fragment.replace(/\s+/g, " ")),
			false,
			`the header helper copy must stay deleted: "${fragment}"`,
		);
	}
	const headerStart = scenarioList.indexOf("<header");
	assert.ok(headerStart > 0, "scenario-list.tsx renders a <header>");
	const headerEnd = scenarioList.indexOf("</header>", headerStart);
	assert.ok(headerEnd > headerStart, "the <header> is closed");
	const header = scenarioList.slice(headerStart, headerEnd);
	assert.equal(
		/<p\b[\s\S]*<\/p>[\s\S]*<h1\b/.test(header) ||
			/<h1\b[\s\S]*<\/h1>[\s\S]*<p\b/.test(header),
		true,
		"the header keeps its kicker paragraph above the title",
	);
	assert.equal(
		(header.match(/<p\b/g) ?? []).length,
		1,
		"the header keeps only the TAKT / SHIFT kicker, no helper paragraph",
	);
	assert.ok(
		header.includes("TAKT / SHIFT"),
		"the surviving header paragraph is the kicker",
	);
	assert.ok(
		header.includes("Scenario workspace"),
		"the header title is unchanged",
	);
});

test("create form: the helper paragraph under the heading is gone", () => {
	const formStart = scenarioList.indexOf('id="create-scenario-form"');
	assert.ok(formStart > 0, "the create form is still identified for anchoring");
	const formEnd = scenarioList.indexOf("</form>", formStart);
	assert.ok(formEnd > formStart, "the create form is closed");
	const form = scenarioList.slice(formStart, formEnd);
	const headingEnd = form.indexOf("</h2>");
	assert.ok(headingEnd > 0, "the create form keeps its <h2>");
	const beforeInputs = form.slice(headingEnd, form.indexOf("<label"));
	assert.equal(
		/<p\b/.test(beforeInputs),
		false,
		"no helper paragraph may sit between the create heading and its inputs",
	);
});

test("create form: the tooltip copy is only an attribute, never rendered text", () => {
	const occurrences = flat.split(CREATE_TOOLTIP).length - 1;
	assert.equal(
		occurrences,
		1,
		`the create helper sentence appears exactly once, got ${occurrences}`,
	);
	assert.ok(
		flat.includes(`title="${CREATE_TOOLTIP}"`),
		"the surviving copy must be a title attribute, not visible prose",
	);
	assert.equal(
		/>\s*Start from the current committed schedule/.test(scenarioList),
		false,
		"the tooltip copy must not also be rendered as element text",
	);
});

test("idle: the `retain up to` line is gone", () => {
	for (const pattern of [
		/You can retain up to/,
		/retain up to \$\{MAX_SCENARIOS\}/,
	]) {
		assert.equal(
			pattern.test(scenarioList),
			false,
			`the idle retain line must stay deleted (${pattern.source})`,
		);
	}
});

test("empty state: the isolated-draft helper line is gone", () => {
	assert.equal(
		flat.includes("Create a scenario to make an isolated schedule draft."),
		false,
		"the empty-state helper copy must stay deleted",
	);
	const emptyStart = scenarioList.indexOf("No scenarios yet");
	assert.ok(emptyStart > 0, "the empty state still exists");
	const anchorStart = scenarioList.indexOf("<a", emptyStart);
	assert.ok(anchorStart > emptyStart, "the empty state still offers a link");
	assert.equal(
		/<p\b/.test(scenarioList.slice(emptyStart, anchorStart)),
		false,
		"no paragraph may sit between the empty-state heading and its link",
	);
});

// --- the surviving heading and its tooltip --------------------------------

test("create form: the h2 keeps the title attribute and its exact copy", () => {
	const headingStart = scenarioList.indexOf("<h2");
	assert.ok(headingStart > 0, "scenario-list.tsx renders an <h2>");
	const headingEnd = scenarioList.indexOf("</h2>", headingStart);
	const heading = scenarioList.slice(headingStart, headingEnd + "</h2>".length);
	const flatHeading = heading.replace(/\s+/g, " ");
	assert.ok(
		/>\s*Create a scenario\s*</.test(heading),
		`the first <h2> is still "Create a scenario", got: ${flatHeading}`,
	);
	assert.ok(
		flatHeading.includes(`title="${CREATE_TOOLTIP}"`),
		`the create heading must carry the tooltip, got: ${flatHeading}`,
	);
	assert.ok(
		/className="[^"]*text-xl font-semibold text-fg[^"]*"/.test(heading),
		`the create heading keeps its class, got: ${flatHeading}`,
	);
});

test("title: the tooltip is the only one, and no tooltip component appeared", () => {
	const titles = [...scenarioList.matchAll(/\btitle=/g)];
	assert.equal(
		titles.length,
		1,
		`scenario-list.tsx carries exactly one title attribute, got ${titles.length}`,
	);
	for (const pattern of [
		/\bTooltip\b/,
		/data-tooltip/,
		/aria-describedby/,
		/react-tooltip|@radix-ui/,
	]) {
		assert.equal(
			pattern.test(scenarioList),
			false,
			`no tooltip machinery may be introduced (${pattern.source})`,
		);
	}
	assert.equal(
		/title=\{/.test(scenarioList),
		false,
		"the tooltip is a literal string, not an expression",
	);
});

// --- copy that had to survive ---------------------------------------------

test("gated helper: the inReview and atLimit lines still render", () => {
	assert.ok(
		flat.includes(
			'"Scenario changes are disabled while a scenario is awaiting review."',
		),
		"the in-review helper line must survive",
	);
	assert.ok(
		/`Scenario limit reached: \$\{MAX_SCENARIOS\} scenarios maximum\.`/.test(
			scenarioList,
		),
		"the at-limit helper line must survive and interpolate MAX_SCENARIOS",
	);
	assert.ok(
		/\{\(inReview \|\| atLimit\) && \(/.test(flat),
		"the surviving helper paragraph renders only while in review or at the limit",
	);
	const guardStart = flat.indexOf("{(inReview || atLimit) && (");
	const helper = flat.slice(guardStart, flat.indexOf("</form>", guardStart));
	assert.ok(
		/inReview\s*\?/.test(helper),
		`the guarded block still branches on inReview, got: ${helper}`,
	);
	assert.equal(
		/:\s*`You can retain/.test(helper),
		false,
		"the idle branch must not come back as the fallback",
	);
});

test("limits: MAX_SCENARIOS is still the only source of the number", () => {
	assert.ok(
		/import\s*\{[^}]*\bMAX_SCENARIOS\b[^}]*\}\s*from/.test(scenarioList),
		"MAX_SCENARIOS is imported from the domain, never redefined",
	);
	assert.ok(
		/const atLimit = state\.scenarios\.length >= MAX_SCENARIOS;/.test(
			scenarioList,
		),
		"the limit gate still derives from MAX_SCENARIOS",
	);
	assert.equal(
		/\b(?:up to|maximum of|limit of)\s+\d+\b/.test(scenarioList),
		false,
		"the scenario limit is never written as a literal number",
	);
});

test("count: the `n of MAX available` line survives with its mono numerals", () => {
	const countStart = scenarioList.indexOf("Your scenarios");
	assert.ok(countStart > 0, "the scenarios section keeps its heading");
	const countEnd = scenarioList.indexOf("state.scenarios.length === 0");
	assert.ok(countEnd > countStart, "the count sits above the empty-state test");
	const count = scenarioList
		.slice(countStart, countEnd)
		.replace(/\s+/g, " ");
	assert.ok(
		count.includes("{state.scenarios.length}"),
		`the live scenario count must still render, got: ${count}`,
	);
	assert.ok(
		count.includes("{MAX_SCENARIOS}"),
		`the ceiling must still render from MAX_SCENARIOS, got: ${count}`,
	);
	assert.ok(
		/\bof\b[\s\S]*available/.test(count),
		`the "n of MAX available" phrasing survives, got: ${count}`,
	);
	assert.equal(
		(count.match(/font-mono tabular-nums/g) ?? []).length,
		2,
		"both numerals keep the mono tabular treatment",
	);
});

test("empty state: the heading and the create-form jump link survive", () => {
	assert.ok(
		/<h3[^>]*>\s*No scenarios yet\s*<\/h3>/.test(scenarioList),
		'"No scenarios yet" must still be the empty-state heading',
	);
	const emptyStart = scenarioList.indexOf("No scenarios yet");
	const empty = scenarioList
		.slice(emptyStart, scenarioList.indexOf("</div>", emptyStart))
		.replace(/\s+/g, " ");
	assert.ok(
		empty.includes("Jump to the create form"),
		`the empty state keeps its escape hatch, got: ${empty}`,
	);
	assert.ok(
		empty.includes('href="#create-scenario-form"'),
		`the jump link still targets the create form anchor, got: ${empty}`,
	);
	assert.ok(
		scenarioList.includes('id="create-scenario-form"'),
		"the create form still carries the anchor the jump link targets",
	);
});

test("status copy: the in-review banner and its workspace link survive", () => {
	assert.ok(
		flat.includes("A scenario is awaiting human review."),
		"the in-review banner copy must survive",
	);
	assert.ok(
		flat.includes("Open workspace"),
		"the banner keeps its link into the workspace",
	);
	assert.ok(
		flat.includes("Your session expired. Sign in to save further changes."),
		"the session-expiry banner copy must survive",
	);
});

test("strip: no visible helper paragraph was replaced by a hidden one", () => {
	for (const pattern of [/\bsr-only\b/, /\binvisible\b/, /visibility-hidden/]) {
		assert.equal(
			pattern.test(scenarioList),
			false,
			`deleted copy must not reappear visually hidden (${pattern.source})`,
		);
	}
	// kicker, gated helper, count, scenario id, scenario label, branched-from.
	// The three stripped helper paragraphs are not among them.
	const paragraphs = [...scenarioList.matchAll(/<p\b/g)];
	assert.equal(
		paragraphs.length,
		6,
		`scenario-list.tsx keeps exactly six paragraphs; got ${paragraphs.length}`,
	);
});

await run("strip-copy-scenario-list");
