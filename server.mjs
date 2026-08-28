import { constants } from "node:fs";
import { access, mkdir, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { serve } from "srvx";

const databaseUrl = process.env.DATABASE_URL ?? "file:./data/takt.db";
const databasePath = databaseUrl.startsWith("file:")
	? databaseUrl.slice("file:".length)
	: databaseUrl;
const absoluteDatabasePath =
	databasePath === ":memory:" ? databasePath : resolve(databasePath);
const clientRoot = resolve(fileURLToPath(new URL("./dist/client/", import.meta.url)));
const migrationsFolder = resolve(fileURLToPath(new URL("./drizzle/", import.meta.url)));

async function prepareDatabase() {
	if (absoluteDatabasePath === ":memory:") return;
	const parentDirectory = dirname(absoluteDatabasePath);
	await mkdir(parentDirectory, { recursive: true });
	await access(parentDirectory, constants.W_OK);
}

function migrateDatabase() {
	const sqlite = new Database(absoluteDatabasePath);
	try {
		sqlite.pragma("journal_mode = WAL");
		const database = drizzle(sqlite);
		migrate(database, { migrationsFolder });
	} finally {
		sqlite.close();
	}
}

const contentTypes = {
	".css": "text/css; charset=utf-8",
	".gif": "image/gif",
	".html": "text/html; charset=utf-8",
	".ico": "image/x-icon",
	".jpeg": "image/jpeg",
	".jpg": "image/jpeg",
	".js": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".png": "image/png",
	".svg": "image/svg+xml",
	".txt": "text/plain; charset=utf-8",
	".webp": "image/webp",
	".woff": "font/woff",
	".woff2": "font/woff2",
};

async function staticResponse(request) {
	const requestUrl = new URL(request.url);
	let pathname;
	try {
		pathname = decodeURIComponent(requestUrl.pathname);
	} catch {
		return null;
	}
	if (pathname.includes("\0")) return null;

	const candidate = resolve(clientRoot, `.${pathname}`);
	if (candidate !== clientRoot && !candidate.startsWith(`${clientRoot}${sep}`)) {
		return null;
	}

	let file;
	try {
		file = await stat(candidate);
	} catch {
		return null;
	}
	if (!file.isFile()) return null;

	const headers = new Headers({
		"Content-Type": contentTypes[extname(candidate).toLowerCase()] ?? "application/octet-stream",
	});
	if (pathname.startsWith("/assets/")) {
		headers.set("Cache-Control", "public, max-age=31536000, immutable");
	}

	return new Response(Readable.toWeb(createReadStream(candidate)), { headers });
}

async function appFetch(request) {
	return (await import("./dist/server/server.js")).default.fetch(request);
}

async function fetch(request) {
	return (await staticResponse(request)) ?? appFetch(request);
}

await prepareDatabase();
migrateDatabase();

serve({
	fetch,
	port: process.env.PORT ?? 3000,
	hostname: "0.0.0.0",
});
