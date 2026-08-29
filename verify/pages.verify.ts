/**
 * Route-surface checks for the public landing and the /workspace sandbox.
 *
 * `/` is public and presentation-only. The generated route tree must register
 * every /workspace page, each of those must take its state from the server
 * loader (never a client session branch), and the read-only history pages must
 * stay read-only.
 *
 *   npx tsx verify/pages.verify.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

function read(relativePath: string): string {
	return readFileSync(join(repoRoot, relativePath), "utf8");
}

/**
 * The opening tag of `<name ...>`, brace- and quote-aware so a `{ ... }` prop
 * or a `>` inside a string cannot be mistaken for the end of the tag.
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

/** The balanced `{ ... }` span whose opening brace sits at `open`. */
function braceSpan(source: string, open: number): string {
	assert.ok(
		open >= 0 && source[open] === "{",
		"expected a { at the requested offset",
	);
	let depth = 0;
	let quote: string | null = null;
	for (let index = open; index < source.length; index += 1) {
		const char = source[index];
		if (quote) {
			if (char === quote) quote = null;
			continue;
		}
		if (char === '"' || char === "'" || char === "`") quote = char;
		else if (char === "{") depth += 1;
		else if (char === "}") {
			depth -= 1;
			if (depth === 0) return source.slice(open, index + 1);
		}
	}
	throw new Error("unterminated { } span");
}

/** The one opening tag of `<name ...>` whose attributes mention `marker`. */
function taggedWith(source: string, name: string, marker: string): string {
	const matches = openTags(source, name).filter((tag) => tag.includes(marker));
	assert.equal(
		matches.length,
		1,
		`expected exactly one <${name}> carrying ${marker}, found ${matches.length}`,
	);
	return matches[0];
}

const routeTree = read("src/routeTree.gen.ts");

/** The sandbox pages, all of which now live under /workspace. */
const SANDBOX_ROUTES: { file: string; id: string; path: string }[] = [
	{
		file: "src/routes/workspace.index.tsx",
		id: "/workspace/",
		path: "/workspace",
	},
	{
		file: "src/routes/workspace.scenarios.tsx",
		id: "/workspace/scenarios",
		path: "/workspace/scenarios",
	},
	{
		file: "src/routes/workspace.revisions.index.tsx",
		id: "/workspace/revisions/",
		path: "/workspace/revisions",
	},
	{
		file: "src/routes/workspace.revisions.$revisionNumber.tsx",
		id: "/workspace/revisions/$revisionNumber",
		path: "/workspace/revisions/$revisionNumber",
	},
];

/** The pre-split filenames must not come back as the sandbox routes. */
const RETIRED_ROUTES = [
	"src/routes/scenarios.index.tsx",
	"src/routes/revisions.index.tsx",
	"src/routes/revisions.$revisionNumber.tsx",
];

/**
 * Sandbox routes that sit behind the loader boundary. src/routes/index.tsx is
 * deliberately excluded: it is the public landing. sign-in.$.tsx is excluded
 * because the scaffold requires authClient there, and so is api/auth/$.ts,
 * which is the Better Auth handler itself.
 */
const PROTECTED_ROUTES = SANDBOX_ROUTES.map((route) => route.file);

test("routes: every sandbox page exists as a /workspace file route", () => {
	for (const route of SANDBOX_ROUTES) {
		assert.ok(existsSync(join(repoRoot, route.file)), `${route.file} exists`);
		const source = read(route.file);
		const declared = source.match(/createFileRoute\("([^"]+)"\)/);
		assert.ok(declared, `${route.file} declares a createFileRoute id`);
		assert.equal(
			declared[1],
			route.id,
			`${route.file} must own the ${route.id} route id`,
		);
	}
});

test("routes: the pre-split sandbox route files are gone", () => {
	for (const file of RETIRED_ROUTES) {
		assert.equal(
			existsSync(join(repoRoot, file)),
			false,
			`${file} must not remain; the sandbox routes live under src/routes/workspace.*`,
		);
	}
	for (const stale of ["/scenarios/", "/revisions/", "/revisions/$revisionNumber"]) {
		assert.equal(
			new RegExp(`id: '${stale.replace("$", "\\$")}'`).test(routeTree),
			false,
			`routeTree.gen.ts must not still register the ${stale} route id`,
		);
	}
});

