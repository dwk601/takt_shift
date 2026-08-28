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

test("restore: required Clerk, SQLite, Drizzle, and server dependencies are present", () => {
	const deps = dependencies();
	for (const dependency of [
		"@clerk/tanstack-react-start",
		"drizzle-orm",
		"better-sqlite3",
		"srvx",
		"drizzle-kit",
		"@types/better-sqlite3",
		"dotenv",
	]) {
		assert.equal(typeof deps[dependency], "string", `${dependency} is installed`);
	}
});

test("restore: Start keeps Clerk middleware and CSRF protection", () => {
	const source = read("src/start.ts");
	assert.match(source, /clerkMiddleware/);
	assert.match(source, /createCsrfMiddleware/);
	assert.match(source, /handlerType\s*===\s*["']serverFn["']/);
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

test("restore: the Clerk secret is absent from client modules", () => {
	const offenders = clientModules().filter((file) =>
		readFileSync(file, "utf8").includes("CLERK_SECRET_KEY"),
	);
	assert.deepEqual(
		offenders.map((file) => relative(repoRoot, file)),
		[],
		"CLERK_SECRET_KEY must not be referenced by client modules",
	);
});

test("restore: only the publishable key reaches the browser bundle", () => {
	const provider = read("src/integrations/clerk/provider.tsx");
	assert.match(provider, /ClerkProvider/);
	assert.match(provider, /VITE_CLERK_PUBLISHABLE_KEY/);
	assert.ok(
		read("src/routes/__root.tsx").includes("ClerkProvider"),
		"the document shell mounts the Clerk provider",
	);
	const header = read("src/integrations/clerk/header-user.tsx");
	assert.match(header, /Show when="signed-in"/);
	assert.match(header, /Show when="signed-out"/);
	const envExample = read(".env.example");
	for (const key of [
		"VITE_CLERK_PUBLISHABLE_KEY",
		"CLERK_SECRET_KEY",
		"DATABASE_URL",
	]) {
		assert.ok(envExample.includes(key), `.env.example documents ${key}`);
	}
});

test("restore: sign-in is a Clerk catch-all route, not a single path", () => {
	const splatRoute = join(repoRoot, "src/routes/sign-in.$.tsx");
	assert.equal(
		existsSync(splatRoute),
		true,
		"src/routes/sign-in.$.tsx must exist so Clerk can own its sub-paths",
	);
	assert.equal(
		existsSync(join(repoRoot, "src/routes/sign-in.tsx")),
		false,
		"the non-catch-all src/routes/sign-in.tsx must be gone",
	);

	const source = read("src/routes/sign-in.$.tsx");
	assert.match(source, /createFileRoute\("\/sign-in\/\$"\)/);
	assert.match(source, /<SignIn\b/, "the route renders Clerk's <SignIn />");
	assert.match(source, /routing="path"/);
	assert.match(source, /path="\/sign-in"/);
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

test("restore: Docker ignores environment files and the database", () => {
	const dockerignore = read(".dockerignore");
	assert.match(dockerignore, /^\.env\*$/m);
	assert.match(dockerignore, /^\*\.db\*$/m);
	assert.match(dockerignore, /^data\/?$/m);
});

await run("scaffold");
