/**
 * Locks the stripped helper copy in approval-dialog.tsx.
 *
 * The explanatory sentences that used to render as visible body text were
 * demoted to `title=` hints on the surviving elements. These checks keep the
 * deleted sentences deleted, keep the hints attached to the named elements,
 * and keep the facts that were supposed to survive (KPI deltas, the
 * order-level change count, the violation headline, the null empty state).
 *
 *   npx tsx verify/strip-copy-approval.verify.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const dialog = readFileSync(
	join(repoRoot, "src/components/approval-dialog.tsx"),
	"utf8",
);

const LABEL_HINT =
	"Ready for a human decision. This diff is recomputed from the current committed baseline.";
const CONSTRAINT_HINT =
	"Protected orders cannot move. Overtime above 360 minutes is invalid.";

interface Paragraph {
	attributes: string;
	title: string | null;
	body: string;
}

/** Every `<p ...>...</p>` in the source, with its title attribute and body. */
function paragraphs(source: string): Paragraph[] {
	return [...source.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)].map((match) => ({
		attributes: match[1],
		title: match[1].match(/title="([^"]*)"/)?.[1] ?? null,
		body: match[2].trim().replace(/\s+/g, " "),
	}));
}

/** The source with every title="..." attribute removed: what a user reads. */
function visible(source: string): string {
	return source.replace(/title="[^"]*"/g, "");
}

const blocks = paragraphs(dialog);
const visibleSource = visible(dialog);

test("approval-dialog: the label paragraph renders only {scenario.label}", () => {
	const matches = blocks.filter((block) => block.title === LABEL_HINT);
	assert.equal(
		matches.length,
		1,
		`exactly one <p> carries the label hint, found ${matches.length}`,
	);
	assert.equal(
		matches[0].body,
		"{scenario.label}",
		`the label paragraph must render the label and nothing else, got: ${matches[0].body}`,
	);
});

test("approval-dialog: the label helper sentences are gone from visible copy", () => {
	for (const phrase of [
		"is ready for a human decision",
		"recomputed from the current committed baseline",
	]) {
		assert.equal(
			visibleSource.includes(phrase),
			false,
			`"${phrase}" must not render as visible body copy`,
		);
	}
	assert.ok(
		dialog.includes(`title="${LABEL_HINT}"`),
		"the label hint survives verbatim as a title attribute",
	);
});

test("approval-dialog: the change-count paragraph keeps its count and gains the hint", () => {
	const matches = blocks.filter((block) => block.title === CONSTRAINT_HINT);
	assert.equal(
		matches.length,
		1,
		`exactly one <p> carries the constraint hint, found ${matches.length}`,
	);
	assert.equal(
		matches[0].body,
		"{comparison.changes.length} order-level changes",
		`the constraint hint belongs on the order-level changes <p>, got: ${matches[0].body}`,
	);
});

test("approval-dialog: the constraint sentence is gone from visible copy", () => {
	for (const phrase of [
		"Protected orders cannot move",
		"Overtime above 360 minutes is invalid",
	]) {
		assert.equal(
			visibleSource.includes(phrase),
			false,
			`"${phrase}" must not render as visible body copy`,
		);
	}
	assert.equal(
		/<p[^>]*>\s*\{?\s*Protected orders/.test(dialog),
		false,
		"the standalone constraint paragraph must stay deleted",
	);
});

test("approval-dialog: the violation headline still renders", () => {
	const matches = blocks.filter(
		(block) => block.body === "This candidate cannot be committed.",
	);
	assert.equal(
		matches.length,
		1,
		"the violation headline stays visible body copy, exactly once",
	);
	assert.equal(
		matches[0].title,
		null,
		"the violation headline must not be demoted to a title hint",
	);
	assert.ok(
		/comparison\.violations\.length\s*>\s*0\s*&&/.test(dialog),
		"the violation block stays gated on comparison.violations.length > 0",
	);
});

test("approval-dialog: no tooltip component and no extra title attributes", () => {
	const titles = dialog.match(/title="/g) ?? [];
	assert.equal(
		titles.length,
		2,
		`the dialog carries exactly two title hints, found ${titles.length}`,
	);
	assert.equal(
		/[Tt]ooltip|role="tooltip"|data-tooltip/.test(dialog),
		false,
		"no tooltip component may be introduced by this copy change",
	);
	assert.equal(
		/aria-describedby/.test(dialog),
		false,
		"the hints stay plain title attributes, not described-by wiring",
	);
});

test("approval-dialog: the surviving numbers and status copy are untouched", () => {
	for (const phrase of [
		"Review before commit",
		"Awaiting decision",
		"Makespan",
		"Overtime",
		"Paint changes",
		"Late orders",
		"On time",
		"Reject and return to draft",
		"Approve and commit",
	]) {
		assert.ok(
			visibleSource.includes(phrase),
			`"${phrase}" must stay visible in the dialog`,
		);
	}
	assert.ok(
		dialog.includes(
			"{metric.before} → {metric.after} ({signed(metric.delta)})",
		),
		"the before → after (delta) KPI line is unchanged",
	);
	assert.ok(
		dialog.includes("{comparison.changes.length} order-level changes"),
		"the order-level change count stays visible body copy",
	);
});

test("approval-dialog: the empty state still renders nothing", () => {
	assert.ok(
		/if\s*\(!scenario\s*\|\|\s*!comparison\)\s*return null;/.test(dialog),
		"with no review scenario or comparison the dialog renders null, not helper copy",
	);
	assert.equal(
		/No changes|Nothing to review|placeholder/i.test(dialog),
		false,
		"no empty-state prose may be added while stripping helper copy",
	);
});

await run("strip-copy-approval");
