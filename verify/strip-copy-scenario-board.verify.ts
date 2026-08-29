/**
 * Locks the stripped helper copy on the scenario board's manual move form.
 *
 * The helper sentence that used to render under the "Manual move" heading is
 * deleted as visible text and survives only as a `title=` attribute on that
 * heading. These are source-shape assertions, not render tests: what has to
 * hold is that the sentence never comes back as body copy, that the exact
 * tooltip string sits on the named element, that no second `title=` or tooltip
 * component sneaks in, and that the surrounding control copy is untouched.
 *
 *   npx tsx verify/strip-copy-scenario-board.verify.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const boardPath = "src/components/scenario-board.tsx";
const board = readFileSync(join(repoRoot, boardPath), "utf8");

const HELPER_SENTENCE =
	"Move by stable order and machine ids. Choose append or a sequence anchor; protected orders remain locked.";

/** Number of non-overlapping occurrences of a literal string. */
function countOf(source: string, needle: string): number {
	let total = 0;
	let index = source.indexOf(needle);
	while (index !== -1) {
		total += 1;
		index = source.indexOf(needle, index + needle.length);
	}
	return total;
}

/** The `<div>...</div>` heading block that precedes the move control grid. */
function headingBlock(): string {
	const start = board.indexOf("<form");
	assert.ok(start >= 0, `${boardPath}: expected the manual move <form>`);
	const end = board.indexOf('className="mt-3 grid', start);
	assert.ok(end > start, `${boardPath}: expected the move control grid`);
	return board.slice(start, end);
}

test("board: the helper sentence is gone as visible copy", () => {
	assert.equal(
		/>\s*Move by stable order/.test(board),
		false,
		`${boardPath}: the helper sentence must not render as element text`,
	);
	// `[^<"]*` stops at the title attribute's closing quote, so this only trips
	// when the sentence really is element text running into a `</p>`.
	assert.equal(
		/Move by stable order[^<"]*<\/p>/.test(board),
		false,
		`${boardPath}: the helper sentence must not sit inside a paragraph body`,
	);
	assert.equal(
		/text-fg-muted"[^>]*>\s*\n\s*Move by stable order/.test(board),
		false,
		`${boardPath}: the old wrapped muted helper paragraph must stay deleted`,
	);
	assert.equal(
		/Choose append or a sequence\s*\n/.test(board),
		false,
		`${boardPath}: the sentence must not be re-wrapped as multi-line body copy`,
	);
});

test("board: the helper sentence survives only once, as the tooltip", () => {
	assert.equal(
		countOf(board, HELPER_SENTENCE),
		1,
		`${boardPath}: the helper sentence must appear exactly once, as a title=`,
	);
	assert.ok(
		board.includes(`title="${HELPER_SENTENCE}"`),
		`${boardPath}: expected title="${HELPER_SENTENCE}"`,
	);
});

test("board: the Manual move heading carries the exact title string", () => {
	const heading = board.match(/<p\b([^>]*)>\s*Manual move\s*<\/p>/);
	assert.ok(
		heading,
		`${boardPath}: expected a <p> whose only content is "Manual move"`,
	);
	const attributes = heading[1];
	const title = attributes.match(/title="([^"]*)"/);
	assert.ok(
		title,
		`${boardPath}: the "Manual move" <p> must carry a title= attribute`,
	);
	assert.equal(
		title[1],
		HELPER_SENTENCE,
		`${boardPath}: the "Manual move" title string must match exactly`,
	);
	assert.ok(
		/className="text-sm font-semibold text-fg"/.test(attributes),
		`${boardPath}: the "Manual move" heading keeps its heading classes`,
	);
});

test("board: the heading block holds one paragraph and nothing else", () => {
	const block = headingBlock();
	assert.equal(
		(block.match(/<p\b/g) ?? []).length,
		1,
		`${boardPath}: the move heading block must render a single <p>:\n${block}`,
	);
	assert.equal(
		/text-fg-muted/.test(block),
		false,
		`${boardPath}: the muted helper paragraph must stay deleted:\n${block}`,
	);
});

test("board: no tooltip component and no extra title= usage", () => {
	assert.equal(
		countOf(board, "title="),
		1,
		`${boardPath}: exactly one title= attribute is allowed on this board`,
	);
	assert.equal(
		/\bTooltip\b|@radix-ui|react-tooltip|\bPopover\b/.test(board),
		false,
		`${boardPath}: the tooltip is a native title=, not a component`,
	);
	// Only tooltip-specific markup is banned. ARIA attributes such as
	// aria-describedby / aria-label are unrelated to the copy strip and stay
	// allowed, as do hooks like useState / useEffect.
	assert.equal(
		/role="tooltip"|data-tooltip/.test(board),
		false,
		`${boardPath}: no hand-rolled tooltip markup was introduced`,
	);
});

test("board: the surrounding move control copy is unchanged", () => {
	for (const copy of [
		"Manual move",
		"Order",
		"Target machine",
		"Before order",
		"Append to line",
		"Move order",
	]) {
		assert.ok(
			board.includes(copy),
			`${boardPath}: expected the surviving copy "${copy}"`,
		);
	}
	assert.ok(
		/Before \{placement\.orderId\}/.test(board),
		`${boardPath}: the sequence anchor option keeps "Before {placement.orderId}"`,
	);
	assert.ok(
		/order\.protected \? " \u00b7 protected" : ""/.test(board),
		`${boardPath}: the protected suffix on order options must stay`,
	);
	assert.ok(
		/\{machine\.name\} \(\{machine\.id\}\)/.test(board),
		`${boardPath}: machine options keep the "name (id)" shape`,
	);
});

test("board: stripping copy did not touch the mutation path or its gates", () => {
	assert.ok(
		/type:\s*"move_order"/.test(board),
		`${boardPath}: moves still dispatch the move_order command`,
	);
	assert.ok(
		/beforeOrderId:\s*beforeOrderId\s*\|\|\s*null/.test(board),
		`${boardPath}: the beforeOrderId anchor is still null when appending`,
	);
	assert.ok(
		/disabled=\{!canEdit \|\| selectedOrder\?\.protected\}/.test(board),
		`${boardPath}: the submit stays gated on canEdit and the protected flag`,
	);
});

await run("strip-copy-scenario-board");
