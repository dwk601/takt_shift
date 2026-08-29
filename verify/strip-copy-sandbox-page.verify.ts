/**
 * Locks the stripped helper copy on the sandbox page.
 *
 * Three explanatory sentences were removed from src/components/sandbox-page.tsx
 * because they restated what the surrounding controls already say:
 *
 *   1. the hero paragraph under "A safe place to tune the line."
 *   2. the "Choose a draft ..." line in the no-scenario empty state
 *   3. the boundExhausted helper paragraph under the optimizer outcome
 *
 * (3) is the only one that carried information, so it survives as a `title`
 * on the outcome paragraph itself, gated on the same flag it always was.
 * Everything the copy edit was meant to keep - the status block, the empty
 * state heading and its link, and both optimizer outcome sentences - must
 * still be there. These are source-text checks; the page is not rendered.
 *
 *   npx tsx verify/strip-copy-sandbox-page.verify.ts
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const PAGE = "src/components/sandbox-page.tsx";

function read(relativePath: string): string {
	return readFileSync(join(repoRoot, relativePath), "utf8");
}

const page = read(PAGE);

/**
 * The opening tag of the first `<name ...>` at or after `from`, brace- and
 * quote-aware so a `{ ... }` prop or a `>` inside a string cannot be mistaken
 * for the end of the tag.
 */
function openTag(source: string, name: string, from = 0): string {
	const start = source.indexOf(`<${name}`, from);
	assert.ok(start >= 0, `expected a <${name}> element`);
	let depth = 0;
	let quote: string | null = null;
	for (let index = start; index < source.length; index += 1) {
		const char = source[index];
		if (quote) {
			if (char === quote) quote = null;
			continue;
		}
		if (char === '"' || char === "'" || char === "`") quote = char;
		else if (char === "{") depth += 1;
		else if (char === "}") depth -= 1;
		else if (char === ">" && depth === 0) return source.slice(start, index + 1);
	}
	throw new Error(`unterminated <${name}> tag`);
}

/** The `<name> ... </name>` span, starting at the first `<name`. */
function element(source: string, name: string): string {
	const start = source.indexOf(`<${name}`);
	assert.ok(start >= 0, `${PAGE} must render a <${name}>`);
	const close = source.indexOf(`</${name}>`, start);
	assert.ok(close > start, `${PAGE} must close its <${name}>`);
	return source.slice(start, close + `</${name}>`.length);
}

/** The two arms of `{scenario ? ( ... ) : ( ... )}` inside <main>. */
function branches(): { active: string; fallback: string } {
	const start = page.indexOf("{scenario ? (");
	assert.ok(start >= 0, `${PAGE} must branch on an active scenario`);
	const split = page.indexOf(") : (", start);
	assert.ok(split > start, `${PAGE} must keep a no-scenario fallback`);
	const mainClose = page.lastIndexOf("</main>");
	assert.ok(mainClose > split, `${PAGE} must close its <main>`);
	return {
		active: page.slice(start, split),
		fallback: page.slice(split, mainClose),
	};
}

/** The `{lastOptimization && ( ... )}` outcome section. */
function outcomeSection(): string {
	const start = page.indexOf("{lastOptimization && (");
	assert.ok(start >= 0, `${PAGE} must still render the optimizer outcome`);
	const close = page.indexOf("</section>", start);
	assert.ok(close > start, "the optimizer outcome section must close");
	return page.slice(start, close + "</section>".length);
}

/** Every .ts/.tsx file under src/, so deleted copy cannot just move house. */
function sourceFiles(directory: string): string[] {
	const absolute = join(repoRoot, directory);
	return readdirSync(absolute).flatMap((entry) => {
		const relative = `${directory}/${entry}`;
		if (statSync(join(repoRoot, relative)).isDirectory())
			return sourceFiles(relative);
		return [".ts", ".tsx"].includes(extname(entry)) ? [relative] : [];
	});
}

const DELETED_COPY: [string, string][] = [
	["Inspect the synthetic paint cell", "the hero helper paragraph"],
	[
		"Choose a draft from the scenario workspace",
		"the empty-state helper paragraph",
	],
];

const OUTCOME_SENTENCES = [
	"Optimizer found a feasible improvement.",
	"Optimizer found no feasible improvement; the draft is unchanged.",
];

const BOUND_EXHAUSTED_COPY =
	"The bounded search stopped after reaching its candidate limit.";

/* ------------------------------------------------------------------ *
 * What was deleted stays deleted.
 * ------------------------------------------------------------------ */

test("copy: the stripped helper sentences are gone from the sandbox page", () => {
	for (const [sentence, what] of DELETED_COPY) {
		assert.equal(
			page.includes(sentence),
			false,
			`${what} was removed; "${sentence}" must not come back to ${PAGE}`,
		);
	}
});

test("copy: the stripped sentences did not move into another component", () => {
	for (const [sentence, what] of DELETED_COPY) {
		const owners = sourceFiles("src").filter((file) =>
			read(file).includes(sentence),
		);
		assert.deepEqual(
			owners,
			[],
			`${what} was deleted, not relocated; found "${sentence}" in ${owners.join(", ")}`,
		);
	}
});