test("routes: routeTree.gen.ts registers the workspace pages", () => {
	for (const route of SANDBOX_ROUTES) {
		const importPath = route.file
			.replace("src/routes/", "./routes/")
			.replace(/\.tsx$/, "");
		assert.ok(
			routeTree.includes(`from '${importPath}'`) ||
				routeTree.includes(`from "${importPath}"`),
			`routeTree.gen.ts must import ${importPath} (run npm run generate-routes)`,
		);
		assert.ok(
			new RegExp(`id: '${route.id.replace("$", "\\$")}'`).test(routeTree),
			`routeTree.gen.ts must register the ${route.id} route id`,
		);
		assert.ok(
			new RegExp(`path: '${route.path.replace("$", "\\$")}'`).test(routeTree),
			`routeTree.gen.ts must register the ${route.path} path`,
		);
	}
});

test("routes: every sandbox page loads its state from the server loader", () => {
	for (const route of SANDBOX_ROUTES) {
		const source = read(route.file);
		assert.ok(
			/import\s*\{\s*loadSandbox\s*\}\s*from\s*"\.\.\/server\/sandbox"/.test(
				source,
			),
			`${route.file} must import loadSandbox from the server layer`,
		);
		const loader = source.match(/loader:\s*([\s\S]*?)\n\tcomponent:/);
		assert.ok(loader, `${route.file} declares a loader`);
		assert.ok(
			/loadSandbox\(\)/.test(loader[1]),
			`${route.file} must call loadSandbox() in its loader: ${loader[1]}`,
		);
		assert.ok(
			/Route\.useLoaderData\(\)/.test(source),
			`${route.file} must render from the loader data`,
		);
		assert.equal(
			/useEffect|fetch\(/.test(source),
			false,
			`${route.file} must not fetch state on the client`,
		);
	}
	for (const file of [
		"src/routes/workspace.index.tsx",
		"src/routes/workspace.scenarios.tsx",
		"src/routes/workspace.revisions.index.tsx",
	]) {
		assert.equal(
			read(file).match(/loader:\s*\(\)\s*=>\s*loadSandbox\(\),/)?.length,
			1,
			`${file} uses \`loader: () => loadSandbox()\``,
		);
	}
});

test("routes: the landing route at / is public", () => {
	const source = read("src/routes/index.tsx");
	const declared = source.match(/createFileRoute\("([^"]+)"\)/);
	assert.ok(declared, "src/routes/index.tsx declares a createFileRoute id");
	assert.equal(declared[1], "/", "src/routes/index.tsx owns the / route id");
	assert.equal(
		/loadSandbox/.test(source),
		false,
		"the public landing must not call loadSandbox(); the sandbox lives at /workspace",
	);
	assert.equal(
		/getSessionUserId/.test(source),
		false,
		"the public landing must not resolve a session user id in a loader",
	);
	assert.equal(
		/\bloader:/.test(source),
		false,
		"the public landing must not declare a loader at all",
	);
	assert.equal(
		PROTECTED_ROUTES.includes("src/routes/index.tsx"),
		false,
		"the public landing must not be listed as a protected sandbox route",
	);
});

test("routes: the landing uses the session for presentation only", () => {
	const source = read("src/routes/index.tsx");
	assert.ok(
		/authClient\.useSession\(\)/.test(source),
		"the landing picks its call to action from authClient.useSession()",
	);
	assert.ok(
		/to="\/workspace"/.test(source),
		"a signed-in visitor is sent to /workspace",
	);
	assert.ok(
		/"\/sign-in"/.test(source),
		"a signed-out visitor is sent to /sign-in",
	);
	assert.equal(
		/createServerFn|server\/sandbox/.test(source),
		false,
		"the landing must not reach the server sandbox layer",
	);
});

test("routes: the landing CTA waits for the session instead of guessing", () => {
	const source = read("src/routes/index.tsx");
	assert.ok(
		/const\s*\{[^}]*\bisPending\b[^}]*\}\s*=\s*authClient\.useSession\(\)/.test(
			source,
		),
		"the landing reads isPending from the session, so it never guesses a destination",
	);
	const pendingStart = source.indexOf("{isPending ? (");
	assert.ok(
		pendingStart >= 0,
		"the pending state is the first arm of the call to action",
	);
	const pending = source.slice(
		pendingStart,
		source.indexOf(") : session ? (", pendingStart),
	);
	assert.ok(
		/\bdisabled\b/.test(pending),
		`the pending control must be disabled, got: ${pending.trim()}`,
	);
	assert.equal(
		/\bto=|\bhref=/.test(pending),
		false,
		`an unresolved session must not offer a destination yet, got: ${pending.trim()}`,
	);
	// The resolved arms are still the only navigation, and still presentation.
	const resolved = source.slice(source.indexOf(") : session ? (", pendingStart));
	assert.ok(
		/to="\/workspace"/.test(resolved),
		"a resolved signed-in session offers /workspace",
	);
	assert.ok(
		/href="\/sign-in"/.test(resolved),
		"a resolved signed-out session offers /sign-in",
	);
	assert.equal(
		/redirect\(|navigate\(/.test(source),
		false,
		"the landing renders a choice; it must not redirect off a client session",
	);
});

test("landing: the hero scene freezes when reduced motion is requested", () => {
	const source = read("src/components/landing/hero-scene.tsx");
	assert.ok(
		/window\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)/.test(source),
		"the hero must ask for prefers-reduced-motion before it animates",
	);
	assert.ok(
		/reduceMotion = \w+\.matches/.test(source),
		"the initial preference is read off the media query, never assumed",
	);
	assert.ok(
		/addEventListener\("change",\s*handleMotionPreference\)/.test(source),
		"a preference flipped after mount must be observed",
	);
	assert.ok(
		/removeEventListener\("change",\s*handleMotionPreference\)/.test(source),
		"the media-query listener is removed on unmount",
	);

	// The loop is only ever started through a guard that refuses reduced motion.
	const loopArguments = [
		...source.matchAll(/setAnimationLoop\(\s*([^)]*?)\s*\)/g),
	].map((match) => match[1]);
	assert.ok(loopArguments.length > 0, "the hero drives a render loop");
	assert.deepEqual(
		loopArguments.filter((argument) => argument !== "null"),
		["currentAnimation"],
		`the loop may only be started from the guarded helper, got ${loopArguments.join(", ")}`,
	);
	const startAnimation = source.slice(
		source.indexOf("function startAnimation"),
		source.indexOf("function handleResize"),
	);
	assert.ok(
		/reduceMotion/.test(startAnimation) &&
			/setAnimationLoop\(currentAnimation\)/.test(startAnimation),
		`startAnimation must refuse to run under reduced motion: ${startAnimation.trim()}`,
	);
	assert.ok(
		/setAnimationLoop\(null\)/.test(
			source.slice(source.indexOf("function stopAnimation")),
		),
		"stopAnimation clears the animation loop",
	);

	// Flipping the preference on stops the loop and leaves a painted static frame.
	const onPreferenceChange = source.slice(
		source.indexOf("function handleMotionPreference"),
		source.indexOf("function addDisposable"),
	);
	assert.ok(
		/renderStaticFrame\(\)/.test(onPreferenceChange) &&
			/stopAnimation\(\)/.test(onPreferenceChange),
		`turning reduced motion on must paint one frame and stop: ${onPreferenceChange.trim()}`,
	);
	assert.ok(
		/startAnimation\(\)/.test(onPreferenceChange),
		"turning reduced motion off again must restart the loop",
	);
	assert.ok(
		/if \(reduceMotion\) \{\s*renderStaticFrame\(\);\s*\w+\.setAnimationLoop\(null\);/.test(
			source,
		),
		"the first paint under reduced motion is a single static frame with no loop",
	);

	// A self-animating node graph would keep moving with the loop stopped, and
	// stopping the loop cannot freeze it. Motion must be driven from the loop.
	assert.equal(
		/TSL\.time\b|timerLocal|oscSine|oscSawtooth|oscTriangle/.test(source),
		false,
		"TSL time nodes ignore prefers-reduced-motion; drive motion from the render loop",
	);
	assert.ok(
		/TSL\.uniform\(/.test(source),
		"time-varying shader inputs are uniforms the loop owns, not self-driving nodes",
	);
	const animate = source.slice(source.indexOf("animate = () => {"));
	assert.ok(
		/if \(!reduceMotion\)/.test(animate),
		"even a running loop must skip the motion integration under reduced motion",
	);
});

/* ------------------------------------------------------------------ *
 * The landing hero: one accessible name, one call to action, one status.
 *
 * The height and layer geometry that these contracts depend on is asserted
 * against src/styles.css in verify/visual-system.verify.ts. These checks own
 * the markup side: what is named, what is mounted, and what each arm offers.
 * ------------------------------------------------------------------ */

const LANDING_FILES = [
	"src/routes/index.tsx",
	"src/components/landing/hero-scene.tsx",
	"src/components/landing/hero-scene-fallback.tsx",
];

test("landing: the scene frame is the one accessible name for the visual", () => {
	const source = read("src/routes/index.tsx");
	const frame = taggedWith(source, "div", "landing-scene-frame");
	assert.ok(
		/role="img"/.test(frame),
		`the scene frame must expose the visual as an image, got: ${frame.trim()}`,
	);
	const label = frame.match(/aria-label="([^"]*)"/);
	assert.ok(
		label && label[1].trim().length > 0,
		`role="img" without a name is an unnamed node, got: ${frame.trim()}`,
	);
	assert.equal(
		label[1],
		"Factory schedule visual",
		"the visual's accessible name is contract; it is what a screen reader announces",
	);

	// The frame renders on the server and is never swapped out, so the name
	// survives the ClientOnly fallback, the Suspense fallback, and the scene.
	const frameEnd = source.indexOf(frame) + frame.length;
	const frameClose = source.indexOf("</div>", frameEnd);
	assert.ok(frameClose > frameEnd, "the scene frame must close");
	const children = source.slice(frameEnd, frameClose);
	assert.equal(
		/<div\b/.test(children),
		false,
		"a nested <div> would break this span; keep the frame a single wrapper",
	);
	for (const child of ["<ClientOnly", "<Suspense", "<HeroScene"]) {
		assert.ok(
			children.includes(child),
			`${child} must render inside the named frame, not around it`,
		);
	}
	const markupStart = source.indexOf("<main");
	assert.ok(markupStart >= 0, "the landing renders a <main> landmark");
	const beforeFrame = source.slice(markupStart, source.indexOf(frame));
	assert.equal(
		/<ClientOnly\b|<Suspense\b/.test(beforeFrame),
		false,
		`nothing may gate the frame itself; an unhydrated visitor still gets the name: ${beforeFrame.trim()}`,
	);

	// Exactly one name, on the frame. A second one on the fallback or the stage
	// would announce the same visual twice as the layers swap.
	for (const [pattern, what] of [
		[/aria-label="Factory schedule visual"/g, "the visual's accessible name"],
		[/role="img"/g, 'role="img"'],
	] as [RegExp, string][]) {
		const owners = LANDING_FILES.flatMap((file) =>
			[...read(file).matchAll(pattern)].map(() => file),
		);
		assert.deepEqual(
			owners,
			["src/routes/index.tsx"],
			`${what} must appear exactly once, on the frame; found in ${owners.join(", ") || "nothing"}`,
		);
	}
});

