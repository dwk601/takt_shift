/**
 * theme-ui: the light/dark toggle, its pure helpers, and the no-flash
 * bootstrap script.
 *
 *   npx tsx verify/theme-ui.verify.ts
 *
 * Mostly source inspection, like the other visual-* suites. The two places
 * where behaviour matters more than shape - the helper guards and the inline
 * init script - are executed against hand-rolled `window` / `document` stubs
 * so we never need a real DOM.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	applyTheme,
	isTheme,
	readCurrentTheme,
	readStoredTheme,
	STORAGE_KEY,
	THEME_INIT_SCRIPT,
} from "#/lib/theme";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const srcRoot = join(repoRoot, "src");

function read(path: string): string {
	return readFileSync(path, "utf8");
}

const themePath = join(srcRoot, "lib/theme.ts");
const rootRoutePath = join(srcRoot, "routes/__root.tsx");
const togglePath = join(srcRoot, "components/theme-toggle.tsx");
const pagePath = join(srcRoot, "components/sandbox-page.tsx");
const appStatusPath = join(srcRoot, "components/app-status.tsx");
const publicDir = join(repoRoot, "public");

/** Body of a top-level `export function <name>` up to the next export. */
function exportedFunction(source: string, name: string): string {
	const start = source.indexOf(`export function ${name}(`);
	assert.ok(start >= 0, `src/lib/theme.ts must export function ${name}`);
	const rest = source.slice(start + 1);
	const nextExport = rest.indexOf("\nexport ");
	return nextExport < 0 ? rest : rest.slice(0, nextExport);
}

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

/** Byte span of the outermost `<main ...>` ... `</main>` element. */
function mainSpan(source: string): { inner: string; after: string } {
	const openStart = source.indexOf("<main");
	assert.ok(openStart >= 0, "sandbox-page.tsx renders a <main> element");
	const closeStart = source.lastIndexOf("</main>");
	assert.ok(closeStart > openStart, "sandbox-page.tsx closes its <main>");
	return {
		inner: source.slice(openStart, closeStart + "</main>".length),
		after: source.slice(closeStart + "</main>".length),
	};
}

// ---------------------------------------------------------------------------
// DOM stubs. Deliberately minimal: enough surface for the helpers and the
// init script, nothing more, so an accidental dependency on a wider DOM API
// shows up as a failure rather than as a silent pass.
// ---------------------------------------------------------------------------

interface DomOptions {
	/** Value returned by localStorage.getItem, or "throw" to simulate a block. */
	stored?: string | null | "throw";
	/** Whether localStorage.setItem throws (private mode, quota, etc). */
	setItemThrows?: boolean;
	/** OS-level preference reported by matchMedia. */
	prefersDark?: boolean;
	/** Pre-existing data-theme attribute on <html>. */
	datasetTheme?: string;
	/** Omit globalThis.document entirely. */
	noDocument?: boolean;
	/** Omit globalThis.window entirely. */
	noWindow?: boolean;
}

interface DomHandle {
	dataset: Record<string, string>;
	setItemCalls: Array<[string, string]>;
	/** Order of side effects, used to prove dataset is written before storage. */
	order: string[];
	restore: () => void;
}

function installDom(options: DomOptions = {}): DomHandle {
	const globals = globalThis as Record<string, unknown>;
	const hadWindow = "window" in globals;
	const hadDocument = "document" in globals;
	const previousWindow = globals.window;
	const previousDocument = globals.document;

	const order: string[] = [];
	const setItemCalls: Array<[string, string]> = [];
	const dataset: Record<string, string> = {};
	if (options.datasetTheme !== undefined) dataset.theme = options.datasetTheme;

	const documentElement = {
		get dataset() {
			return new Proxy(dataset, {
				set(target, key, value) {
					order.push(`dataset.${String(key)}`);
					target[String(key)] = String(value);
					return true;
				},
			});
		},
	};

	const localStorage = {
		getItem(key: string): string | null {
			if (options.stored === "throw") throw new Error("storage blocked");
			if (key !== STORAGE_KEY) return null;
			return options.stored ?? null;
		},
		setItem(key: string, value: string): void {
			order.push("localStorage.setItem");
			if (options.setItemThrows) throw new Error("storage blocked");
			setItemCalls.push([key, value]);
		},
	};

	const windowStub = {
		localStorage,
		matchMedia(query: string) {
			return { matches: Boolean(options.prefersDark) && query.includes("dark") };
		},
	};

	if (options.noWindow) delete globals.window;
	else globals.window = windowStub;
	if (options.noDocument) delete globals.document;
	else globals.document = { documentElement };

	return {
		dataset,
		setItemCalls,
		order,
		restore() {
			if (hadWindow) globals.window = previousWindow;
			else delete globals.window;
			if (hadDocument) globals.document = previousDocument;
			else delete globals.document;
		},
	};
}

