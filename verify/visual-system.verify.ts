import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const srcRoot = join(repoRoot, "src");

function read(path: string): string {
	return readFileSync(path, "utf8");
}

const pagePath = join(srcRoot, "components/sandbox-page.tsx");
const stylesPath = join(srcRoot, "styles.css");
const rootRoutePath = join(srcRoot, "routes/__root.tsx");
const appStatusPath = join(srcRoot, "components/app-status.tsx");
const publicDir = join(repoRoot, "public");
const fontsDir = join(repoRoot, "public/fonts");
const sansFont = join(fontsDir, "geist-variable.woff2");
const monoFont = join(fontsDir, "geist-mono-variable.woff2");
const pinFile = join(fontsDir, "PIN.txt");

/** Path A ships vendored Geist woff2 files; Path B ships system stacks only. */
const pathA = existsSync(sansFont) && existsSync(monoFont);

const EN_DASH = "\u2013";
const EM_DASH = "\u2014";

/**
 * The opening tag of `<name ...>`, brace- and quote-aware so a `=>` inside an
 * inline handler does not look like the end of the tag.
 */
function openTag(source: string, name: string): string {
	const start = source.indexOf(`<${name}`);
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

/** Every opening tag of `<name ...>`, in source order. */
function openTags(source: string, name: string): string[] {
	const tags: string[] = [];
	let cursor = 0;
	for (;;) {
		const start = source.indexOf(`<${name}`, cursor);
		if (start < 0) return tags;
		const tag = openTag(source.slice(start), name);
		tags.push(tag);
		cursor = start + tag.length;
	}
}

/** Balanced span starting at `open`, e.g. `[ ... ]` or `{ ... }`. */
function balanced(source: string, open: number, pair: "[]" | "{}"): string {
	let depth = 0;
	for (let index = open; index < source.length; index += 1) {
		const char = source[index];
		if (char === pair[0]) depth += 1;
		else if (char === pair[1]) {
			depth -= 1;
			if (depth === 0) return source.slice(open, index + 1);
		}
	}
	throw new Error(`unterminated ${pair} span`);
}

/** Whitespace-normalised object literals inside `head()`'s meta/links array. */
function headEntries(source: string, key: "meta" | "links"): string[] {
	const match = new RegExp(`\\b${key}:\\s*\\[`).exec(source);
	assert.ok(match, `__root.tsx head() must declare ${key}: [ ... ]`);
	const body = balanced(source, match.index + match[0].length - 1, "[]");
	const entries: string[] = [];
	let depth = 0;
	let start = -1;
	for (let index = 0; index < body.length; index += 1) {
		const char = body[index];
		if (char === "{") {
			if (depth === 0) start = index;
			depth += 1;
		} else if (char === "}") {
			depth -= 1;
			if (depth === 0) {
				entries.push(body.slice(start, index + 1).replace(/\s+/g, " "));
			}
		}
	}
	assert.ok(entries.length > 0, `head().${key} must not be empty`);
	return entries;
}

/** The options object passed to `createRootRoute({ ... })`. */
function rootRouteOptions(source: string): string {
	const marker = "createRootRoute({";
	const start = source.indexOf(marker);
	assert.ok(start >= 0, "__root.tsx must call createRootRoute({ ... })");
	return balanced(source, start + marker.length - 1, "{}");
}

/** Byte span of the outermost `<main ...>` ... `</main>` element. */
function mainSpan(source: string): { inner: string; after: string } {
	const openStart = source.indexOf("<main");
	assert.ok(openStart >= 0, "sandbox-page.tsx renders a <main> element");
	const closeStart = source.lastIndexOf("</main>");
	assert.ok(
		closeStart > openStart,
		"sandbox-page.tsx closes its <main> element",
	);
	return {
		inner: source.slice(openStart, closeStart + "</main>".length),
		after: source.slice(closeStart + "</main>".length),
	};
}

// ---------------------------------------------------------------------------
// 1-3. Page shell semantics survive the restyle.
// ---------------------------------------------------------------------------

test("shell: <main> is inert while the status is in_review", () => {
	const source = read(pagePath);
	const { inner } = mainSpan(source);
	assert.ok(
		/inert=\{[^}]*in_review/.test(inner),
		"the <main> element must carry inert={state.status === \"in_review\"}",
	);
});

test("shell: ApprovalDialog is a sibling after </main>, never a child", () => {
	const source = read(pagePath);
	const { inner, after } = mainSpan(source);
	assert.equal(
		inner.includes("<ApprovalDialog"),
		false,
		"ApprovalDialog inside inert <main> would be unactivatable in in_review",
	);
	assert.ok(
		after.includes("<ApprovalDialog"),
		"ApprovalDialog must render after </main> in the same component",
	);
	assert.ok(
		/<ApprovalDialog\s+onCommandResult=\{handleCommandResult\}/.test(after),
		"the relocated dialog keeps its onCommandResult={handleCommandResult} prop",
	);
});

test("shell: handleCommandResult still exists and is passed to children", () => {
	const source = read(pagePath);
	assert.ok(
		/function handleCommandResult\(/.test(source),
		"handleCommandResult must remain the single result sink",
	);
	for (const child of ["Controls", "ScenarioBoard", "ApprovalDialog"]) {
		assert.ok(
			new RegExp(`<${child}[^>]*onCommandResult=\\{handleCommandResult\\}`, "s").test(
				source,
			),
			`${child} must still receive handleCommandResult`,
		);
	}
});

test("shell: the optimizer notice keeps aria-live=\"polite\"", () => {
	const source = read(pagePath);
	assert.ok(
		source.includes('aria-live="polite"'),
		"the optimizer notice must stay a polite live region",
	);
	const noticeIndex = source.indexOf('aria-live="polite"');
	const window = source.slice(noticeIndex, noticeIndex + 900);
	assert.ok(
		window.includes("Optimizer found a feasible improvement.") &&
			window.includes(
				"Optimizer found no feasible improvement; the draft is unchanged.",
			),
		"the live region must still hold the exact optimizer copy",
	);
});

// ---------------------------------------------------------------------------
// 4-6. Token stylesheet and component variant hygiene.
// ---------------------------------------------------------------------------

test("styles: the old decorative layer is gone", () => {
	const styles = read(stylesPath);
	const banned: Array<[string, RegExp]> = [
		["Google Fonts @import", /@import\s+url\(\s*["']?https?:\/\/fonts\.google/i],
		["fonts.googleapis.com reference", /fonts\.(googleapis|gstatic)\.com/i],
		["Fraunces", /Fraunces/i],
		["Manrope", /Manrope/i],
		[".island-shell", /\.island-shell\b/],
		[".feature-card", /\.feature-card\b/],
		[".rise-in", /\.rise-in\b/],
		[".display-title", /\.display-title\b/],
		["backdrop-filter", /backdrop-filter/i],
		["@custom-variant dark", /@custom-variant\s+dark/],
	];
	for (const [label, pattern] of banned) {
		assert.equal(
			pattern.test(styles),
			false,
			`src/styles.css must not contain ${label}`,
		);
	}
});

test("styles: no pure #000 or #fff", () => {
	const styles = read(stylesPath);
	const found = [...styles.matchAll(/#(?:000|fff|000000|ffffff)\b/gi)].map(
		(match) => match[0],
	);
	assert.deepEqual(found, [], `pure black/white in src/styles.css: ${found.join(", ")}`);
});

test("styles: the required CSS variables are defined", () => {
	const styles = read(stylesPath);
	const required = [
		"--bg",
		"--surface",
		"--surface-raised",
		"--fg",
		"--fg-muted",
		"--line",
		"--scrim",
		"--accent",
		"--accent-fg",
		"--ok",
		"--warn",
		"--danger",
	];
	for (const token of required) {
		assert.ok(
			new RegExp(`^\\s*${token}:\\s*\\S`, "m").test(styles),
			`src/styles.css must define ${token}`,
		);
	}
});

test("styles: @theme maps the palette, fonts, and radii", () => {
	const styles = read(stylesPath);
	const themeIndex = styles.indexOf("@theme");
	assert.ok(themeIndex >= 0, "src/styles.css must declare an @theme block");
	const theme = styles.slice(themeIndex, styles.indexOf("}", themeIndex) + 1);
	const required = [
		"--color-bg",
		"--color-surface",
		"--color-surface-raised",
		"--color-fg",
		"--color-fg-muted",
		"--color-line",
		"--color-scrim",
		"--color-accent",
		"--color-accent-fg",
		"--color-ok",
		"--color-warn",
		"--color-danger",
		"--font-sans",
		"--font-mono",
		"--radius",
		"--radius-sm",
	];
	for (const key of required) {
		assert.ok(
			new RegExp(`^\\s*${key}:\\s*\\S`, "m").test(theme),
			`@theme must expose ${key}`,
		);
	}
	assert.ok(/--radius:\s*4px/.test(theme), "--radius must be 4px");
	assert.ok(/--radius-sm:\s*2px/.test(theme), "--radius-sm must be 2px");
});

test("styles: the dark swap is a media query, not a .dark class", () => {
	const styles = read(stylesPath);
	assert.ok(
		/@media\s*\(prefers-color-scheme:\s*dark\)/.test(styles),
		"dark values must come from prefers-color-scheme",
	);
	assert.equal(
		/^\s*(html|:root)?\.dark\b/m.test(styles),
		false,
		"there must be no .dark class selector",
	);
});

test("styles: motion utilities collapse under prefers-reduced-motion", () => {
	const styles = read(stylesPath);
	assert.ok(/\.ui-transition\b/.test(styles), "styles define .ui-transition");
	assert.ok(/\.dialog-enter\b/.test(styles), "styles define .dialog-enter");
	assert.ok(/\.status-fade\b/.test(styles), "styles define .status-fade");
	const reduceIndex = styles.indexOf("prefers-reduced-motion");
	assert.ok(
		reduceIndex >= 0,
		"src/styles.css must contain a prefers-reduced-motion block",
	);
	const block = styles.slice(reduceIndex);
	for (const selector of [".ui-transition", ".dialog-enter", ".status-fade"]) {
		assert.ok(
			block.includes(selector),
			`the reduced-motion block must neutralize ${selector}`,
		);
	}
	assert.ok(
		/:active\s*\{[^}]*transform:\s*none/.test(block),
		"the reduced-motion block must neutralize the button press transform",
	);
});

test("page: sandbox-page.tsx uses no dark: variant", () => {
	const source = read(pagePath);
	const found = [...source.matchAll(/\bdark:[a-z[]/g)].map((match) => match[0]);
	assert.deepEqual(
		found,
		[],
		`dark: utilities must not appear in sandbox-page.tsx: ${found.join(", ")}`,
	);
});

test("layout: .page-wrap centers width only and leaves gutters to utilities", () => {
	const styles = read(stylesPath);
	const start = styles.indexOf(".page-wrap");
	assert.ok(start >= 0, "src/styles.css must define .page-wrap");
	const rule = styles.slice(start, styles.indexOf("}", start) + 1);
	assert.ok(
		/width:\s*min\(1200px,\s*100%\)/.test(rule),
		".page-wrap must cap the content width at 1200px",
	);
	assert.ok(
		/margin-inline:\s*auto/.test(rule),
		".page-wrap must center the content",
	);
	const padding = [
		...rule.matchAll(/^\s*(padding(?:-inline|-left|-right)?):/gm),
	].map((match) => match[1]);
	assert.deepEqual(
		padding,
		[],
		`.page-wrap must not pin ${padding.join(", ")}; it would fight px-4 md:px-6 lg:px-8`,
	);
});

test("layout: <main> declares the responsive gutter utilities", () => {
	const source = read(pagePath);
	const { inner } = mainSpan(source);
	const openTag = inner.slice(0, inner.indexOf(">") + 1);
	assert.ok(
		openTag.includes("page-wrap"),
		"<main> must carry the .page-wrap container class",
	);
	for (const utility of ["px-4", "md:px-6", "lg:px-8"]) {
		assert.ok(
			new RegExp(`(?:^|[\\s"])${utility.replace(":", "\\:")}(?:[\\s"]|$)`).test(
				openTag,
			),
			`<main> must include the ${utility} gutter, got: ${openTag.trim()}`,
		);
	}
});

test("page: no pill or oversized radii in sandbox-page.tsx", () => {
	const source = read(pagePath);
	const found = [
		...source.matchAll(/rounded-(?:full|xl|2xl|3xl)\b/g),
	].map((match) => match[0]);
	assert.deepEqual(found, [], `banned radii: ${found.join(", ")}`);
});

// ---------------------------------------------------------------------------
// 7-9. Font vendoring: Path A and Path B are both legal, but must be coherent.
// ---------------------------------------------------------------------------

test(`fonts: the vendored font path is coherent (detected: Path ${pathA ? "A" : "B"})`, () => {
	const styles = read(stylesPath);
	const root = read(rootRoutePath);
	const preloads = [...root.matchAll(/\{[^{}]*rel:\s*"preload"[^{}]*\}/gs)].map(
		(match) => match[0],
	);

	if (!pathA) {
		assert.equal(
			existsSync(sansFont) || existsSync(monoFont),
			false,
			"Path B must ship neither woff2 file",
		);
		assert.equal(
			/@font-face/.test(styles),
			false,
			"Path B must not declare @font-face",
		);
		assert.deepEqual(
			preloads,
			[],
			"Path B must not preload fonts that are not shipped",
		);
		return;
	}

	assert.ok(
		/@font-face[\s\S]*?url\(\s*["']\/fonts\/geist-variable\.woff2["']\s*\)/.test(
			styles,
		),
		"@font-face must reference /fonts/geist-variable.woff2",
	);
	assert.ok(
		/@font-face[\s\S]*?url\(\s*["']\/fonts\/geist-mono-variable\.woff2["']\s*\)/.test(
			styles,
		),
		"@font-face must reference /fonts/geist-mono-variable.woff2",
	);
	assert.ok(
		/font-display:\s*swap/.test(styles),
		"@font-face must use font-display: swap",
	);
	assert.ok(
		/font-weight:\s*100\s+900/.test(styles),
		"the variable faces must declare font-weight: 100 900",
	);
	assert.ok(
		existsSync(join(fontsDir, "OFL.txt")),
		"Path A must ship public/fonts/OFL.txt alongside the woff2 files",
	);

	assert.equal(
		preloads.length,
		2,
		`Path A must preload exactly the two font families, found ${preloads.length}`,
	);
	for (const href of [
		"/fonts/geist-variable.woff2",
		"/fonts/geist-mono-variable.woff2",
	]) {
		const link = preloads.find((entry) => entry.includes(href));
		assert.ok(link, `__root.tsx must preload ${href}`);
		assert.ok(/as:\s*"font"/.test(link), `${href} preload needs as: "font"`);
		assert.ok(
			/type:\s*"font\/woff2"/.test(link),
			`${href} preload needs type: "font/woff2"`,
		);
		assert.ok(
			/cross[Oo]rigin:\s*""/.test(link),
			`${href} preload needs an anonymous crossOrigin`,
		);
	}
});

test("root: the document title is takt_shift", () => {
	const root = read(rootRoutePath);
	const titles = [...root.matchAll(/title:\s*"([^"]*)"/g)].map(
		(match) => match[1],
	);
	assert.deepEqual(
		titles,
		["takt_shift"],
		"the document title must be exactly takt_shift",
	);
	assert.ok(
		root.includes("appCss"),
		"__root.tsx must keep the stylesheet link",
	);
	// The color-scheme meta was intentionally removed by the theme-ui task: a
	// static `light dark` hint fights the explicit data-theme override that the
	// toggle writes. Its absence is asserted in verify/theme-ui.verify.ts.
	assert.ok(
		root.includes('charSet: "utf-8"') && root.includes('name: "viewport"'),
		"__root.tsx must keep the charset and viewport meta tags",
	);
});

test("fonts: PIN.txt exists iff Path A files exist and pins sha256 hashes", () => {
	assert.equal(
		existsSync(pinFile),
		pathA,
		pathA
			? "Path A must record public/fonts/PIN.txt"
			: "Path B must not ship public/fonts/PIN.txt",
	);
	if (!pathA) return;
	const pin = read(pinFile);
	const hashes = [...pin.matchAll(/\b[0-9a-f]{64}\b/g)].map((match) => match[0]);
	assert.ok(
		hashes.length >= 2,
		`PIN.txt must list a sha256 hash per woff2, found ${hashes.length}`,
	);
	assert.ok(
		pin.includes("geist-variable.woff2") &&
			pin.includes("geist-mono-variable.woff2"),
		"PIN.txt must name both renamed woff2 files",
	);
	assert.ok(
		/https?:\/\/\S*geist/i.test(pin) || /\bv\d+\.\d+\.\d+\b/.test(pin),
		"PIN.txt must record the exact upstream release tag or URL",
	);
	for (const file of [sansFont, monoFont]) {
		const digest = createHash("sha256")
			.update(readFileSync(file))
			.digest("hex");
		assert.ok(
			hashes.includes(digest),
			`PIN.txt does not pin the committed ${file.split("/").pop()} (${digest})`,
		);
	}
});

// ---------------------------------------------------------------------------
// 10. Copy hygiene.
// ---------------------------------------------------------------------------

test("copy: sandbox-page.tsx contains no en-dash or em-dash", () => {
	const source = read(pagePath);
	const offenders: string[] = [];
	source.split("\n").forEach((line, index) => {
		if (line.includes(EN_DASH) || line.includes(EM_DASH)) {
			offenders.push(`src/components/sandbox-page.tsx:${index + 1}: ${line.trim()}`);
		}
	});
	assert.deepEqual(
		offenders,
		[],
		`fancy dashes in visible strings:\n${offenders.join("\n")}`,
	);
});

test("copy: at most one middot per line in sandbox-page.tsx", () => {
	const source = read(pagePath);
	const offenders: string[] = [];
	source.split("\n").forEach((line, index) => {
		const count = (line.match(/\u00b7/g) ?? []).length;
		if (count > 1) {
			offenders.push(`src/components/sandbox-page.tsx:${index + 1} (${count})`);
		}
	});
	assert.deepEqual(offenders, [], `too many middots: ${offenders.join(", ")}`);
});

test("copy: the hero eyebrow survives without legacy island classes", () => {
	const source = read(pagePath);
	assert.ok(
		source.includes("TAKT / SHIFT"),
		"the hero eyebrow copy must be unchanged",
	);
	for (const legacy of ["island-kicker", "island-shell"]) {
		assert.equal(
			source.includes(legacy),
			false,
			`sandbox-page.tsx must not reference the removed .${legacy} class`,
		);
	}
});

// ---------------------------------------------------------------------------
// 11. Document identity: the shipped title, description and favicon.
// ---------------------------------------------------------------------------

const APP_TITLE = "takt_shift";
const APP_DESCRIPTION =
	"A WebMCP production-scheduling sandbox with a human approval gate.";

test("identity: head.meta declares exactly one title, and it is takt_shift", () => {
	const root = read(rootRoutePath);
	const titles = headEntries(root, "meta").filter((entry) =>
		/\btitle:/.test(entry),
	);
	assert.equal(
		titles.length,
		1,
		`exactly one title entry must exist, found ${titles.length}`,
	);
	assert.ok(
		new RegExp(`title:\\s*"${APP_TITLE}"`).test(titles[0]),
		`the document title must be exactly ${APP_TITLE}, got: ${titles[0]}`,
	);
});

test("identity: head.meta carries the exact description sentence", () => {
	const root = read(rootRoutePath);
	const descriptions = headEntries(root, "meta").filter((entry) =>
		/name:\s*"description"/.test(entry),
	);
	assert.equal(
		descriptions.length,
		1,
		`exactly one description meta must exist, found ${descriptions.length}`,
	);
	const content = descriptions[0].match(/content:\s*"([^"]*)"/);
	assert.ok(content, "the description meta must set a content string");
	assert.equal(
		content[1],
		APP_DESCRIPTION,
		"the description copy is contract; it is what a link preview shows",
	);
});

test("identity: charset and viewport stay, color-scheme stays gone", () => {
	const root = read(rootRoutePath);
	const meta = headEntries(root, "meta");
	assert.ok(
		meta.some((entry) => /charSet:\s*"utf-8"/.test(entry)),
		'head().meta must keep charSet: "utf-8"',
	);
	const viewport = meta.find((entry) => /name:\s*"viewport"/.test(entry));
	assert.ok(viewport, "head().meta must keep the viewport meta");
	assert.ok(
		/content:\s*"width=device-width, initial-scale=1"/.test(viewport),
		`the viewport content must be unchanged, got: ${viewport}`,
	);
	assert.equal(
		meta.some((entry) => /"color-scheme"|"light dark"/.test(entry)),
		false,
		"a static color-scheme meta would fight the explicit data-theme override",
	);
});

test("identity: head.links declare an icon whose asset ships in public/", () => {
	const root = read(rootRoutePath);
	const icons = headEntries(root, "links").filter((entry) =>
		/rel:\s*"(?:shortcut )?icon"|rel:\s*"apple-touch-icon"/.test(entry),
	);
	assert.ok(
		icons.length > 0,
		"head().links must declare a favicon/icon rel so the tab is not blank",
	);
	for (const icon of icons) {
		const href = icon.match(/href:\s*"([^"]+)"/);
		assert.ok(href, `the icon link must set an href, got: ${icon}`);
		assert.ok(
			href[1].startsWith("/"),
			`the icon href must be a root-relative public asset, got: ${href[1]}`,
		);
		const asset = join(publicDir, href[1].replace(/^\//, ""));
		assert.ok(
			existsSync(asset),
			`public/${href[1].replace(/^\//, "")} must exist; the link would 404`,
		);
		assert.ok(
			readFileSync(asset).byteLength > 0,
			`public${href[1]} must not be an empty placeholder`,
		);
	}
	assert.ok(
		existsSync(join(publicDir, "favicon.ico")),
		"public/favicon.ico must exist; browsers request /favicon.ico unasked",
	);
});

test("identity: the two font preloads and the appCss stylesheet remain", () => {
	const root = read(rootRoutePath);
	const links = headEntries(root, "links");
	assert.equal(
		links.filter((entry) => /rel:\s*"preload"/.test(entry)).length,
		2,
		"exactly the two font preloads must survive the identity pass",
	);
	const stylesheets = links.filter((entry) => /rel:\s*"stylesheet"/.test(entry));
	assert.equal(stylesheets.length, 1, "one stylesheet link must remain");
	assert.ok(
		/href:\s*appCss/.test(stylesheets[0]),
		`the stylesheet must be the imported appCss url, got: ${stylesheets[0]}`,
	);
	assert.ok(
		/import appCss from "[^"]*styles\.css\?url"/.test(root),
		"appCss must come from the ?url import of src/styles.css",
	);
});

// ---------------------------------------------------------------------------
// 12. Fallback surfaces: 404 and error pages.
// ---------------------------------------------------------------------------

test("fallback: createRootRoute wires notFoundComponent and errorComponent", () => {
	const root = read(rootRoutePath);
	const options = rootRouteOptions(root);
	for (const [field, kind] of [
		["notFoundComponent", "not-found"],
		["errorComponent", "error"],
	] as const) {
		assert.ok(
			new RegExp(`\\b${field}:`).test(options),
			`createRootRoute must define ${field}`,
		);
		assert.ok(
			new RegExp(
				`${field}:[\\s\\S]{0,160}<AppStatus[^>]*kind="${kind}"`,
			).test(options),
			`${field} must render <AppStatus kind="${kind}" />`,
		);
	}
	assert.ok(
		/import\s*\{\s*AppStatus\s*\}\s*from\s*"[^"]*components\/app-status"/.test(
			root,
		),
		"both fallbacks must share the AppStatus component",
	);
	assert.ok(
		/\bshellComponent:\s*RootDocument/.test(options),
		"the document shell must stay wired so fallbacks render inside it",
	);
});

test("fallback: the shared status UI is token-driven and links to / and /workspace", () => {
	const source = read(appStatusPath);
	for (const token of ["bg-canvas", "text-fg", "border-line"]) {
		assert.ok(
			new RegExp(`(?:^|[\\s"])${token}(?:[\\s"]|$)`, "m").test(source),
			`app-status.tsx must use the ${token} token`,
		);
	}
	assert.ok(
		/import\s*\{\s*Link\s*\}\s*from\s*"@tanstack\/react-router"/.test(source),
		"the way home must be a router Link, not a full page reload",
	);
	const links = openTags(source, "Link");
	assert.deepEqual(
		links.map((tag) => tag.match(/to="([^"]+)"/)?.[1]),
		["/", "/workspace"],
		`the fallback must offer both the public landing and the workspace, got: ${links
			.map((tag) => tag.trim())
			.join(" | ")}`,
	);
	assert.ok(
		/<main\b/.test(source),
		"the fallback must still expose a main landmark",
	);
});

test("fallback: the two ways out are one wrapped group, not stacked blocks", () => {
	const source = read(appStatusPath);
	const group = openTag(source.slice(source.indexOf("<div")), "div");
	assert.ok(
		/flex/.test(group) && /flex-wrap/.test(group) && /gap-/.test(group),
		`the two fallback links share one wrapping flex row, got: ${group.trim()}`,
	);
	assert.deepEqual(
		[...source.matchAll(/rounded-(?:full|xl|2xl|3xl)/g)].map(
			(match) => match[0],
		),
		[],
		"the second control must not arrive as a pill or an oversized radius",
	);
});

test("fallback: the two kinds are a closed union with distinct copy", () => {
	const source = read(appStatusPath);
	assert.ok(
		/kind:\s*"not-found"\s*\|\s*"error"/.test(source),
		'AppStatus must accept exactly kind: "not-found" | "error"',
	);
	assert.ok(
		/kind\s*===\s*"not-found"/.test(source),
		"the copy must branch on the kind",
	);
	const headings = [...source.matchAll(/\?\s*"([^"]{12,})"\s*:\s*"([^"]{12,})"/g)];
	assert.ok(
		headings.length > 0,
		"the 404 and error branches must render different sentences",
	);
	for (const [, notFound, error] of headings) {
		assert.notEqual(
			notFound,
			error,
			"a 404 and a crash must not read identically",
		);
	}
});

// ---------------------------------------------------------------------------
// 13. The review boundary reaches the root shell.
// ---------------------------------------------------------------------------

test("shell: the root header is inert and aria-hidden while a review is open", () => {
	const root = read(rootRoutePath);
	const tag = openTag(root, "header");
	assert.ok(
		/inert=\{inReview\}/.test(tag),
		`the root header must be inert while in_review, got: ${tag.trim()}`,
	);
	assert.ok(
		/aria-hidden=\{inReview\}/.test(tag),
		`the root header must be aria-hidden while in_review, got: ${tag.trim()}`,
	);
	const headerStart = root.indexOf("<header");
	const header = root.slice(headerStart, root.indexOf("</header>", headerStart));
	assert.equal(
		header.includes("HeaderUser"),
		false,
		"the public workspace has no account controls; sign-in chrome must not return",
	);
	assert.ok(
		/const \[inReview, setInReview\] = useState\(false\)/.test(root),
		"the boundary must default to open, never to inert",
	);
});

test("shell: the sandbox drives the root boundary from state.status", () => {
	const page = read(pagePath);
	assert.ok(
		/import\s*\{\s*useReviewBoundary\s*\}\s*from\s*"[^"]*routes\/__root"/.test(
			page,
		),
		"sandbox-page.tsx must consume the review boundary from the root route",
	);
	assert.ok(
		/setInReview\(\s*state\.status === "in_review"\s*\)/.test(page),
		"the boundary must mirror the in_review status exactly",
	);
	assert.ok(
		/setInReview\(false\)/.test(page),
		"unmounting the sandbox must release the boundary, not strand an inert header",
	);
});

// ---------------------------------------------------------------------------
// 14. The landing first viewport: one header-linked height, one layered scene.
//
// The markup side of these contracts (accessible name, mounted layers, call to
// action) is asserted in verify/pages.verify.ts. These checks own the geometry:
// what sets the height, what sizes the frame, and what fades.
// ---------------------------------------------------------------------------

const landingRoutePath = join(srcRoot, "routes/index.tsx");

/** Bodies of every rule in `scope` whose selector list is exactly `selector`. */
function cssRules(scope: string, selector: string): string[] {
	const escaped = selector
		.trim()
		.split(/\s+/)
		.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
		.join("\\s+");
	const pattern = new RegExp(`(?:^|[};])\\s*${escaped}\\s*\\{`, "g");
	return [...scope.matchAll(pattern)].map((match) =>
		balanced(scope, match.index + match[0].length - 1, "{}").slice(1, -1),
	);
}

/** The single rule body for `selector`; fails when absent or duplicated. */
function cssRule(scope: string, selector: string): string {
	const found = cssRules(scope, selector);
	assert.equal(
		found.length,
		1,
		`src/styles.css must declare exactly one \`${selector}\` rule in this scope, found ${found.length}`,
	);
	return found[0];
}

/** Declaration map for a rule body, whitespace-normalised. */
function cssDeclarations(body: string): Record<string, string> {
	const map: Record<string, string> = {};
	for (const match of body
		.replace(/\{[^{}]*\}/g, "")
		.matchAll(/([-a-zA-Z][-a-zA-Z0-9]*)\s*:\s*([^;]+);/g)) {
		map[match[1]] = match[2].trim().replace(/\s+/g, " ");
	}
	return map;
}

/** Every rule in `scope` as a normalised selector list plus its body. */
function cssRuleList(scope: string): { selectors: string[]; body: string }[] {
	const found: { selectors: string[]; body: string }[] = [];
	let cursor = 0;
	for (;;) {
		const open = scope.indexOf("{", cursor);
		if (open < 0) return found;
		const prelude = scope.slice(cursor, open).trim();
		const block = balanced(scope, open, "{}");
		if (!prelude.startsWith("@")) {
			found.push({
				selectors: prelude
					.split(",")
					.map((entry) => entry.replace(/\s+/g, " ").trim())
					.filter(Boolean),
				body: block.slice(1, -1),
			});
		}
		cursor = open + block.length;
	}
}

/** The stylesheet with every at-rule block (media, theme, font-face) removed. */
function topLevelRules(styles: string): string {
	let kept = "";
	let cursor = 0;
	for (;;) {
		const at = styles.indexOf("@", cursor);
		if (at < 0) return kept + styles.slice(cursor);
		const open = styles.indexOf("{", at);
		if (open < 0) return kept + styles.slice(cursor, at);
		const block = balanced(styles, open, "{}");
		kept += styles.slice(cursor, at);
		cursor = open + block.length;
	}
}

/** Body of the at-rule block whose prelude matches `pattern`. */
function atRuleBlock(styles: string, pattern: RegExp, label: string): string {
	const match = pattern.exec(styles);
	assert.ok(match, `src/styles.css must declare ${label}`);
	const open = styles.indexOf("{", match.index + match[0].length);
	assert.ok(open >= 0, `${label} must open a block`);
	return balanced(styles, open, "{}").slice(1, -1);
}

/** Splits a CSS function's argument text at its top-level commas. */
function topLevelSplit(args: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let start = 0;
	for (let index = 0; index < args.length; index += 1) {
		const char = args[index];
		if (char === "(") depth += 1;
		else if (char === ")") depth -= 1;
		else if (char === "," && depth === 0) {
			parts.push(args.slice(start, index));
			start = index + 1;
		}
	}
	parts.push(args.slice(start));
	return parts.map((part) => part.trim()).filter((part) => part.length > 0);
}

/** Resolves a CSS length (including min/max/clamp) to px at a viewport width. */
function resolvePx(expression: string, viewportWidth: number): number {
	const text = expression.trim();
	const call = /^(min|max|clamp)\(([\s\S]*)\)$/.exec(text);
	if (call) {
		const parts = topLevelSplit(call[2]).map((part) =>
			resolvePx(part, viewportWidth),
		);
		if (call[1] === "min") return Math.min(...parts);
		if (call[1] === "max") return Math.max(...parts);
		return Math.min(Math.max(parts[0], parts[1]), parts[2]);
	}
	const length = /^(-?[\d.]+)(px|rem|em|vw|vmin)?$/.exec(text);
	assert.ok(length, `cannot resolve the CSS length \`${expression.trim()}\``);
	const value = Number(length[1]);
	switch (length[2]) {
		case "rem":
		case "em":
			return value * 16;
		case "vw":
		case "vmin":
			return (value / 100) * viewportWidth;
		default:
			return value;
	}
}

interface ResponsiveRule {
	at: number;
	min: number;
	max: number;
	where: string;
	decls: Record<string, string>;
}

/**
 * Every rule for `selector` in source order, tagged with the viewport-width
 * range its enclosing media query allows. Width-agnostic media queries (the
 * reduced-motion block, say) keep the range they inherit.
 */
function responsiveRules(styles: string, selector: string): ResponsiveRule[] {
	const found: ResponsiveRule[] = [];
	function walk(
		scope: string,
		offset: number,
		min: number,
		max: number,
		where: string,
	): void {
		let cursor = 0;
		for (;;) {
			const open = scope.indexOf("{", cursor);
			if (open < 0) return;
			const prelude = scope.slice(cursor, open).replace(/\s+/g, " ").trim();
			const block = balanced(scope, open, "{}");
			if (prelude.startsWith("@media")) {
				walk(
					block.slice(1, -1),
					offset + open + 1,
					Number(/min-width:\s*([\d.]+)px/.exec(prelude)?.[1] ?? min),
					Number(/max-width:\s*([\d.]+)px/.exec(prelude)?.[1] ?? max),
					prelude,
				);
			} else if (!prelude.startsWith("@")) {
				const selectors = prelude
					.split(",")
					.map((entry) => entry.replace(/\s+/g, " ").trim());
				if (selectors.includes(selector)) {
					found.push({
						at: offset + open,
						min,
						max,
						where,
						decls: cssDeclarations(block.slice(1, -1)),
					});
				}
			}
			cursor = open + block.length;
		}
	}
	walk(styles, 0, 0, Number.POSITIVE_INFINITY, "top level");
	return found.sort((left, right) => left.at - right.at);
}

/** The declarations that survive the cascade at one viewport width. */
function declarationsAtWidth(
	rules: ResponsiveRule[],
	width: number,
): Record<string, string> {
	const merged: Record<string, string> = {};
	for (const rule of rules) {
		if (width < rule.min || width > rule.max) continue;
		Object.assign(merged, rule.decls);
	}
	return merged;
}

/** A height utility at any breakpoint: h-, min-h-, max-h-. */
const HEIGHT_UTILITY =
	/(?:^|[\s"])(?:(?:sm|md|lg|xl|2xl):)?(?:min-|max-)?h-[^\s"]+/;

const FIRST_VIEWPORT = /^calc\(\s*100svh\s*-\s*var\(\s*--landing-chrome\s*\)\s*\)$/;

test("landing: one header-linked svh height owns the first viewport", () => {
	const styles = read(stylesPath);
	const top = topLevelRules(styles);
	const desktop = atRuleBlock(
		styles,
		/@media\s*\(\s*min-width:\s*1024px\s*\)/,
		"@media (min-width: 1024px)",
	);

	const hero = cssDeclarations(cssRule(top, ".landing-hero"));
	assert.ok(
		/^[\d.]+(?:rem|px|em)$/.test(hero["--landing-chrome"] ?? ""),
		`.landing-hero must name the header chrome as a length, got: ${hero["--landing-chrome"] ?? "nothing"}`,
	);
	assert.ok(
		FIRST_VIEWPORT.test(hero["min-height"] ?? ""),
		`the small-screen hero must reserve the viewport minus the chrome, got: ${hero["min-height"] ?? "nothing"}`,
	);
	assert.equal(
		hero.height,
		undefined,
		"a stacked hero must be allowed to grow past the fold; only min-height is pinned",
	);

	const heroDesktop = cssDeclarations(cssRule(desktop, ".landing-hero"));
	assert.ok(
		FIRST_VIEWPORT.test(heroDesktop.height ?? ""),
		`the two-column hero must be exactly the viewport minus the chrome, got: ${heroDesktop.height ?? "nothing"}`,
	);

	// One name for the chrome, and every viewport height goes through it: a
	// second literal would drift the moment the header padding changes.
	assert.equal(
		(styles.match(/--landing-chrome\s*:/g) ?? []).length,
		1,
		"the header chrome height must be declared exactly once",
	);
	const viewportUnits = (styles.match(/100svh/g) ?? []).length;
	const linked = (
		styles.match(/calc\(\s*100svh\s*-\s*var\(\s*--landing-chrome\s*\)\s*\)/g) ??
		[]
	).length;
	assert.ok(
		viewportUnits > 0,
		"the hero must still claim the first viewport in svh",
	);
	assert.equal(
		linked,
		viewportUnits,
		`every viewport height must subtract var(--landing-chrome); ${viewportUnits - linked} bare use(s) remain`,
	);
	const unsafeUnits = [...styles.matchAll(/\b[\d.]+(?:dvh|lvh|vh)\b/g)].map(
		(match) => match[0],
	);
	assert.deepEqual(
		unsafeUnits,
		[],
		`svh is the unit that survives a mobile URL bar; found ${unsafeUnits.join(", ")}`,
	);

	// Nothing else may claim a viewport height, or the page scrolls by the
	// difference between the two claims.
	for (const rule of cssRuleList(top)) {
		if (!rule.selectors.some((selector) => selector.includes(".landing-page")))
			continue;
		const decls = cssDeclarations(rule.body);
		for (const property of ["height", "min-height", "max-height"]) {
			assert.equal(
				decls[property],
				undefined,
				`\`${rule.selectors.join(", ")}\` must not also set ${property}; .landing-hero owns the first viewport`,
			);
		}
	}
	const landing = read(landingRoutePath);
	for (const [element, tag] of [
		["main", openTag(landing, "main")],
		["section", openTag(landing, "section")],
	] as [string, string][]) {
		assert.equal(
			HEIGHT_UTILITY.test(tag),
			false,
			`<${element}> must not pin a height utility; the height comes from .landing-hero: ${tag.trim()}`,
		);
	}
});

test("landing: the scene frame holds 4/3 on small screens and fills the desktop row", () => {
	const styles = read(stylesPath);
	const top = topLevelRules(styles);
	const desktop = atRuleBlock(
		styles,
		/@media\s*\(\s*min-width:\s*1024px\s*\)/,
		"@media (min-width: 1024px)",
	);

	const frame = cssDeclarations(cssRule(top, ".landing-scene-frame"));
	assert.ok(
		/^4\s*\/\s*3$/.test(frame["aspect-ratio"] ?? ""),
		`the stacked scene must keep a 4/3 box instead of a fixed pixel height, got: ${frame["aspect-ratio"] ?? "nothing"}`,
	);
	assert.equal(frame.width, "100%", "the frame spans its column");
	assert.equal(
		frame.position,
		"relative",
		"the frame is the containing block for the absolutely positioned stage",
	);
	assert.equal(
		frame["min-width"],
		"0",
		"a grid item needs min-width: 0 or a wide canvas blows out the track",
	);
	for (const property of ["height", "min-height"]) {
		assert.equal(
			frame[property],
			undefined,
			`the small-screen frame is sized by its aspect ratio; ${property} would fight it`,
		);
	}

	const frameDesktop = cssDeclarations(cssRule(desktop, ".landing-scene-frame"));
	assert.equal(
		frameDesktop["aspect-ratio"],
		"auto",
		"a retained aspect ratio would stop the frame filling the fixed-height row",
	);
	assert.equal(
		frameDesktop["align-self"],
		"stretch",
		"on desktop the frame fills the hero row rather than sizing to content",
	);
	assert.equal(
		frameDesktop["min-height"],
		"0",
		"min-height: 0 keeps the stretched frame inside the viewport-height row",
	);

	// The CSS breakpoint and the utility breakpoint that splits the columns must
	// be the same one, or the frame changes shape a step early or late.
	const landing = read(landingRoutePath);
	const section = openTag(landing, "section");
	assert.ok(
		/(?:^|[\s"])lg:grid-cols-/.test(section),
		`the two-column split is an lg: utility, which is the 1024px breakpoint: ${section.trim()}`,
	);
	const frameTag = openTags(landing, "div").find((tag) =>
		tag.includes("landing-scene-frame"),
	);
	assert.ok(frameTag, "the landing must render a .landing-scene-frame element");
	assert.equal(
		HEIGHT_UTILITY.test(frameTag),
		false,
		`the frame must not pin a utility height; the aspect ratio and the row size it: ${frameTag.trim()}`,
	);
	assert.equal(
		/(?:^|[\s"])(?:(?:sm|md|lg|xl|2xl):)?aspect-/.test(frameTag),
		false,
		`the aspect ratio is responsive and lives in src/styles.css, not in a static utility: ${frameTag.trim()}`,
	);
});

test("landing: the frame steps 4/3, then a bounded height, then a stretched fill", () => {
	const styles = read(stylesPath);
	const rules = responsiveRules(styles, ".landing-scene-frame");
	assert.ok(
		rules.length >= 3,
		`the frame must answer to three viewport bands, found ${rules.length}: ${rules.map((rule) => rule.where).join(" | ")}`,
	);

	// A phone keeps the 4/3 box: at 390 the ratio is what gives the frame any
	// height at all, so nothing may have overridden it.
	const phone = declarationsAtWidth(rules, 390);
	assert.ok(
		/^4\s*\/\s*3$/.test(phone["aspect-ratio"] ?? ""),
		`at 390px the frame must still be a 4/3 box, got ${phone["aspect-ratio"] ?? "nothing"}`,
	);
	for (const property of ["height", "min-height"]) {
		assert.equal(
			phone[property],
			undefined,
			`at 390px a ${property} would fight the aspect ratio that sizes the frame`,
		);
	}

	// 768-1023 is still one column, but 4/3 of a tablet is taller than the fold,
	// so the ratio is released for a height that is capped instead.
	for (const width of [768, 900, 1023]) {
		const tablet = declarationsAtWidth(rules, width);
		assert.equal(
			tablet["aspect-ratio"],
			"auto",
			`at ${width}px the 4/3 box must be released, got ${tablet["aspect-ratio"] ?? "nothing"}`,
		);
		assert.ok(
			tablet.height,
			`at ${width}px the frame needs an explicit height once the ratio is gone, or it collapses`,
		);
		const height = resolvePx(tablet.height, width);
		const asRatio = (width * 3) / 4;
		assert.ok(
			height > 0 && height < asRatio,
			`at ${width}px the frame resolves to ${Math.round(height)}px; it must be shorter than the ${Math.round(asRatio)}px a 4/3 box would demand, which is what overflowed the first viewport`,
		);
		assert.equal(
			/[\d.](?:s|d|l)?vh\b/.test(tablet.height),
			false,
			`the intermediate height must not spend the viewport-height budget .landing-hero already claims, got ${tablet.height}`,
		);
	}

	// Capped, not merely smaller: an absolute term must dominate as the
	// viewport widens, or the frame grows right back through the fold.
	const intermediate = declarationsAtWidth(rules, 900).height;
	assert.equal(
		resolvePx(intermediate, 1e6),
		resolvePx(intermediate, 1e7),
		`\`${intermediate}\` keeps growing with the viewport; the intermediate height needs an absolute cap`,
	);

	// The two overrides must meet exactly, or a viewport in the seam gets the
	// 4/3 box back at a width where it does not fit.
	const banded = rules.find(
		(rule) => rule.min > 0 && Number.isFinite(rule.max),
	);
	const desktopBand = rules.find(
		(rule) => rule.min >= 1024 && !Number.isFinite(rule.max),
	);
	assert.ok(banded, "the intermediate step must be bounded on both sides");
	assert.ok(desktopBand, "the desktop step must be open-ended above 1024px");
	assert.equal(
		desktopBand.min - banded.max,
		1,
		`the bands must be contiguous: ${banded.where} ends at ${banded.max}px and ${desktopBand.where} starts at ${desktopBand.min}px`,
	);

	// 1024 and up: two columns, and the frame fills the fixed-height row.
	for (const width of [1024, 1440]) {
		const desktop = declarationsAtWidth(rules, width);
		assert.equal(
			desktop["aspect-ratio"],
			"auto",
			`at ${width}px a retained ratio would stop the frame filling the row`,
		);
		assert.equal(
			desktop["align-self"],
			"stretch",
			`at ${width}px the frame must stretch to the hero row, got ${desktop["align-self"] ?? "nothing"}`,
		);
		assert.equal(
			desktop["min-height"],
			"0",
			`at ${width}px min-height: 0 keeps the stretched frame inside the viewport-height row`,
		);
		assert.equal(
			desktop.height,
			"auto",
			`at ${width}px the row sizes the frame, so its own height must yield, got ${desktop.height ?? "nothing"}`,
		);
	}
});

test("landing: the stage layers the fallback under the canvas and reveals on ready", () => {
	const top = topLevelRules(read(stylesPath));

	const stage = cssDeclarations(cssRule(top, ".hero-scene-stage"));
	assert.equal(stage.position, "absolute", "the stage fills the frame exactly");
	assert.equal(stage.inset, "0", "the stage fills the frame exactly");
	assert.equal(stage.overflow, "hidden", "the canvas must not paint outside");
	for (const property of ["height", "min-height"]) {
		assert.equal(
			stage[property],
			undefined,
			`an inset stage must not also claim a ${property}; the frame is the only sizer`,
		);
	}

	const canvas = cssDeclarations(cssRule(top, ".hero-scene-stage canvas"));
	const fallback = cssDeclarations(cssRule(top, ".hero-scene-fallback"));
	for (const [label, layer] of [
		["the canvas", canvas],
		["the fallback", fallback],
	] as [string, Record<string, string>][]) {
		assert.equal(layer.position, "absolute", `${label} is a stacked layer`);
		assert.equal(layer.inset, "0", `${label} covers the whole stage`);
	}
	assert.equal(
		canvas.opacity,
		"0",
		"an uninitialised canvas is a blank rectangle; it stays hidden until ready",
	);
	assert.equal(
		fallback.opacity,
		"1",
		"the fallback is what a visitor sees first, so it starts fully painted",
	);
	const above = Number(canvas["z-index"]);
	const below = Number(fallback["z-index"]);
	assert.ok(
		Number.isFinite(above) && Number.isFinite(below) && above > below,
		`the canvas must stack above the fallback, got canvas ${canvas["z-index"]} over fallback ${fallback["z-index"]}`,
	);

	const noStatus = cssDeclarations(
		cssRule(top, ".hero-scene-stage:not([data-status]) canvas"),
	);
	assert.equal(
		noStatus.opacity,
		"1",
		"with no status reported at all the canvas must not be stranded invisible",
	);

	const readyCanvas = cssDeclarations(
		cssRule(top, '.hero-scene-stage[data-status="ready"] canvas'),
	);
	assert.equal(
		readyCanvas.opacity,
		"1",
		"a ready scene reveals the canvas",
	);
	assert.ok(
		/\bopacity\b/.test(readyCanvas.transition ?? ""),
		`the reveal is a transition on opacity, got: ${readyCanvas.transition ?? "nothing"}`,
	);

	const readyFallback = cssDeclarations(
		cssRule(top, '.hero-scene-stage[data-status="ready"] .hero-scene-fallback'),
	);
	assert.equal(
		readyFallback.opacity,
		"0",
		"the fallback fades out under the revealed canvas",
	);
	assert.equal(
		readyFallback["pointer-events"],
		"none",
		"a faded-out layer that still swallows clicks is worse than no layer",
	);
	assert.ok(
		/\bopacity\b/.test(readyFallback.transition ?? ""),
		`the fade-out is a transition on opacity, got: ${readyFallback.transition ?? "nothing"}`,
	);
});

test("landing: reduced motion strips every hero reveal transition", () => {
	const styles = read(stylesPath);
	const reduced = atRuleBlock(
		styles,
		/@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)/,
		"@media (prefers-reduced-motion: reduce)",
	);
	const neutralized = new Set(
		cssRuleList(reduced)
			.filter((rule) => /transition:\s*none\s*!important/.test(rule.body))
			.flatMap((rule) => rule.selectors),
	);

	// Whatever animates the hero today must be listed; this stays true when a
	// future reveal adds a transition to a new hero selector.
	const animated = cssRuleList(topLevelRules(styles))
		.filter((rule) => /(?:^|[;\s])transition(?:-duration)?\s*:/.test(rule.body))
		.flatMap((rule) => rule.selectors)
		.filter((selector) => selector.includes("hero-scene"));
	assert.ok(
		animated.length > 0,
		"the reveal must be a CSS transition, or there is nothing here to disable",
	);
	for (const selector of animated) {
		assert.ok(
			neutralized.has(selector),
			`\`${selector}\` animates but is not disabled under prefers-reduced-motion`,
		);
	}
	// The resting layers are covered too, so a transition inherited or added to
	// the base rules cannot slip past the block.
	for (const selector of [".hero-scene-stage canvas", ".hero-scene-fallback"]) {
		assert.ok(
			neutralized.has(selector),
			`the reduced-motion block must also neutralize \`${selector}\``,
		);
	}
	assert.ok(
		neutralized.has(".landing-page a"),
		"the landing call to action must stay covered by the same block",
	);
});

await run("visual-system");