test("landing: the fallback is a layer inside the frame, not a second image", () => {
	const source = read("src/components/landing/hero-scene-fallback.tsx");
	const root = taggedWith(source, "div", "hero-scene-fallback");
	assert.equal(
		/\brole=|\baria-label=/.test(root),
		false,
		`the frame already names this visual; a second name double-announces it: ${root.trim()}`,
	);
	const map = taggedWith(source, "div", "hero-fallback-map");
	assert.ok(
		/aria-hidden="true"/.test(map),
		`the decorative lane diagram must stay out of the accessibility tree: ${map.trim()}`,
	);
	// The message is the only text a reader needs; it must still be real text.
	assert.ok(
		/\{message\}/.test(source),
		"the fallback must render its message prop, not a hard-coded caption",
	);
	assert.ok(
		/message = "WebGPU scene unavailable"/.test(source),
		"the unsupported-GPU wording is the default message",
	);
});

test("landing: the hero stage publishes its status so the reveal has a target", () => {
	const source = read("src/components/landing/hero-scene.tsx");
	const stage = taggedWith(source, "div", "hero-scene-stage");
	assert.ok(
		/data-status=\{[^}]*\bstatus\b[^}]*\}/.test(stage),
		`src/styles.css reveals the canvas through [data-status="ready"], so the stage must publish its status, got: ${stage.trim()}`,
	);
	const stageEnd = source.indexOf(stage) + stage.length;
	const children = source.slice(stageEnd, source.indexOf("</div>", stageEnd));
	assert.ok(
		/<HeroSceneFallback\b/.test(children),
		"the fallback is the lower layer of the stage, not a sibling of it",
	);
	assert.equal(
		/\bstatus\s*!==?\s*"ready"\s*&&/.test(children),
		false,
		`the ready fade needs the fallback still mounted - src/styles.css gives it opacity: 0 and pointer-events: none - so it must not be unmounted at ready, got: ${children.trim()}`,
	);
	assert.ok(
		/^<HeroSceneFallback\b/.test(children.trim()),
		`the fallback must be the stage's unconditional first layer, got: ${children.trim()}`,
	);
	assert.ok(
		children.includes('"Preparing factory view"') &&
			children.includes('"WebGPU scene unavailable"'),
		"the mounted layer still distinguishes loading from unsupported",
	);
});