function withDom<T>(options: DomOptions, body: (dom: DomHandle) => T): T {
	const dom = installDom(options);
	try {
		return body(dom);
	} finally {
		dom.restore();
	}
}

/** Run THEME_INIT_SCRIPT the way the browser would: as a bare script body. */
function runInitScript(options: DomOptions): DomHandle {
	return withDom(options, (dom) => {
		// biome-ignore lint/security/noGlobalEval: executing the shipped bootstrap verbatim is the point
		new Function(THEME_INIT_SCRIPT)();
		return dom;
	});
}

// ---------------------------------------------------------------------------
// 1. src/lib/theme.ts - shape and constants.
// ---------------------------------------------------------------------------

test("theme: Theme is exactly the light | dark union", () => {
	const source = read(themePath);
	assert.ok(
		/export type Theme\s*=\s*"light"\s*\|\s*"dark"\s*;/.test(source),
		'src/lib/theme.ts must export type Theme = "light" | "dark"',
	);
});

test("theme: STORAGE_KEY is the exact takt-shift-theme key", () => {
	assert.equal(STORAGE_KEY, "takt-shift-theme");
	assert.ok(
		/export const STORAGE_KEY\s*=\s*"takt-shift-theme"/.test(read(themePath)),
		"STORAGE_KEY must be exported as a literal so the init script can inline it",
	);
});

test("theme: isTheme accepts only the two exact literals", () => {
	for (const accepted of ["light", "dark"]) {
		assert.equal(isTheme(accepted), true, `isTheme must accept ${accepted}`);
	}
	const rejected: unknown[] = [
		"Light",
		"DARK",
		"Dark",
		" light",
		"light ",
		"system",
		"auto",
		"",
		null,
		undefined,
		0,
		1,
		true,
		{},
		[],
		["light"],
		new String("light"),
	];
	for (const value of rejected) {
		assert.equal(
			isTheme(value),
			false,
			`isTheme must reject ${JSON.stringify(String(value))}`,
		);
	}
});

// ---------------------------------------------------------------------------
// 2. readStoredTheme - SSR guard, storage failure, validation.
// ---------------------------------------------------------------------------

