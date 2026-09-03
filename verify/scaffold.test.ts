import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const srcRoot = join(repoRoot, "src");

const read = (path: string): string => readFileSync(join(repoRoot, path), "utf8");

const packageJson = JSON.parse(read("package.json")) as {
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
	scripts?: Record<string, string>;
	pnpm?: unknown;
};

function walk(dir: string): string[] {
	const files: string[] = [];
	for (const name of readdirSync(dir).sort()) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) files.push(...walk(full));
		else files.push(full);
	}
	return files;
}

function sourceFiles(): string[] {
	return walk(srcRoot).filter((file) => /\.(ts|tsx)$/.test(file));
}

function dependencies(): Record<string, string> {
	return {
		...(packageJson.dependencies ?? {}),
		...(packageJson.devDependencies ?? {}),
		...(packageJson.optionalDependencies ?? {}),
		...(packageJson.peerDependencies ?? {}),
	};
}

test("restore: required Better Auth, SQLite, Drizzle, and server dependencies are present", () => {
	const deps = dependencies();
	for (const dependency of [
		"better-auth",
		"@better-auth/drizzle-adapter",
		"drizzle-orm",
		"better-sqlite3",
		"srvx",
		"drizzle-kit",
		"@types/better-sqlite3",
		"dotenv",
		"three",
		"@types/three",
	]) {
		assert.equal(typeof deps[dependency], "string", `${dependency} is installed`);
	}
	const removed = Object.keys(deps).filter((name) =>
		name.startsWith(`@${"clerk"}/`),
	);
	assert.deepEqual(removed, [], "the hosted-auth packages must be uninstalled");
});

