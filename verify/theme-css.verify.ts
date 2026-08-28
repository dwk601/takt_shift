/**
 * Locks in the `data-theme` override contract for src/styles.css.
 *
 * The stylesheet is the whole implementation: there is no JS theme runtime to
 * exercise, so these checks are source-inspecting like visual-system.verify.ts.
 * They assert structure (which selector owns which declaration), not formatting.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const stylesPath = join(repoRoot, "src/styles.css");

function read(): string {
	return readFileSync(stylesPath, "utf8");
}

/** Body of the `{ ... }` block whose opening brace is at/after `from`. */
function balancedBlock(
	source: string,
	from: number,
): { body: string; start: number; end: number } {
	const open = source.indexOf("{", from);
	assert.ok(open >= 0, `no block opens after index ${from} in src/styles.css`);
	let depth = 0;
	for (let i = open; i < source.length; i += 1) {
		if (source[i] === "{") depth += 1;
		else if (source[i] === "}") {
			depth -= 1;
			if (depth === 0) {
				return { body: source.slice(open + 1, i), start: open, end: i };
			}
		}
	}
	throw new Error("unbalanced braces in src/styles.css");
}

/**
 * All rule bodies in `scope` whose selector matches `selector`, comparing
 * selectors modulo whitespace so formatting churn cannot fake a pass or a fail.
 */
function rules(scope: string, selector: string): string[] {
	const found: string[] = [];
	const source = selector
		.trim()
		.split(/\s+/)
		.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
		.join("\\s+");
	const pattern = new RegExp(`(?:^|[};])\\s*${source}\\s*\\{`, "g");
	for (const match of scope.matchAll(pattern)) {
		found.push(balancedBlock(scope, match.index + match[0].length - 1).body);
	}
	return found;
}

/** The single rule body for `selector`; fails when absent or duplicated. */
function rule(scope: string, selector: string): string {
	const found = rules(scope, selector);
	assert.equal(
		found.length,
		1,
		`src/styles.css must declare exactly one \`${selector}\` rule in this scope, found ${found.length}`,
	);
	return found[0];
}

/** Custom-property / declaration map for a rule body, nested blocks excluded. */
function declarations(body: string): Record<string, string> {
	const flat = body.replace(/\{[^{}]*\}/g, "");
	const map: Record<string, string> = {};
	for (const match of flat.matchAll(/([-a-zA-Z][-a-zA-Z0-9]*)\s*:\s*([^;]+);/g)) {
		map[match[1]] = match[2].trim().replace(/\s+/g, " ");
	}
	return map;
}

/** Body of the `@media (prefers-color-scheme: dark)` block. */
function darkMediaBlock(styles: string): string {
	const match = /@media\s*\(\s*prefers-color-scheme:\s*dark\s*\)/.exec(styles);
	assert.ok(match, "src/styles.css must keep @media (prefers-color-scheme: dark)");
	return balancedBlock(styles, match.index + match[0].length).body;
}

const LIGHT_TOKENS: Record<string, string> = {
	"--bg": "#fafaf9",
	"--surface": "#fdfdfc",
	"--surface-raised": "#f4f4f3",
	"--fg": "#18181b",
	"--fg-muted": "#57575e",
	"--line": "rgba(24, 24, 27, 0.11)",
	"--scrim": "rgba(24, 24, 27, 0.45)",
	"--accent": "#1d4ed8",
	"--accent-fg": "#fafafa",
	"--ok": "#146c4a",
	"--warn": "#8a5a00",
	"--danger": "#a11f1c",
};

const DARK_TOKENS: Record<string, string> = {
	"--bg": "#0f0f11",
	"--surface": "#17171a",
	"--surface-raised": "#1e1e22",
	"--fg": "#ececee",
	"--fg-muted": "#9d9da6",
	"--line": "rgba(236, 236, 238, 0.13)",
	"--scrim": "rgba(0, 0, 0, 0.62)",
	"--accent": "#7ba2ff",
	"--accent-fg": "#0f0f11",
	"--ok": "#4ec98f",
	"--warn": "#e0b544",
	"--danger": "#f28b82",
};

const TOKEN_NAMES = Object.keys(LIGHT_TOKENS);