test("landing: the three call-to-action arms keep their element, copy and target", () => {
	const source = read("src/routes/index.tsx");
	const region = braceSpan(source, source.search(/\{\s*isPending\s*\?/));
	const toSignedIn = /\)\s*:\s*session\s*\?\s*\(/.exec(region);
	assert.ok(
		toSignedIn,
		"the call to action must branch pending -> signed in -> signed out",
	);
	const afterSignedIn = toSignedIn.index + toSignedIn[0].length;
	const toSignedOut = /\)\s*:\s*\(/.exec(region.slice(afterSignedIn));
	assert.ok(toSignedOut, "the signed-out arm must be the final branch");
	const arms: [string, string][] = [
		["pending", region.slice(0, toSignedIn.index)],
		[
			"signed in",
			region.slice(afterSignedIn, afterSignedIn + toSignedOut.index),
		],
		[
			"signed out",
			region.slice(afterSignedIn + toSignedOut.index + toSignedOut[0].length),
		],
	];
	const [pending, signedIn, signedOut] = arms.map(([, arm]) => arm);

	assert.ok(
		/<button\b/.test(pending) && /type="button"/.test(pending),
		`an unresolved session renders a button, never a link: ${pending.trim()}`,
	);
	assert.ok(
		/\bdisabled\b/.test(pending) && pending.includes("Checking session"),
		`the pending control must stay disabled and read "Checking session": ${pending.trim()}`,
	);

	assert.ok(
		/<Link\b/.test(signedIn),
		`a signed-in visitor gets a router Link, not a document navigation: ${signedIn.trim()}`,
	);
	assert.ok(
		/to="\/workspace"/.test(signedIn) && signedIn.includes("Open workspace"),
		`the signed-in arm must read "Open workspace" and point at /workspace: ${signedIn.trim()}`,
	);
	assert.equal(
		/\bhref=/.test(signedIn),
		false,
		"the in-app destination must not fall back to a raw href",
	);

	assert.ok(
		/<a\b/.test(signedOut),
		`/sign-in is outside the typed route tree, so the signed-out arm is a plain anchor: ${signedOut.trim()}`,
	);
	assert.ok(
		/href="\/sign-in"/.test(signedOut) && />\s*Sign in\s*</.test(signedOut),
		`the signed-out arm must read "Sign in" and point at /sign-in: ${signedOut.trim()}`,
	);
	assert.equal(
		/\bto=/.test(signedOut),
		false,
		"the signed-out arm must not also declare a router destination",
	);

	// Tightening the vertical rhythm must not shrink the hit target or restyle
	// one arm out of step with the other two.
	for (const [name, arm] of arms) {
		const list = arm.match(/className="([^"]*)"/);
		assert.ok(list, `the ${name} control must carry a className`);
		for (const utility of ["min-h-11", "inline-flex", "rounded"]) {
			assert.ok(
				new RegExp(`(?:^|\\s)${utility}(?:\\s|$)`).test(list[1]),
				`the ${name} control must keep ${utility}: "${list[1]}"`,
			);
		}
	}

	// One arm renders at a time, so each string may exist only once.
	for (const copy of ["Checking session", "Open workspace", "Sign in"]) {
		assert.equal(
			(source.match(new RegExp(copy, "g")) ?? []).length,
			1,
			`"${copy}" is the copy for exactly one call-to-action arm`,
		);
	}
});

