/**
 * Visual-action surface checks: controls.tsx, violation-list.tsx and
 * approval-dialog.tsx may be restyled, but their labels, order, disabled
 * gates, dispatched commands and a11y semantics are contract.
 *
 *   npx tsx verify/visual-actions.verify.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const componentsRoot = join(repoRoot, "src/components");

function read(name: string): string {
	return readFileSync(join(componentsRoot, name), "utf8");
}

const controls = read("controls.tsx");
// Scenario CRUD (create / rename / open / delete) moved out of controls.tsx
// and onto the /scenarios page.
const scenarioList = read("scenario-list.tsx");
const violationList = read("violation-list.tsx");
const approvalDialog = read("approval-dialog.tsx");
const sandboxPage = read("sandbox-page.tsx");
const rootRoute = readFileSync(join(repoRoot, "src/routes/__root.tsx"), "utf8");

/** Index of the `>` that closes an opening tag, skipping strings and `{}`. */
function findTagEnd(source: string, start: number): number {
	let depth = 0;
	let quote = "";
	for (let index = start; index < source.length; index += 1) {
		const char = source[index];
		if (quote !== "") {
			if (char === quote) quote = "";
			continue;
		}
		if (char === '"' || char === "'" || char === "`") {
			quote = char;
			continue;
		}
		if (char === "{") depth += 1;
		else if (char === "}") depth -= 1;
		else if (char === ">" && depth === 0) return index;
	}
	throw new Error("unterminated opening tag");
}

interface ButtonNode {
	label: string;
	block: string;
	start: number;
	end: number;
}

function parseButtons(source: string): ButtonNode[] {
	const buttons: ButtonNode[] = [];
	for (const match of source.matchAll(/<button\b/g)) {
		const start = match.index ?? 0;
		const tagEnd = findTagEnd(source, start);
		const close = source.indexOf("</button>", tagEnd);
		assert.ok(close > tagEnd, "every <button> is closed");
		const end = close + "</button>".length;
		buttons.push({
			label: source
				.slice(tagEnd + 1, close)
				.replace(/\s+/g, " ")
				.trim(),
			block: source.slice(start, end),
			start,
			end,
		});
	}
	return buttons;
}

/** The balanced `{...}` expression of a JSX attribute, or "" when absent. */
function attribute(block: string, name: string): string {
	const marker = `${name}={`;
	const start = block.indexOf(marker);
	if (start < 0) return "";
	let depth = 0;
	for (let index = start + name.length + 1; index < block.length; index += 1) {
		const char = block[index];
		if (char === "{") depth += 1;
		else if (char === "}") {
			depth -= 1;
			if (depth === 0) {
				return block.slice(start + marker.length, index).replace(/\s+/g, " ");
			}
		}
	}
	throw new Error(`unterminated ${name} attribute`);
}

/** Body of the first `if (<condition matching pattern>) { ... }` block. */
function guardedBlock(source: string, condition: RegExp): string {
	const match = condition.exec(source);
	assert.ok(match, `expected an if (${condition.source}) guard`);
	const open = source.indexOf("{", (match.index ?? 0) + match[0].length);
	assert.ok(open > 0, `the ${condition.source} guard must open a block`);
	let depth = 0;
	for (let index = open; index < source.length; index += 1) {
		const char = source[index];
		if (char === "{") depth += 1;
		else if (char === "}") {
			depth -= 1;
			if (depth === 0) return source.slice(open, index + 1);
		}
	}
	throw new Error(`unterminated ${condition.source} block`);
}

/** The balanced `{ ... }` body of the named function declaration. */
function functionBody(source: string, name: string): string {
	const signature = new RegExp(
		`(?:async\\s+)?function\\s+${name}\\s*\\(`,
	);
	const match = signature.exec(source);
	assert.ok(match, `expected a function ${name}(...)`);
	const open = source.indexOf("{", (match.index ?? 0) + match[0].length);
	assert.ok(open > 0, `${name} must open a body`);
	let depth = 0;
	for (let index = open; index < source.length; index += 1) {
		const char = source[index];
		if (char === "{") depth += 1;
		else if (char === "}") {
			depth -= 1;
			if (depth === 0) return source.slice(open, index + 1);
		}
	}
	throw new Error(`unterminated ${name} body`);
}

function buttonByLabel(buttons: ButtonNode[], label: string): ButtonNode {
	const found = buttons.find((button) => button.label === label);
	assert.ok(found, `a button labelled "${label}" exists`);
	return found;
}

const controlButtons = parseButtons(controls);
const scenarioListButtons = parseButtons(scenarioList);
const controlLabels = [
	"Optimize scenario",
	"Request human review",
	"Reject review",
	"Reset sandbox",
];

// --- controls.tsx ---------------------------------------------------------

