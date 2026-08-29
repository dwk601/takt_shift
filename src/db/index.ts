import "@tanstack/react-start/server-only";

import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";

function databasePathFromUrl(url: string | undefined): string {
	const configuredUrl = url ?? "file:./data/takt.db";
	return configuredUrl.startsWith("file:")
		? configuredUrl.slice("file:".length)
		: configuredUrl;
}

const databasePath = databasePathFromUrl(process.env.DATABASE_URL);
if (databasePath !== ":memory:") {
	mkdirSync(dirname(resolve(databasePath)), { recursive: true });
}

export const sqlite = new Database(databasePath);
sqlite.pragma("journal_mode = WAL");

export const db = drizzle(sqlite);
const migrationsFolder = resolve(process.cwd(), "drizzle");
if (existsSync(resolve(migrationsFolder, "meta/_journal.json"))) {
	migrate(db, { migrationsFolder });
}
