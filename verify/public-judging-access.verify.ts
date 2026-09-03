/**
 * Source contracts for the credential-free Herdr judging path.
 *
 * These checks keep Better Auth wired (/api/auth/$) while making / and
 * /workspace usable without a session: identity is resolved on the server,
 * anonymous judges get a per-visitor cookie sandbox, /sign-in redirects into
 * the workspace, and public WebMCP must stop at request_review.
 *
 *   npx tsx verify/public-judging-access.verify.ts
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const srcRoot = join(repoRoot, "src");

function read(path: string): string {
	return readFileSync(join(repoRoot, path), "utf8");
}

function walkTypeScript(dir: string): string[] {
	const files: string[] = [];
	for (const name of readdirSync(dir).sort()) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) files.push(...walkTypeScript(full));
		else if (/\.tsx?$/.test(name)) files.push(full);
	}
	return files;
}

function matchingFiles(files: string[], pattern: RegExp): string[] {
	return files
		.filter((file) => pattern.test(readFileSync(file, "utf8")))
		.map((file) => relative(repoRoot, file));
}

const sourceFiles = walkTypeScript(srcRoot).filter(
	(file) => !file.endsWith("routeTree.gen.ts"),
);
const workspaceRoutes = sourceFiles.filter((file) =>
	relative(srcRoot, file).startsWith("routes/workspace"),
);
const workspaceComponents = sourceFiles.filter((file) =>
	relative(srcRoot, file).startsWith("components/"),
);
const workspaceChrome = [
	join(srcRoot, "routes/__root.tsx"),
	...workspaceRoutes,
	...workspaceComponents,
];

test("public access: the session helper serves a session id or a per-visitor anonymous id", () => {
	const session = read("src/server/session.ts");
	assert.match(
		session,
		/export async function getSessionUserId\(\): Promise<string>\s*\{/,
		"getSessionUserId must explicitly return Promise<string>",
	);
	assert.match(
		session,
		/return session\?\.user\.id \?\? anonymousUserId\(\);/,
		"a missing Better Auth session must fall back to the per-visitor anonymous id",
	);
	assert.match(
		session,
		/getCookie\([^)]*\)/,
		"an existing anonymous cookie must be reused so a refresh keeps its sandbox",
	);
	assert.match(
		session,
		/crypto\.randomUUID\(\)/,
		"the anonymous id must be minted server-side with crypto",
	);
	assert.match(
		session,
		/setCookie\(\s*\w+,\s*anonymousId,/,
		"the anonymous id must be delivered by a server-set cookie",
	);
	assert.match(
		session,
		/httpOnly:\s*true/,
		"the anonymous id cookie must be httpOnly",
	);
	assert.equal(
		/PUBLIC_DEMO_USER_ID|["']public-demo["']/.test(session),
		false,
		"anonymous visitors must not share one constant sandbox row",
	);
	assert.match(
		session,
		/const ANONYMOUS_COOKIE = "takt_anon_id";/,
		'the anonymous cookie is the round-trip contract and is named "takt_anon_id"',
	);
	assert.deepEqual(
		matchingFiles(sourceFiles, /auth\.api\.getSession\(/),
		["src/server/session.ts"],
		"src/server/session.ts must be the only Better Auth session lookup",
	);
	assert.deepEqual(
		matchingFiles(sourceFiles, /["']public-demo["']/),
		[],
		"a shared constant demo id must not exist anywhere in src",
	);
	assert.deepEqual(
		matchingFiles(sourceFiles, /crypto\.randomUUID\(/),
		["src/server/session.ts"],
		"only the server session helper may mint ids; the domain layer stays deterministic",
	);
});

test("public access: /sign-in redirects into the workspace", () => {
	const route = read("src/routes/sign-in.$.tsx");
	assert.match(
		route,
		/createFileRoute\("\/sign-in\/\$"\)/,
		"the splat route still owns /sign-in and its sub-paths",
	);
	assert.match(
		route,
		/beforeLoad:\s*\(\)\s*=>\s*\{\s*throw redirect\(\{\s*to:\s*"\/workspace"\s*\}\);?\s*\}/,
		"visiting /sign-in must redirect to /workspace, never trap a judge at a dead-end form",
	);
	assert.equal(
		/<form\b|authClient/.test(route),
		false,
		"the sign-in form must stay gone; a successful auth there would strand a private sandbox",
	);
	assert.ok(
		read("src/routes/api/auth/$.ts").includes("auth.handler("),
		"Better Auth's handler stays mounted at /api/auth/$",
	);
});

test("public access: sandbox loads and mutations have no signed-out branch", () => {
	const sandbox = read("src/server/sandbox.ts");
	const dispatchStart = sandbox.indexOf("export const dispatchCommand");
	assert.ok(dispatchStart >= 0, "dispatchCommand is exported");
	const loadBlock = sandbox.slice(0, dispatchStart);
	const dispatchBlock = sandbox.slice(dispatchStart);
	const authResult = read("src/server/auth-result.ts");

	assert.equal(
		/redirect\s*\(|["']\/sign-in/.test(loadBlock),
		false,
		"loadSandbox must not redirect a signed-out judge",
	);
	assert.equal(
		/unauthenticated/i.test(dispatchBlock),
		false,
		"dispatchCommand must not return an unauthenticated result",
	);
	assert.equal(
		/UnauthenticatedResult|["']unauthenticated["']/i.test(authResult),
		false,
		"UnauthenticatedResult must stay out of auth-result.ts",
	);
	assert.match(
		loadBlock,
		/const userId = await getSessionUserId\(\);\s*return loadOrSeed\(userId\);/,
		"loadSandbox must load the server-resolved user's row",
	);
	assert.match(
		dispatchBlock,
		/const userId = await getSessionUserId\(\);[\s\S]*dispatchForUser\(userId, parsed\.command\)/,
		"dispatchCommand must mutate the server-resolved user's row",
	);
	assert.ok(
		dispatchBlock.indexOf("await getSessionUserId()") <
			dispatchBlock.indexOf("validateCommand(data)"),
		"dispatch must resolve identity before processing client data",
	);
});

test("public access: no client payload can select a sandbox user", () => {
	const commands = read("src/state/commands.ts");
	const tools = read("src/webmcp/tools.tsx");
	const sandbox = read("src/server/sandbox.ts");
	const validator = read("src/server/validate-command.ts");

	assert.equal(/\buser_?id\b/i.test(commands), false, "commands carry no user id");
	assert.equal(/\buser_?id\b/i.test(tools), false, "WebMCP inputs carry no user id");
	assert.equal(
		/(?:data|input|payload|command)\??\.(?:userId|user_id)/.test(sandbox),
		false,
		"the server function must not derive identity from client data",
	);
	for (const clientOwnedKey of ["userId", "user_id", "tenantId", "orgId"]) {
		assert.ok(
			validator.includes(`"${clientOwnedKey}"`),
			`validateCommand must reject the client-owned key ${clientOwnedKey}`,
		);
	}
});

test("public access: the landing has one unconditional Open workspace Link", () => {
	const landing = read("src/routes/index.tsx");
	const links = [...landing.matchAll(/<Link\b([\s\S]*?)>([\s\S]*?)<\/Link>/g)];
	const workspaceLinks = links.filter((match) => /\bto="\/workspace"/.test(match[1]));

	assert.equal(workspaceLinks.length, 1, "the landing has one /workspace Link");
	assert.equal(
		workspaceLinks[0]?.[2].replace(/\s+/g, " ").trim(),
		"Open workspace",
		'the public CTA must be labelled "Open workspace"',
	);
	assert.equal(
		/authClient|useSession\s*\(|["']\/sign-in["']|\bSign (?:in|out)\b/.test(
			landing,
		),
		false,
		"the landing must not branch on auth or advertise sign-in",
	);
});

test("public access: workspace chrome has no auth controls or auth-required banners", () => {
	assert.equal(
		existsSync(join(srcRoot, "integrations/auth/header-user.tsx")),
		false,
		"the former header user control must stay deleted",
	);

	const forbidden =
		/HeaderUser|authClient|useSession\s*\(|["']\/sign-in["']|\bSign (?:in|out)\b|Checking session|session(?: has)? expired|session expiry|auth(?:entication)? required|login required|please sign in|must sign in/i;
	assert.deepEqual(
		matchingFiles(workspaceChrome, forbidden),
		[],
		"workspace routes and chrome must not imply credentials are required",
	);
});

test("public access: WebMCP is public and still cannot commit", () => {
	const tools = read("src/webmcp/tools.tsx");
	assert.match(
		tools,
		/export function PublicWebMcpBootstrap\(\)/,
		"the public bootstrap must be exported",
	);
	assert.equal(
		/AuthenticatedWebMcpBootstrap|authClient|useSession\s*\(|isAuthenticated|isSignedIn/.test(
			tools,
		),
		false,
		"tool registration must not depend on a browser session",
	);

	const toolNames = [...tools.matchAll(/\bname:\s*"([^"]+)"/g)].map(
		(match) => match[1],
	);
	assert.ok(toolNames.includes("request_review"), "the agent can request review");
	assert.equal(
		toolNames.some((name) => /approve|commit|confirm|reset/i.test(name)),
		false,
		`the agent surface exposes a human-only action: ${toolNames.join(", ")}`,
	);
	assert.equal(
		tools.includes("approve_and_commit"),
		false,
		"WebMCP must never construct the commit command",
	);

	for (const route of [
		"src/routes/workspace.index.tsx",
		"src/routes/workspace.scenarios.tsx",
	]) {
		assert.ok(
			read(route).includes("<PublicWebMcpBootstrap />"),
			`${route} mounts the public WebMCP bootstrap`,
		);
	}
});

test("public access: Better Auth remains optional and no Clerk wiring returns", () => {
	const packageJson = JSON.parse(read("package.json")) as {
		dependencies?: Record<string, string>;
		devDependencies?: Record<string, string>;
	};
	const dependencies = {
		...(packageJson.dependencies ?? {}),
		...(packageJson.devDependencies ?? {}),
	};

	assert.equal(existsSync(join(repoRoot, "src/routes/sign-in.$.tsx")), true);
	assert.equal(existsSync(join(repoRoot, "src/routes/api/auth/$.ts")), true);
	assert.equal(typeof dependencies["better-auth"], "string");
	assert.equal(typeof dependencies["@better-auth/drizzle-adapter"], "string");
	assert.match(read("src/server/auth.ts"), /betterAuth\(/);
	assert.match(
		read("src/server/auth.ts"),
		/emailAndPassword:\s*\{[^}]*enabled:\s*true/,
	);
	assert.match(read("src/lib/auth-client.ts"), /createAuthClient\(/);
	const hostedAuth = "clerk";
	assert.deepEqual(
		Object.keys(dependencies).filter((name) =>
			name.startsWith(`@${hostedAuth}/`),
		),
		[],
		"Clerk packages must not be reintroduced",
	);
	assert.deepEqual(
		matchingFiles(
			sourceFiles,
			new RegExp(
				`(?:@${hostedAuth}/|${hostedAuth}Middleware|${hostedAuth.toUpperCase()}_)`,
				"i",
			),
		),
		[],
		"Clerk wiring must not be reintroduced",
	);
});

await run("public-judging-access");