function assertTokens(
	body: string,
	expected: Record<string, string>,
	label: string,
): void {
	const decls = declarations(body);
	for (const [token, value] of Object.entries(expected)) {
		assert.equal(
			decls[token],
			value,
			`${label} must set ${token}: ${value} (got ${decls[token] ?? "nothing"})`,
		);
	}
}

// ---------------------------------------------------------------------------
// 1. Light tokens stay on the bare :root, untouched by the override work.
// ---------------------------------------------------------------------------

test("light: the bare :root still owns every light token at its original value", () => {
	const styles = read();
	const bodies = rules(styles, ":root");
	assert.equal(
		bodies.length,
		1,
		`exactly one bare \`:root\` rule may define the light palette, found ${bodies.length}`,
	);
	assertTokens(bodies[0], LIGHT_TOKENS, "the bare :root rule");
});

test("light: the bare :root rule declares no color-scheme of its own", () => {
	const styles = read();
	const decls = declarations(rules(styles, ":root")[0] ?? "");
	assert.equal(
		"color-scheme" in decls,
		false,
		"color-scheme must live on the :root:not([data-theme]) / [data-theme] rules only",
	);
});

// ---------------------------------------------------------------------------
// 2. Dark tokens apply to OS-dark-without-override AND to an explicit override.
// ---------------------------------------------------------------------------

test("dark: OS dark with no data-theme sets every dark token", () => {
	const styles = read();
	const media = darkMediaBlock(styles);
	const body = rule(media, ":root:not([data-theme])");
	assertTokens(
		body,
		DARK_TOKENS,
		"@media (prefers-color-scheme: dark) :root:not([data-theme])",
	);
});

test("dark: :root[data-theme=\"dark\"] sets every dark token", () => {
	const styles = read();
	const bodies = rules(styles, ':root[data-theme="dark"]').filter((body) =>
		body.includes("--bg"),
	);
	assert.equal(
		bodies.length,
		1,
		`exactly one \`:root[data-theme="dark"]\` rule may define the dark palette, found ${bodies.length}`,
	);
	assertTokens(bodies[0], DARK_TOKENS, ':root[data-theme="dark"]');
});

test("dark: the two dark token blocks are declaration-for-declaration identical", () => {
	const styles = read();
	const media = declarations(rule(darkMediaBlock(styles), ":root:not([data-theme])"));
	const override = declarations(
		rules(styles, ':root[data-theme="dark"]').filter((body) =>
			body.includes("--bg"),
		)[0] ?? "",
	);
	const pick = (map: Record<string, string>) =>
		Object.fromEntries(
			TOKEN_NAMES.filter((token) => token in map).map((token) => [
				token,
				map[token],
			]),
		);
	assert.deepEqual(
		pick(override),
		pick(media),
		"the media-query and data-theme dark palettes must not drift apart",
	);
});

test("dark: an explicit theme is not overridden by the OS media query", () => {
	const styles = read();
	const media = darkMediaBlock(styles);
	const bare = rules(media, ":root");
	assert.deepEqual(
		bare,
		[],
		"the dark media query must scope tokens to :root:not([data-theme]), never bare :root",
	);
	for (const token of TOKEN_NAMES) {
		const light = declarations(rules(styles, ':root[data-theme="light"]')[0] ?? "");
		assert.equal(
			token in light,
			false,
			`:root[data-theme="light"] must inherit ${token} from :root, not restate it`,
		);
	}
});

// ---------------------------------------------------------------------------
// 3. color-scheme moved off html, body onto the three :root variants.
// ---------------------------------------------------------------------------

test("color-scheme: html, body carries no blanket color-scheme", () => {
	const styles = read();
	const body = rule(styles, "html, body");
	const decls = declarations(body);
	assert.equal(
		"color-scheme" in decls,
		false,
		"a blanket color-scheme on html, body would defeat the data-theme override",
	);
	assert.equal(decls.background, "var(--bg)", "html, body must still paint var(--bg)");
	assert.equal(decls.color, "var(--fg)", "html, body must still use var(--fg)");
});