test("controls: button labels and order are unchanged", () => {
	assert.deepEqual(
		controlButtons.map((button) => button.label),
		controlLabels,
		"controls keeps the workspace actions; scenario CRUD lives on /scenarios",
	);
});

test("controls: create moved to the scenarios page and did not stay behind", () => {
	assert.equal(
		controls.includes("create_scenario"),
		false,
		"controls.tsx must not still dispatch create_scenario",
	);
	assert.equal(
		controlButtons.some((button) => button.label === "Create scenario"),
		false,
		"the create control is not duplicated in controls.tsx",
	);
	const create = buttonByLabel(scenarioListButtons, "Create scenario");
	assert.equal(
		attribute(create.block, "type") || /type="submit"/.test(create.block),
		true,
		"create is the submit of the scenario form",
	);
	assert.ok(
		/type:\s*"create_scenario"/.test(scenarioList),
		"scenario-list.tsx dispatches create_scenario",
	);
});

test("controls: the workspace actions stay in one row, reset last", () => {
	const optimize = buttonByLabel(controlButtons, "Optimize scenario");
	const reset = buttonByLabel(controlButtons, "Reset sandbox");
	assert.ok(
		optimize.start < reset.start,
		"the destructive reset stays after the everyday actions",
	);
	const between = controls.slice(optimize.end, reset.start);
	assert.equal(
		/<div\b/.test(between),
		false,
		"the workspace actions share a single row container",
	);
});

test("controls: every disabled condition is unchanged", () => {
	const expectations: [string, RegExp[]][] = [
		["Reset sandbox", [/status\s*===\s*"in_review"/]],
		["Optimize scenario", [/status\s*!==\s*"draft"/]],
		["Request human review", [/status\s*!==\s*"draft"/]],
		["Reject review", [/status\s*!==\s*"in_review"/]],
	];
	for (const [label, patterns] of expectations) {
		const disabled = attribute(
			buttonByLabel(controlButtons, label).block,
			"disabled",
		);
		assert.ok(disabled !== "", `"${label}" keeps a disabled gate`);
		for (const pattern of patterns) {
			assert.ok(
				pattern.test(disabled),
				`"${label}" disabled gate must match ${pattern}, got: ${disabled}`,
			);
		}
	}
});

test("scenario-list: create is gated on review, the limit and non-empty input", () => {
	assert.ok(
		/const inReview = state\.status === "in_review";/.test(scenarioList),
		"inReview is derived from the sandbox status",
	);
	assert.ok(
		/const atLimit = state\.scenarios\.length >= MAX_SCENARIOS;/.test(
			scenarioList,
		),
		"the limit gate is derived from MAX_SCENARIOS, never a literal",
	);
	const disabled = attribute(
		buttonByLabel(scenarioListButtons, "Create scenario").block,
		"disabled",
	);
	for (const pattern of [
		/\binReview\b/,
		/\batLimit\b/,
		/scenarioId\.trim\(\)\s*===\s*""/,
		/label\.trim\(\)\s*===\s*""/,
	]) {
		assert.ok(
			pattern.test(disabled),
			`the create gate must match ${pattern}, got: ${disabled}`,
		);
	}
});

test("scenario-list: rename, open and delete are all refused while in_review", () => {
	for (const label of [
		"Rename",
		"Open",
		"Delete",
		"Confirm delete",
		"Save name",
	]) {
		const disabled = attribute(
			buttonByLabel(scenarioListButtons, label).block,
			"disabled",
		);
		assert.ok(
			/\binReview\b/.test(disabled),
			`"${label}" must be disabled while a review is open, got: ${disabled}`,
		);
	}
	assert.ok(
		/Confirm delete/.test(scenarioList) &&
			/confirmDeleteId === scenario\.id/.test(scenarioList),
		"delete stays a two-step confirm, never a single click",
	);
});