test("theme: readStoredTheme guards typeof window and wraps getItem in try/catch", () => {
	const body = exportedFunction(read(themePath), "readStoredTheme");
	assert.ok(
		/typeof window === "undefined"/.test(body),
		"readStoredTheme must bail out when window is undefined (SSR)",
	);
	assert.ok(
		/try\s*\{[\s\S]*localStorage\.getItem[\s\S]*\}\s*catch/.test(body),
		"readStoredTheme must wrap localStorage.getItem in try/catch",
	);
	assert.ok(
		/isTheme\(/.test(body),
		"readStoredTheme must validate the stored value with isTheme",
	);
});

test("theme: readStoredTheme returns null without a window", () => {
	withDom({ noWindow: true, stored: "dark" }, () => {
		assert.equal(readStoredTheme(), null);
	});
});

test("theme: readStoredTheme returns null when storage throws", () => {
	withDom({ stored: "throw" }, () => {
		assert.equal(readStoredTheme(), null);
	});
});

test("theme: readStoredTheme returns null for missing or junk values", () => {
	for (const stored of [null, "", "system", "Light", "{}", "0"]) {
		withDom({ stored }, () => {
			assert.equal(
				readStoredTheme(),
				null,
				`stored ${JSON.stringify(stored)} must not survive isTheme`,
			);
		});
	}
});

test("theme: readStoredTheme returns the stored theme when valid", () => {
	for (const stored of ["light", "dark"] as const) {
		withDom({ stored }, () => {
			assert.equal(readStoredTheme(), stored);
		});
	}
});

// ---------------------------------------------------------------------------
// 3. readCurrentTheme - dataset first, then the OS preference.
// ---------------------------------------------------------------------------

test("theme: readCurrentTheme prefers a valid documentElement.dataset.theme", () => {
	for (const datasetTheme of ["light", "dark"] as const) {
		withDom({ datasetTheme, prefersDark: datasetTheme === "light" }, () => {
			assert.equal(
				readCurrentTheme(),
				datasetTheme,
				"an explicit data-theme must win over the OS preference",
			);
		});
	}
});

test("theme: readCurrentTheme falls back to matchMedia when dataset is absent or junk", () => {
	for (const datasetTheme of [undefined, "", "system", "Dark"]) {
		withDom({ datasetTheme, prefersDark: true }, () => {
			assert.equal(
				readCurrentTheme(),
				"dark",
				`dataset ${JSON.stringify(datasetTheme)} must not be trusted`,
			);
		});
		withDom({ datasetTheme, prefersDark: false }, () => {
			assert.equal(readCurrentTheme(), "light");
		});
	}
});

test("theme: readCurrentTheme queries the prefers-color-scheme: dark media rule", () => {
	const body = exportedFunction(read(themePath), "readCurrentTheme");
	assert.ok(
		/matchMedia\(\s*"\(prefers-color-scheme: dark\)"\s*\)/.test(body),
		'readCurrentTheme must call matchMedia("(prefers-color-scheme: dark)")',
	);
	assert.ok(
		/document\.documentElement\.dataset\.theme/.test(body),
		"readCurrentTheme must read document.documentElement.dataset.theme",
	);
});

// ---------------------------------------------------------------------------
// 4. applyTheme - dataset before storage, storage failure is non-fatal.
// ---------------------------------------------------------------------------

test("theme: applyTheme writes dataset.theme before localStorage.setItem", () => {
	const body = exportedFunction(read(themePath), "applyTheme");
	const datasetIndex = body.indexOf("dataset.theme");
	const setItemIndex = body.indexOf("setItem");
	assert.ok(datasetIndex >= 0, "applyTheme must set dataset.theme");
	assert.ok(setItemIndex >= 0, "applyTheme must persist via localStorage");
	assert.ok(
		datasetIndex < setItemIndex,
		"the paint must happen before the (fallible) persist",
	);
	assert.ok(
		/try\s*\{[\s\S]*setItem[\s\S]*\}\s*catch/.test(body),
		"applyTheme must wrap localStorage.setItem in try/catch",
	);
});

test("theme: applyTheme paints and persists", () => {
	const dom = withDom({}, (handle) => {
		applyTheme("dark");
		return handle;
	});
	assert.equal(dom.dataset.theme, "dark");
	assert.deepEqual(dom.setItemCalls, [[STORAGE_KEY, "dark"]]);
	assert.deepEqual(
		dom.order,
		["dataset.theme", "localStorage.setItem"],
		"observed side effects must be dataset first, storage second",
	);
});

test("theme: applyTheme still paints when storage throws", () => {
	const dom = withDom({ setItemThrows: true }, (handle) => {
		assert.doesNotThrow(() => applyTheme("light"));
		return handle;
	});
	assert.equal(dom.dataset.theme, "light");
});

// ---------------------------------------------------------------------------
// 5. THEME_INIT_SCRIPT - shape.
// ---------------------------------------------------------------------------

test("init: THEME_INIT_SCRIPT is a single-line self-invoking expression", () => {
	assert.equal(typeof THEME_INIT_SCRIPT, "string");
	assert.equal(
		THEME_INIT_SCRIPT.includes("\n"),
		false,
		"the inline bootstrap must stay minified to one line",
	);
	assert.ok(
		/^\(\s*(?:\(\)\s*=>|function\s*\()/.test(THEME_INIT_SCRIPT.trim()),
		`THEME_INIT_SCRIPT must be an IIFE, got: ${THEME_INIT_SCRIPT.slice(0, 40)}`,
	);
	assert.ok(
		/\)\s*\(\s*\)\s*;?$/.test(THEME_INIT_SCRIPT.trim()),
		"THEME_INIT_SCRIPT must invoke itself",
	);
});

test("init: THEME_INIT_SCRIPT has its own try/catch and uses STORAGE_KEY", () => {
	assert.ok(
		/try\s*\{/.test(THEME_INIT_SCRIPT) && /catch/.test(THEME_INIT_SCRIPT),
		"a throwing bootstrap would block the rest of <head>",
	);
	assert.ok(
		THEME_INIT_SCRIPT.includes(STORAGE_KEY),
		`the bootstrap must read the ${STORAGE_KEY} key`,
	);
	assert.ok(
		/localStorage\.getItem/.test(THEME_INIT_SCRIPT),
		"the bootstrap must read the persisted theme synchronously",
	);
	assert.ok(
		THEME_INIT_SCRIPT.includes(JSON.stringify(STORAGE_KEY)),
		"the storage key must be inlined as a quoted literal, not concatenated",
	);
});

test("init: THEME_INIT_SCRIPT validates light/dark exactly like isTheme", () => {
	assert.ok(
		THEME_INIT_SCRIPT.includes('"light"') &&
			THEME_INIT_SCRIPT.includes('"dark"'),
		"the bootstrap must compare against the same two literals",
	);
	assert.equal(
		/toLowerCase|trim\(\)|startsWith|includes\(/.test(THEME_INIT_SCRIPT),
		false,
		"the bootstrap must not loosen validation with normalisation helpers",
	);
});

test("init: THEME_INIT_SCRIPT is a valid, non-throwing script", () => {
	assert.doesNotThrow(
		() => new Function(THEME_INIT_SCRIPT),
		"THEME_INIT_SCRIPT must parse",
	);
	assert.doesNotThrow(
		() => runInitScript({ noWindow: true, noDocument: true }),
		"THEME_INIT_SCRIPT must swallow a missing window/document",
	);
	assert.doesNotThrow(
		() => runInitScript({ stored: "throw" }),
		"THEME_INIT_SCRIPT must swallow a blocked localStorage",
	);
});

// ---------------------------------------------------------------------------
// 6. THEME_INIT_SCRIPT - behaviour. The load-bearing rule: no stored
//    preference means no data-theme attribute, so `:root:not([data-theme])`
//    in styles.css can keep following the OS.
// ---------------------------------------------------------------------------

test("init: a valid stored theme is painted onto documentElement", () => {
	for (const stored of ["light", "dark"] as const) {
		const dom = runInitScript({ stored, prefersDark: stored === "light" });
		assert.equal(
			dom.dataset.theme,
			stored,
			`stored ${stored} must be applied before first paint`,
		);
	}
});

test("init: empty storage leaves data-theme unset so CSS can follow the OS", () => {
	for (const prefersDark of [true, false]) {
		const dom = runInitScript({ stored: null, prefersDark });
		assert.equal(
			Object.hasOwn(dom.dataset, "theme"),
			false,
			`with no stored preference (prefersDark=${prefersDark}) the bootstrap must not assign dataset.theme; :root:not([data-theme]) owns the OS default`,
		);
	}
});

test("init: junk storage leaves data-theme unset", () => {
	for (const stored of ["", "system", "Light", "DARK", "null", "{}", "auto"]) {
		const dom = runInitScript({ stored, prefersDark: true });
		assert.equal(
			Object.hasOwn(dom.dataset, "theme"),
			false,
			`stored ${JSON.stringify(stored)} is not a theme and must not be painted`,
		);
	}
});

test("init: blocked storage leaves data-theme unset", () => {
	const dom = runInitScript({ stored: "throw", prefersDark: true });
	assert.equal(
		Object.hasOwn(dom.dataset, "theme"),
		false,
		"an unreadable localStorage must degrade to the CSS OS default",
	);
});

test("init: the bootstrap never writes to localStorage", () => {
	const dom = runInitScript({ stored: "dark" });
	assert.deepEqual(
		dom.setItemCalls,
		[],
		"the bootstrap only reads; persisting is applyTheme's job",
	);
});

// ---------------------------------------------------------------------------
// 7. Layering: the theme helper never leaks into the pure domain.
// ---------------------------------------------------------------------------

test("theme: src/domain never imports the theme helper", () => {
	const domainDir = join(srcRoot, "domain");
	const offenders = readdirSync(domainDir)
		.filter((file) => file.endsWith(".ts") || file.endsWith(".tsx"))
		.filter((file) => /lib\/theme|from "#\/lib|theme/i.test(read(join(domainDir, file))));
	assert.deepEqual(
		offenders,
		[],
		`the domain layer must stay theme-free: ${offenders.join(", ")}`,
	);
});

test("theme: src/lib/theme.ts imports nothing", () => {
	const source = read(themePath);
	const imports = [...source.matchAll(/^\s*import\s.+$/gm)].map((m) => m[0].trim());
	assert.deepEqual(
		imports,
		[],
		`the theme helper must stay dependency-free: ${imports.join(", ")}`,
	);
});

// ---------------------------------------------------------------------------
// 8. src/routes/__root.tsx - the no-flash wiring.
// ---------------------------------------------------------------------------

test("root: <html> carries suppressHydrationWarning", () => {
	const root = read(rootRoutePath);
	const htmlTag = openTag(root, "html");
	assert.ok(/lang="en"/.test(htmlTag), "<html> must keep lang=\"en\"");
	assert.ok(
		/suppressHydrationWarning/.test(htmlTag),
		`the pre-paint data-theme makes <html> diverge from SSR, got: ${htmlTag}`,
	);
});

test("root: the init script is injected right after <HeadContent />", () => {
	const root = read(rootRoutePath);
	const headContent = root.indexOf("<HeadContent />");
	assert.ok(headContent >= 0, "__root.tsx must render <HeadContent />");
	const script = root.indexOf("dangerouslySetInnerHTML");
	assert.ok(script > headContent, "the bootstrap must come after <HeadContent />");
	const headClose = root.indexOf("</head>");
	assert.ok(
		headClose > script,
		"the bootstrap must live inside <head>, before first paint",
	);
	assert.ok(
		/<script\s+dangerouslySetInnerHTML=\{\{\s*__html:\s*THEME_INIT_SCRIPT\s*\}\}\s*\/>/.test(
			root,
		),
		"__root.tsx must inline THEME_INIT_SCRIPT verbatim, unwrapped",
	);
	assert.ok(
		/import\s*\{\s*THEME_INIT_SCRIPT\s*\}\s*from\s*"[^"]*lib\/theme"/.test(root),
		"__root.tsx must import THEME_INIT_SCRIPT from the theme helper",
	);
	assert.equal(
		/<script[^>]*dangerouslySetInnerHTML[^>]*(?:defer|async)/.test(root),
		false,
		"a deferred bootstrap would flash",
	);
});

test("root: the dangerouslySetInnerHTML use carries a biome suppression", () => {
	const root = read(rootRoutePath);
	const script = root.indexOf("dangerouslySetInnerHTML");
	const preceding = root.slice(Math.max(0, script - 400), script);
	assert.ok(
		/\{\s*\/\*\s*biome-ignore\s+lint\/security\/noDangerouslySetInnerHtml:\s*\S[\s\S]*?\*\/\s*\}/.test(
			preceding,
		),
		"a JSX-comment biome-ignore with a reason must immediately precede the <script>",
	);
});

test("root: the color-scheme meta is gone", () => {
	const root = read(rootRoutePath);
	assert.equal(
		root.includes('name: "color-scheme"'),
		false,
		"a static color-scheme meta would fight the explicit data-theme override",
	);
	assert.equal(
		root.includes('content: "light dark"'),
		false,
		"the light dark color-scheme content must be removed with its meta",
	);
});

test("root: title, font preloads and the stylesheet link are untouched", () => {
	const root = read(rootRoutePath);
	const titles = [...root.matchAll(/title:\s*"([^"]*)"/g)].map((m) => m[1]);
	assert.deepEqual(titles, ["takt_shift"]);
	for (const href of [
		"/fonts/geist-variable.woff2",
		"/fonts/geist-mono-variable.woff2",
	]) {
		assert.ok(root.includes(href), `__root.tsx must still preload ${href}`);
	}
	assert.equal(
		[...root.matchAll(/rel:\s*"preload"/g)].length,
		2,
		"exactly the two font preloads must remain",
	);
	assert.ok(
		/rel:\s*"stylesheet"[\s\S]{0,60}href:\s*appCss/.test(root),
		"__root.tsx must keep the appCss stylesheet link",
	);
	assert.ok(root.includes('charSet: "utf-8"'), "the charset meta must remain");
	assert.ok(root.includes('name: "viewport"'), "the viewport meta must remain");
});

// ---------------------------------------------------------------------------
// 9. src/components/theme-toggle.tsx.
// ---------------------------------------------------------------------------

test("toggle: the component holds no React state", () => {
	const source = read(togglePath);
	for (const hook of ["useState", "useEffect", "useLayoutEffect", "useSyncExternalStore"]) {
		assert.equal(
			source.includes(hook),
			false,
			`${hook} would re-introduce a hydration mismatch; the DOM is the source of truth`,
		);
	}
	assert.equal(
		source.includes('"use client"'),
		false,
		"the toggle needs no client directive in Start",
	);
});

test("toggle: exactly one <button type=\"button\"> with the aria-label", () => {
	const source = read(togglePath);
	const buttons = [...source.matchAll(/<button\b/g)];
	assert.equal(buttons.length, 1, `expected one button, found ${buttons.length}`);
	const tag = openTag(source, "button");
	assert.ok(
		/type="button"/.test(tag),
		'the toggle must be type="button" so it never submits a form',
	);
	assert.ok(
		/aria-label="Toggle light and dark theme"/.test(tag),
		"the icon-only button needs its exact accessible name",
	);
	assert.equal(
		/aria-pressed/.test(source),
		false,
		"aria-pressed would assert a state the server cannot know",
	);
});

test("toggle: both lucide icons are decorative and class-tagged", () => {
	const source = read(togglePath);
	assert.ok(
		/import\s*\{[^}]*\bMoon\b[^}]*\}\s*from\s*"lucide-react"/.test(source) &&
			/import\s*\{[^}]*\bSun\b[^}]*\}\s*from\s*"lucide-react"/.test(source),
		"Sun and Moon must come from lucide-react",
	);
	for (const [icon, className] of [
		["Sun", "theme-icon-light"],
		["Moon", "theme-icon-dark"],
	] as const) {
		const start = source.indexOf(`<${icon}`);
		assert.ok(start >= 0, `the toggle must render <${icon} />`);
		const tag = source.slice(start, source.indexOf("/>", start) + 2);
		const classAttr = tag.match(/className="([^"]*)"/);
		assert.ok(classAttr, `<${icon} /> must carry a static className string`);
		const classes = classAttr[1].split(/\s+/).filter(Boolean);
		assert.ok(
			classes.includes(className),
			`<${icon} /> must carry ${className} so CSS picks the visible one, got: ${classAttr[1]}`,
		);
		assert.ok(
			classes.includes("size-4"),
			`<${icon} /> must be sized size-4 to match the app icon convention, got: ${classAttr[1]}`,
		);
		assert.ok(
			/strokeWidth=\{1\.5\}/.test(tag),
			`<${icon} /> must set strokeWidth={1.5} to match the app icon convention`,
		);
		assert.ok(
			/aria-hidden=(?:"true"|\{true\})/.test(tag),
			`<${icon} /> must be aria-hidden; the button already has the label`,
		);
	}
	assert.equal(
		[...source.matchAll(/strokeWidth=\{1\.5\}/g)].length,
		2,
		"both icons - and only the icons - carry strokeWidth={1.5}",
	);
	assert.equal(
		[...source.matchAll(/(?:^|\s)size-4(?:\s|"|$)/g)].length,
		2,
		"both icons - and only the icons - carry size-4",
	);
});

test("toggle: onClick flips through readCurrentTheme + applyTheme", () => {
	const source = read(togglePath);
	assert.ok(
		/import\s*\{[^}]*applyTheme[^}]*readCurrentTheme[^}]*\}\s*from\s*"[^"]*lib\/theme"/.test(
			source,
		),
		"the toggle must import applyTheme and readCurrentTheme from the theme helper",
	);
	const start = source.indexOf("onClick");
	assert.ok(start >= 0, "the toggle must have an onClick handler");
	const handler = source.slice(start, source.indexOf("type=", start));
	assert.ok(
		/readCurrentTheme\(\)/.test(handler),
		"the handler must read the live theme, not a captured value",
	);
	assert.ok(
		/applyTheme\(\s*\w*\s*===\s*"dark"\s*\?\s*"light"\s*:\s*"dark"\s*\)/.test(handler),
		'the handler must call applyTheme(current === "dark" ? "light" : "dark")',
	);
	assert.equal(
		/readStoredTheme\(/.test(source),
		false,
		"the toggle must flip the rendered theme, not the persisted one",
	);
});

