/**
 * HTTP-level proof of the anonymous judging identity boundary.
 *
 * A real TanStack Start dev server is booted against a throwaway SQLite file.
 * Requests deliberately use separate cookie jars so this suite can prove that
 * first visits mint distinct server identities, a returned httpOnly cookie is
 * reused on refresh, and query-string user ids cannot choose a sandbox row.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

function delay(milliseconds: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function availablePort(): Promise<number> {
	const server = createServer();
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", resolve);
	});
	const address = server.address();
	assert.ok(address && typeof address !== "string", "an ephemeral port was assigned");
	const port = address.port;
	await new Promise<void>((resolve, reject) => {
		server.close((error) => (error ? reject(error) : resolve()));
	});
	return port;
}

function cookieHeaders(response: Response): string[] {
	const headers = response.headers as Headers & {
		getSetCookie?: () => string[];
	};
	if (headers.getSetCookie) return headers.getSetCookie();
	const combined = headers.get("set-cookie");
	return combined ? [combined] : [];
}

function anonymousCookie(response: Response): string | undefined {
	return cookieHeaders(response).find((header) =>
		/(?:^|,\s*)takt_anon_id=/.test(header),
	);
}

function anonymousId(header: string): string {
	const match = /(?:^|,\s*)takt_anon_id=([^;,\s]+)/.exec(header);
	assert.ok(match, `missing takt_anon_id value in Set-Cookie: ${header}`);
	return decodeURIComponent(match[1]);
}

function sandboxUserIds(databaseFile: string): string[] {
	const connection = new Database(databaseFile, {
		fileMustExist: true,
		readonly: true,
	});
	try {
		return (
			connection
				.prepare("select user_id from sandboxes order by user_id")
				.all() as { user_id: string }[]
		).map((row) => row.user_id);
	} finally {
		connection.close();
	}
}

async function stopServer(child: ReturnType<typeof spawn>): Promise<void> {
	if (child.exitCode !== null || child.signalCode !== null) return;
	const exited = new Promise<void>((resolve) => {
		child.once("exit", () => resolve());
	});
	child.kill("SIGTERM");
	await Promise.race([exited, delay(2_000)]);
	if (child.exitCode === null && child.signalCode === null) {
		child.kill("SIGKILL");
		await exited;
	}
}

async function waitForServer(
	baseUrl: string,
	child: ReturnType<typeof spawn>,
	output: () => string,
): Promise<void> {
	const deadline = Date.now() + 30_000;
	while (Date.now() < deadline) {
		if (child.exitCode !== null || child.signalCode !== null) {
			assert.fail(`Vite exited before accepting requests:\n${output()}`);
		}
		try {
			const response = await fetch(`${baseUrl}/`, {
				signal: AbortSignal.timeout(1_000),
			});
			await response.arrayBuffer();
			return;
		} catch {
			await delay(100);
		}
	}
	assert.fail(`Vite did not accept requests within 30 seconds:\n${output()}`);
}

test("public visitor: cookies isolate anonymous sandbox rows and survive refresh", async () => {
	const temporaryRoot = mkdtempSync(join(tmpdir(), "takt-public-visitor-"));
	const databaseFile = join(temporaryRoot, "takt.db");
	const port = await availablePort();
	const baseUrl = `http://127.0.0.1:${port}`;
	let serverOutput = "";
	const child = spawn(
		join(repoRoot, "node_modules/.bin/vite"),
		["--host", "127.0.0.1", "--port", String(port), "--strictPort"],
		{
			cwd: repoRoot,
			env: {
				...process.env,
				BETTER_AUTH_SECRET: "verify-only-anonymous-cookie-secret-32-characters",
				BETTER_AUTH_URL: baseUrl,
				DATABASE_URL: `file:${databaseFile}`,
				NO_COLOR: "1",
			},
			stdio: ["ignore", "pipe", "pipe"],
		},
	);
	const appendOutput = (chunk: Buffer) => {
		serverOutput = `${serverOutput}${chunk.toString()}`.slice(-20_000);
	};
	child.stdout?.on("data", appendOutput);
	child.stderr?.on("data", appendOutput);

	try {
		await waitForServer(baseUrl, child, () => serverOutput);

		for (const path of ["/sign-in", "/sign-in/judge"]) {
			const response = await fetch(`${baseUrl}${path}`, { redirect: "manual" });
			await response.arrayBuffer();
			assert.ok(
				[301, 302, 303, 307, 308].includes(response.status),
				`${path} must redirect, got ${response.status}:\n${serverOutput}`,
			);
			const location = response.headers.get("location");
			assert.ok(location, `${path} redirect must include Location`);
			assert.equal(new URL(location, baseUrl).pathname, "/workspace");
		}

		const firstResponse = await fetch(
			`${baseUrl}/workspace?userId=chosen-by-client`,
			{ redirect: "manual" },
		);
		const firstBody = await firstResponse.text();
		assert.equal(
			firstResponse.status,
			200,
			`first anonymous workspace load failed:\n${firstBody}\n${serverOutput}`,
		);
		const firstCookie = anonymousCookie(firstResponse);
		assert.ok(firstCookie, "a first anonymous visit must set takt_anon_id");
		assert.match(firstCookie, /;\s*HttpOnly(?:;|$)/i);
		assert.match(firstCookie, /;\s*Path=\/(?:;|$)/i);
		assert.match(firstCookie, /;\s*SameSite=Lax(?:;|$)/i);
		const firstId = anonymousId(firstCookie);
		assert.match(
			firstId,
			/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
			"the server must mint a UUID rather than accept the query-string userId",
		);
		assert.notEqual(firstId, "chosen-by-client");
		assert.deepEqual(sandboxUserIds(databaseFile), [firstId]);

		const refreshedResponse = await fetch(
			`${baseUrl}/workspace?userId=another-client-choice`,
			{
				headers: { Cookie: `takt_anon_id=${encodeURIComponent(firstId)}` },
				redirect: "manual",
			},
		);
		const refreshedBody = await refreshedResponse.text();
		assert.equal(
			refreshedResponse.status,
			200,
			`cookie-bearing refresh failed:\n${refreshedBody}\n${serverOutput}`,
		);
		assert.equal(
			anonymousCookie(refreshedResponse),
			undefined,
			"a refresh must reuse its anonymous cookie instead of minting another id",
		);
		assert.deepEqual(
			sandboxUserIds(databaseFile),
			[firstId],
			"cookie reuse must load the same row, regardless of query parameters",
		);

		const secondResponse = await fetch(`${baseUrl}/workspace`, {
			redirect: "manual",
		});
		const secondBody = await secondResponse.text();
		assert.equal(
			secondResponse.status,
			200,
			`second anonymous workspace load failed:\n${secondBody}\n${serverOutput}`,
		);
		const secondCookie = anonymousCookie(secondResponse);
		assert.ok(secondCookie, "a distinct visitor must receive an anonymous cookie");
		assert.match(secondCookie, /;\s*HttpOnly(?:;|$)/i);
		const secondId = anonymousId(secondCookie);
		assert.notEqual(secondId, firstId, "distinct visitors must not share an id");
		assert.deepEqual(
			sandboxUserIds(databaseFile),
			[firstId, secondId].sort(),
			"distinct anonymous visitors must own distinct sandbox rows",
		);
	} finally {
		await stopServer(child);
		rmSync(temporaryRoot, { force: true, recursive: true });
	}
});

await run("public-visitor-session");
