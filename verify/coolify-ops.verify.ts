/**
 * Locks the operational contract documented in README.md's Coolify section.
 *
 * These docs are the only place the deployment shape lives: one Application
 * resource, a `/data` directory mount, how to observe the client-IP chain
 * before touching auth, and how to back up / restore the SQLite file. Nothing
 * in the build would fail if that guidance silently disappeared, so this suite
 * inspects the README as source, the way theme-css.verify.ts inspects the
 * stylesheet. It asserts that the operational rules are stated, not how they
 * are worded, so prose can be edited but the rules cannot quietly vanish.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const readmePath = join(repoRoot, "README.md");

function read(): string {
	return readFileSync(readmePath, "utf8");
}

/**
 * Body of a markdown section, from `heading` until the next heading of the
 * same or a shallower level. Subsections stay inside their parent.
 */
function section(markdown: string, heading: string): string {
	const level = (/^#+/.exec(heading)?.[0] ?? "##").length;
	const lines = markdown.split("\n");
	const start = lines.findIndex((line) => line.trim() === heading);
	assert.ok(start >= 0, `README.md must keep the \`${heading}\` heading`);
	let end = lines.length;
	for (let index = start + 1; index < lines.length; index += 1) {
		const match = /^(#+)\s/.exec(lines[index]);
		if (match && match[1].length <= level) {
			end = index;
			break;
		}
	}
	return lines.slice(start + 1, end).join("\n");
}

/** Prose with markdown emphasis and code ticks removed, whitespace collapsed. */
function plain(text: string): string {
	return text
		.replace(/[`*]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

/** Lines inside fenced code blocks. */
function codeLines(text: string): string[] {
	const lines: string[] = [];
	let inside = false;
	for (const line of text.split("\n")) {
		if (line.trimStart().startsWith("```")) {
			inside = !inside;
			continue;
		}
		if (inside) lines.push(line.trim());
	}
	return lines;
}

/** Sentence-ish chunks, so a rule can be checked without pinning its wording. */
function sentences(text: string): string[] {
	return plain(text)
		.split(/(?<=[.:;])\s+/)
		.map((sentence) => sentence.trim())
		.filter((sentence) => sentence.length > 0);
}

function requires(text: string, pattern: RegExp, rule: string): void {
	assert.ok(
		pattern.test(text),
		`the README Coolify docs must still state: ${rule}\n  (no match for ${pattern})`,
	);
}

function forbids(text: string, pattern: RegExp, rule: string): void {
	const found = [...text.matchAll(new RegExp(pattern.source, `${pattern.flags}g`))];
	assert.deepEqual(
		found.map((match) => match[0]),
		[],
		`the README Coolify docs must not contain: ${rule}`,
	);
}

/** Index of `pattern` in `text`; fails when the step is missing entirely. */
function indexOf(text: string, pattern: RegExp, step: string): number {
	const match = pattern.exec(text);
	assert.ok(match, `the restore sequence must still include: ${step}`);
	return match.index;
}

const readme = read();
const coolify = section(readme, "## Coolify deployment");
const coolifyText = plain(coolify);
const clientIp = section(coolify, "### Client IP and rate-limit observation");
const clientIpText = plain(clientIp);
const backup = section(coolify, "### Backup");
const backupText = plain(backup);
const restore = section(coolify, "### Restore");
const restoreText = plain(restore);

// ---------------------------------------------------------------------------
// 1-3. Deployment shape: one app container, one directory mount, one instance.
// ---------------------------------------------------------------------------

test("coolify: one Application resource, no database resource and no second container", () => {
	requires(
		coolifyText,
		/\bone Application resource\b/i,
		"create exactly one Coolify Application resource",
	);
	requires(
		coolifyText,
		/(do not|never|no)[^.]*\bCoolify Database resource\b/i,
		"do not create a Coolify Database resource",
	);
	requires(
		coolifyText,
		/(do not|never|no)[^.]*\bsecond container\b/i,
		"do not add a second container",
	);
});

test("coolify: the persistent mount is the /data directory, never a file mount on takt.db", () => {
	requires(
		coolifyText,
		/persistent storage[^.]*\/data/i,
		"add Persistent Storage with destination /data",
	);
	requires(
		coolifyText,
		/\/data\b[^.]*\bdirectory\b|\bdirectory\b[^.]*\/data\b/i,
		"the /data mount is a directory mount",
	);
	requires(
		coolifyText,
		/never mount takt\.db as a single file/i,
		"never mount takt.db as a single file",
	);
});

test("coolify: DATABASE_URL points at file:/data/takt.db and nowhere else", () => {
	requires(
		coolifyText,
		/DATABASE_URL=file:\/data\/takt\.db\b/,
		"set DATABASE_URL=file:/data/takt.db",
	);
	const values = [...coolify.matchAll(/DATABASE_URL=(\S+?)[`,\s]/g)].map(
		(match) => match[1],
	);
	assert.deepEqual(
		[...new Set(values)],
		["file:/data/takt.db"],
		"the Coolify section must document exactly one DATABASE_URL value",
	);
	requires(
		coolifyText,
		/database is not baked into the image|not baked into the image/i,
		"the database file is not baked into the image",
	);
});

test("coolify: instances = 1 and rolling / zero-downtime deploys are off", () => {
	requires(
		coolifyText,
		/\brun one instance\b|\binstances?\s*=\s*1\b|\bone instance\b/i,
		"run a single instance (instances = 1)",
	);
	requires(
		coolifyText,
		/(disable|turn off|no)[^.]*\b(rolling|zero-downtime)\b/i,
		"disable rolling / zero-downtime deployments",
	);
	requires(
		coolifyText,
		/two (processes|writers)[^.]*same SQLite file|never write the same SQLite file|do not run two writers/i,
		"why: two processes must never write the same SQLite file",
	);
});

// ---------------------------------------------------------------------------
// 4-5. Observe the forwarded chain before trusting anything.
// ---------------------------------------------------------------------------

test("client-ip: observe x-forwarded-for on the deployed instance before changing auth", () => {
	requires(
		clientIpText,
		/x-forwarded-for/i,
		"inspect the incoming x-forwarded-for chain",
	);
	requires(
		clientIpText,
		/before (changing|touching)[^.]*(auth|configuration)/i,
		"observe before changing the auth configuration",
	);
	requires(
		clientIpText,
		/deployed instance|deployed logs|container logs/i,
		"the observation happens on the deployed instance, not locally",
	);
	requires(
		clientIpText,
		/record(ed)?[^.]*(chain|observation|address)/i,
		"record the observed chain before making a trust decision",
	);
});

test("client-ip: single-hop needs no code change, multi-hop needs exact trustedProxies", () => {
	requires(
		clientIpText,
		/single-hop[^.]*no code change/i,
		"a single-hop chain requires no code change",
	);
	// Sentence scope, because `advanced.ipAddress.trustedProxies` is full of dots.
	const multiHop = sentences(clientIp).filter((sentence) =>
		/multi-hop/i.test(sentence),
	);
	assert.ok(
		multiHop.length > 0,
		"the client-IP docs must still cover the multi-hop case",
	);
	requires(
		multiHop.join(" "),
		/advanced\.ipAddress\.trustedProxies/,
		"a multi-hop chain is handled with advanced.ipAddress.trustedProxies",
	);
	const trusted = sentences(clientIp).filter((sentence) =>
		/trustedProxies/.test(sentence),
	);
	requires(
		trusted.join(" "),
		/\bexact\b[^,;]*address|address[^,;]*\bexact\b/i,
		"trustedProxies takes the exact observed proxy address(es)",
	);
});

test("client-ip: broad CIDRs and wider forwarded headers stay forbidden", () => {
	requires(
		clientIpText,
		/never trust broad CIDRs|never[^.]*broad CIDR/i,
		"never trust broad CIDRs",
	);
	requires(
		clientIpText,
		/never widen[^.]*forwarded headers/i,
		"never widen the accepted forwarded headers",
	);
	forbids(
		coolifyText,
		/\b\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}\b/,
		"a CIDR block presented as a trusted proxy value",
	);
});

test("client-ip: the README records no proxy address, so auth.ts trusts none", () => {
	const recorded = /trustedProxies\s*[:=]\s*\[[^\]]*\d/.test(coolify);
	assert.equal(
		recorded,
		false,
		"no trustedProxies address is recorded in the README yet",
	);
	const auth = readFileSync(join(repoRoot, "src/server/auth.ts"), "utf8");
	assert.equal(
		/trustedProxies/.test(auth),
		false,
		"src/server/auth.ts must not configure trustedProxies until the README records an observed address",
	);
});

// ---------------------------------------------------------------------------
// 6-8. Backups: online .backup, stored off the mount, on a retention schedule.
// ---------------------------------------------------------------------------

test("backup: the documented command is SQLite's online .backup", () => {
	requires(backupText, /\.backup\b/, "use SQLite's online backup via .backup");
	const commands = codeLines(backup).filter((line) => line.length > 0);
	assert.ok(
		commands.length > 0,
		"the Backup section must keep a runnable example command",
	);
	assert.ok(
		commands.every((line) => line.includes(".backup")),
		`every backup command must use .backup, got:\n${commands.join("\n")}`,
	);
	assert.ok(
		commands.every((line) => line.startsWith("sqlite3 ")),
		`every backup command must run sqlite3, got:\n${commands.join("\n")}`,
	);
});

test("backup: a raw copy of a live database stays forbidden", () => {
	requires(
		backupText,
		/never[^.]*\bcp\b[^.]*takt\.db|never a raw copy of a live database|never[^.]*raw copy/i,
		"never cp a live database file",
	);
	const copies = codeLines(coolify).filter((line) =>
		/^(cp|rsync|scp)\b/.test(line),
	);
	assert.deepEqual(
		copies,
		[],
		"no cp/rsync/scp of the live database may be presented as a backup command",
	);
	requires(
		backupText,
		/takt\.db-wal[^.]*takt\.db-shm|-wal[^.]*-shm/i,
		"why: better-sqlite3 also writes the -wal and -shm siblings",
	);
});

test("backup: backups are stored outside the /data mount", () => {
	requires(
		backupText,
		/store backups outside[^.]*\/data mount|outside the app's \/data mount/i,
		"store backups outside the /data mount",
	);
	const destinations = codeLines(backup)
		.map((line) => /\.backup\s+(?:"|')?([^"'\s]+)/.exec(line)?.[1])
		.filter((destination): destination is string => destination !== undefined);
	assert.ok(
		destinations.length > 0,
		"the .backup examples must name a destination file",
	);
	for (const destination of destinations) {
		assert.equal(
			destination.startsWith("/data"),
			false,
			`a backup destination must not live on the /data mount: ${destination}`,
		);
	}
});

test("backup: the host path is derived from the directory mount, not a file mount", () => {
	// The mount is `/var/lib/takt_shift` → `/data`. Describing it as
	// `/var/lib/takt_shift/takt.db` → `/data/takt.db` contradicts the rule that
	// takt.db is never mounted as a single file, and would have an operator
	// create a bind mount that breaks SQLite's -wal/-shm siblings on restore.
	const mappings = [
		...coolifyText.matchAll(/(\/\S+?)\s*(?:→|->|-->)\s*(\/[^\s,.;)]+)/g),
	];
	assert.ok(
		mappings.length > 0,
		"the Coolify docs must still map the host path to the container path",
	);
	for (const [text, host, container] of mappings) {
		assert.equal(
			/\.db$/.test(host) || /\.db$/.test(container),
			false,
			`a documented mount must map directories, never the database file: ${text}`,
		);
		assert.equal(
			container,
			"/data",
			`the container side of a mount is the /data directory: ${text}`,
		);
	}
	forbids(
		coolifyText,
		/takt\.db\s*(?:→|->|-->)/,
		"takt.db presented as the source of a bind mount",
	);
	forbids(
		coolifyText,
		/(?:bind )?mount[^.]*\/data\/takt\.db/i,
		"/data/takt.db presented as a mount destination",
	);
	requires(
		backupText,
		/director(?:y|ies)[^.]*mount[^.]*\/var\/lib\/takt_shift\s*(?:→|->|-->)\s*\/data\b(?!\/)/i,
		"the backup host path follows from the directory mount /var/lib/takt_shift → /data",
	);
	requires(
		backupText,
		/\/var\/lib\/takt_shift\/takt\.db[^.]*\bhost\b|\bhost\b[^.]*\/var\/lib\/takt_shift\/takt\.db/i,
		"the live file resolves to /var/lib/takt_shift/takt.db on the host",
	);
	const hostCommands = codeLines(backup).filter((line) =>
		line.includes("/var/lib/takt_shift"),
	);
	assert.ok(
		hostCommands.length > 0,
		"the Backup section keeps a host-side .backup example",
	);
	for (const command of hostCommands) {
		assert.ok(
			command.includes("/var/lib/takt_shift/takt.db"),
			`the host-side backup reads the live file under the mounted directory: ${command}`,
		);
	}
});

test("backup: a retention schedule is documented", () => {
	const retention = sentences(backup).filter((sentence) =>
		/\bretain\b|\bretention\b|\brotat/i.test(sentence),
	);
	assert.ok(
		retention.length > 0,
		"the Backup section must state a retention policy",
	);
	requires(
		retention.join(" "),
		/\b7\b|\bseven\b/i,
		"the retention policy keeps the last 7 daily backups",
	);
	requires(backupText, /\bdaily\b/i, "backups run daily (scheduled task or cron)");
});

// ---------------------------------------------------------------------------
// 9-10. Restore order, and what must never reach the repository.
// ---------------------------------------------------------------------------

test("restore: stop, replace takt.db, clear -wal and -shm, then start", () => {
	const stop = indexOf(restoreText, /\bstop\b[^.]*instance/i, "stop the instance");
	const replace = indexOf(
		restoreText,
		/\breplace\b[^.]*takt\.db/i,
		"replace takt.db with the backup file",
	);
	const wal = indexOf(
		restoreText,
		/remove[^.]*takt\.db-wal/i,
		"remove the stale takt.db-wal sibling",
	);
	const shm = indexOf(restoreText, /takt\.db-shm/i, "remove the stale takt.db-shm sibling");
	const start = indexOf(
		restoreText,
		/\bstart\b the instance/i,
		"start the instance again",
	);
	assert.ok(stop < replace, "the instance is stopped before takt.db is replaced");
	assert.ok(replace < wal, "takt.db is replaced before the stale -wal is removed");
	assert.ok(wal < start, "the stale -wal is removed before the instance restarts");
	assert.ok(shm < start, "the stale -shm is removed before the instance restarts");
	requires(
		restoreText,
		/do not run two writers|instances? = 1/i,
		"the restore keeps a single writer",
	);
});

test("restore: no .db file and no .env.local is ever committed", () => {
	const claim = sentences(coolify).filter(
		(sentence) => /\.env\.local/i.test(sentence) && /commit/i.test(sentence),
	);
	assert.ok(
		claim.length > 0,
		"the Coolify docs must state that .env.local is never committed",
	);
	requires(claim.join(" "), /\.db\b/i, "no .db file is ever committed either");

	const tracked = spawnSync("git", ["ls-files"], {
		cwd: repoRoot,
		encoding: "utf8",
	});
	assert.equal(tracked.status, 0, "git ls-files must succeed");
	const offenders = tracked.stdout
		.split("\n")
		.map((file) => file.trim())
		.filter((file) => /\.db(-wal|-shm)?$|(^|\/)\.env\.local$/.test(file));
	assert.deepEqual(offenders, [], `these files must never be tracked: ${offenders.join(", ")}`);
});

test("restore: a volume is not a backup, and previews never mount production", () => {
	requires(
		coolifyText,
		/a volume is not a backup|not recoverable/i,
		"a durable volume is not a backup",
	);
	requires(
		coolifyText,
		/preview deployments must not mount the production volume/i,
		"preview deployments must not mount the production volume",
	);
});

await run("coolify-ops");