test("color-scheme: each of the three :root variants declares its own value", () => {
	const styles = read();
	const expected: Array<[string, string]> = [
		[":root:not([data-theme])", "light dark"],
		[':root[data-theme="light"]', "light"],
		[':root[data-theme="dark"]', "dark"],
	];
	for (const [selector, value] of expected) {
		const owning = rules(styles, selector).filter(
			(body) => "color-scheme" in declarations(body),
		);
		assert.equal(
			owning.length,
			1,
			`exactly one \`${selector}\` rule must declare color-scheme, found ${owning.length}`,
		);
		assert.equal(
			declarations(owning[0])["color-scheme"],
			value,
			`${selector} must declare color-scheme: ${value}`,
		);
	}
});

test("color-scheme: no other selector declares color-scheme", () => {
	const styles = read();
	const allowed = new Set([
		":root:not([data-theme])",
		':root[data-theme="light"]',
		':root[data-theme="dark"]',
	]);
	const offenders: string[] = [];
	// The lookbehind keeps `@media (prefers-color-scheme: ...)` out of the scan.
	for (const match of styles.matchAll(/(?<!-)\bcolor-scheme\s*:/g)) {
		const open = styles.lastIndexOf("{", match.index);
		const prior = Math.max(
			styles.lastIndexOf("}", open),
			styles.lastIndexOf("{", open - 1),
		);
		const selector = styles
			.slice(prior + 1, open)
			.trim()
			.replace(/\s+/g, " ");
		if (!allowed.has(selector)) offenders.push(selector);
	}
	assert.deepEqual(
		offenders,
		[],
		`color-scheme may only sit on the three :root variants, found on: ${offenders.join(", ")}`,
	);
});

test("color-scheme: the OS default rule is not trapped inside the media query", () => {
	const styles = read();
	const media = darkMediaBlock(styles);
	assert.equal(
		/color-scheme\s*:/.test(media),
		false,
		"color-scheme: light dark must apply at all times, not only under OS dark",
	);
});

// ---------------------------------------------------------------------------
// 4. Icon swap is pure CSS, with a default plus three explicit override paths.
// ---------------------------------------------------------------------------

test("icons: .theme-icon-dark is hidden by default", () => {
	const styles = read();
	const body = rule(styles, ".theme-icon-dark");
	assert.equal(
		declarations(body).display,
		"none",
		".theme-icon-dark must default to display: none so light mode shows the sun",
	);
});

test("icons: OS dark with no data-theme swaps light out and dark in", () => {
	const styles = read();
	const media = darkMediaBlock(styles);
	assert.equal(
		declarations(rule(media, ":root:not([data-theme]) .theme-icon-light")).display,
		"none",
		"OS dark must hide .theme-icon-light",
	);
	assert.equal(
		declarations(rule(media, ":root:not([data-theme]) .theme-icon-dark")).display,
		"block",
		"OS dark must show .theme-icon-dark",
	);
});

test("icons: :root[data-theme=\"dark\"] forces the dark icon regardless of OS", () => {
	const styles = read();
	assert.equal(
		declarations(rule(styles, ':root[data-theme="dark"] .theme-icon-light')).display,
		"none",
		'[data-theme="dark"] must hide .theme-icon-light',
	);
	assert.equal(
		declarations(rule(styles, ':root[data-theme="dark"] .theme-icon-dark')).display,
		"block",
		'[data-theme="dark"] must show .theme-icon-dark',
	);
});

test("icons: :root[data-theme=\"light\"] forces the light icon regardless of OS", () => {
	const styles = read();
	assert.equal(
		declarations(rule(styles, ':root[data-theme="light"] .theme-icon-light')).display,
		"block",
		'[data-theme="light"] must show .theme-icon-light',
	);
	assert.equal(
		declarations(rule(styles, ':root[data-theme="light"] .theme-icon-dark')).display,
		"none",
		'[data-theme="light"] must hide .theme-icon-dark',
	);
});

