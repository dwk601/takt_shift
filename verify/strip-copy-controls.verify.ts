/**
 * Locks the stripped helper copy in controls.tsx.
 *
 * The "Every edit is a replayable command..." paragraph was deleted from the
 * visible surface and moved onto the `title` of the "Operate deliberately"
 * heading. This suite pins that: the sentence must not come back as rendered
 * text, it must survive as a title attribute on that one heading, and nothing
 * else about the control surface (labels, status gates, the reset escape
 * hatch) may drift while copy is being trimmed.
 *
 *   npx tsx verify/strip-copy-controls.verify.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const controls = readFileSync(
	join(repoRoot, "src/components/controls.tsx"),
	"utf8",
);

/** The helper sentence, exactly as it must appear inside the title. */
const HELPER_COPY =
	"Every edit is a replayable command. Review is a handoff; only the human approval action changes the committed revision.";

/** The `<h2 ...>` opening tag plus its text, or "" when absent. */
function headingBlock(source: string): string {
	const start = source.indexOf("<h2");
	if (start < 0) return "";
	const close = source.indexOf("</h2>", start);
	if (close < 0) return "";
	return source.slice(start, close + "</h2>".length);
}

const heading = headingBlock(controls);

// --- the deleted paragraph ------------------------------------------------

test("controls: the helper paragraph is gone from the visible copy", () => {
	assert.equal(
		/<p\b/.test(controls),
		false,
		"controls.tsx must not render a helper paragraph any more",
	);
	assert.equal(
		/Every edit is a replayable command\.\s*\n?\s*Review is a handoff/.test(
			controls.replace(/title="[^"]*"/g, ""),
		),
		false,
		"the helper sentence must not survive as rendered text",
	);
});

test("controls: the helper sentence exists exactly once, as an attribute", () => {
	const occurrences = controls.split(HELPER_COPY).length - 1;
	assert.equal(
		occurrences,
		1,
		"the helper sentence appears exactly once in controls.tsx",
	);
	const stripped = controls.replace(`title="${HELPER_COPY}"`, "");
	assert.equal(
		stripped.includes("replayable command"),
		false,
		"once the title is removed, no copy of the sentence is left behind",
	);
});

// --- the surviving heading ------------------------------------------------

test("controls: the Operate deliberately heading is still an <h2>", () => {
	assert.notEqual(heading, "", "controls.tsx renders an <h2>");
	assert.equal(
		(controls.match(/<h2\b/g) ?? []).length,
		1,
		"controls.tsx keeps exactly one heading",
	);
	const text = heading
		.slice(heading.indexOf(">") + 1, heading.indexOf("</h2>"))
		.replace(/\s+/g, " ")
		.trim();
	assert.equal(
		text,
		"Operate deliberately",
		"the heading text is unchanged by the copy strip",
	);
});

test("controls: the heading carries the helper sentence as its title", () => {
	assert.ok(
		heading.includes(`title="${HELPER_COPY}"`),
		`the <h2> must carry title="${HELPER_COPY}", got: ${heading.replace(/\s+/g, " ")}`,
	);
	assert.ok(
		/className="[^"]*text-xl[^"]*font-semibold[^"]*"/.test(heading),
		"the heading keeps its type scale and weight",
	);
});

test("controls: title is used only on that heading, and no tooltip was added", () => {
	assert.equal(
		(controls.match(/\btitle=/g) ?? []).length,
		1,
		"controls.tsx uses exactly one title attribute",
	);
	const titleIndex = controls.indexOf("title=");
	assert.ok(
		titleIndex > controls.indexOf("<h2") &&
			titleIndex < controls.indexOf("</h2>"),
		"the one title attribute sits on the heading, not on a button",
	);
	// Only tooltip machinery is in scope here. Unrelated APIs (useState,
	// useEffect, aria-describedby, aria-label) are not part of the copy-strip
	// invariant and must not be banned by it.
	for (const pattern of [
		/Tooltip/,
		/tooltip/,
		/data-tooltip/,
		/role="tooltip"/,
	]) {
		assert.equal(
			pattern.test(controls),
			false,
			`stripping copy must not introduce ${pattern} in controls.tsx`,
		);
	}
});

// --- facts that had to survive the strip -----------------------------------

test("controls: the four action labels and their order are untouched", () => {
	const labels = [
		...controls.matchAll(/type="button"\s*>([\s\S]*?)<\/button>/g),
	].map((match) => match[1].replace(/\s+/g, " ").trim());
	assert.deepEqual(labels, [
		"Optimize scenario",
		"Request human review",
		"Reject review",
		"Reset sandbox",
	]);
});

test("controls: the status-driven class hierarchy still branches on all three statuses", () => {
	for (const [name, status] of [
		["resetScenarioClass", "committed"],
		["optimizeScenarioClass", "draft"],
		["requestReviewClass", "draft"],
		["rejectReviewClass", "in_review"],
	] as [string, string][]) {
		assert.ok(
			new RegExp(
				`const ${name} =[\\s\\S]{0,120}?state\\.status === "${status}"`,
			).test(controls),
			`${name} must still be selected from the ${status} status`,
		);
	}
});

test("controls: the disabled gates and dispatched commands survived the strip", () => {
	for (const pattern of [
		/disabled=\{state\.status !== "draft"\}/,
		/disabled=\{state\.status !== "in_review"\}/,
		/disabled=\{state\.status === "in_review"\}/,
		/type: "optimize_scenario"/,
		/type: "request_review"/,
		/type: "reject_review"/,
		/type: "reset_sandbox"/,
	]) {
		assert.ok(pattern.test(controls), `controls.tsx must still match ${pattern}`);
	}
	assert.equal(
		(controls.match(/type: "reject_review"/g) ?? []).length,
		1,
		"reject_review is dispatched exactly once",
	);
	assert.ok(
		/reason: "Human requested changes"/.test(controls),
		"the reject reason string is not helper copy and must stay",
	);
});

test("controls: reset stays reachable with no active scenario", () => {
	assert.equal(
		(controls.match(/if \(!activeScenarioId\) return;/g) ?? []).length,
		2,
		"only the two scenario-scoped actions guard on an active scenario",
	);
	const resetStart = controls.indexOf('type: "reset_sandbox"');
	const resetButton = controls.lastIndexOf("<button", resetStart);
	assert.equal(
		controls.slice(resetButton, resetStart).includes("!activeScenarioId"),
		false,
		"reset must not require an active scenario",
	);
});

await run("strip-copy-controls");