test("scenario-list: every mutation goes through dispatchCommand", () => {
	const dispatched = [
		...new Set(
			[...scenarioList.matchAll(/type:\s*"([a-z_]+)"/g)].map(
				(match) => match[1],
			),
		),
	].sort();
	assert.deepEqual(dispatched, [
		"create_scenario",
		"delete_scenario",
		"rename_scenario",
		"select_scenario",
	]);
	assert.equal(
		/approve_and_commit|reset_sandbox/.test(scenarioList),
		false,
		"the scenario list may not commit or reset",
	);
	const directDispatches = [...scenarioList.matchAll(/dispatchCommand\(/g)];
	assert.equal(
		directDispatches.length,
		4,
		"each scenario command is dispatched exactly once",
	);
});

test("controls: each button dispatches its original command type", () => {
	const expectations: [string, string][] = [
		["Reset sandbox", "reset_sandbox"],
		["Optimize scenario", "optimize_scenario"],
		["Request human review", "request_review"],
		["Reject review", "reject_review"],
	];
	for (const [label, commandType] of expectations) {
		const onClick = attribute(
			buttonByLabel(controlButtons, label).block,
			"onClick",
		);
		assert.ok(
			new RegExp(`type:\\s*"${commandType}"`).test(onClick),
			`"${label}" must dispatch ${commandType}, got: ${onClick}`,
		);
	}
	const dispatched = [...controls.matchAll(/type:\s*"([a-z_]+)"/g)]
		.map((match) => match[1])
		.sort();
	assert.deepEqual(dispatched, [
		"optimize_scenario",
		"reject_review",
		"request_review",
		"reset_sandbox",
	]);
	for (const label of ["Optimize scenario", "Request human review"]) {
		const onClick = attribute(
			buttonByLabel(controlButtons, label).block,
			"onClick",
		);
		assert.ok(
			/scenarioId:\s*activeScenarioId/.test(onClick),
			`"${label}" must target the active scenario, got: ${onClick}`,
		);
	}
});

test("scenario-list: the create inputs stay disabled in review and at the limit", () => {
	const inputs = [...scenarioList.matchAll(/<input\b/g)];
	assert.ok(inputs.length >= 2, "the scenario id and label inputs exist");
	let createInputs = 0;
	for (const match of inputs) {
		const start = match.index ?? 0;
		const block = scenarioList.slice(
			start,
			findTagEnd(scenarioList, start) + 1,
		);
		const disabled = attribute(block, "disabled");
		assert.ok(disabled !== "", "every scenario input keeps a disabled gate");
		assert.ok(
			/\binReview\b/.test(disabled),
			`scenario inputs are disabled while in review, got: ${disabled}`,
		);
		if (/\batLimit\b/.test(disabled)) createInputs += 1;
	}
	assert.equal(
		createInputs,
		2,
		"both create inputs are also disabled once the scenario limit is reached",
	);
});

test("controls: focusable controls use outline-hidden, never outline-none", () => {
	for (const [name, source] of [
		["controls.tsx", controls],
		["scenario-list.tsx", scenarioList],
	] as [string, string][]) {
		assert.equal(
			/\boutline-none\b/.test(source),
			false,
			`${name} must not use outline-none`,
		);
	}
	const focusable = [
		...controlButtons.map((button) => button.block),
		...[...controls.matchAll(/<input\b/g)].map((match) => {
			const start = match.index ?? 0;
			return controls.slice(start, findTagEnd(controls, start) + 1);
		}),
	];
	for (const block of focusable) {
		assert.ok(
			/\boutline-hidden\b/.test(block) ||
				/className=\{[^}]*Class/.test(block),
			`focusable control must reset the outline with outline-hidden:\n${block}`,
		);
	}
	const classConstants = [
		...controls.matchAll(/const\s+\w*[Cc]lass\w*\s*=\s*[^;]*;/g),
	].filter((match) => /focus-visible:ring/.test(match[0]));
	for (const constant of classConstants) {
		assert.ok(
			/\boutline-hidden\b/.test(constant[0]),
			`shared button classes must use outline-hidden: ${constant[0]}`,
		);
	}
});

test("controls: slop classes are gone", () => {
	for (const [name, source] of [
		["controls.tsx", controls],
		["scenario-list.tsx", scenarioList],
	] as [string, string][]) {
		for (const pattern of [
			/island-kicker/,
			/\bdark:/,
			/rounded-full/,
			/rounded-3xl/,
			/rounded-2xl/,
			/rounded-xl/,
			/island-shell/,
			/display-title/,
		]) {
			assert.equal(
				pattern.test(source),
				false,
				`${name} must not use ${pattern}`,
			);
		}
	}
});

test("controls: the primary accent fill is selected from state.status", () => {
	assert.ok(
		/\bbg-accent\b/.test(controls),
		"controls.tsx uses an accent fill for the primary action",
	);
	for (const status of ["committed", "draft", "in_review"]) {
		assert.ok(
			controls.includes(`"${status}"`),
			`controls.tsx branches on the ${status} status`,
		);
	}
	assert.ok(
		/state\.status/.test(controls),
		"the hierarchy is derived from state.status",
	);
	for (const status of ["committed", "draft"]) {
		assert.ok(
			controls.includes(`state.status === "${status}"`),
			`controls.tsx selects a class from the ${status} status`,
		);
	}

	// The accent fill must be reachable only through a status branch, whether it
	// lives in a named class constant or is chosen inline.
	const declaration = controls.match(
		/const\s+(\w+)\s*=\s*[^;]*\bbg-accent\b[^;]*;/,
	);
	if (declaration) {
		const name = declaration[1];
		const selectors = [
			...controls.matchAll(
				new RegExp(`const\\s+\\w+\\s*=\\s*[^;]*\\b${name}\\b[^;]*;`, "g"),
			),
		].filter((match) => /state\.status/.test(match[0]));
		assert.ok(
			selectors.length > 0,
			`the accent class \`${name}\` must be selected by state.status`,
		);
		// Optimize is the one primary action left on this page, and it is
		// primary only while there is a draft to optimize.
		assert.ok(
			selectors.some((match) => match[0].includes('"draft"')),
			"the accent class must be branched for the draft status",
		);
		assert.deepEqual(
			selectors
				.filter((match) => match[0].includes(name))
				.map((match) => match[0].match(/const\s+(\w+)/)?.[1]),
			["optimizeScenarioClass"],
			"only the optimize action may take the accent fill",
		);
	} else {
		assert.ok(
			/state\.status[\s\S]{0,240}bg-accent/.test(controls),
			"the accent fill must be chosen from state.status",
		);
	}

	// Buttons keep their class through a className attribute, not a swap of
	// markup order.
	for (const label of controlLabels) {
		const button = buttonByLabel(controlButtons, label);
		assert.ok(/className=/.test(button.block), `"${label}" keeps a className`);
	}
});

test("scenario-list: create is the one accent-filled action on the page", () => {
	const accentButtons = scenarioListButtons.filter((button) =>
		/\bbg-accent\b|primaryButtonClass/.test(button.block),
	);
	assert.deepEqual(
		accentButtons.map((button) => button.label),
		["Create scenario"],
		"only create carries the accent fill on the scenarios page",
	);
	assert.ok(
		/const primaryButtonClass\s*=\s*[^;]*\bbg-accent\b[^;]*\btext-accent-fg\b/.test(
			scenarioList,
		),
		"the accent fill keeps the accent foreground",
	);
	const destructive = buttonByLabel(scenarioListButtons, "Confirm delete");
	assert.equal(
		/\bbg-accent\b|primaryButtonClass/.test(destructive.block),
		false,
		"the destructive confirm must never look like the primary action",
	);
	assert.ok(
		/\bdanger\b/.test(destructive.block),
		"the destructive confirm uses the danger token",
	);
});

// --- the unauthenticated dispatch path ------------------------------------
//
// A dispatch can fail before the reducer ever runs: the session may have
// expired. That result carries no `rejections`, so a page that only reads
// rejections silently drops the failure and looks like it worked.

/** The session-expiry notice the workspace already shows. */
const AUTH_BANNER_COPY =
	"Your session expired. Sign in to save further changes.";

test("scenario-list: an unauthenticated dispatch raises the sign-in banner", () => {
	assert.ok(
		/const \[authRequired, setAuthRequired\] = useState\(false\);/.test(
			scenarioList,
		),
		"scenario-list.tsx must track the unauthenticated case in state",
	);
	const record = functionBody(scenarioList, "recordResult");
	assert.ok(
		/if\s*\(\s*!result\.ok\s*\)/.test(record),
		`the result handler must branch on a failed dispatch, got: ${record}`,
	);
	assert.ok(
		/result\.reason\s*===\s*"unauthenticated"[\s\S]{0,60}setAuthRequired\(true\)/.test(
			record,
		),
		`an unauthenticated result must raise the banner, got: ${record}`,
	);
	assert.ok(
		/setAuthRequired\(false\)/.test(record),
		"a later successful dispatch must clear the banner",
	);
	const raise = record.indexOf("setAuthRequired(true)");
	const clear = record.indexOf("setAuthRequired(false)");
	assert.ok(
		raise >= 0 && clear > raise && /return;/.test(record.slice(raise, clear)),
		`the failed branch must return before clearing the banner, got: ${record}`,
	);
	assert.ok(
		/"rejections" in result/.test(record),
		"rejections are only read when the result actually carries them",
	);
});

test("scenario-list: the sign-in banner matches the workspace banner", () => {
	for (const [name, source] of [
		["scenario-list.tsx", scenarioList],
		["sandbox-page.tsx", sandboxPage],
	] as [string, string][]) {
		const start = source.indexOf("{authRequired && (");
		assert.ok(start > 0, `${name} renders a banner guarded by authRequired`);
		const banner = source.slice(start, source.indexOf("</div>", start));
		assert.ok(
			banner.includes(AUTH_BANNER_COPY),
			`${name}: the banner copy must be "${AUTH_BANNER_COPY}"`,
		);
		assert.ok(
			/role="alert"/.test(banner),
			`${name}: the banner must be an alert`,
		);
		assert.ok(
			/aria-live="assertive"/.test(banner),
			`${name}: the banner must announce assertively`,
		);
		assert.ok(
			/href="\/sign-in"/.test(banner),
			`${name}: the banner must offer a way back to sign-in`,
		);
		assert.ok(
			/\bSign in\b/.test(banner),
			`${name}: the sign-in link is labelled "Sign in"`,
		);
	}
});

test("scenario-list: no dispatch result is dropped, and none acts on a failure", () => {
	const dispatches = [...scenarioList.matchAll(/await dispatchCommand\(/g)];
	const recorded = [...scenarioList.matchAll(/recordResult\(result\)/g)];
	assert.equal(
		recorded.length,
		dispatches.length,
		"every dispatched command must pass its result to recordResult",
	);

	// Optimistic follow-up work (navigating, closing the rename form, closing
	// the delete confirm) must never run on a failed dispatch.
	const open = functionBody(scenarioList, "openScenario");
	assert.ok(
		/if\s*\(\s*!result\.ok\s*\)\s*return;/.test(open),
		`opening a scenario must stop on a failed dispatch, got: ${open}`,
	);
	const navigateIndex = open.indexOf("navigate(");
	assert.ok(navigateIndex > 0, "opening a scenario navigates to the workspace");
	assert.ok(
		open.slice(0, navigateIndex).includes("!result.ok"),
		"the navigation must sit behind the failure guard",
	);

	for (const [name, effect] of [
		["renameScenario", "setRenamingId(null)"],
		["deleteScenario", "setConfirmDeleteId(null)"],
	] as [string, string][]) {
		const body = functionBody(scenarioList, name);
		const effectIndex = body.indexOf(effect);
		assert.ok(effectIndex > 0, `${name} clears its local UI state on success`);
		assert.ok(
			/result\.ok\s*&&\s*result\.rejections\.length\s*===\s*0/.test(
				body.slice(0, effectIndex),
			),
			`${name} must only clear its UI state when the dispatch succeeded, got: ${body}`,
		);
	}
});

// --- the reset escape hatch -----------------------------------------------

test("sandbox-page: the empty state still renders Controls", () => {
	const branch = sandboxPage.indexOf("{scenario ? (");
	assert.notEqual(branch, -1, "the page branches on an active scenario");
	const fallbackStart = sandboxPage.indexOf(") : (", branch);
	assert.notEqual(fallbackStart, -1, "the page has a no-scenario fallback");
	const mainClose = sandboxPage.lastIndexOf("</main>");
	const fallback = sandboxPage.slice(fallbackStart, mainClose);
	assert.ok(
		/<Controls\s+onCommandResult=\{handleCommandResult\}\s*\/>/.test(fallback),
		`the no-scenario branch must still render Controls, got: ${fallback.replace(/\s+/g, " ").slice(0, 400)}`,
	);
	assert.ok(
		/<Controls\s+onCommandResult=\{handleCommandResult\}/.test(
			sandboxPage.slice(branch, fallbackStart),
		),
		"the active-scenario branch still renders Controls too",
	);
	assert.equal(
		(sandboxPage.match(/<Controls\b/g) ?? []).length,
		2,
		"Controls renders in exactly the two page branches",
	);
	assert.ok(
		/No scenario selected/.test(fallback),
		"the empty state keeps its explanation",
	);
});

test("sandbox-page: reset stays reachable with no active scenario", () => {
	// Controls is the only reset path, so an empty workspace that dropped it
	// would strand a user whose scenarios are all gone.
	const reset = buttonByLabel(controlButtons, "Reset sandbox");
	const disabled = attribute(reset.block, "disabled");
	assert.equal(
		disabled,
		'state.status === "in_review"',
		`reset may only be gated on an open review, got: ${disabled}`,
	);
	assert.equal(
		/activeScenarioId/.test(disabled),
		false,
		"reset must not require an active scenario",
	);
	const onClick = attribute(reset.block, "onClick");
	assert.ok(
		/type:\s*"reset_sandbox"/.test(onClick),
		`reset dispatches reset_sandbox, got: ${onClick}`,
	);
	assert.equal(
		/if\s*\(!activeScenarioId\)\s*return;/.test(onClick),
		false,
		`reset must not bail out when no scenario is selected, got: ${onClick}`,
	);

	// The scenario-scoped actions keep that guard, so an empty workspace
	// cannot dispatch them with a null id.
	for (const label of ["Optimize scenario", "Request human review"]) {
		const guarded = attribute(
			buttonByLabel(controlButtons, label).block,
			"onClick",
		);
		assert.ok(
			/if\s*\(!activeScenarioId\)\s*return;/.test(guarded),
			`"${label}" must not dispatch without an active scenario, got: ${guarded}`,
		);
	}
	assert.equal(
		controls.includes("reset_sandbox"),
		true,
		"controls.tsx remains the single reset path",
	);
});

// --- violation-list.tsx ---------------------------------------------------

test("violation-list: the polite live region is preserved", () => {
	assert.ok(violationList.includes('aria-live="polite"'));
});

test("violation-list: it returns null before rendering anything when empty", () => {
	const guard = violationList.match(
		/violations\.length\s*===\s*0[\s\S]{0,40}return null/,
	);
	assert.ok(guard, "an early return guards the empty case");
	const firstJsx = violationList.indexOf("return (");
	assert.ok(firstJsx > (guard.index ?? 0), "the guard precedes the JSX return");
});

test("violation-list: the default label is still `Action rejected`", () => {
	assert.ok(/label\s*=\s*"Action rejected"/.test(violationList));
});

test("violation-list: danger tokens and mono codes are used", () => {
	const classNames = [...violationList.matchAll(/className="([^"]*)"/g)].map(
		(match) => match[1],
	);
	assert.ok(
		classNames.some((value) => /\bdanger\b|-danger\b|danger\//.test(value)),
		"the notice uses a danger token in its classes",
	);
	assert.ok(
		classNames.some((value) => /\bfont-mono\b/.test(value)),
		"violation codes render in font-mono",
	);
	const codeElement = violationList.match(
		/<(\w+)[^>]*className="([^"]*font-mono[^"]*)"[^>]*>\s*\{violation\.code\}/,
	);
	assert.ok(codeElement, "the mono class is on the violation code element");
	assert.equal(
		/\bdark:/.test(violationList),
		false,
		"violation-list.tsx must not use dark: variants",
	);
});

test("violation-list: it imports a lucide alert icon at strokeWidth 1.5", () => {
	assert.ok(
		/import\s*\{[^}]*\bAlert(?:Triangle|Circle)\b[^}]*\}\s*from\s*"lucide-react"/.test(
			violationList,
		),
		"an AlertTriangle/AlertCircle icon comes from lucide-react",
	);
	assert.ok(
		/strokeWidth=\{1\.5\}/.test(violationList),
		"icons use strokeWidth 1.5",
	);
});

