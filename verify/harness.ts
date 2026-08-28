/**
 * Tiny zero-dependency test harness for the verify/ scripts.
 *
 * Not a test runner dependency: no vitest/jest/mocha, no `test` script.
 * Run a suite with `npx tsx verify/<file>.verify.ts`, or everything with
 * `npx tsx verify/run-all.ts`.
 */

interface Case {
	name: string;
	fn: () => void | Promise<void>;
}

export interface Failure {
	suite: string;
	name: string;
	error: unknown;
}

const pending: Case[] = [];
const failures: Failure[] = [];
let passed = 0;

export function test(name: string, fn: () => void | Promise<void>): void {
	pending.push({ name, fn });
}

export async function run(suite: string): Promise<void> {
	const cases = pending.splice(0, pending.length);
	console.log(`\n# ${suite}`);
	for (const testCase of cases) {
		try {
			await testCase.fn();
			passed += 1;
			console.log(`  ok   ${testCase.name}`);
		} catch (error) {
			failures.push({ suite, name: testCase.name, error });
			console.log(`  FAIL ${testCase.name}`);
			const message =
				error instanceof Error ? (error.stack ?? error.message) : String(error);
			console.log(
				message
					.split("\n")
					.slice(0, 12)
					.map((line) => `       ${line}`)
					.join("\n"),
			);
		}
	}
	if (failures.length > 0) process.exitCode = 1;
}

export function summary(): Failure[] {
	console.log(`\n${passed} passed, ${failures.length} failed`);
	if (failures.length > 0) {
		console.log("\nRemaining failures:");
		for (const failure of failures) {
			console.log(`  - ${failure.suite} > ${failure.name}`);
		}
		process.exitCode = 1;
	}
	return failures;
}
