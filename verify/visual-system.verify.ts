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
	assert.ok(
		header.includes("<HeaderUser"),
		"the account controls must live inside the inerted header",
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

await run("visual-system");