test("copy: the header dropped its paragraph but kept the title", () => {
	const header = element(page, "header");
	assert.ok(
		header.includes("A safe place to tune the line."),
		"the header keeps its <h1>",
	);
	assert.equal(
		header.includes("Inspect the synthetic paint cell"),
		false,
		"the hero helper paragraph must not return to the header",
	);
	// The title block is the <div> that owns the kicker and the <h1>; the
	// status block is the next <div>. Nothing may sit between them any more.
	const afterHeading = header.slice(
		header.indexOf("</h1>") + "</h1>".length,
		header.indexOf("<div", header.indexOf("</h1>")),
	);
	assert.equal(
		/<p\b/.test(afterHeading),
		false,
		`no paragraph may follow the <h1> in the title block, got: ${afterHeading.trim()}`,
	);
});

test("copy: the boundExhausted helper paragraph is gone", () => {
	const outcome = outcomeSection();
	assert.equal(
		/lastOptimization\.boundExhausted\s*&&/.test(page),
		false,
		"the boundExhausted paragraph was a conditional render; that branch must be gone",
	);
	assert.equal(
		(outcome.match(/<p\b/g) ?? []).length,
		1,
		`the outcome section renders exactly one paragraph, got: ${outcome.trim()}`,
	);
	assert.equal(
		(page.match(new RegExp(BOUND_EXHAUSTED_COPY.replace(/\./g, "\\."), "g")) ??
			[]).length,
		1,
		"the bounded-search sentence survives once, as a title, never as visible copy",
	);
});

/* ------------------------------------------------------------------ *
 * What survives, survives exactly.
 * ------------------------------------------------------------------ */

test("copy: the optimizer outcome sentences both survive", () => {
	const outcome = outcomeSection();
	for (const sentence of OUTCOME_SENTENCES) {
		assert.ok(
			outcome.includes(`"${sentence}"`),
			`the optimizer outcome must still read "${sentence}", got: ${outcome.trim()}`,
		);
	}
	assert.ok(
		/lastOptimization\.improved\s*$/m.test(outcome) ||
			/\{lastOptimization\.improved/.test(outcome),
		`the two sentences stay selected by lastOptimization.improved, got: ${outcome.trim()}`,
	);
	assert.ok(
		/aria-live="polite"/.test(outcome),
		"the outcome stays a polite live region",
	);
});

test("copy: the outcome paragraph carries the bounded-search title", () => {
	const outcome = outcomeSection();
	const paragraph = openTag(outcome, "p");
	const title = paragraph.match(/title=(\{[\s\S]*?\})\s*(?:\n\s*)?>/);
	assert.ok(
		title,
		`the outcome paragraph must carry a title attribute, got: ${paragraph.trim()}`,
	);
	const expression = title[1].replace(/\s+/g, " ");
	assert.equal(
		expression,
		`{ lastOptimization.boundExhausted ? "${BOUND_EXHAUSTED_COPY}" : undefined }`,
		`the title must be gated on lastOptimization.boundExhausted and read exactly the removed sentence, got: ${expression}`,
	);
	assert.ok(
		/className="font-extrabold"/.test(paragraph),
		`the outcome paragraph keeps its weight, got: ${paragraph.trim()}`,
	);
});

test("copy: the title is the only tooltip the page introduces", () => {
	// The copy strip traded one paragraph for one native title. What this test
	// owns is that trade: no second title, and no tooltip machinery standing in
	// for the deleted paragraph. It deliberately says nothing about unrelated
	// APIs - aria-describedby, aria-label, aria-description, useState, useEffect
	// are all outside the copy-strip invariant and are none of its business.
	assert.equal(
		(page.match(/\btitle=/g) ?? []).length,
		1,
		`${PAGE} may carry exactly one title attribute; a second one is new tooltip surface`,
	);
	for (const [pattern, what] of [
		[/\bTooltip\b/, "a Tooltip component"],
		[/data-tooltip/, "a data-tooltip hook"],
		[/role="tooltip"/, 'a role="tooltip" node'],
	] as [RegExp, string][]) {
		assert.equal(
			pattern.test(page),
			false,
			`${PAGE} must not gain ${what}; the native title is the whole mechanism`,
		);
	}
});

test("copy: the header status block is untouched", () => {
	const header = element(page, "header");
	assert.ok(
		header.includes("Sandbox status"),
		"the header keeps its Sandbox status label",
	);
	assert.ok(
		/\{state\.status\.replace\("_", " "\)\}/.test(header),
		"the status block still renders the live status",
	);
	assert.ok(
		/revision/.test(header) && /\{state\.revision\}/.test(header),
		"the status block still renders the revision number",
	);
	assert.ok(
		header.includes("TAKT / SHIFT"),
		"the header keeps its kicker",
	);
});

test("copy: the empty state keeps its heading, its link and Controls", () => {
	const { fallback } = branches();
	const heading = element(fallback, "h2");
	assert.ok(
		heading.includes("No scenario selected"),
		`the empty state keeps "No scenario selected" as its <h2>, got: ${heading.trim()}`,
	);
	assert.equal(
		fallback.includes("Choose a draft from the scenario workspace"),
		false,
		"the empty-state helper paragraph must not come back",
	);
	assert.equal(
		(fallback.match(/<p\b/g) ?? []).length,
		0,
		`the empty state is a heading and a link, nothing else: ${fallback.trim()}`,
	);
	const link = openTag(fallback, "Link");
	assert.ok(
		/to="\/workspace\/scenarios"/.test(link),
		`the empty state still points at the scenario workspace, got: ${link.trim()}`,
	);
	assert.ok(
		fallback.includes("Open scenarios"),
		'the empty state link still reads "Open scenarios"',
	);
	assert.ok(
		/<Controls\s+onCommandResult=\{handleCommandResult\}/.test(fallback),
		"reset stays reachable with no active scenario",
	);
});

await run("strip-copy-sandbox-page");
