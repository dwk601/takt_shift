/**
 * Standalone production smoke check. NOT part of `verify/run-all.ts`.
 *
 *   npx tsx verify/smoke.verify.ts
 *
 * Builds the app, boots `node server.mjs` against a throwaway SQLite directory,
 * and checks the document and a hashed asset. Requires a working native
 * better-sqlite3 build; dummy Clerk keys are enough because the checked routes
 * are served before any session lookup.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { connect } from "node:net";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const port = 41739;
const baseUrl = `http://127.0.0.1:${port}`;

const dummyEnv = {
	VITE_CLERK_PUBLISHABLE_KEY:
		process.env.VITE_CLERK_PUBLISHABLE_KEY ??
		"pk_test_ZGVjaWRlZC1raXR0ZW4tOTkuY2xlcmsuYWNjb3VudHMuZGV2JA",
	CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY ?? "sk_test_smoke_dummy_key",
};

function runCommand(
	command: string,
	args: string[],
	env: NodeJS.ProcessEnv,
): Promise<void> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			cwd: repoRoot,
			env: { ...process.env, ...env },
			stdio: "inherit",
		});
		child.on("error", reject);
		child.on("exit", (code) => {
			if (code === 0) resolve();
			else reject(new Error(`${command} ${args.join(" ")} exited with ${code}`));
		});
	});
}

function portAccepts(): Promise<boolean> {
	return new Promise((resolve) => {
		const socket = connect(port, "127.0.0.1");
		const finish = (accepted: boolean) => {
			socket.destroy();
			resolve(accepted);
		};
		socket.once("connect", () => finish(true));
		socket.once("error", () => finish(false));
		socket.setTimeout(1000, () => finish(false));
	});
}

async function waitForPort(timeoutMs: number): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (await portAccepts()) return;
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	throw new Error(`server did not accept connections on port ${port}`);
}

const temporaryRoot = mkdtempSync(join(tmpdir(), "takt-smoke-"));
const databaseUrl = `file:${join(temporaryRoot, "takt.db")}`;

await runCommand("npm", ["run", "build"], dummyEnv);

const server = spawn("node", ["server.mjs"], {
	cwd: repoRoot,
	env: {
		...process.env,
		...dummyEnv,
		DATABASE_URL: databaseUrl,
		PORT: String(port),
		NODE_ENV: "production",
	},
	stdio: "inherit",
});

try {
	await waitForPort(30_000);

	test("smoke: GET / returns 200 HTML, or a Clerk redirect when auth runs first", async () => {
		const response = await fetch(`${baseUrl}/`, { redirect: "manual" });
		if (response.status === 200) {
			assert.match(
				response.headers.get("content-type") ?? "",
				/text\/html/,
				"a 200 document must be HTML",
			);
			const body = await response.text();
			assert.match(body, /<html/i);
		} else {
			assert.ok(
				[301, 302, 303, 307, 308].includes(response.status),
				`unexpected status ${response.status} for GET /`,
			);
			assert.ok(
				response.headers.get("location"),
				"a redirect must carry a Location header",
			);
			await response.arrayBuffer();
		}
	});

	test("smoke: a hashed /assets/* file is served with a script or style content type", async () => {
		const assetsDir = join(repoRoot, "dist/client/assets");
		assert.equal(existsSync(assetsDir), true, "the build produced dist/client/assets");
		const asset = readdirSync(assetsDir)
			.filter((name) => /-[A-Za-z0-9_-]{8,}\.(js|css)$/.test(name))
			.sort()[0];
		assert.ok(asset, "at least one content-hashed asset exists");

		const response = await fetch(`${baseUrl}/assets/${asset}`);
		assert.equal(response.status, 200, `GET /assets/${asset}`);
		assert.match(
			response.headers.get("content-type") ?? "",
			asset.endsWith(".css") ? /text\/css/ : /javascript/,
		);
		const body = await response.text();
		assert.ok(body.length > 0, "the asset body is non-empty");
	});

	test("smoke: the database file is created in the mounted directory, not the image", async () => {
		const response = await fetch(`${baseUrl}/`, { redirect: "manual" });
		await response.arrayBuffer();
		const created = readdirSync(temporaryRoot);
		assert.ok(
			created.some((name) => name.startsWith("takt.db")),
			`expected takt.db under the temp mount, found ${created.join(", ") || "nothing"}`,
		);
	});

	await run("smoke");
} finally {
	server.kill("SIGTERM");
	await new Promise((resolve) => setTimeout(resolve, 500));
	if (server.exitCode === null) server.kill("SIGKILL");
	rmSync(temporaryRoot, { recursive: true, force: true });
}
