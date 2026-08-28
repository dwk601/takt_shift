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
const fontsDir = join(repoRoot, "public/fonts");
const sansFont = join(fontsDir, "geist-variable.woff2");
const monoFont = join(fontsDir, "geist-mono-variable.woff2");
const pinFile = join(fontsDir, "PIN.txt");

/** Path A ships vendored Geist woff2 files; Path B ships system stacks only. */
const pathA = existsSync(sansFont) && existsSync(monoFont);

const EN_DASH = "\u2013";
const EM_DASH = "\u2014";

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

test("root: the document title is unchanged", () => {
	const root = read(rootRoutePath);
	const titles = [...root.matchAll(/title:\s*"([^"]*)"/g)].map(
		(match) => match[1],
	);
	assert.deepEqual(
		titles,
		["TanStack Start Starter"],
		"the document title must remain exactly TanStack Start Starter",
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

await run("visual-system");
