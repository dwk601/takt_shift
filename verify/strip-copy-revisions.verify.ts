/**
 * Locks the stripped helper copy on the revisions routes.
 *
 * The three helper paragraphs that used to sit under the revision headings are
 * gone from visible copy and now live only on native `title` attributes of the
 * named heading. The retention sentence must interpolate `MAX_REVISIONS`, never
 * a literal number, and the "nothing to compare" empty state stays visible.
 *
 *   npx tsx verify/strip-copy-revisions.verify.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

function read(relativePath: string): string {
	return readFileSync(join(repoRoot, relativePath), "utf8");
}

const indexPath = "src/routes/workspace.revisions.index.tsx";
const detailPath = "src/routes/workspace.revisions.$revisionNumber.tsx";
const indexSource = read(indexPath);
const detailSource = read(detailPath);

const HEADER_HELPER =
	"Review the committed schedule history without changing the active scenario or baseline.";
const FOOTER_HELPER = "History keeps the newest";
const DETAIL_HELPER = "Read-only view of the schedule committed at revision";

/**
 * The opening tag of the element `name` starting at `from`, brace- and
 * quote-aware so a `{ ... }` prop or a `>` inside a string does not end it.
 */
function openTagAt(source: string, start: number, name: string): string {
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

/** Start offsets of every `<name` element in source order. */
function tagStarts(source: string, name: string): number[] {
	const starts: number[] = [];
	const pattern = new RegExp(`<${name}(?=[\\s/>])`, "g");
	for (;;) {
		const match = pattern.exec(source);
		if (!match) return starts;
		starts.push(match.index);
	}
}

/** Whole `<name ...>...</name>` spans, in source order. */
function elements(source: string, name: string): string[] {
	return tagStarts(source, name).map((start) => {
		const end = source.indexOf(`</${name}>`, start);
		assert.ok(end >= 0, `unterminated <${name}> element`);
		return source.slice(start, end + `</${name}>`.length);
	});
}

/** The single `<name ...>` opening tag, asserting there is exactly one. */
function soleOpenTag(source: string, name: string): string {
	const starts = tagStarts(source, name);
	assert.equal(starts.length, 1, `expected exactly one <${name}>`);
	return openTagAt(source, starts[0], name);
}

function occurrences(source: string, needle: string): number {
	let count = 0;
	let cursor = 0;
	for (;;) {
		const found = source.indexOf(needle, cursor);
		if (found < 0) return count;
		count += 1;
		cursor = found + needle.length;
	}
}

test("revisions index: the header helper sentence is not visible copy", () => {
	assert.equal(
		occurrences(indexSource, HEADER_HELPER),
		1,
		`${indexPath} must mention the header helper sentence exactly once`,
	);
	for (const paragraph of elements(indexSource, "p")) {
		assert.ok(
			!paragraph.includes("Review the committed schedule history"),
			`${indexPath} still renders the header helper as a <p>`,
		);
	}
});

test("revisions index: <h1>Committed revisions</h1> carries the helper as title", () => {
	const tag = soleOpenTag(indexSource, "h1");
	assert.ok(
		tag.includes(`title="${HEADER_HELPER}"`),
		`${indexPath} <h1> must carry title="${HEADER_HELPER}"`,
	);
	const heading = elements(indexSource, "h1")[0];
	const text = heading.slice(tag.length, heading.length - "</h1>".length).trim();
	assert.equal(text, "Committed revisions", "the <h1> label is unchanged");
});

test("revisions index: the retention sentence is not a visible <p>", () => {
	assert.equal(
		occurrences(indexSource, FOOTER_HELPER),
		1,
		`${indexPath} must mention the retention sentence exactly once`,
	);
	for (const paragraph of elements(indexSource, "p")) {
		assert.ok(
			!paragraph.includes(FOOTER_HELPER),
			`${indexPath} still renders the retention sentence as a <p>`,
		);
	}
});

test("revisions index: <h2>Revision history</h2> interpolates MAX_REVISIONS", () => {
	const tag = soleOpenTag(indexSource, "h2");
	assert.ok(
		tag.includes(
			"title={`History keeps the newest ${MAX_REVISIONS} committed revisions.`}",
		),
		`${indexPath} <h2> must title the retention sentence with the constant`,
	);
	assert.ok(
		/import \{ MAX_REVISIONS \} from "\.\.\/domain\/types";/.test(indexSource),
		"MAX_REVISIONS is imported from the domain types",
	);
	assert.ok(
		!/History keeps the newest \d/.test(indexSource),
		"the retention count is never a literal number",
	);
	const heading = elements(indexSource, "h2")[0];
	const text = heading.slice(tag.length, heading.length - "</h2>".length).trim();
	assert.equal(text, "Revision history", "the <h2> label is unchanged");
});

test("revisions index: the counts, status badge and KPI labels remain", () => {
	assert.ok(
		indexSource.includes("{revisions.length}") &&
			indexSource.includes("retained revisions"),
		"the retained revision count still renders",
	);
	assert.ok(
		indexSource.includes("{revision.schedule.placements.length}") &&
			indexSource.includes("placements"),
		"the per-revision placement count still renders",
	);
	assert.ok(
		indexSource.includes("revision.number === state.revision") &&
			indexSource.includes("Current"),
		"the current-revision badge still renders",
	);
	for (const label of ["Makespan", "Overtime", "Paint changes", "Late"]) {
		assert.ok(
			indexSource.includes(label),
			`the ${label} KPI label still renders`,
		);
	}
});

test("revision detail: the read-only helper is not visible copy", () => {
	assert.equal(
		occurrences(detailSource, DETAIL_HELPER),
		1,
		`${detailPath} must mention the read-only helper exactly once`,
	);
	for (const paragraph of elements(detailSource, "p")) {
		assert.ok(
			!paragraph.includes("Read-only view of the schedule"),
			`${detailPath} still renders the read-only helper as a <p>`,
		);
	}
});

test("revision detail: the <h1> carries the read-only helper as title", () => {
	const tag = soleOpenTag(detailSource, "h1");
	assert.ok(
		tag.includes(
			"title={`Read-only view of the schedule committed at revision ${revision.number}.`}",
		),
		`${detailPath} <h1> must title the read-only helper with the revision number`,
	);
	const heading = elements(detailSource, "h1")[0];
	const text = heading.slice(tag.length, heading.length - "</h1>".length).trim();
	assert.equal(
		text,
		"Committed revision {revision.number}",
		"the <h1> label still shows the revision number",
	);
});

test("revision detail: the no-previous-revision empty state stays visible", () => {
	const empty = elements(detailSource, "p").filter((paragraph) =>
		paragraph.includes("Previous revision not retained; nothing to compare."),
	);
	assert.equal(
		empty.length,
		1,
		`${detailPath} must keep the empty-state <p> for a missing previous revision`,
	);
	assert.ok(
		detailSource.includes("previous ? (") &&
			detailSource.includes("revision.number === state.revision"),
		"the comparison branch and current badge are unchanged",
	);
});

test("revisions routes: no title attributes beyond the three headings", () => {
	assert.equal(
		occurrences(indexSource, "title="),
		2,
		`${indexPath} carries exactly the <h1> and <h2> titles`,
	);
	assert.equal(
		occurrences(detailSource, "title="),
		1,
		`${detailPath} carries exactly the <h1> title`,
	);
	for (const [path, source] of [
		[indexPath, indexSource],
		[detailPath, detailSource],
	] as const) {
		assert.ok(
			!/Tooltip/.test(source),
			`${path} must not introduce a tooltip component`,
		);
	}
});

await run("strip-copy-revisions");