test("toggle: the quiet button classes are copied locally, not imported", () => {
	const source = read(togglePath);
	const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
	assert.equal(
		imports.some((specifier) => /controls/.test(specifier)),
		false,
		`the toggle must not import from controls.tsx: ${imports.join(", ")}`,
	);
	assert.deepEqual(
		imports.filter((specifier) => specifier.startsWith(".") && !/lib\/theme$/.test(specifier)),
		[],
		"the toggle's only local import is the theme helper",
	);
	assert.ok(
		source.includes("outline-hidden"),
		"the copied quiet styles must use Tailwind v4's outline-hidden",
	);
	assert.equal(
		/\boutline-none\b/.test(source),
		false,
		"outline-none is the v3 spelling and would kill the focus ring",
	);
	for (const utility of [
		"focus-visible:ring-2",
		"focus-visible:ring-accent",
		"ui-transition",
		"text-fg-muted",
		"hover:bg-surface-raised",
	]) {
		assert.ok(
			source.includes(utility),
			`the copied quiet/secondary styles must keep ${utility}`,
		);
	}
	const found = [...source.matchAll(/rounded-(?:full|xl|2xl|3xl)\b/g)].map((m) => m[0]);
	assert.deepEqual(found, [], `banned radii in the toggle: ${found.join(", ")}`);
	assert.deepEqual(
		[...source.matchAll(/\bdark:[a-z[]/g)].map((m) => m[0]),
		[],
		"the toggle must not use dark: variants; tokens handle the swap",
	);
});

// ---------------------------------------------------------------------------
// 10. src/components/sandbox-page.tsx - placement of the toggle.
// ---------------------------------------------------------------------------

test("page: ThemeToggle is imported and rendered once", () => {
	const source = read(pagePath);
	assert.ok(
		/import\s*\{\s*ThemeToggle\s*\}\s*from\s*"\.\/theme-toggle"/.test(source),
		"sandbox-page.tsx must import ThemeToggle from ./theme-toggle",
	);
	assert.equal(
		[...source.matchAll(/<ThemeToggle\b/g)].length,
		1,
		"exactly one ThemeToggle must render",
	);
});

test("page: ThemeToggle sits in the header block beside Sandbox status", () => {
	const source = read(pagePath);
	const headerStart = source.indexOf("<header");
	const headerEnd = source.indexOf("</header>");
	assert.ok(
		headerStart >= 0 && headerEnd > headerStart,
		"sandbox-page.tsx must render a <header>",
	);
	const header = source.slice(headerStart, headerEnd);
	assert.ok(
		header.includes("<ThemeToggle"),
		"the toggle belongs in the page header",
	);
	const status = header.indexOf("Sandbox status");
	const toggle = header.indexOf("<ThemeToggle");
	assert.ok(status >= 0, "the header must still show the Sandbox status block");
	assert.ok(
		toggle > status,
		"the toggle must follow the status block in the right-hand cluster",
	);
	const between = header.slice(status, toggle);
	assert.equal(
		between.includes("</header>"),
		false,
		"the toggle must stay inside the same header",
	);
	assert.ok(
		/<div className="flex items-end gap-\d+">[\s\S]*Sandbox status[\s\S]*<ThemeToggle[\s\S]*?<\/div>/.test(
			header,
		),
		"status and toggle must share one right-hand flex row",
	);
});

test("page: the header keeps its flex-wrap / items-end / justify-between layout", () => {
	const source = read(pagePath);
	const tag = openTag(source, "header");
	for (const utility of ["flex-wrap", "items-end", "justify-between"]) {
		assert.ok(
			new RegExp(`(?:^|\\s)${utility}(?:\\s|"|$)`).test(tag),
			`<header> must keep ${utility}, got: ${tag.trim()}`,
		);
	}
});

test("page: the toggle stays inside <main> so in_review inerts it", () => {
	const source = read(pagePath);
	const { inner, after } = mainSpan(source);
	assert.ok(
		inner.includes("<ThemeToggle"),
		"the toggle must be inside <main>; an agent-blocking review must block it too",
	);
	assert.equal(
		after.includes("<ThemeToggle"),
		false,
		"the toggle must not escape <main> to dodge inert",
	);
	assert.ok(
		/inert=\{[^}]*in_review/.test(inner),
		'<main> must keep inert={state.status === "in_review"}',
	);
});

test("page: ApprovalDialog is still a sibling after </main>", () => {
	const source = read(pagePath);
	const { inner, after } = mainSpan(source);
	assert.equal(
		inner.includes("<ApprovalDialog"),
		false,
		"ApprovalDialog inside inert <main> would be unactivatable",
	);
	assert.ok(
		/<ApprovalDialog\s+onCommandResult=\{handleCommandResult\}/.test(after),
		"the dialog must remain a sibling with its onCommandResult prop",
	);
});

test("page: adding the toggle did not smuggle in dark: variants or state", () => {
	const source = read(pagePath);
	assert.deepEqual(
		[...source.matchAll(/\bdark:[a-z[]/g)].map((m) => m[0]),
		[],
		"sandbox-page.tsx must stay free of dark: utilities",
	);
	assert.equal(
		source.includes("lib/theme"),
		false,
		"the page must not touch the theme helper directly; ThemeToggle owns that",
	);
});

// ---------------------------------------------------------------------------
// 11. Document identity and the fallback surfaces.
//
// The head is the first thing a browser paints and the last thing anyone
// reviews; the 404 and error pages are the two screens most likely to be seen
// unthemed. Both are locked here because both are theme-visible.
// ---------------------------------------------------------------------------

test("root: the description meta is the exact ship sentence", () => {
	const root = read(rootRoutePath);
	const descriptions = [
		...root.matchAll(
			/name:\s*"description",\s*content:\s*\n?\s*"([^"]*)"/g,
		),
	].map((match) => match[1]);
	assert.deepEqual(
		descriptions,
		["A WebMCP production-scheduling sandbox with a human approval gate."],
		"exactly one description meta must carry the shipped sentence verbatim",
	);
});

