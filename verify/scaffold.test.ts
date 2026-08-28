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

test("restore: the Clerk secret is absent from client modules", () => {
	const serverRoot = join(srcRoot, "server");
	const clientFiles = sourceFiles().filter(
		(file) => !file.startsWith(`${serverRoot}/`),
	);
	const offenders = clientFiles.filter((file) =>
		readFileSync(file, "utf8").includes("CLERK_SECRET_KEY"),
	);
	assert.deepEqual(
		offenders.map((file) => relative(repoRoot, file)),
		[],
		"CLERK_SECRET_KEY must not be referenced by client modules",
	);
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
});

await run("scaffold");