test("restore: Start keeps CSRF protection and no hosted-auth middleware", () => {
	const source = read("src/start.ts");
	assert.match(source, /createCsrfMiddleware/);
	assert.match(source, /handlerType\s*===\s*["']serverFn["']/);
	assert.equal(
		new RegExp(`${"clerk"}Middleware`).test(source),
		false,
		"src/start.ts must not register the removed hosted-auth middleware",
	);
});

test("restore: the Better Auth server instance wires email, drizzle, and Start cookies", () => {
	const source = read("src/server/auth.ts");
	assert.match(source, /betterAuth\(/, "src/server/auth.ts calls betterAuth()");
	assert.match(
		source,
		/emailAndPassword:\s*\{[^}]*enabled:\s*true/,
		"email and password sign-in is enabled",
	);
	assert.match(
		source,
		/drizzleAdapter\(/,
		"the drizzle adapter backs Better Auth",
	);
	assert.match(
		source,
		/provider:\s*"sqlite"/,
		"the adapter targets the sqlite provider",
	);
	assert.match(
		source,
		/schema:\s*\w+/,
		"the adapter is handed the auth schema",
	);
	const pluginsMatch = source.match(/plugins:\s*\[([\s\S]*?)\]/);
	assert.ok(pluginsMatch, "betterAuth declares a plugins array");
	const plugins = pluginsMatch[1]
		.split(",")
		.map((entry) => entry.trim())
		.filter((entry) => entry.length > 0);
	assert.ok(
		/^tanstackStartCookies\(/.test(plugins[plugins.length - 1] ?? ""),
		`tanstackStartCookies() must be the last plugin, found [${plugins.join(", ")}]`,
	);
});

test("restore: the auth schema is a drizzle module included in drizzle.config.ts", () => {
	assert.equal(
		existsSync(join(repoRoot, "src/db/auth-schema.ts")),
		true,
		"src/db/auth-schema.ts must exist",
	);
	const schema = read("src/db/auth-schema.ts");
	for (const table of ["user", "session", "account", "verification"]) {
		assert.ok(
			new RegExp(`sqliteTable\\(\\s*"${table}"`).test(schema),
			`the auth schema declares the ${table} table`,
		);
	}
	assert.match(
		read("drizzle.config.ts"),
		/auth-schema/,
		"drizzle.config.ts must include src/db/auth-schema.ts so migrations cover auth",
	);
});

test("restore: the Better Auth handler is mounted at /api/auth/$", () => {
	assert.equal(
		existsSync(join(repoRoot, "src/routes/api/auth/$.ts")),
		true,
		"src/routes/api/auth/$.ts must exist",
	);
	const route = read("src/routes/api/auth/$.ts");
	assert.match(route, /createFileRoute\("\/api\/auth\/\$"\)/);
	assert.match(route, /auth\.handler\(/, "the route delegates to auth.handler");
	for (const method of ["GET", "POST"]) {
		assert.ok(
			new RegExp(`\\b${method}\\s*:`).test(route),
			`the handler serves ${method}`,
		);
	}
	const routeTree = read("src/routeTree.gen.ts");
	assert.ok(
		routeTree.includes("'/api/auth/$'") || routeTree.includes('"/api/auth/$"'),
		"routeTree.gen.ts must register /api/auth/$ (run npm run generate-routes)",
	);
});

test("restore: Drizzle config, database scripts, and production listener are present", () => {
	assert.equal(existsSync(join(repoRoot, "drizzle.config.ts")), true);
	assert.equal(existsSync(join(repoRoot, "server.mjs")), true);
	assert.equal(packageJson.scripts?.start, "node server.mjs");
	for (const script of ["db:generate", "db:migrate", "db:push", "db:studio"]) {
		assert.equal(typeof packageJson.scripts?.[script], "string", `${script} exists`);
	}
});

function clientModules(): string[] {
	const serverOnly = [
		`${join(srcRoot, "server")}/`,
		`${join(srcRoot, "db")}/`,
		join(srcRoot, "start.ts"),
	];
	return sourceFiles().filter(
		(file) => !serverOnly.some((prefix) => file.startsWith(prefix)),
	);
}

test("restore: no auth secret or VITE_-prefixed auth variable reaches client modules", () => {
	const forbidden = [
		"BETTER_AUTH_SECRET",
		"VITE_BETTER_AUTH",
		`${"CLERK"}_SECRET_KEY`,
	];
	const offenders: string[] = [];
	for (const file of clientModules()) {
		const source = readFileSync(file, "utf8");
		for (const key of forbidden) {
			if (source.includes(key)) {
				offenders.push(`${relative(repoRoot, file)} (${key})`);
			}
		}
	}
	assert.deepEqual(
		offenders,
		[],
		"auth secrets must never be referenced by client modules",
	);
	const viteAuth = sourceFiles().filter((file) =>
		/VITE_BETTER_AUTH/.test(readFileSync(file, "utf8")),
	);
	assert.deepEqual(
		viteAuth.map((file) => relative(repoRoot, file)),
		[],
		"Better Auth configuration must not be exposed through a VITE_ variable",
	);
	assert.equal(
		/VITE_BETTER_AUTH/.test(read(".env.example")),
		false,
		".env.example must not document a VITE_-prefixed Better Auth variable",
	);
});

test("restore: the auth client stays wired only for the optional sign-in route", () => {
	const client = read("src/lib/auth-client.ts");
	assert.match(client, /createAuthClient\(/);
	assert.equal(
		/betterAuth\(|better-auth\/tanstack-start|BETTER_AUTH_SECRET/.test(client),
		false,
		"the browser client must not import the server instance or its secret",
	);
	// Public judging access: the workspace needs no credentials, so the auth
	// client survives only where the optional sign-in form still uses it.
	const users = sourceFiles().filter((file) =>
		/authClient/.test(readFileSync(file, "utf8")),
	);
	assert.deepEqual(
		users.map((file) => relative(repoRoot, file)).sort(),
		["src/lib/auth-client.ts", "src/routes/sign-in.$.tsx"],
		`the auth client must be referenced only by itself and the sign-in route, found ${users.map((file) => relative(repoRoot, file)).join(", ")}`,
	);
	assert.equal(
		existsSync(join(repoRoot, "src/integrations/auth/header-user.tsx")),
		false,
		"the sign-in/sign-out header chrome must stay gone; it implied login was required",
	);
	assert.equal(
		read("src/routes/__root.tsx").includes("HeaderUser"),
		false,
		"the document shell must not mount auth chrome",
	);
	const envExample = read(".env.example");
	for (const key of [
		"BETTER_AUTH_SECRET",
		"BETTER_AUTH_URL",
		"DATABASE_URL",
	]) {
		assert.ok(envExample.includes(key), `.env.example documents ${key}`);
	}
});

test("restore: sign-in is a catch-all route rendering our own form", () => {
	const splatRoute = join(repoRoot, "src/routes/sign-in.$.tsx");
	assert.equal(
		existsSync(splatRoute),
		true,
		"src/routes/sign-in.$.tsx must exist so sub-paths stay owned by one route",
	);
	assert.equal(
		existsSync(join(repoRoot, "src/routes/sign-in.tsx")),
		false,
		"the non-catch-all src/routes/sign-in.tsx must be gone",
	);

	const source = read("src/routes/sign-in.$.tsx");
	assert.match(source, /createFileRoute\("\/sign-in\/\$"\)/);
	assert.match(source, /<form\b/, "the route renders our own form");
	assert.match(source, /authClient\./, "the form calls the Better Auth client");
	assert.match(
		source,
		/authClient\.signIn\.email\(/,
		"the form signs in with email and password",
	);
	assert.match(source, /type="password"/, "the form takes a password");
	assert.match(
		source,
		/navigate\(\{\s*to:\s*"\/workspace"/,
		"a successful sign-in lands on /workspace, not on the public landing",
	);
});

test("restore: the sign-in route can also sign up, with the name Better Auth requires", () => {
	const source = read("src/routes/sign-in.$.tsx");
	assert.match(
		source,
		/authClient\.signUp\.email\(/,
		"the route must offer sign-up, not only sign-in",
	);
	assert.match(
		source,
		/authClient\.signUp\.email\(\s*\{[^}]*\bname\b[^}]*\}/,
		"signUp.email must pass name; Better Auth 1.7.2 rejects a sign-up without it",
	);
	assert.match(
		source,
		/autoComplete="name"/,
		"the sign-up half renders a name field so name is user-supplied, not fabricated",
	);
	assert.match(
		source,
		/setName\(/,
		"the name field is controlled by the form, not hard-coded",
	);
});

test("restore: the workspace routes gate on their loader, not on a client session", () => {
	for (const file of [
		"src/routes/workspace.index.tsx",
		"src/routes/workspace.scenarios.tsx",
		"src/routes/workspace.revisions.index.tsx",
		"src/routes/workspace.revisions.$revisionNumber.tsx",
	]) {
		const source = read(file);
		assert.match(source, /loadSandbox\(\)/, `${file} loads through the server`);
		assert.equal(
			/authClient|useSession\(/.test(source),
			false,
			`${file} must not branch the sandbox on a client session; the loader is the boundary`,
		);
	}
	const landing = read("src/routes/index.tsx");
	assert.equal(
		/loadSandbox/.test(landing),
		false,
		"src/routes/index.tsx is the public landing and must not load the sandbox",
	);
});

test("restore: no hosted-auth references survive anywhere in the repository", () => {
	const needles = [
		`@${"clerk"}`,
		`${"clerk"}Middleware`,
		`${"CLERK"}_`,
		`VITE_${"CLERK"}_`,
	];
	const scanned = [
		...sourceFiles().map((file) => relative(repoRoot, file)),
		...walk(join(repoRoot, "verify")).map((file) => relative(repoRoot, file)),
		"package.json",
		"Dockerfile",
		"README.md",
		".env.example",
	];
	const offenders: string[] = [];
	for (const path of scanned) {
		const source = read(path);
		source.split("\n").forEach((line, index) => {
			for (const needle of needles) {
				if (line.includes(needle)) {
					offenders.push(`${path}:${index + 1} (${needle})`);
				}
			}
		});
	}
	assert.deepEqual(
		offenders,
		[],
		`hosted-auth references remain at ${offenders.join(", ")}`,
	);
});

test("restore: the generated route tree contains the sign-in splat route", () => {
	const routeTree = read("src/routeTree.gen.ts");
	assert.ok(
		routeTree.includes("'/sign-in/$'") || routeTree.includes('"/sign-in/$"'),
		"routeTree.gen.ts must register /sign-in/$ (run npm run generate-routes)",
	);
	assert.ok(
		/from '\.\/routes\/sign-in\.\$'|from "\.\/routes\/sign-in\.\$"/.test(routeTree),
		"routeTree.gen.ts must import ./routes/sign-in.$",
	);
	const redirects = sourceFiles().filter((file) =>
		/redirect\(\{\s*to:\s*"\/sign-in"/.test(readFileSync(file, "utf8")),
	);
	for (const file of redirects) {
		assert.ok(
			file.startsWith(join(srcRoot, "server")),
			`unauthenticated redirects belong on the server: ${relative(repoRoot, file)}`,
		);
	}
});

test("restore: DATABASE_URL is a server variable and is never VITE_ prefixed", () => {
	const offenders = sourceFiles().filter((file) =>
		/VITE_DATABASE_URL/.test(readFileSync(file, "utf8")),
	);
	assert.deepEqual(offenders.map((file) => relative(repoRoot, file)), []);
	assert.equal(/VITE_DATABASE_URL/.test(read(".env.example")), false);
	assert.match(read("src/db/index.ts"), /process\.env\.DATABASE_URL/);
	assert.match(read("drizzle.config.ts"), /process\.env\.DATABASE_URL/);
});

test("restore: migrations are committed and applied by the listener, not baked images", () => {
	const migrationsDir = join(repoRoot, "drizzle");
	assert.equal(existsSync(migrationsDir), true, "drizzle/ is committed");
	const migrations = readdirSync(migrationsDir).filter((name) =>
		name.endsWith(".sql"),
	);
	assert.ok(migrations.length > 0, "at least one generated migration exists");
	assert.equal(
		existsSync(join(migrationsDir, "meta/_journal.json")),
		true,
		"the drizzle journal is committed",
	);
	const listener = read("server.mjs");
	assert.match(listener, /migrate\(/, "server.mjs migrates on boot");
	assert.match(listener, /DATABASE_URL/);
	assert.equal(
		/drop table|DROP TABLE/.test(listener),
		false,
		"the listener must never drop the sandbox table",
	);
});

test("restore: the image ships the app, never the database file", () => {
	const dockerfile = read("Dockerfile");
	assert.match(dockerfile, /COPY[^\n]*drizzle/, "migrations ship with the app");
	assert.match(dockerfile, /CMD \["node", "server\.mjs"\]/);
	assert.equal(
		/COPY[^\n]*(\.db|data\/)/.test(dockerfile),
		false,
		"the database file must not be baked into the image",
	);
	for (const forbidden of ["postgres", "pocketbase", "turso", "libsql"]) {
		assert.equal(
			new RegExp(forbidden, "i").test(dockerfile),
			false,
			`Dockerfile must not introduce ${forbidden}`,
		);
	}
});

test("restore: the sqlite file and its sidecars stay out of git", () => {
	const gitignore = read(".gitignore");
	for (const pattern of ["*.db", "*.db-wal", "*.db-shm"]) {
		assert.ok(
			gitignore.split("\n").includes(pattern),
			`.gitignore ignores ${pattern}`,
		);
	}
	assert.ok(
		/^\/?data\/?$/m.test(gitignore),
		".gitignore ignores the data directory",
	);
});

test("restore: no test runner dependency and no test script", () => {
	const deps = dependencies();
	for (const runner of ["vitest", "jest", "mocha", "ava", "jasmine"]) {
		assert.equal(
			Object.hasOwn(deps, runner),
			false,
			`${runner} must not be installed`,
		);
	}
	assert.equal(packageJson.scripts?.test, undefined, "no test script");
});

test("restore: npm is the only lockfile and package.json has no pnpm block", () => {
	assert.equal(existsSync(join(repoRoot, "package-lock.json")), true);
	for (const lockfile of ["pnpm-lock.yaml", "yarn.lock", "bun.lockb"]) {
		assert.equal(
			existsSync(join(repoRoot, lockfile)),
			false,
			`unexpected lockfile: ${lockfile}`,
		);
	}
	assert.equal(Object.hasOwn(packageJson, "pnpm"), false);
});

test("restore: no TanStack Devtools are installed or referenced", () => {
	const offenders = Object.keys(dependencies()).filter((name) =>
		/devtools/i.test(name),
	);
	assert.deepEqual(offenders, []);
	const sourceOffenders = sourceFiles().filter((file) =>
		/devtools/i.test(readFileSync(file, "utf8")),
	);
	assert.deepEqual(
		sourceOffenders.map((file) => relative(repoRoot, file)),
		[],
	);
	assert.equal(/devtools/i.test(read("vite.config.ts")), false);
	assert.equal(/devtools/i.test(read("src/routes/__root.tsx")), false);
});

test("restore: the landing-page skill is first-party and listed in AGENTS.md", () => {
	const skill = join(repoRoot, ".agents/skills/landing-page/SKILL.md");
	assert.equal(existsSync(skill), true, `${skill} must exist`);
	assert.match(
		read("AGENTS.md"),
		/\|\s*`landing-page`\s*\|/,
		"AGENTS.md must list landing-page in the skills table",
	);
});

test("restore: Docker ignores environment files and the database", () => {
	const dockerignore = read(".dockerignore");
	assert.match(dockerignore, /^\.env\*$/m);
	assert.match(dockerignore, /^\*\.db\*$/m);
	assert.match(dockerignore, /^data\/?$/m);
});

await run("scaffold");