// --- approval-dialog.tsx --------------------------------------------------

const dialogButtons = parseButtons(approvalDialog);

test("approval-dialog: dialog semantics are unchanged", () => {
	assert.ok(approvalDialog.includes('role="dialog"'));
	assert.ok(approvalDialog.includes('aria-modal="true"'));
	assert.ok(approvalDialog.includes('aria-labelledby="approval-dialog-title"'));
	assert.ok(approvalDialog.includes('id="approval-dialog-title"'));
});

test("approval-dialog: approve is gated on comparison violations", () => {
	const approve = buttonByLabel(dialogButtons, "Approve and commit");
	const disabled = attribute(approve.block, "disabled");
	assert.ok(disabled !== "", "approve keeps a disabled gate");
	assert.ok(
		/comparison\.violations\.length\s*>\s*0/.test(disabled),
		`approve must be blocked by comparison violations, got: ${disabled}`,
	);
});

test("approval-dialog: focusable controls use outline-hidden, never outline-none", () => {
	assert.equal(
		/\boutline-none\b/.test(approvalDialog),
		false,
		"approval-dialog.tsx must not use outline-none",
	);
	for (const button of dialogButtons) {
		assert.ok(
			/\boutline-hidden\b/.test(button.block),
			`"${button.label}" must reset the outline with outline-hidden`,
		);
		assert.ok(
			/focus-visible:ring/.test(button.block),
			`"${button.label}" keeps a visible focus ring`,
		);
	}
});