test("icons: the swap needs no JavaScript hook classes", () => {
	const styles = read();
	for (const banned of [/\.theme-icon-dark\.is-/, /\.js-theme/, /\[data-icon=/]) {
		assert.equal(
			banned.test(styles),
			false,
			`the icon swap must be pure CSS, found ${banned}`,
		);
	}
});

// ---------------------------------------------------------------------------
// 5-7. Regressions the override work must not introduce.
// ---------------------------------------------------------------------------

test("regression: dark mode is still a media query, never a .dark class", () => {
	const styles = read();
	assert.ok(
		/@media\s*\(\s*prefers-color-scheme:\s*dark\s*\)/.test(styles),
		"prefers-color-scheme: dark must remain the OS-default path",
	);
	const found = [...styles.matchAll(/(?:^|[\s,>~+(])(?:html|:root)?\.dark\b/g)].map(
		(match) => match[0].trim(),
	);
	assert.deepEqual(found, [], `no .dark class selector is allowed: ${found.join(", ")}`);
	assert.equal(
		/@custom-variant\s+dark/.test(styles),
		false,
		"no @custom-variant dark shim may reappear",
	);
});

test("regression: @theme inline still maps every token to a Tailwind color", () => {
	const styles = read();
	const match = /@theme\s+inline/.exec(styles);
	assert.ok(match, "src/styles.css must keep its `@theme inline` block");
	const theme = declarations(balancedBlock(styles, match.index + match[0].length).body);
	for (const token of TOKEN_NAMES) {
		const key = `--color-${token.slice(2)}`;
		assert.equal(
			theme[key],
			`var(${token})`,
			`@theme inline must map ${key} to var(${token}) so overrides cascade`,
		);
	}
	assert.ok(theme["--font-sans"]?.includes("Geist"), "@theme keeps --font-sans");
	assert.ok(theme["--font-mono"]?.includes("Geist Mono"), "@theme keeps --font-mono");
	assert.equal(theme["--radius"], "4px", "--radius must stay 4px");
	assert.equal(theme["--radius-sm"], "2px", "--radius-sm must stay 2px");
});

test("regression: font faces, .page-wrap, and motion utilities survive", () => {
	const styles = read();
	const faces = [...styles.matchAll(/@font-face/g)].length;
	assert.equal(faces, 2, `both @font-face declarations must remain, found ${faces}`);
	assert.ok(
		styles.includes("/fonts/geist-variable.woff2") &&
			styles.includes("/fonts/geist-mono-variable.woff2"),
		"both vendored woff2 files must still be referenced",
	);

	const wrap = declarations(rule(styles, ".page-wrap"));
	assert.equal(wrap.width, "min(1200px, 100%)", ".page-wrap caps width");
	assert.equal(wrap["margin-inline"], "auto", ".page-wrap centers content");

	for (const utility of [".ui-transition", ".dialog-enter", ".status-fade"]) {
		assert.ok(
			rules(styles, utility).length >= 1,
			`${utility} must still be defined`,
		);
	}
	const reduce = /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/.exec(styles);
	assert.ok(reduce, "the prefers-reduced-motion block must remain");
	const block = balancedBlock(styles, reduce.index + reduce[0].length).body;
	for (const utility of [".ui-transition", ".dialog-enter", ".status-fade"]) {
		assert.ok(
			block.includes(utility),
			`the reduced-motion block must still neutralize ${utility}`,
		);
	}
});

test("regression: no pure #000 or #fff anywhere in the stylesheet", () => {
	const styles = read();
	const found = [...styles.matchAll(/#(?:000|fff|000000|ffffff)\b/gi)].map(
		(match) => match[0],
	);
	assert.deepEqual(
		found,
		[],
		`pure black/white in src/styles.css: ${found.join(", ")}`,
	);
});

test("regression: every token the app consumes is defined in both palettes", () => {
	const styles = read();
	const consumed = new Set(
		[...styles.matchAll(/var\((--[a-z-]+)\)/g)]
			.map((match) => match[1])
			.filter((token) => TOKEN_NAMES.includes(token)),
	);
	const light = declarations(rules(styles, ":root")[0] ?? "");
	const dark = declarations(
		rules(styles, ':root[data-theme="dark"]').filter((body) =>
			body.includes("--bg"),
		)[0] ?? "",
	);
	for (const token of consumed) {
		assert.ok(token in light, `${token} is consumed but missing from the light palette`);
		assert.ok(token in dark, `${token} is consumed but missing from the dark palette`);
	}
});

await run("theme-css");