test("root: the icon link resolves to a file that ships in public/", () => {
	const root = read(rootRoutePath);
	const icons = [
		...root.matchAll(
			/rel:\s*"((?:shortcut )?icon|apple-touch-icon)"[\s\S]{0,120}?href:\s*"([^"]+)"/g,
		),
	];
	assert.ok(
		icons.length > 0,
		"__root.tsx must declare a favicon/icon link so the tab is not blank",
	);
	for (const [, rel, href] of icons) {
		assert.ok(
			href.startsWith("/"),
			`the ${rel} href must be a root-relative public asset, got: ${href}`,
		);
		const asset = join(publicDir, href.replace(/^\//, ""));
		assert.ok(
			existsSync(asset),
			`public${href} must exist or the ${rel} link 404s in production`,
		);
		assert.ok(
			readFileSync(asset).byteLength > 0,
			`public${href} must not be an empty placeholder`,
		);
	}
	assert.ok(
		existsSync(join(publicDir, "favicon.ico")),
		"public/favicon.ico must exist; browsers request /favicon.ico unasked",
	);
});

test("root: the 404 and error fallbacks render inside the themed shell", () => {
	const root = read(rootRoutePath);
	for (const [field, kind] of [
		["notFoundComponent", "not-found"],
		["errorComponent", "error"],
	] as const) {
		assert.ok(
			new RegExp(`\\b${field}:[\\s\\S]{0,160}<AppStatus[^>]*kind="${kind}"`).test(
				root,
			),
			`createRootRoute must wire ${field} to <AppStatus kind="${kind}" />`,
		);
	}
	assert.ok(
		/import\s*\{\s*AppStatus\s*\}\s*from\s*"[^"]*components\/app-status"/.test(
			root,
		),
		"both fallbacks must share one AppStatus component",
	);
	assert.ok(
		/\bshellComponent:\s*RootDocument/.test(root),
		"the fallbacks must render inside RootDocument, which inlines the no-flash bootstrap",
	);
});