test("approval-dialog: approve_and_commit is dispatched only from onClick", () => {
	const approve = buttonByLabel(dialogButtons, "Approve and commit");
	assert.ok(
		/approve_and_commit/.test(attribute(approve.block, "onClick")),
		"the commit dispatch lives in the approve onClick handler",
	);
	const occurrences = approvalDialog.match(/approve_and_commit/g) ?? [];
	assert.equal(
		occurrences.length,
		1,
		"approve_and_commit appears exactly once in the dialog",
	);
	const reject = buttonByLabel(dialogButtons, "Reject and return to draft");
	assert.ok(/reject_review/.test(attribute(reject.block, "onClick")));
});

test("approval-dialog: no reset path, no effects and no timers", () => {
	for (const pattern of [
		/reset_sandbox/,
		/useEffect/,
		/setTimeout/,
		/setInterval/,
		/requestAnimationFrame/,
	]) {
		assert.equal(
			pattern.test(approvalDialog),
			false,
			`approval-dialog.tsx must not use ${pattern}`,
		);
	}
});

test("approval-dialog: the backdrop uses the scrim token, not a blur", () => {
	assert.ok(
		/\bbg-scrim\b/.test(approvalDialog),
		"the backdrop is filled with the scrim token",
	);
	assert.equal(
		/backdrop-blur/.test(approvalDialog),
		false,
		"the backdrop must not blur",
	);
});

