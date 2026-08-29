/**
 * Locks the stripped helper copy on the sign-in / sign-up surface.
 *
 * The mode subtitle under the heading was deleted on purpose. These checks
 * keep it deleted, keep the two headings, keep the rest of the form's copy
 * and constraints, and refuse a `title=` tooltip as a replacement for the
 * removed sentences.
 *
 *   npx tsx verify/strip-copy-sign-in.verify.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const routePath = "src/routes/sign-in.$.tsx";
const source = readFileSync(join(repoRoot, routePath), "utf8");

const STRIPPED = [
	"Sign in to open your production-scheduling sandbox.",
	"Create a local account to open your production-scheduling sandbox.",
];

test("sign-in: the mode subtitle sentences are gone", () => {
	for (const sentence of STRIPPED) {
		assert.equal(
			source.includes(sentence),
			false,
			`${routePath} must not restore the stripped helper sentence: ${sentence}`,
		);
	}
});

test("sign-in: no rewording smuggles the sandbox pitch back in", () => {
	assert.equal(
		/production-scheduling/.test(source),
		false,
		`${routePath} must not describe the sandbox at all; that copy was removed`,
	);
	assert.equal(
		/open your\b/.test(source),
		false,
		`${routePath} must not reintroduce an "open your ..." subtitle`,
	);
});

test("sign-in: the removed copy did not return as a tooltip", () => {
	assert.equal(
		/\btitle=/.test(source),
		false,
		`${routePath} must not add a title= attribute in place of the removed copy`,
	);
});

test("sign-in: both mode headings survive in the h1", () => {
	const heading = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(source);
	assert.ok(heading, `${routePath} must still render an <h1>`);
	const [, inner] = heading;
	assert.ok(
		inner.includes('"Sign in"'),
		`the h1 must still read "Sign in" in sign-in mode: ${inner.trim()}`,
	);
	assert.ok(
		inner.includes('"Create your account"'),
		`the h1 must still read "Create your account" in sign-up mode: ${inner.trim()}`,
	);
	assert.ok(
		/mode === "sign-in"/.test(inner),
		"the heading still switches on the sign-in / sign-up mode",
	);
});

test("sign-in: the heading is no longer followed by a subtitle paragraph", () => {
	const after = source.slice(source.indexOf("</h1>"));
	const upToForm = after.slice(0, after.indexOf("<form"));
	assert.equal(
		/<p\b/.test(upToForm),
		false,
		`no paragraph may sit between the <h1> and the form: ${upToForm.trim()}`,
	);
});

test("sign-in: the eyebrow and mode-switch copy still read the same", () => {
	for (const copy of [
		"TAKT / SHIFT",
		"Need an account?",
		"Already have an account?",
		'"Create one"',
		'"Working..."',
		'"Create account"',
	]) {
		assert.ok(
			source.includes(copy),
			`${routePath} must keep the surviving copy: ${copy}`,
		);
	}
});

test("sign-in: the form's fields and constraints are untouched", () => {
	for (const field of ["Name", "Email", "Password"]) {
		assert.ok(
			new RegExp(`>\\s*${field}\\s*<`).test(source),
			`the ${field} field label must remain`,
		);
	}
	assert.ok(
		/minLength=\{8\}/.test(source),
		"the password field keeps its 8-character minimum",
	);
	assert.ok(
		/autoComplete="email"/.test(source) && /autoComplete="name"/.test(source),
		"the email and name inputs keep their autoComplete hints",
	);
	assert.ok(
		/"current-password"/.test(source) && /"new-password"/.test(source),
		"the password autoComplete still switches with the mode",
	);
});

test("sign-in: the error region keeps its live-region semantics", () => {
	assert.ok(
		/aria-live="polite"/.test(source) && /role="alert"/.test(source),
		"the auth error must stay announced to assistive tech",
	);
	assert.ok(
		source.includes('"Authentication failed."'),
		"the fallback auth error message is unchanged",
	);
});

await run("strip-copy-sign-in");