test("status: the fallback pages paint from tokens, never from raw colours", () => {
	const source = read(appStatusPath);
	for (const token of ["bg-canvas", "text-fg", "border-line"]) {
		assert.ok(
			new RegExp(`(?:^|[\\s"])${token}(?:[\\s"]|$)`, "m").test(source),
			`app-status.tsx must use the ${token} token`,
		);
	}
	assert.deepEqual(
		[...source.matchAll(/\bdark:[a-z[]/g)].map((match) => match[0]),
		[],
		"app-status.tsx must stay free of dark: utilities; the tokens already swap",
	);
	assert.equal(
		/#[0-9a-fA-F]{3,8}\b|\brgb\(|\bhsl\(|\boklch\(/.test(source),
		false,
		"a hard-coded colour would survive the theme swap",
	);
	assert.equal(
		/\boutline-none\b/.test(source),
		false,
		"app-status.tsx must reset focus rings with outline-hidden, not outline-none",
	);
});

test("status: the fallback offers router Links to / and /workspace from a main landmark", () => {
	const source = read(appStatusPath);
	assert.ok(
		/import\s*\{\s*Link\s*\}\s*from\s*"@tanstack\/react-router"/.test(source),
		"the way home must be a router Link, not a full document reload",
	);
	const links = openTags(source, "Link");
	assert.deepEqual(
		links.map((tag) => tag.match(/to="([^"]+)"/)?.[1]),
		["/", "/workspace"],
		`the fallback must offer the public landing and the workspace, got: ${links
			.map((tag) => tag.trim())
			.join(" | ")}`,
	);
	for (const link of links) {
		assert.ok(
			/focus-visible:ring/.test(link),
			`every control on the page must keep a visible focus ring: ${link.trim()}`,
		);
		assert.equal(
			/<a\s/.test(link),
			false,
			"the fallback navigates through the router, never a bare anchor",
		);
	}
	assert.ok(
		/<main\b/.test(source),
		"the fallback must still expose a main landmark",
	);
	assert.equal(
		source.includes("useState") || source.includes("useEffect"),
		false,
		"an error screen must not depend on client state to render",
	);
});

await run("theme-ui");
