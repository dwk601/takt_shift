/**
 * Route-surface checks for the multi-scenario pages.
 *
 * The generated route tree must actually register the new pages, every
 * sandbox page must take its state from the server loader (never a client
 * session branch), and the read-only history pages must stay read-only.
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

const routeTree = read("src/routeTree.gen.ts");

/** The new pages added by the multi-scenario work. */
const NEW_ROUTES: { file: string; id: string; path: string }[] = [
	{
		file: "src/routes/scenarios.index.tsx",
		id: "/scenarios/",
		path: "/scenarios",
	},
	{
		file: "src/routes/revisions.index.tsx",
		id: "/revisions/",
		path: "/revisions",
	},
	{
		file: "src/routes/revisions.$revisionNumber.tsx",
		id: "/revisions/$revisionNumber",
		path: "/revisions/$revisionNumber",
	},
];

/**
 * Sandbox routes that sit behind the loader boundary. sign-in.$.tsx is
 * deliberately excluded: the scaffold requires authClient there, and so is
 * api/auth/$.ts, which is the Better Auth handler itself.
 */
const PROTECTED_ROUTES = [
	"src/routes/index.tsx",
	"src/routes/scenarios.index.tsx",
	"src/routes/revisions.index.tsx",
	"src/routes/revisions.$revisionNumber.tsx",
];

test("routes: every new page exists as a file route", () => {
	for (const route of NEW_ROUTES) {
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

test("routes: routeTree.gen.ts registers the scenarios and revisions pages", () => {
	for (const route of NEW_ROUTES) {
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

test("routes: every new page loads its state from the server loader", () => {
	for (const route of NEW_ROUTES) {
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
	assert.equal(
		read("src/routes/scenarios.index.tsx").match(
			/loader:\s*\(\)\s*=>\s*loadSandbox\(\),/,
		)?.length,
		1,
		"src/routes/scenarios.index.tsx uses `loader: () => loadSandbox()`",
	);
	assert.equal(
		read("src/routes/revisions.index.tsx").match(
			/loader:\s*\(\)\s*=>\s*loadSandbox\(\),/,
		)?.length,
		1,
		"src/routes/revisions.index.tsx uses `loader: () => loadSandbox()`",
	);
});

test("routes: the protected pages never branch on a client session", () => {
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
	// The exclusions are deliberate, and only these two.
	assert.ok(
		/authClient/.test(read("src/routes/sign-in.$.tsx")),
		"sign-in.$.tsx is exempt because the sign-in form is the auth surface",
	);
	assert.ok(
		existsSync(join(repoRoot, "src/routes/api/auth/$.ts")),
		"api/auth/$.ts is exempt because it is the Better Auth handler",
	);
});

/* ------------------------------------------------------------------ *
 * The house style rules apply to the new surfaces too.
 * ------------------------------------------------------------------ */

const NEW_SURFACES = [
	"src/components/schedule-board.tsx",
	"src/components/scenario-list.tsx",
	"src/components/app-nav.tsx",
	...NEW_ROUTES.map((route) => route.file),
];

test("style: the new components and routes keep the house rules", () => {
	for (const file of NEW_SURFACES) {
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
		["/", "/scenarios", "/revisions"],
		"the nav links to each sandbox page, in order",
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