test("routes: sign-in lands the user on /workspace", () => {
	const source = read("src/routes/sign-in.$.tsx");
	const targets = [...source.matchAll(/navigate\(\{\s*to:\s*"([^"]+)"/g)].map(
		(match) => match[1],
	);
	assert.ok(targets.length > 0, "sign-in navigates after authenticating");
	assert.deepEqual(
		[...new Set(targets)],
		["/workspace"],
		`the post-auth destination must be /workspace, got ${targets.join(", ")}`,
	);
});

test("routes: the workspace pages never branch on a client session", () => {
	for (const file of PROTECTED_ROUTES) {
		const source = read(file);
		assert.equal(
			/authClient/.test(source),
			false,
			`${file} must not import or call authClient; the loader is the boundary`,
		);
		assert.equal(
			/useSession\(/.test(source),
			false,
			`${file} must not read a client session; the loader is the boundary`,
		);
	}
	// The exclusions are deliberate, and only these three.
	assert.ok(
		/authClient/.test(read("src/routes/sign-in.$.tsx")),
		"sign-in.$.tsx is exempt because the sign-in form is the auth surface",
	);
	assert.ok(
		/authClient/.test(read("src/routes/index.tsx")),
		"index.tsx is exempt because the public landing has no loader to gate on",
	);
	assert.ok(
		existsSync(join(repoRoot, "src/routes/api/auth/$.ts")),
		"api/auth/$.ts is exempt because it is the Better Auth handler",
	);
});

/* ------------------------------------------------------------------ *
 * The house style rules apply to the new surfaces too.
 * ------------------------------------------------------------------ */

const HOUSE_STYLE_SURFACES = [
	"src/components/schedule-board.tsx",
	"src/components/scenario-list.tsx",
	"src/components/app-nav.tsx",
	"src/components/landing/hero-scene.tsx",
	"src/components/landing/hero-scene-fallback.tsx",
	"src/routes/index.tsx",
	"src/routes/__root.tsx",
	...SANDBOX_ROUTES.map((route) => route.file),
];

test("style: the landing, chrome and sandbox routes keep the house rules", () => {
	for (const file of HOUSE_STYLE_SURFACES) {
		const source = read(file);
		for (const [pattern, why] of [
			[
				/\bdark:/,
				"dark mode ships via prefers-color-scheme, not dark: utilities",
			],
			[/[\u2013\u2014]/, "visible strings use ASCII hyphens only"],
			[
				/rounded-full|rounded-xl|rounded-2xl|rounded-3xl/,
				"pills and oversized radii are banned",
			],
			[
				/backdrop-blur|bg-gradient|drop-shadow|#fff\b|#000\b/,
				"no glass, gradient, glow or absolute black/white",
			],
			[/island-kicker|island-shell|display-title|feature-card/, "slop classes"],
			[/\boutline-none\b/, "Tailwind v4 uses outline-hidden"],
		] as [RegExp, string][]) {
			const hits: number[] = [];
			source.split("\n").forEach((line, index) => {
				if (pattern.test(line)) hits.push(index + 1);
			});
			assert.deepEqual(
				hits,
				[],
				`${file}: ${why} (${pattern.source} at line ${hits.join(", ")})`,
			);
		}
		source.split("\n").forEach((line, index) => {
			const dots = line.match(/\u00b7/g) ?? [];
			assert.ok(
				dots.length <= 1,
				`${file}:${index + 1} has ${dots.length} middle dots: ${line.trim()}`,
			);
		});
		for (const list of [...source.matchAll(/className="([^"]*)"/g)].map(
			(match) => match[1],
		)) {
			if (!/(?:sm|md|lg|xl):grid-cols-/.test(list)) continue;
			assert.ok(
				/\bgrid-cols-\d\b/.test(list),
				`${file}: responsive grid without a small-screen fallback: "${list}"`,
			);
		}
	}
});

test("style: the primary nav links to the workspace, scenarios and revisions", () => {
	const nav = read("src/components/app-nav.tsx");
	assert.ok(/aria-label="Primary"/.test(nav), "the nav is labelled");
	assert.deepEqual(
		[...nav.matchAll(/to="([^"]+)"/g)].map((match) => match[1]),
		["/workspace", "/workspace/scenarios", "/workspace/revisions"],
		"the nav links to each sandbox page, in order, under /workspace",
	);
	assert.equal(
		/<a\s/.test(nav),
		false,
		"navigation uses router Links, never bare anchors",
	);
	assert.ok(
		/activeProps=\{\{\s*className:/.test(nav),
		"the active page is marked through activeProps",
	);
});

await run("pages");