test("approval-dialog: approve is the only accent-filled action", () => {
	const approve = buttonByLabel(dialogButtons, "Approve and commit");
	const reject = buttonByLabel(dialogButtons, "Reject and return to draft");
	assert.ok(
		/\bbg-accent\b/.test(approve.block) &&
			/\btext-accent-fg\b/.test(approve.block),
		"approve uses the accent fill with accent foreground",
	);
	assert.equal(
		/\bbg-accent\b|\btext-accent-fg\b/.test(reject.block),
		false,
		"reject must stay quiet, not accent-filled",
	);
});

test("approval-dialog: no dark: variants", () => {
	assert.equal(/\bdark:/.test(approvalDialog), false);
});

test("approval-dialog: KPI deltas print a sign and stay neutral", () => {
	const uses = [...approvalDialog.matchAll(/signed\(/g)];
	assert.ok(uses.length > 0, "deltas render through signed()");
	assert.ok(
		/function signed\(/.test(approvalDialog),
		"signed() is still defined locally",
	);
	for (const use of uses) {
		const index = use.index ?? 0;
		if (approvalDialog.slice(index - 9, index).includes("function")) continue;
		const window = approvalDialog.slice(Math.max(0, index - 320), index + 120);
		assert.equal(
			/\btext-ok\b|\btext-danger\b/.test(window),
			false,
			"KPI deltas must not carry comparison polarity colours",
		);
	}
});

// --- the focus boundary around an open review -----------------------------
//
// An open review is the one moment the product takes the page away from the
// user: everything behind the dialog is inert. That is only safe if focus is
// moved into the dialog on open and handed back on close, so these are
// contract, not polish.

test("approval-dialog: reject is the first tab stop, approve is never default", () => {
	assert.deepEqual(
		dialogButtons.map((button) => button.label),
		["Reject and return to draft", "Approve and commit"],
		"the first focusable control in the dialog must be the safe one",
	);
	const approve = buttonByLabel(dialogButtons, "Approve and commit");
	assert.equal(
		/\bautoFocus\b/.test(approve.block),
		false,
		"a return keypress must never land on the commit action",
	);
});

test("approval-dialog: opening focus is moved without an effect in the dialog", () => {
	const reject = buttonByLabel(dialogButtons, "Reject and return to draft");
	const dialogAutoFocus =
		/\bautoFocus\b/.test(reject.block) ||
		/role="dialog"[\s\S]{0,400}?\bautoFocus\b/.test(approvalDialog);
	const movedFromPage =
		/\[role="dialog"\][\s\S]{0,120}?\.focus\(\)/.test(sandboxPage);
	assert.ok(
		dialogAutoFocus || movedFromPage,
		"opening a review must place focus inside the dialog, by autoFocus or a scoped focus() from the page",
	);
	for (const pattern of [/useEffect/, /useLayoutEffect/, /setTimeout/]) {
		assert.equal(
			pattern.test(approvalDialog),
			false,
			`approval-dialog.tsx must stay effect-free; ${pattern} would fight the page-owned focus move`,
		);
	}
	if (movedFromPage) {
		assert.equal(
			/document\s*\n?\s*\.querySelector[^\n]*\.focus\(\)/.test(
				sandboxPage.replace(/\[role="dialog"\][^'"]*/g, '[role="dialog"] '),
			),
			false,
			"any focus() query must stay scoped to [role=\"dialog\"], never a bare document query",
		);
	}
});

test("focus: the move into the dialog happens once, on the in_review transition", () => {
	assert.ok(
		/previousStatusRef|prevStatus|wasInReview/.test(sandboxPage),
		"the page must remember the previous status so focus moves on the edge, not every render",
	);
	const opening = guardedBlock(sandboxPage, /if\s*\(\s*isInReview\s*&&\s*!wasInReview\s*\)/);
	assert.ok(
		/\.focus\(\)/.test(opening),
		"the in_review edge must move focus, not merely record state",
	);
	assert.ok(
		/\[role="dialog"\]/.test(opening),
		`the opening focus target must be scoped to the dialog, got: ${opening.replace(/\s+/g, " ")}`,
	);
	assert.ok(
		/previousStatusRef\.current\s*=\s*state\.status/.test(sandboxPage),
		"the remembered status must be updated after each transition",
	);
});

test("focus: closing a review restores focus to the request-review control", () => {
	assert.ok(
		/Request human review/.test(sandboxPage),
		"the page must identify the control that opened the review",
	);
	assert.ok(
		/reviewOpenerRef|openerRef/.test(sandboxPage),
		"the opener must be captured in a ref, not re-derived after the DOM changed",
	);
	const closing = guardedBlock(sandboxPage, /if\s*\(\s*!isInReview\s*&&\s*wasInReview\s*\)/);
	assert.ok(
		/\.focus\(\)/.test(closing),
		"leaving in_review must hand focus back rather than strand it on <body>",
	);
	assert.ok(
		/isConnected/.test(closing),
		"focus must only be restored to a node still in the document",
	);
	assert.equal(
		/\[role="dialog"\]/.test(closing),
		false,
		"the restore target must be the opener, not the dialog that just unmounted",
	);
	assert.ok(
		sandboxPage.indexOf("Request human review") >= 0 &&
			!/reviewOpenerRef\.current\s*=\s*document\.activeElement/.test(sandboxPage),
		"the opener must be the review control, not whatever happened to be focused",
	);
});

test("focus: the restore skips an unfocusable opener and falls back to <main>", () => {
	// Approving commits the scenario, which disables "Request human review".
	// focus() on a disabled button is a no-op, so an unguarded restore strands
	// focus on <body> and the next Tab starts from the top of the document.
	const closing = guardedBlock(
		sandboxPage,
		/if\s*\(\s*!isInReview\s*&&\s*wasInReview\s*\)/,
	);
	const declaration = closing.match(
		/const\s+(\w+)\s*=\s*(?:reviewOpenerRef|openerRef)\.current/,
	);
	assert.ok(
		declaration,
		"the restore must read the captured opener out of its ref",
	);
	const opener = declaration[1];

	assert.ok(
		new RegExp(
			`!\\s*${opener}\\??\\.disabled|${opener}\\??\\.disabled\\s*===\\s*false|` +
				`${opener}\\??\\.matches\\(\\s*["'](?::enabled|:not\\(:disabled\\))["']\\s*\\)`,
		).test(closing),
		`the restore must check that the opener is not disabled, got: ${closing.replace(/\s+/g, " ")}`,
	);
	assert.ok(
		new RegExp(`${opener}\\??\\.isConnected`).test(closing),
		"the opener must still be in the document before it is focused",
	);

	const focusCalls = [...closing.matchAll(/\.focus\(\)/g)];
	assert.ok(
		focusCalls.length >= 2,
		"the restore needs both an opener focus and a fallback focus",
	);
	const openerFocus = closing.search(
		new RegExp(`${opener}\\s*\\??\\.?\\s*focus\\(\\)`),
	);
	assert.ok(
		openerFocus >= 0,
		`a focusable opener must still receive focus, so rejecting a review returns to "Request human review", got: ${closing.replace(/\s+/g, " ")}`,
	);

	const fallback = closing.slice(openerFocus);
	assert.ok(
		/querySelector[^\n]*["'`]main["'`]|["'`]main["'`][\s\S]{0,80}?\.focus\(\)/.test(
			fallback,
		),
		`the fallback target must be <main>, got: ${fallback.replace(/\s+/g, " ")}`,
	);
	assert.ok(
		/\.focus\(\)/.test(fallback.slice(fallback.indexOf("main"))),
		"the fallback must actually move focus, not merely look <main> up",
	);
	const mainTagStart = sandboxPage.indexOf("<main");
	const mainTag = sandboxPage.slice(
		mainTagStart,
		findTagEnd(sandboxPage, mainTagStart) + 1,
	);
	assert.ok(
		/tabIndex\s*=\s*-1/.test(closing) || /tabIndex=\{-1\}/.test(mainTag),
		"<main> must be made programmatically focusable (tabIndex -1) or focus() is a no-op",
	);
	assert.equal(
		/\[role="dialog"\]|document\.body\.focus\(\)/.test(closing),
		false,
		"the fallback must not target the unmounted dialog or <body>",
	);
});

test("focus: while a review is open only the dialog is reachable", () => {
	const mainStart = sandboxPage.indexOf("<main");
	assert.ok(mainStart >= 0, "sandbox-page.tsx renders a <main>");
	const mainTag = sandboxPage.slice(
		mainStart,
		findTagEnd(sandboxPage, mainStart) + 1,
	);
	assert.ok(
		/inert=\{[^}]*state\.status\s*===\s*"in_review"/.test(mainTag),
		`<main> must stay inert while in_review, got: ${mainTag.replace(/\s+/g, " ")}`,
	);
	const mainClose = sandboxPage.lastIndexOf("</main>");
	assert.equal(
		sandboxPage.slice(mainStart, mainClose).includes("<ApprovalDialog"),
		false,
		"the dialog inside inert <main> would be unactivatable",
	);
	assert.ok(
		/<ApprovalDialog\s+onCommandResult=\{handleCommandResult\}/.test(
			sandboxPage.slice(mainClose),
		),
		"ApprovalDialog must remain a sibling after </main>",
	);

	const headerStart = rootRoute.indexOf("<header");
	assert.ok(headerStart >= 0, "__root.tsx renders the account header");
	const headerTag = rootRoute.slice(
		headerStart,
		findTagEnd(rootRoute, headerStart) + 1,
	);
	for (const attribute of ["inert", "aria-hidden"]) {
		assert.ok(
			new RegExp(`${attribute}=\\{inReview\\}`).test(headerTag),
			`the root header must carry ${attribute}={inReview}; sign-out must not be tabbable behind the dialog`,
		);
	}
	assert.equal(
		/\{children\}[\s\S]{0,80}inert/.test(rootRoute) ||
			/inert[\s\S]{0,200}\{children\}/.test(
				rootRoute.slice(rootRoute.indexOf("</header>")),
			),
		false,
		"the children slot must never be inerted; the dialog itself lives there",
	);
});

await run("visual-actions");
