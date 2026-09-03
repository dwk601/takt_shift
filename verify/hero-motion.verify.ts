/**
 * Locks the landing hero's takt-step motion.
 *
 * This suite cannot boot WebGPU, so it works two ways:
 *
 *   1. Source-level structure: the station grid, the beat constant, the
 *      per-lane signal uniforms, the gantry carriage, disposal and the
 *      reduced-motion gate are asserted against the file text.
 *   2. Behaviour: the pure motion helpers at the top of the module are
 *      lifted into a temporary module and executed, so a regression to the
 *      old sin() wiggle, a linear (unsmoothed) step, a missing dwell, a
 *      full-size wrap teleport or an unstaggered lane fails numerically.
 *      The same lifting trick is used for the closures inside the effect
 *      (the CSS-token reader and the resize framing): their free variables
 *      are discovered from the source and injected as stubs, so they run
 *      here against the real three Color math and a fake document.
 *
 * The helpers are found by shape (arity + return value), not by name, so a
 * reasonable rename still passes.
 *
 *   npx tsx verify/hero-motion.verify.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as THREE from "three";
import { HeroScene } from "#/components/landing/hero-scene";
import { run, test } from "./harness";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const HERO = "src/components/landing/hero-scene.tsx";
const source = readFileSync(join(repoRoot, HERO), "utf8");

/** The contract the implementer was given. These are the machine stations. */
const STATION_X = [-3.35, -1.08, 1.19, 3.46];
const LANE_Z = [-2.2, 0, 2.2];
const TAKT_BEAT = 2.4;
/** Half the length of the overhead beam, i.e. how far a carriage may ride. */
const BEAM_HALF_SPAN = 4.75;

/* ------------------------------------------------------------------ *
 * Small source utilities.
 * ------------------------------------------------------------------ */

/** Returns the `{ ... }` block that starts at or after `from`, braces balanced. */
function braceBlock(text: string, from: number): string {
	const open = text.indexOf("{", from);
	assert.notEqual(open, -1, `expected a block after offset ${from}`);
	let depth = 0;
	for (let index = open; index < text.length; index += 1) {
		if (text[index] === "{") depth += 1;
		else if (text[index] === "}") {
			depth -= 1;
			if (depth === 0) return text.slice(open, index + 1);
		}
	}
	throw new Error("unbalanced braces in hero scene source");
}

function countOf(text: string, pattern: RegExp): number {
	return (text.match(pattern) ?? []).length;
}

/** Module-scope `const NAME = <number>;` values, so we can resolve positions. */
const numericConstants = new Map<string, number>();
for (const match of source.matchAll(/^const (\w+) = (-?\d+(?:\.\d+)?);/gm)) {
	numericConstants.set(match[1], Number(match[2]));
}

function resolveNumber(token: string): number | undefined {
	if (/^-?\d+(?:\.\d+)?$/.test(token)) return Number(token);
	const value = numericConstants.get(token);
	return typeof value === "number" ? value : undefined;
}

const animateSource = braceBlock(source, source.indexOf("animate = () => {"));
/** The `if (!reduceMotion)` branch of the render loop. */
const guardedBranch = braceBlock(
	animateSource,
	animateSource.indexOf("if (!reduceMotion)"),
);

/**
 * Where pose is actually written onto the scene. It may be inline in the loop
 * or, as now, a named helper the loop and the static paint both call.
 */
function findApplier(): { name: string | null; body: string } {
	for (const region of [guardedBranch, animateSource]) {
		for (const match of region.matchAll(/(\w+)\(/g)) {
			const at = source.indexOf(`function ${match[1]}(`);
			if (at === -1) continue;
			const body = braceBlock(source, at);
			if (/\.position\.x\s*=/.test(body)) return { name: match[1], body };
		}
	}
	if (/\.position\.x\s*=/.test(animateSource)) {
		return { name: null, body: animateSource };
	}
	throw new Error("no code path writes block positions");
}

const applier = findApplier();

/** The array constants, located by their literal values rather than by name. */
const stationConst = source.match(
	/const (\w+) = \[\s*-3\.35,\s*-1\.08,\s*1\.19,\s*3\.46,?\s*\]/,
)?.[1];
const laneConst = source.match(/const (\w+) = \[\s*-2\.2,\s*0,\s*2\.2,?\s*\]/)?.[1];

/* ------------------------------------------------------------------ *
 * Lift the pure motion helpers out of the component and run them.
 * ------------------------------------------------------------------ */

type Pose = Record<string, number>;
type Helpers = {
	pose: (elapsed: number, lane: number, station: number) => Pose;
	poseName: string;
	signal: (elapsed: number, lane: number) => number;
	signalName: string;
	gantry: (elapsed: number) => number;
	gantryName: string;
};

async function loadHelpers(): Promise<Helpers> {
	const cut = source.indexOf("export function HeroScene");
	assert.ok(cut > 0, "the hero component must still be exported");
	const prelude = source
		.slice(0, cut)
		.split("\n")
		.filter((line) => !/^import\s/.test(line))
		.join("\n");
	const names = [
		...new Set(
			[...prelude.matchAll(/^(?:const|function) (\w+)/gm)].map(
				(match) => match[1],
			),
		),
	];
	assert.ok(
		names.length > 0,
		"the motion math must live in module-scope constants and pure functions, above the component",
	);

	const directory = mkdtempSync(join(tmpdir(), "takt-hero-"));
	const file = join(directory, "hero-prelude.ts");
	writeFileSync(file, `${prelude}\nexport { ${names.join(", ")} };\n`, "utf8");
	let loaded: Record<string, unknown>;
	try {
		loaded = (await import(pathToFileURL(file).href)) as Record<
			string,
			unknown
		>;
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}

	const functions = Object.entries(loaded).filter(
		(entry): entry is [string, (...args: number[]) => unknown] =>
			typeof entry[1] === "function",
	);

	const samples = [0, 0.37, 0.9, 1.6, 2.05, 3.3, 5.75, 9.1];

	const poses = functions.filter(([, fn]) => {
		if (fn.length !== 3) return false;
		return samples.every((t) =>
			[0, 1, 2].every((lane) =>
				[0, 1, 2, 3].every((station) => {
					const value = fn(t, lane, station);
					return (
						typeof value === "object" &&
						value !== null &&
						Number.isFinite((value as Pose).x)
					);
				}),
			),
		);
	});
	assert.equal(
		poses.length,
		1,
		`exactly one pure (elapsed, lane, station) -> pose helper is expected, found ${poses.map(([name]) => name).join(", ") || "none"}`,
	);

	const signals = functions.filter(([, fn]) => {
		if (fn.length !== 2) return false;
		let low = Number.POSITIVE_INFINITY;
		let high = Number.NEGATIVE_INFINITY;
		for (const lane of [0, 1, 2]) {
			for (let t = 0; t < 3 * TAKT_BEAT; t += 0.01) {
				const value = fn(t, lane);
				if (typeof value !== "number" || !Number.isFinite(value)) return false;
				if (value < 0 || value > 4) return false;
				low = Math.min(low, value);
				high = Math.max(high, value);
			}
		}
		return high - low > 0.05;
	});
	assert.equal(
		signals.length,
		1,
		`exactly one pure (elapsed, lane) -> emissive level helper is expected, found ${signals.map(([name]) => name).join(", ") || "none"}`,
	);

	const gantries = functions.filter(([, fn]) => {
		if (fn.length !== 1) return false;
		let low = Number.POSITIVE_INFINITY;
		let high = Number.NEGATIVE_INFINITY;
		for (let t = 0; t < 40; t += 0.01) {
			const value = fn(t);
			if (typeof value !== "number" || !Number.isFinite(value)) return false;
			low = Math.min(low, value);
			high = Math.max(high, value);
		}
		return low < -1 && high > 1;
	});
	assert.equal(
		gantries.length,
		1,
		`exactly one pure elapsed -> carriage x helper is expected, found ${gantries.map(([name]) => name).join(", ") || "none"}`,
	);

	return {
		pose: poses[0][1] as Helpers["pose"],
		poseName: poses[0][0],
		signal: signals[0][1] as Helpers["signal"],
		signalName: signals[0][0],
		gantry: gantries[0][1] as Helpers["gantry"],
		gantryName: gantries[0][0],
	};
}

const helpers = await loadHelpers();

/** The pose scale, whatever the field is called, defaulting to nothing. */
function scaleOf(pose: Pose): number {
	const key = Object.keys(pose).find(
		(name) => name !== "x" && typeof pose[name] === "number",
	);
	assert.ok(
		key !== undefined,
		`the pose must carry a scale alongside x so the wrap can shrink instead of teleporting, got ${JSON.stringify(pose)}`,
	);
	return pose[key as string];
}

function near(actual: number, expected: number, epsilon = 1e-9): boolean {
	return Math.abs(actual - expected) <= epsilon;
}

/* ------------------------------------------------------------------ *
 * 1. The old motion is gone.
 * ------------------------------------------------------------------ */

test("hero: the per-block sin wiggle and the group sway are gone", () => {
	assert.equal(
		/Math\.(?:sin|cos)\([^;]*elapsed[^;]*\)\s*\*\s*0?\.\d+/.test(source),
		false,
		"the old `Math.sin(clock.elapsed * speed + phase) * 0.12` jitter must not drive block motion",
	);
	assert.equal(
		/\.rotation\.[xyz]\s*=/.test(source),
		false,
		"no group/scene rotation sway; the conveyor is the motion",
	);
	assert.equal(
		/\.quaternion\b/.test(source),
		false,
		"no quaternion sway either",
	);
	assert.equal(
		/baseX/.test(source),
		false,
		"blocks no longer oscillate around a resting baseX; they step between stations",
	);
	for (const [label, region] of [
		["the animation loop", animateSource],
		["the pose applier", applier.body],
	] as [string, string][]) {
		assert.equal(
			/\.rotation\b/.test(region),
			false,
			`${label} must not rotate anything: ${region.slice(0, 400)}`,
		);
	}
});

/* ------------------------------------------------------------------ *
 * 2. The takt beat and the station grid.
 * ------------------------------------------------------------------ */

test("hero: a 2.4s takt beat and the four machine stations are named", () => {
	assert.ok(
		new RegExp(`const \\w+ = ${TAKT_BEAT};`).test(source),
		`the takt beat must be a named ${TAKT_BEAT}s constant`,
	);
	assert.ok(
		stationConst !== undefined,
		`the machine station x values ${JSON.stringify(STATION_X)} must be a module constant`,
	);
	assert.ok(
		laneConst !== undefined,
		`the lane z values ${JSON.stringify(LANE_Z)} must be a module constant`,
	);
	assert.ok(
		/\*\s*\(\s*3\s*-\s*2\s*\*/.test(source),
		"station-to-station travel is smoothstepped (t * t * (3 - 2 * t)), not linear",
	);
	assert.ok(
		/\.scale\.setScalar\(|\.scale\.set\(|\.scale\.[xyz]\s*=/.test(applier.body),
		"the wrap is done by scaling a block down and back up, so mesh scale must be animated",
	);
});

test("hero: blocks dwell on a station, then step to the next one", () => {
	const { pose } = helpers;
	// Every block sits exactly on a station at the start of each beat, and the
	// whole lane has advanced by exactly one station after each beat.
	for (let beat = 0; beat < 6; beat += 1) {
		const t = beat * TAKT_BEAT + 0.1 * TAKT_BEAT; // inside the dwell
		const occupied = [0, 1, 2, 3].map((station) => pose(t, 0, station).x);
		for (const [station, x] of occupied.entries()) {
			const expected = STATION_X[(station + beat) % STATION_X.length];
			assert.ok(
				near(x, expected, 1e-9),
				`beat ${beat}: block ${station} should dwell on station ${(station + beat) % 4} (x=${expected}), got ${x}`,
			);
		}
		assert.deepEqual(
			[...occupied].sort((a, b) => a - b),
			[...STATION_X].sort((a, b) => a - b),
			`beat ${beat}: every station must be occupied exactly once`,
		);
	}
});

test("hero: the beat is a dwell plus a smoothstepped travel, not a constant drift", () => {
	const { pose } = helpers;
	const step = TAKT_BEAT / 2000;
	let travelStart = Number.NaN;
	for (let t = 0; t < TAKT_BEAT; t += step) {
		if (!near(pose(t, 0, 0).x, STATION_X[0], 1e-12)) {
			travelStart = t;
			break;
		}
	}
	assert.ok(
		Number.isFinite(travelStart),
		"a block must actually leave its station within one beat",
	);
	assert.ok(
		travelStart > 0.2 * TAKT_BEAT && travelStart < 0.8 * TAKT_BEAT,
		`the block must dwell for a visible part of the beat and then travel, dwell ended at ${travelStart.toFixed(3)}s of ${TAKT_BEAT}s`,
	);

	// Travel is monotone toward the next station.
	let previous = STATION_X[0];
	for (let t = travelStart; t < TAKT_BEAT; t += step) {
		const x = pose(t, 0, 0).x;
		assert.ok(
			x >= previous - 1e-12,
			`travel must run forward without backtracking, x went ${previous} -> ${x} at t=${t.toFixed(3)}`,
		);
		previous = x;
	}
	assert.ok(
		near(previous, STATION_X[1], 5e-3),
		`the block must arrive at the next station by the end of the beat, ended at ${previous}`,
	);

	// Smoothstep: the speed is ~0 at both ends of the travel and peaks mid-way.
	const h = TAKT_BEAT / 4000;
	const speed = (t: number) =>
		Math.abs(pose(t + h, 0, 0).x - pose(t, 0, 0).x) / h;
	const entry = speed(travelStart + h);
	const exit = speed(TAKT_BEAT - 3 * h);
	const middle = speed((travelStart + TAKT_BEAT) / 2);
	assert.ok(middle > 0, "the block must move during travel");
	assert.ok(
		entry < 0.25 * middle,
		`travel must ease in (smoothstep), entry speed ${entry.toFixed(4)} vs mid speed ${middle.toFixed(4)}`,
	);
	assert.ok(
		exit < 0.25 * middle,
		`travel must ease out (smoothstep), exit speed ${exit.toFixed(4)} vs mid speed ${middle.toFixed(4)}`,
	);
});

test("hero: the lane wraps by scaling down and back up, never by a full-size jump", () => {
	const { pose } = helpers;
	const step = 0.002;
	let sawShrink = false;
	// Every lane, so the instant a parked lane un-parks is covered too.
	for (const [lane, station] of [0, 1, 2].flatMap((lane) =>
		[0, 1, 2, 3].map((station) => [lane, station] as [number, number]),
	)) {
		let previous = pose(0, lane, station);
		for (let t = step; t < 5 * TAKT_BEAT; t += step) {
			const current = pose(t, lane, station);
			const currentScale = scaleOf(current);
			const previousScale = scaleOf(previous);
			assert.ok(
				currentScale >= -1e-9 && currentScale <= 1 + 1e-9,
				`block scale must stay within [0, 1], got ${currentScale} at t=${t.toFixed(3)}`,
			);
			if (currentScale < 0.05) sawShrink = true;
			if (Math.min(currentScale, previousScale) > 0.05) {
				assert.ok(
					Math.abs(current.x - previous.x) < 0.2,
					`a visible block must never teleport: lane ${lane} block ${station} jumped ${(current.x - previous.x).toFixed(3)} at t=${t.toFixed(3)} with scale ${currentScale.toFixed(3)}`,
				);
			}
			previous = current;
		}
	}
	assert.ok(
		sawShrink,
		"the block leaving the last station must shrink away (scale near 0) before reappearing",
	);
	// And it does come back at full size.
	let sawFull = false;
	for (let t = 0; t < 3 * TAKT_BEAT; t += step) {
		if (near(scaleOf(pose(t, 0, 3)), 1, 1e-6)) sawFull = true;
	}
	assert.ok(sawFull, "a wrapped block must return to full scale");
});

/* ------------------------------------------------------------------ *
 * 3. All three lanes, staggered.
 * ------------------------------------------------------------------ */

test("hero: all three lanes carry blocks, on offset beat phases", () => {
	assert.ok(laneConst && stationConst, "lane and station constants exist");
	const blockSection = braceBlock(
		source,
		source.indexOf("for (", source.indexOf("blockGeometry")),
	);
	// The lane list is iterated for block creation, so lane 2.2 is populated.
	const creation = source.slice(
		source.indexOf("blockGeometry"),
		source.indexOf("supportGeometry"),
	);
	assert.ok(
		new RegExp(`for \\([^)]*of ${laneConst}`).test(creation),
		`block meshes must be created for every lane in ${laneConst} (z = ${JSON.stringify(LANE_Z)}), not just two of them`,
	);
	assert.ok(
		new RegExp(`of ${stationConst}`).test(creation),
		`block meshes must be created for every station in ${stationConst}`,
	);
	assert.ok(
		/laneIndex|lane/.test(blockSection),
		"each block must remember which lane it belongs to so it can be phased",
	);

	const { pose } = helpers;
	let staggered = false;
	for (let t = 0; t < TAKT_BEAT; t += 0.01) {
		const xs = [0, 1, 2].map((lane) => pose(t, lane, 0).x);
		const distinct = new Set(xs.map((x) => x.toFixed(6)));
		if (distinct.size === 3) staggered = true;
	}
	assert.ok(
		staggered,
		"lanes must run on offset phases; at some point in the beat all three lanes are at different x",
	);
	// The offsets are fixed and the loop does not drift. Sampled away from beat
	// boundaries: exactly on one, `3*BEAT` and `7*BEAT` are different floats and
	// land on opposite sides of the same instant, which is not observable.
	const STEADY = 3 * TAKT_BEAT; // past the start-up park of the last lane
	for (const lane of [0, 1, 2]) {
		for (const station of [0, 1, 2, 3]) {
			for (const offset of [0.137, 0.613, 1.271, 1.907, 2.213]) {
				const before = pose(STEADY + offset, lane, station);
				const after = pose(STEADY + offset + 4 * TAKT_BEAT, lane, station);
				assert.ok(
					near(before.x, after.x, 1e-9) &&
						near(scaleOf(before), scaleOf(after), 1e-9),
					`lane ${lane} block ${station} must repeat every four beats, x ${before.x} -> ${after.x} at offset ${offset}`,
				);
			}
		}
	}
	// Steady state: every lane still fills every station, beat after beat.
	for (const lane of [0, 1, 2]) {
		for (let beat = 3; beat < 12; beat += 1) {
			const t = beat * TAKT_BEAT + lane * (TAKT_BEAT / 3) + 0.1 * TAKT_BEAT;
			const poses = [0, 1, 2, 3].map((station) => pose(t, lane, station));
			assert.deepEqual(
				poses.map((entry) => entry.x).sort((a, b) => a - b),
				[...STATION_X].sort((a, b) => a - b),
				`lane ${lane} beat ${beat}: every station must be occupied exactly once`,
			);
			for (const entry of poses) {
				assert.ok(
					near(scaleOf(entry), 1, 1e-9),
					`lane ${lane} beat ${beat}: a dwelling block is full size`,
				);
			}
		}
	}
});

test("hero: elapsed 0 parks every lane on its stations, never mid-step", () => {
	const { pose, signal } = helpers;
	// A lane offset backwards in time must be clamped, not wrapped into a
	// previous beat: at t=0 nothing is part-way between stations or scaled away.
	for (const lane of [0, 1, 2]) {
		for (const station of [0, 1, 2, 3]) {
			const parked = pose(0, lane, station);
			assert.ok(
				near(parked.x, STATION_X[station], 1e-9),
				`at elapsed 0 lane ${lane} block ${station} must sit on station ${station} (x=${STATION_X[station]}), got ${parked.x}; a negative lane time wrapped into the previous beat`,
			);
			assert.ok(
				near(scaleOf(parked), 1, 1e-9),
				`at elapsed 0 lane ${lane} block ${station} must be full size, got scale ${scaleOf(parked)}`,
			);
		}
		assert.ok(
			signal(0, lane) < 0.5,
			`at elapsed 0 lane ${lane} is dwelling, so its signal must be dim, got ${signal(0, lane)}`,
		);
	}
	assert.ok(
		/Math\.max\(\s*0,/.test(source),
		"the lane time is clamped at zero so an offset lane cannot start mid-beat",
	);

	// Each lane leaves the park later than the one before it, and none of them
	// jumps when it un-parks.
	const firstMove = [0, 1, 2].map((lane) => {
		for (let t = 0.0005; t < 6; t += 0.0005) {
			if (!near(pose(t, lane, 0).x, STATION_X[0], 1e-12)) return t;
		}
		return Number.POSITIVE_INFINITY;
	});
	for (const [lane, moved] of firstMove.entries()) {
		assert.ok(
			Number.isFinite(moved),
			`lane ${lane} must eventually start moving, it stayed parked`,
		);
		assert.ok(
			moved > 0.2,
			`lane ${lane} must hold its parked pose at start-up, it moved at ${moved}s`,
		);
		if (lane === 0) continue;
		assert.ok(
			moved > firstMove[lane - 1] + 0.5,
			`lane ${lane} must start later than lane ${lane - 1} (${moved} vs ${firstMove[lane - 1]})`,
		);
	}
});

/* ------------------------------------------------------------------ *
 * 4. Three signal uniforms, driven from the loop.
 * ------------------------------------------------------------------ */

test("hero: each lane owns its own signal uniform, updated from the loop", () => {
	assert.equal(
		/TSL\.time\b|timerLocal|oscSine|oscSawtooth|oscTriangle/.test(source),
		false,
		"self-driving TSL time nodes ignore prefers-reduced-motion",
	);
	const uniformCount = countOf(source, /TSL\.uniform\(/g);
	assert.ok(uniformCount > 0, "shader inputs are TSL uniforms the loop owns");

	if (uniformCount < LANE_Z.length) {
		// One call site is fine only if it runs once per lane.
		const at = source.indexOf("TSL.uniform(");
		const loopAt = source.lastIndexOf("for (", at);
		assert.notEqual(
			loopAt,
			-1,
			"a single TSL.uniform() call must sit inside the per-lane loop",
		);
		const header = source.slice(loopAt, source.indexOf("{", loopAt));
		assert.ok(
			new RegExp(`of ${laneConst}`).test(header),
			`the signal uniform must be created once per lane (${laneConst}), not shared across lanes: ${header.trim()}`,
		);
		const body = braceBlock(source, loopAt);
		assert.ok(
			body.includes("TSL.uniform("),
			"the uniform is created inside the lane loop",
		);
		assert.ok(
			/new THREE\.\w*NodeMaterial\(/.test(body),
			"each lane also needs its own node material, or the uniforms would be shared",
		);
		assert.ok(
			/emissive/i.test(body),
			"the per-lane uniform drives an emissive node",
		);
		assert.ok(
			/\.push\(/.test(body),
			"the per-lane uniforms are collected so the loop can update them",
		);
	}

	assert.ok(
		new RegExp(`\\.value = ${helpers.signalName}\\(`).test(applier.body),
		`the pose applier must write each lane's uniform via ${helpers.signalName}(): ${applier.body.slice(0, 600)}`,
	);
	assert.ok(
		/for \([^)]*\)\s*\{[^}]*\.value =|\.entries\(\)/.test(applier.body),
		"every lane uniform is updated, not just the first",
	);
});

test("hero: the signal is bright while a lane steps and dim while it dwells", () => {
	const { signal, pose } = helpers;
	const step = 0.005;
	for (const lane of [0, 1, 2]) {
		const dwell: number[] = [];
		const travel: number[] = [];
		let previous = pose(0, lane, 0).x;
		for (let t = step; t < 2 * TAKT_BEAT; t += step) {
			const x = pose(t, lane, 0).x;
			const moving = Math.abs(x - previous) > 1e-9;
			(moving ? travel : dwell).push(signal(t, lane));
			previous = x;
		}
		assert.ok(
			dwell.length > 0 && travel.length > 0,
			`lane ${lane} must both dwell and travel`,
		);
		const dimMax = Math.max(...dwell);
		const brightMax = Math.max(...travel);
		assert.ok(
			brightMax > dimMax + 0.2,
			`lane ${lane}: the signal must pulse bright during the step (max ${brightMax.toFixed(3)}) and stay dim during the dwell (max ${dimMax.toFixed(3)})`,
		);
		const dwellSpread = dimMax - Math.min(...dwell);
		assert.ok(
			dwellSpread < 0.1,
			`lane ${lane}: the signal must hold steady while the block dwells, spread ${dwellSpread.toFixed(3)}`,
		);
	}
	let laneOffset = false;
	for (let t = 0; t < TAKT_BEAT; t += 0.01) {
		if (Math.abs(signal(t, 0) - signal(t, 1)) > 1e-6) laneOffset = true;
	}
	assert.ok(laneOffset, "lane signals must be phase-offset, not identical");
});

/* ------------------------------------------------------------------ *
 * 5. The overhead gantry carriage.
 * ------------------------------------------------------------------ */

test("hero: a carriage rides the overhead beam", () => {
	const placements = [
		...source.matchAll(
			/(\w+)\.position\.set\(\s*(-?[\w.]+),\s*(-?[\w.]+),\s*(-?[\w.]+)\s*\)/g,
		),
	]
		.map((match) => ({ name: match[1], y: resolveNumber(match[3]) }))
		.filter(
			(entry): entry is { name: string; y: number } =>
				entry.y !== undefined && entry.y > 2.2 && entry.y < 3,
		);
	assert.ok(
		placements.length >= 2,
		`the overhead beam plus a carriage must both sit high in the scene, found ${JSON.stringify(placements)}`,
	);
	const animated = placements.filter((entry) =>
		new RegExp(`${entry.name}\\.position\\.x\\s*=`).test(applier.body),
	);
	assert.equal(
		animated.length,
		1,
		`exactly one overhead mesh must be driven along x by the loop, found ${animated.map((entry) => entry.name).join(", ") || "none"}`,
	);
	const beams = placements.filter((entry) => entry.name !== animated[0].name);
	assert.ok(
		beams.some((beam) => Math.abs(beam.y - animated[0].y) <= 0.35),
		`the carriage (y=${animated[0].y}) must ride on the existing beam, beams at ${beams.map((beam) => beam.y).join(", ")}`,
	);
	assert.ok(
		new RegExp(
			`${animated[0].name}\\.position\\.x = ${helpers.gantryName}\\(`,
		).test(applier.body),
		`the carriage x must come from the pure ${helpers.gantryName}(elapsed) helper`,
	);
	// The carriage geometry and its material are owned by the disposer.
	const mesh = source.match(
		new RegExp(
			`${animated[0].name}\\s*=\\s*new THREE\\.Mesh\\(\\s*([\\w.]+),\\s*([^)]+\\)?)\\s*\\)`,
		),
	);
	assert.ok(
		mesh !== null,
		`the carriage must be a mesh built from its own geometry and material, ${animated[0].name} was never constructed`,
	);
	for (const argument of [mesh[1], mesh[2]].map((value) => value.trim())) {
		assert.ok(
			ownedByDisposer(argument),
			`the carriage resource \`${argument}\` must be registered with addDisposable`,
		);
	}
});

/** True when `expression` resolves to something handed to addDisposable. */
function ownedByDisposer(expression: string): boolean {
	const call = expression.match(/^(\w+)\(/);
	if (call) {
		if (call[1] === "addDisposable") return true;
		const at = source.indexOf(`function ${call[1]}(`);
		return at !== -1 && braceBlock(source, at).includes("addDisposable(");
	}
	if (!/^\w+$/.test(expression)) return false;
	const at = source.indexOf(`const ${expression} =`);
	if (at === -1) return false;
	const initializer = source
		.slice(at, source.indexOf(";", at))
		.replace(/^const \w+ =\s*/, "")
		.trim();
	return (
		initializer.startsWith("addDisposable(") || ownedByDisposer(initializer)
	);
}

test("hero: the carriage ping-pongs across the beam with eased turnarounds", () => {
	const { gantry } = helpers;
	const step = 0.01;
	const samples: number[] = [];
	for (let t = 0; t <= 40; t += step) samples.push(gantry(t));
	const low = Math.min(...samples);
	const high = Math.max(...samples);
	assert.ok(
		high - low > 4,
		`the carriage must traverse a useful span of the beam, got ${low.toFixed(2)}..${high.toFixed(2)}`,
	);
	assert.ok(
		low >= -BEAM_HALF_SPAN && high <= BEAM_HALF_SPAN,
		`the carriage must stay on the beam (+/-${BEAM_HALF_SPAN}), got ${low.toFixed(2)}..${high.toFixed(2)}`,
	);

	// Continuous, and it actually reverses (a triangle wave, not a saw).
	let reversals = 0;
	let direction = Math.sign(samples[1] - samples[0]);
	for (let index = 1; index < samples.length; index += 1) {
		const delta = samples[index] - samples[index - 1];
		assert.ok(
			Math.abs(delta) < 0.2,
			`the carriage must not snap back; it jumped ${delta.toFixed(3)} at t=${(index * step).toFixed(2)}`,
		);
		const next = Math.sign(delta);
		if (next !== 0 && next !== direction) {
			reversals += 1;
			direction = next;
		}
	}
	assert.ok(
		reversals >= 2,
		`the carriage must ping-pong, counted ${reversals} direction changes in 40s`,
	);

	// Eased turnarounds: near the extremes the carriage is nearly stopped.
	const speeds = samples
		.slice(1)
		.map((value, index) => Math.abs(value - samples[index]) / step);
	const peakSpeed = Math.max(...speeds);
	const turnaround = samples.indexOf(high);
	const turnSpeed = Math.abs(
		(gantry(turnaround * step + step) - gantry(turnaround * step)) / step,
	);
	assert.ok(
		turnSpeed < 0.2 * peakSpeed,
		`the turnaround must ease, speed ${turnSpeed.toFixed(3)} vs peak ${peakSpeed.toFixed(3)}`,
	);
});

/* ------------------------------------------------------------------ *
 * 6. Determinism.
 * ------------------------------------------------------------------ */

test("hero: the motion is a pure function of elapsed time", () => {
	assert.equal(
		/Date\.now\(|Math\.random\(|\bcrypto\b/.test(source),
		false,
		"hero motion must not read the wall clock or any randomness",
	);
	const { pose, signal, gantry } = helpers;
	const probes = [0, 0.4, 1.7, 3.9, 12.25];
	const first = probes.map((t) => ({
		pose: pose(t, 1, 2),
		signal: signal(t, 2),
		gantry: gantry(t),
	}));
	// Interleave unrelated calls: hidden state would show up as drift.
	for (let t = 0; t < 30; t += 0.13) {
		pose(t, t % 3, 1);
		signal(t, 1);
		gantry(t);
	}
	for (const [index, t] of probes.entries()) {
		assert.deepEqual(
			{ pose: pose(t, 1, 2), signal: signal(t, 2), gantry: gantry(t) },
			first[index],
			`the same elapsed time must always produce the same frame, t=${t}`,
		);
	}
	// Phases are constants, not per-instance values computed at build time.
	assert.equal(
		/phase\s*[:=]\s*(?!.*(?:const|\d))/.test(source) &&
			/Math\.random/.test(source),
		false,
		"lane phases are constants",
	);
});

/* ------------------------------------------------------------------ *
 * 7. Reduced motion freezes in place.
 * ------------------------------------------------------------------ */

test("hero: reduced motion freezes the scene in place, it does not reset it", () => {
	const guardIndex = animateSource.indexOf("if (!reduceMotion)");
	assert.notEqual(
		guardIndex,
		-1,
		"the loop must skip the motion integration under reduced motion",
	);
	const guarded = braceBlock(animateSource, guardIndex);
	const total = countOf(source, /\.elapsed\s*\+=/g);
	assert.ok(total > 0, "the clock must accumulate somewhere");
	assert.equal(
		countOf(guarded, /\.elapsed\s*\+=/g),
		total,
		"elapsed may only advance inside the `if (!reduceMotion)` branch",
	);
	assert.equal(
		/\.?elapsed\s*=\s*0/.test(source),
		false,
		"reduced motion must freeze in place; nothing may reset elapsed to 0",
	);
	const preference = braceBlock(
		source,
		source.indexOf("function handleMotionPreference"),
	);
	assert.equal(
		/elapsed/.test(preference),
		false,
		`handleMotionPreference must not touch the clock position: ${preference}`,
	);
	// Resuming must not integrate the paused interval in one frame.
	const start = braceBlock(source, source.indexOf("function startAnimation"));
	assert.ok(
		/\.previous = /.test(start),
		"startAnimation must rebase the frame timestamp so resuming does not jump",
	);
	assert.ok(
		/Math\.min\(/.test(animateSource) && /previous/.test(animateSource),
		"the per-frame delta is clamped, so a background tab cannot fast-forward the takt",
	);
});

test("hero: a static frame paints the same pose the loop would, at the same clock", () => {
	// If the static paint and the loop used different code, or the static paint
	// rendered a scene still holding its build-time pose, toggling reduced
	// motion would teleport the factory.
	assert.ok(
		applier.name !== null,
		"pose application must be a named function so the loop and the static paint can share it",
	);
	const callsApplier = new RegExp(`\\b${applier.name}\\(`);
	const withClock = new RegExp(`\\b${applier.name}\\(\\s*\\w+\\.elapsed\\s*\\)`);

	const staticFrame = braceBlock(
		source,
		source.indexOf("function renderStaticFrame"),
	);
	assert.ok(
		callsApplier.test(staticFrame),
		`renderStaticFrame must apply the pose through ${applier.name}(): ${staticFrame}`,
	);
	assert.ok(
		withClock.test(staticFrame),
		`renderStaticFrame must pose at the frozen clock, not a literal: ${staticFrame}`,
	);
	assert.ok(
		staticFrame.indexOf(`${applier.name}(`) <
			staticFrame.indexOf(".render("),
		"the pose must be applied before the frame is rendered, not after",
	);

	// The very same function, driven by the very same clock, in the loop.
	assert.ok(
		callsApplier.test(guardedBranch) && withClock.test(guardedBranch),
		`the render loop must pose through ${applier.name}(clock.elapsed) too: ${guardedBranch}`,
	);

	// And the first paint is posed before the reduced-motion branch is taken,
	// so a reduced-motion visitor never sees the unposed build-time scene.
	const animateAt = source.indexOf("animate = () => {");
	const branchAt = source.indexOf("if (reduceMotion) {", animateAt);
	assert.notEqual(branchAt, -1, "the first paint branches on reduced motion");
	// Strictly between the end of the loop definition and the branch, so a call
	// sitting inside the loop body cannot satisfy this.
	const preamble = source.slice(animateAt + animateSource.length, branchAt);
	assert.ok(
		withClock.test(preamble),
		`the initial paint must call ${applier.name}(clock.elapsed) after the loop is defined and before branching on reduced motion, got: ${JSON.stringify(preamble)}`,
	);
});

/* ------------------------------------------------------------------ *
 * 8. Disposal and scope.
 * ------------------------------------------------------------------ */

test("hero: every geometry and material is registered for disposal", () => {
	const geometries = countOf(source, /new THREE\.\w*Geometry\(/g);
	const disposedGeometries = countOf(
		source,
		/addDisposable\(\s*new THREE\.\w*Geometry\(/g,
	);
	assert.equal(
		disposedGeometries,
		geometries,
		`every geometry must go through addDisposable, ${geometries - disposedGeometries} do not`,
	);

	for (const match of source.matchAll(/new THREE\.(\w*Material)\(/g)) {
		const at = match.index ?? 0;
		const before = source.slice(Math.max(0, at - 120), at);
		if (/addDisposable\(\s*$/.test(before)) continue;
		const assigned = before.match(/const (\w+) =\s*$/);
		assert.ok(
			assigned !== null,
			`a ${match[1]} is created without addDisposable at offset ${at}`,
		);
		assert.ok(
			new RegExp(`addDisposable\\(${assigned[1]}\\)`).test(source),
			`${assigned[1]} must be handed to addDisposable`,
		);
	}

	assert.equal(
		/\w*[Mm]esh\.dispose\(/.test(source),
		false,
		"meshes have no dispose(); dispose geometries and materials instead",
	);
	assert.ok(
		/for \(const \w+ of disposables\) \w+\.dispose\(\)/.test(source),
		"unmount must drain the disposable list",
	);
});

test("hero: the hero scene stays the only WebGPU leaf", () => {
	const files = applicationSources();
	// Guard the guard: a bad pathspec that silently matched nothing, or that
	// escaped src/ and swept up this very suite, would make the check a lie.
	assert.ok(
		files.length > 10,
		`expected the src/ tree to be listed, got ${files.length} files`,
	);
	assert.deepEqual(
		files.filter((file) => !file.startsWith("src/")),
		[],
		"only application sources are scanned; verify/ and config files are not src/",
	);
	assert.ok(
		files.includes(HERO),
		`${HERO} must be part of the scanned tree`,
	);
	const importers = files.filter((file) =>
		/three\/webgpu|three\/tsl/.test(readFileSync(join(repoRoot, file), "utf8")),
	);
	assert.deepEqual(
		importers,
		[HERO],
		`only the hero scene may reach for three/webgpu or three/tsl, got ${importers.join(", ")}`,
	);
});

/** Tracked TypeScript under src/ only. Never verify/, never repo-root config. */
function applicationSources(): string[] {
	return execFileSync("git", ["ls-files", "--", "src"], {
		cwd: repoRoot,
		encoding: "utf8",
	})
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.startsWith("src/") && /\.tsx?$/.test(line))
		.filter((line) => existsSync(join(repoRoot, line)));
}

/* ------------------------------------------------------------------ *
 * 9. Lifting the closures that live inside the effect.
 *
 * The theme reader and the resize framing are not module-scope helpers:
 * they close over `THREE`, `document`, `camera`, `renderer` and friends.
 * Rather than assert on their text, their free variables are discovered
 * from the source and injected, so the real arithmetic runs here.
 * ------------------------------------------------------------------ */

const PRELUDE = source
	.slice(0, source.indexOf("export function HeroScene"))
	.split("\n")
	.filter((line) => !/^import\s/.test(line))
	.join("\n");

const PRELUDE_NAMES = new Set(
	[...PRELUDE.matchAll(/^(?:const|let|function|type|class) (\w+)/gm)].map(
		(match) => match[1],
	),
);

const KEYWORDS = new Set([
	"as",
	"async",
	"await",
	"break",
	"case",
	"catch",
	"class",
	"const",
	"continue",
	"default",
	"delete",
	"do",
	"else",
	"export",
	"extends",
	"false",
	"finally",
	"for",
	"from",
	"function",
	"if",
	"import",
	"in",
	"instanceof",
	"interface",
	"let",
	"new",
	"null",
	"of",
	"return",
	"satisfies",
	"super",
	"switch",
	"this",
	"throw",
	"true",
	"try",
	"type",
	"typeof",
	"var",
	"void",
	"while",
	"yield",
	// type positions that survive the strip
	"any",
	"boolean",
	"never",
	"number",
	"string",
	"unknown",
]);

/** Globals a lifted closure may keep using; everything else is injected. */
const AMBIENT_GLOBALS = new Set([
	"Array",
	"Boolean",
	"Error",
	"Infinity",
	"JSON",
	"Map",
	"Math",
	"NaN",
	"Number",
	"Object",
	"Promise",
	"RegExp",
	"Set",
	"String",
	"Symbol",
	"console",
	"isNaN",
	"parseFloat",
	"parseInt",
	"undefined",
]);

function stripLiterals(text: string): string {
	return text
		.replace(/"(?:[^"\\]|\\.)*"/g, '""')
		.replace(/'(?:[^'\\]|\\.)*'/g, "''")
		.replace(/`(?:[^`\\]|\\.)*`/g, "``")
		.replace(/\/\*[\s\S]*?\*\//g, " ")
		.replace(/\/\/[^\n]*/g, " ");
}

/** Names a chunk of code declares for itself: declarations, params, patterns. */
function boundNames(clean: string): Set<string> {
	const bound = new Set<string>();
	function add(raw: string) {
		const name = raw
			.trim()
			.replace(/^\.\.\./, "")
			.split(":")[0]
			.split("=")[0]
			.replace(/[?!]/g, "")
			.trim();
		if (/^[A-Za-z_$][\w$]*$/.test(name)) bound.add(name);
	}
	for (const match of clean.matchAll(
		/\b(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g,
	))
		bound.add(match[1]);
	for (const match of clean.matchAll(/\b(?:const|let|var)\s*[[{]([^\]}]*)[\]}]/g))
		for (const part of match[1].split(",")) add(part);
	for (const match of clean.matchAll(/\(([^()]*)\)\s*(?:=>|\{)/g))
		for (const part of match[1].split(",")) add(part);
	for (const match of clean.matchAll(/\bcatch\s*\(([^)]*)\)/g)) add(match[1]);
	return bound;
}

/** Everything the chunk reads from an enclosing scope. */
function freeNames(text: string, known: Set<string>): string[] {
	const clean = stripLiterals(text);
	const bound = boundNames(clean);
	const free = new Set<string>();
	for (const match of clean.matchAll(/(\.\s*)?\b([A-Za-z_$][\w$]*)\b/g)) {
		if (match[1]) continue;
		const name = match[2];
		if (KEYWORDS.has(name)) continue;
		if (AMBIENT_GLOBALS.has(name)) continue;
		if (bound.has(name) || known.has(name)) continue;
		free.add(name);
	}
	return [...free].sort();
}

/** A permissive recording stand-in for a dependency the test does not model. */
function stubValue(): unknown {
	const target = () => undefined;
	return new Proxy(target, {
		get(_target, key) {
			if (key === Symbol.toPrimitive) return () => 0;
			if (key === "then") return undefined;
			return stubValue();
		},
		set() {
			return true;
		},
		apply() {
			return stubValue();
		},
	});
}

type LiftedEntry = { name: string; text: string };
type Lifted = {
	deps: string[];
	instantiate: (deps: Record<string, unknown>) => Record<string, unknown>;
};

/**
 * Rewrites the given function declarations into a standalone module whose
 * free variables arrive as an injected record, then imports it.
 */
async function liftClosures(entries: LiftedEntry[]): Promise<Lifted> {
	const combined = entries.map((entry) => entry.text).join("\n");
	const deps = freeNames(combined, PRELUDE_NAMES);
	const moduleText = [
		PRELUDE,
		"export function __factory(deps) {",
		deps.length > 0 ? `const { ${deps.join(", ")} } = deps;` : "",
		combined,
		`return { ${entries.map((entry) => entry.name).join(", ")} };`,
		"}",
		"",
	].join("\n");
	const directory = mkdtempSync(join(tmpdir(), "takt-hero-lift-"));
	const file = join(directory, "lifted.ts");
	writeFileSync(file, moduleText, "utf8");
	try {
		const loaded = (await import(pathToFileURL(file).href)) as {
			__factory: (deps: Record<string, unknown>) => Record<string, unknown>;
		};
		return {
			deps,
			instantiate: (provided) => {
				const record: Record<string, unknown> = {};
				for (const name of deps) {
					record[name] = name in provided ? provided[name] : stubValue();
				}
				return loaded.__factory(record);
			},
		};
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

/**
 * The tightest `function name(...) { ... }` whose body satisfies `predicate`.
 * Tightest, because every inner function is also inside `initialize`.
 */
function findFunctionBy(
	predicate: (name: string, body: string) => boolean,
	label: string,
): { name: string; body: string; text: string } {
	const found: { name: string; body: string; text: string }[] = [];
	for (const match of source.matchAll(/function (\w+)\(/g)) {
		const at = match.index ?? 0;
		const body = braceBlock(source, at);
		if (!predicate(match[1], body)) continue;
		const header = source.slice(at, source.indexOf("{", at));
		found.push({ name: match[1], body, text: `${header}${body}` });
	}
	assert.ok(found.length > 0, label);
	found.sort((left, right) => left.body.length - right.body.length);
	return found[0];
}

/** The body of a named function or of a `name = (...) => { ... }` closure. */
function handlerBody(name: string): string {
	const declared = source.indexOf(`function ${name}(`);
	if (declared !== -1) return braceBlock(source, declared);
	const arrow = source.search(
		new RegExp(`\\b${name}\\s*=\\s*(?:\\([^)]*\\)|\\w+)\\s*=>\\s*\\{`),
	);
	assert.notEqual(arrow, -1, `expected a body for ${name}`);
	return braceBlock(source, arrow);
}

/** The balanced argument text of the call whose `(` follows `from`. */
function callArguments(text: string, from: number): string {
	const open = text.indexOf("(", from);
	assert.notEqual(open, -1, `expected a call after offset ${from}`);
	let depth = 0;
	for (let index = open; index < text.length; index += 1) {
		if (text[index] === "(") depth += 1;
		else if (text[index] === ")") {
			depth -= 1;
			if (depth === 0) return text.slice(open + 1, index);
		}
	}
	throw new Error("unbalanced parentheses in hero scene source");
}

const initializeSource = braceBlock(
	source,
	source.indexOf("async function initialize()"),
);
const disposeSource = braceBlock(source, source.indexOf("function dispose()"));
const returnedMarkup = source.slice(
	source.indexOf("return (", source.indexOf("export function HeroScene")),
);
const applyPoseBody = applier.body;

/* ------------------------------------------------------------------ *
 * 10. Semantic CSS tokens are the palette.
 * ------------------------------------------------------------------ */

const styles = readFileSync(join(repoRoot, "src/styles.css"), "utf8");

/** The `--token: value;` pairs of the rule body that opens at `from`. */
function declarationsAt(from: number): Record<string, string> {
	assert.notEqual(from, -1, "expected a rule in src/styles.css");
	const block = braceBlock(styles, from);
	const declarations: Record<string, string> = {};
	for (const match of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
		declarations[match[1]] = match[2].trim();
	}
	return declarations;
}

const lightPalette = declarationsAt(styles.indexOf(":root {"));
const attributeDarkPalette = declarationsAt(
	styles.indexOf(':root[data-theme="dark"] {'),
);
const systemDarkPalette = declarationsAt(
	styles.indexOf(":root:not([data-theme]) {"),
);

/** Every `--token` the hero scene reads. */
const heroTokens = [
	...new Set([...source.matchAll(/"(--[\w-]+)"/g)].map((match) => match[1])),
].sort();

const tokenReader = findFunctionBy(
	(_name, body) => body.includes("getPropertyValue"),
	"the scene must read its colours from CSS custom properties through a getComputedStyle helper",
);
const lumaHelper = findFunctionBy(
	(name, body) =>
		name !== tokenReader.name &&
		new RegExp(`\\b${tokenReader.name}\\(`).test(body) &&
		/\.r\s*\*/.test(body),
	"the light/dark decision must be derived from a token colour, so an explicit data-theme wins over the OS preference",
);

const liftedReaders = await liftClosures([
	{ name: tokenReader.name, text: tokenReader.text },
	{ name: lumaHelper.name, text: lumaHelper.text },
]);

type TokenReaders = {
	read: (token: string) => THREE.Color;
	luma: (token: string) => number;
	queried: unknown[];
	root: object;
	tokens: Record<string, string>;
};

function readersFor(palette: Record<string, string>): TokenReaders {
	const tokens = { ...palette };
	const queried: unknown[] = [];
	const root = { nodeName: "HTML" };
	const api = liftedReaders.instantiate({
		THREE,
		document: { documentElement: root },
		getComputedStyle: (element: unknown) => {
			queried.push(element);
			return {
				getPropertyValue: (name: string) => tokens[name] ?? "",
			};
		},
	});
	return {
		read: api[tokenReader.name] as TokenReaders["read"],
		luma: api[lumaHelper.name] as TokenReaders["luma"],
		queried,
		root,
		tokens,
	};
}

/** Runs `body` with three's "alpha ignored" notice muted. */
function quietly<T>(body: () => T): T {
	const warn = console.warn;
	console.warn = () => undefined;
	try {
		return body();
	} finally {
		console.warn = warn;
	}
}

test("hero: the scene palette is read from semantic tokens, never hard-coded", () => {
	assert.equal(
		/TSL\.color\(/.test(source),
		false,
		"material colours must come from token-backed uniforms, not from a literal TSL.color()",
	);
	for (const match of source.matchAll(/0x[0-9a-fA-F]{6}\b/g)) {
		const at = match.index ?? 0;
		const before = source.slice(Math.max(0, at - 40), at);
		assert.ok(
			/Light\(\s*$/.test(before) || tokenReader.body.includes(match[0]),
			`hard-coded colour ${match[0]} at offset ${at}: only a light's constructor default (immediately re-themed) and the missing-token fallback may carry a literal`,
		);
	}
	for (const node of ["colorNode", "emissiveNode"]) {
		for (const match of source.matchAll(
			new RegExp(`\\.${node}\\s*=\\s*([^;]+);`, "g"),
		)) {
			assert.equal(
				/0x[0-9a-fA-F]{3,}|TSL\.color\(/.test(match[1]),
				false,
				`${node} must be fed by a themed uniform, got \`${match[1].trim()}\``,
			);
		}
	}
	assert.ok(
		heroTokens.length >= 6,
		`the scene must be built from the semantic palette, found only ${JSON.stringify(heroTokens)}`,
	);
});

test("hero: every token the scene reads is defined and actually flips with the theme", () => {
	assert.ok(
		Object.keys(lightPalette).length > 6 &&
			Object.keys(attributeDarkPalette).length > 6 &&
			Object.keys(systemDarkPalette).length > 6,
		"the three palettes must have been parsed out of src/styles.css",
	);
	for (const token of heroTokens) {
		for (const [label, palette] of [
			[":root", lightPalette],
			['[data-theme="dark"]', attributeDarkPalette],
			["prefers-color-scheme: dark", systemDarkPalette],
		] as [string, Record<string, string>][]) {
			assert.ok(
				token in palette,
				`the hero reads ${token}, so ${label} in src/styles.css must define it`,
			);
		}
		assert.notEqual(
			lightPalette[token],
			attributeDarkPalette[token],
			`${token} must differ between light and dark, or theming the scene from it is a no-op`,
		);
		assert.equal(
			attributeDarkPalette[token],
			systemDarkPalette[token],
			`${token} must have the same dark value whether dark comes from data-theme or from the OS`,
		);
	}
});

test("hero: the token reader resolves the live palette off the document element", () => {
	const light = readersFor(lightPalette);
	const background = light.read("--bg");
	assert.ok(
		light.queried.length > 0 && light.queried.every((el) => el === light.root),
		"tokens must be resolved from document.documentElement, so `data-theme` on <html> is honoured",
	);
	assert.deepEqual(
		[background.r, background.g, background.b].map(Number.isFinite),
		[true, true, true],
		`--bg must parse into a real colour, got ${JSON.stringify(background)}`,
	);
	assert.equal(
		background.getHexString(),
		new THREE.Color(lightPalette["--bg"]).getHexString(),
		"the reader must return the token value verbatim",
	);

	// rgba() tokens (--line, --scrim) must not poison the scene with NaN.
	quietly(() => {
		for (const token of heroTokens) {
			const color = light.read(token);
			assert.ok(
				Number.isFinite(color.r) &&
					Number.isFinite(color.g) &&
					Number.isFinite(color.b),
				`${token} = "${lightPalette[token]}" must parse into a finite colour`,
			);
		}
	});

	// A missing or empty token falls back instead of producing black NaN soup.
	const missing = light.read("--not-a-token");
	assert.ok(
		Number.isFinite(missing.r) &&
			Number.isFinite(missing.g) &&
			Number.isFinite(missing.b),
		"an unset token must fall back to a usable colour",
	);

	// Nothing is cached: re-reading after the stylesheet changes sees the change.
	const before = light.read("--accent").getHexString();
	light.tokens["--accent"] = attributeDarkPalette["--accent"];
	const after = light.read("--accent").getHexString();
	assert.notEqual(
		before,
		after,
		"the reader must re-resolve the computed style on every call, not memoise the first paint",
	);
});

test("hero: light and dark palettes are classified from the token, not the OS query", () => {
	const light = readersFor(lightPalette).luma("--bg");
	const attributeDark = readersFor(attributeDarkPalette).luma("--bg");
	const systemDark = readersFor(systemDarkPalette).luma("--bg");
	assert.ok(
		light > 0.5,
		`the light palette background must read as light, luma ${light}`,
	);
	assert.ok(
		attributeDark < 0.5,
		`the data-theme="dark" background must read as dark, luma ${attributeDark}`,
	);
	assert.ok(
		systemDark < 0.5,
		`the OS dark background must read as dark, luma ${systemDark}`,
	);
	const themeBody = handlerBody(themeHandlerName);
	assert.equal(
		/matches|matchMedia|prefers-color-scheme/.test(themeBody),
		false,
		`the refresh must decide light vs dark from the resolved tokens, not from the OS media query, or an explicit data-theme override would be ignored: ${themeBody}`,
	);
	assert.ok(
		new RegExp(`\\b${lumaHelper.name}\\(`).test(themeBody),
		`the refresh must classify the theme through ${lumaHelper.name}()`,
	);
});

/* ------------------------------------------------------------------ *
 * 11. Those tokens reach the shader, and are refreshed on a theme change.
 * ------------------------------------------------------------------ */

const themeHandlerName = (() => {
	const observed = source.match(/new MutationObserver\(\s*(\w+)\s*\)/);
	assert.ok(
		observed,
		"an explicit `data-theme` switch is a DOM attribute change, so a MutationObserver must drive a refresh handler",
	);
	return observed[1];
})();

test("hero: every token-backed colour is a TSL uniform registered for refresh", () => {
	const themeBody = handlerBody(themeHandlerName);
	const loop = [...themeBody.matchAll(/for \(const (\w+) of (\w+)\)/g)].find(
		(match) => new RegExp(`${match[1]}\\.`).test(themeBody),
	);
	assert.ok(
		loop,
		`${themeHandlerName} must walk a registry of bound colours: ${themeBody}`,
	);
	const registry = loop[2];
	assert.ok(
		new RegExp(`${loop[1]}\\.\\w+\\.value\\s*(?:=|\\.(?:copy|set)\\()`).test(
			themeBody,
		),
		`the refresh must push new colours into each bound uniform's .value: ${themeBody}`,
	);
	assert.ok(
		new RegExp(`${loop[1]}\\.\\w+\\(\\)`).test(themeBody),
		"each binding must re-read its token through the stored reader, not reuse a captured colour",
	);

	// Every colour-valued uniform is in that registry.
	let colorUniforms = 0;
	for (const match of source.matchAll(/TSL\.uniform\(/g)) {
		const at = match.index ?? 0;
		const argument = callArguments(source, at + "TSL.uniform".length);
		const numeric = resolveNumber(argument.trim());
		if (numeric !== undefined) continue;
		colorUniforms += 1;
		const assigned = source
			.slice(Math.max(0, at - 80), at)
			.match(/(?:const|let)\s+(\w+)\s*=\s*$/);
		const registeredNearby = source
			.slice(at, at + 400)
			.includes(`${registry}.push(`);
		const registeredByName =
			assigned !== null &&
			new RegExp(`${registry}\\.push\\([^;]*\\b${assigned[1]}\\b`).test(source);
		assert.ok(
			registeredNearby || registeredByName,
			`the colour uniform built from \`${argument.trim()}\` at offset ${at} is never registered with ${registry}, so it would keep its first-paint colour after a theme change`,
		);
	}
	assert.ok(
		colorUniforms >= 2,
		`the scene palette must flow through TSL uniforms, found ${colorUniforms}`,
	);
});

test("hero: a theme change repaints background, fog and every light", () => {
	const themeBody = handlerBody(themeHandlerName);
	const background = source.match(/\w+\.background\s*=\s*(\w+)/);
	assert.ok(background, "the scene background must come from a token colour");
	assert.ok(
		new RegExp(`${background[1]}\\.(?:copy|set|setStyle|setHex)\\(`).test(
			themeBody,
		),
		`the background colour ${background[1]} must be re-read on a theme change, or the canvas keeps the old page colour: ${themeBody}`,
	);
	const fog = source.match(/\w+\.fog\s*=\s*(\w+)/);
	assert.ok(fog, "the scene depth cue must be a named fog");
	assert.ok(
		new RegExp(`${fog[1]}\\.color\\.(?:copy|set|setStyle|setHex)\\(`).test(
			themeBody,
		),
		`the fog colour must follow the background, or the horizon stays the other theme: ${themeBody}`,
	);

	const lights = [
		...source.matchAll(/const (\w+) = new THREE\.(\w*Light)\(/g),
	].map((match) => ({ name: match[1], kind: match[2] }));
	assert.ok(
		lights.length >= 2,
		`the scene must be lit, found ${JSON.stringify(lights)}`,
	);
	for (const light of lights) {
		assert.ok(
			new RegExp(`${light.name}\\.color\\s*\\.`).test(themeBody),
			`${light.name} (${light.kind}) is constructed with a literal colour, so ${themeHandlerName} must re-derive its colour from tokens`,
		);
		assert.ok(
			new RegExp(`${light.name}\\.intensity\\s*=`).test(themeBody),
			`${light.name} must be re-balanced for the active theme; one exposure suits either light or dark, not both`,
		);
	}
});

test("hero: the refresh runs before the first paint and on both theme signals", () => {
	const call = new RegExp(`(?:^|[^.\\w])${themeHandlerName}\\(\\s*\\)`, "m");
	const calledAt = initializeSource.search(call);
	assert.notEqual(
		calledAt,
		-1,
		`${themeHandlerName}() must run once during setup, or the first frame shows the constructor's literal colours`,
	);
	const firstPaint = Math.min(
		...["setAnimationLoop(", ".render(", 'setStatus("ready")']
			.map((marker) => initializeSource.indexOf(marker))
			.filter((index) => index !== -1),
	);
	assert.ok(
		calledAt < firstPaint,
		"the palette must be applied before the scene is first shown",
	);

	// The OS preference.
	const schemeQuery = source.match(
		/(\w+)\s*=\s*window\.matchMedia\(\s*"\(prefers-color-scheme: dark\)"\s*\)/,
	);
	assert.ok(
		schemeQuery,
		"an OS-level light/dark switch changes the resolved tokens, so the hero must listen to (prefers-color-scheme: dark)",
	);
	assert.ok(
		new RegExp(
			`${schemeQuery[1]}(?:\\??)\\.addEventListener\\(\\s*"change",\\s*${themeHandlerName}\\s*\\)`,
		).test(source),
		`${schemeQuery[1]} must drive ${themeHandlerName} on change`,
	);

	// The explicit override.
	const observerName = source.match(
		new RegExp(`(\\w+)\\s*=\\s*new MutationObserver\\(\\s*${themeHandlerName}`),
	);
	assert.ok(observerName, "the mutation observer must be held in a variable");
	const observe = source.match(
		new RegExp(`${observerName[1]}\\.observe\\(([^;]*?)\\);`, "s"),
	);
	assert.ok(observe, `${observerName[1]} must observe something`);
	assert.ok(
		/document\.documentElement/.test(observe[1]),
		`the data-theme attribute lives on <html>, got ${observe[1]}`,
	);
	assert.ok(
		/attributeFilter:\s*\[[^\]]*"data-theme"/.test(observe[1]),
		`the observer must be filtered to data-theme, got ${observe[1]}`,
	);
	assert.equal(
		/subtree:\s*true|childList:\s*true|characterData:\s*true/.test(observe[1]),
		false,
		`observing the whole document would fire on every React render, got ${observe[1]}`,
	);
});

/* ------------------------------------------------------------------ *
 * 11b. The lights the refresh derives are actually light, in both themes.
 *
 * A light's colour multiplies the surfaces it hits. Reading a near-black
 * foreground token for a light in light mode therefore does not "darken the
 * scene" a little; it cancels it. These checks resolve each light's colour
 * expression against the real palettes and the real reader, so the property
 * being asserted is the resulting colour, not the token that produced it.
 * ------------------------------------------------------------------ */

const themeRefreshBody = handlerBody(themeHandlerName);

/** The surface and foreground families. A hue token here tints every face. */
const NEUTRAL_TOKENS = new Set([
	"--bg",
	"--surface",
	"--surface-raised",
	"--fg",
	"--fg-muted",
]);

/** Splits a call's argument text at its top-level commas. */
function topLevelSplit(args: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let start = 0;
	for (let index = 0; index < args.length; index += 1) {
		const char = args[index];
		if (char === "(") depth += 1;
		else if (char === ")") depth -= 1;
		else if (char === "," && depth === 0) {
			parts.push(args.slice(start, index));
			start = index + 1;
		}
	}
	parts.push(args.slice(start));
	return parts.map((part) => part.trim()).filter((part) => part.length > 0);
}

/** `reader("--a")` or `reader(dark ? "--a" : "--b")`, either branch. */
const TOKEN_CALL = `${tokenReader.name}\\(\\s*(?:\\w+\\s*\\?\\s*)?"(--[\\w-]+)"(?:\\s*:\\s*"(--[\\w-]+)")?\\s*\\)`;

/** The token an expression resolves to on the dark or the light branch. */
function tokenOn(expression: string, dark: boolean): string {
	const match = new RegExp(TOKEN_CALL).exec(expression);
	assert.ok(
		match,
		`expected a ${tokenReader.name}("--token") call in \`${expression.trim()}\``,
	);
	return dark ? match[1] : (match[2] ?? match[1]);
}

/** Every token a colour expression can resolve to on one branch. */
function tokensOn(expression: string, dark: boolean): string[] {
	return [...expression.matchAll(new RegExp(TOKEN_CALL, "g"))].map((match) =>
		dark ? match[1] : (match[2] ?? match[1]),
	);
}

/** The number a `dark ? a : b` (or plain literal) resolves to on one branch. */
function numberOn(expression: string, dark: boolean): number {
	const ternary = /\?\s*(-?[\d.]+)\s*:\s*(-?[\d.]+)/.exec(expression);
	const raw = ternary ? (dark ? ternary[1] : ternary[2]) : expression.trim();
	const value = Number(raw);
	assert.ok(
		Number.isFinite(value),
		`expected a numeric factor, got \`${expression.trim()}\``,
	);
	return value;
}

/** The slice of the refresh that re-derives one light's colour. */
function lightSegment(name: string): string {
	const start = themeRefreshBody.indexOf(`${name}.color`);
	assert.notEqual(
		start,
		-1,
		`${name} must be re-coloured by ${themeHandlerName}`,
	);
	const end = themeRefreshBody.indexOf(`${name}.intensity`, start);
	assert.notEqual(
		end,
		-1,
		`${name} must be re-balanced by ${themeHandlerName}`,
	);
	return themeRefreshBody.slice(start, end);
}

/** Runs a `.copy(token).lerp(token, t)...` chain against one palette. */
function resolveLightColor(
	segment: string,
	dark: boolean,
	read: (token: string) => THREE.Color,
): THREE.Color {
	const copyAt = segment.indexOf(".copy(");
	assert.notEqual(
		copyAt,
		-1,
		`a re-themed light must copy a token colour: ${segment.trim()}`,
	);
	const base = callArguments(segment, copyAt + ".copy".length);
	const color = read(tokenOn(base, dark)).clone();
	let cursor = 0;
	for (;;) {
		const at = segment.indexOf(".lerp(", cursor);
		if (at < 0) return color;
		const [target, factor] = topLevelSplit(
			callArguments(segment, at + ".lerp".length),
		);
		color.lerp(read(tokenOn(target, dark)), numberOn(factor, dark));
		cursor = at + ".lerp(".length;
	}
}

/** Luma of an already-resolved colour, through the scene's own classifier. */
function lumaOf(readers: TokenReaders, color: THREE.Color): number {
	readers.tokens["--verify-probe"] = `#${color.getHexString()}`;
	return readers.luma("--verify-probe");
}

const sceneLights = [
	...source.matchAll(/const (\w+) = new THREE\.(\w*Light)\(/g),
].map((match) => ({ name: match[1], kind: match[2] }));

test("hero: every light resolves to a bright neutral, never a near-black foreground", () => {
	assert.ok(
		sceneLights.length >= 3,
		`the scene needs an ambient, a key and a fill, found ${JSON.stringify(sceneLights)}`,
	);
	const palettes: [string, boolean, TokenReaders][] = [
		["light", false, readersFor(lightPalette)],
		["dark", true, readersFor(attributeDarkPalette)],
	];
	for (const light of sceneLights) {
		const segment = lightSegment(light.name);
		const resolved = new Map<string, string>();
		for (const [label, dark, readers] of palettes) {
			for (const token of tokensOn(segment, dark)) {
				assert.ok(
					NEUTRAL_TOKENS.has(token),
					`${light.name} takes its ${label} colour from ${token}; a hue token would wash the whole scene in that hue`,
				);
			}
			const color = quietly(() =>
				resolveLightColor(segment, dark, readers.read),
			);
			const luma = lumaOf(readers, color);
			resolved.set(label, color.getHexString());
			// A light darker than the surfaces it lights subtracts from them.
			assert.ok(
				luma > 0.15,
				`${light.name} resolves to #${color.getHexString()} (luma ${luma.toFixed(3)}) in ${label} mode; a near-black light cancels the scene instead of lighting it`,
			);
			assert.ok(
				luma < 0.99,
				`${light.name} resolves to #${color.getHexString()} (luma ${luma.toFixed(3)}) in ${label} mode; a fully blown light leaves no shading to read`,
			);
			if (!dark) {
				// The regression this guards: light mode used to read --fg /
				// --fg-muted, which are near-black in the light palette.
				assert.ok(
					luma > 0.5,
					`${light.name} resolves to #${color.getHexString()} (luma ${luma.toFixed(3)}) in light mode; light mode must be lit by the bright surface family, not by a foreground token`,
				);
			}
		}
		assert.notEqual(
			resolved.get("light"),
			resolved.get("dark"),
			`${light.name} resolves to the same colour in both themes, so re-deriving it is a no-op`,
		);
	}
});

test("hero: the refresh re-balances every light, and nothing else sets them", () => {
	// Whatever the refresh writes must be the only writer, or the first paint
	// and a later theme change disagree about the scene's exposure.
	const outsideRefresh = source.replace(themeRefreshBody, "");
	for (const light of sceneLights) {
		for (const [pattern, why] of [
			[new RegExp(`${light.name}\\.color\\s*\\.`), "colour"],
			[new RegExp(`${light.name}\\.intensity\\s*=`), "intensity"],
		] as [RegExp, string][]) {
			assert.equal(
				pattern.test(outsideRefresh),
				false,
				`${light.name}'s ${why} is set outside ${themeHandlerName}; the refresh must stay the single owner or a theme change cannot correct it`,
			);
		}
		const intensity = new RegExp(
			`${light.name}\\.intensity\\s*=\\s*([^;]+);`,
		).exec(themeRefreshBody);
		assert.ok(intensity, `${light.name} must be re-balanced per theme`);
		const [inDark, inLight] = [true, false].map((dark) =>
			numberOn(intensity[1], dark),
		);
		for (const [label, value] of [
			["dark", inDark],
			["light", inLight],
		] as [string, number][]) {
			assert.ok(
				value > 0 && value < 10,
				`${light.name} intensity in ${label} mode is ${value}; that is off the usable range`,
			);
		}
		assert.notEqual(
			inDark,
			inLight,
			`${light.name} keeps one intensity for both themes; one exposure does not suit a dark and a light palette`,
		);
	}

	// Tone mapping is the other half of the balance, and it is theme-dependent.
	const exposure = /(\w+)\.toneMappingExposure\s*=\s*([^;]+);/.exec(
		themeRefreshBody,
	);
	assert.ok(
		exposure,
		`${themeHandlerName} must re-set the tone mapping exposure; the same exposure cannot suit both palettes`,
	);
	const [darkExposure, lightExposure] = [true, false].map((dark) =>
		numberOn(exposure[2], dark),
	);
	for (const [label, value] of [
		["dark", darkExposure],
		["light", lightExposure],
	] as [string, number][]) {
		assert.ok(
			value > 0 && value <= 2,
			`the ${label} exposure ${value} is outside a sane range`,
		);
	}
	assert.equal(
		/toneMappingExposure/.test(source.replace(themeRefreshBody, "")),
		false,
		`the exposure must be owned by ${themeHandlerName} alone`,
	);
});

test("hero: no alpha-carrying token is ever read as a scene colour", () => {
	// THREE.Color parses rgba()/hsla() by discarding the alpha channel, so a
	// hairline token resolves to its solid base: near-black, at full strength.
	const translucent = quietly(() => new THREE.Color("rgba(24, 24, 27, 0.11)"));
	assert.equal(
		translucent.getHexString(),
		new THREE.Color("rgb(24, 24, 27)").getHexString(),
		"THREE.Color drops alpha outright; this is why a translucent token may not back a colour",
	);

	const alphaTokens = Object.entries(lightPalette)
		.filter(
			([, value]) =>
				/^(?:rgba|hsla)\(/i.test(value) || /\/\s*[\d.]+\s*\)\s*$/.test(value),
		)
		.map(([token]) => token)
		.sort();
	assert.ok(
		alphaTokens.length > 0,
		"the palette must still carry the translucent tokens this guards against",
	);

	// heroTokens is every "--token" literal in the scene, so this covers the
	// material callbacks, the light branches and the uniform readers alike.
	const read = heroTokens.filter((token) => alphaTokens.includes(token));
	assert.deepEqual(
		read,
		[],
		`the scene reads ${read.join(", ")}, which ${read.length === 1 ? "is" : "are"} translucent (${read.map((token) => lightPalette[token]).join(", ")}); mix opaque tokens to get a hairline instead`,
	);
	for (const match of source.matchAll(
		new RegExp(`${tokenReader.name}\\(\\s*[^)]*?"(--[\\w-]+)"`, "g"),
	)) {
		assert.equal(
			alphaTokens.includes(match[1]),
			false,
			`${match[1]} is translucent and must not be passed to ${tokenReader.name}()`,
		);
	}
});

/* ------------------------------------------------------------------ *
 * 12. Nothing the effect subscribes to outlives it.
 * ------------------------------------------------------------------ */

test("hero: every listener and observer is torn down on unmount", () => {
	const listeners = [
		...source.matchAll(
			/(\w+)\??\.addEventListener\(\s*"([\w-]+)",\s*(\w+)/g,
		),
	].map((match) => ({ target: match[1], event: match[2], handler: match[3] }));
	assert.ok(
		listeners.length >= 3,
		`the hero listens for resize, reduced motion and the OS colour scheme, found ${JSON.stringify(listeners)}`,
	);
	for (const listener of listeners) {
		assert.ok(
			new RegExp(
				`${listener.target}\\??\\.removeEventListener\\(\\s*"${listener.event}",\\s*${listener.handler}\\b`,
			).test(disposeSource),
			`${listener.target}.${listener.event} -> ${listener.handler} is added but never removed in the teardown: ${disposeSource}`,
		);
	}

	const observers = [
		...source.matchAll(/(\w+)\s*=\s*new (\w*Observer)\(/g),
	].map((match) => ({ name: match[1], kind: match[2] }));
	assert.ok(
		observers.length >= 2,
		`the hero observes the theme attribute and the host size, found ${JSON.stringify(observers)}`,
	);
	for (const observer of observers) {
		assert.ok(
			new RegExp(`${observer.name}\\??\\.disconnect\\(\\)`).test(disposeSource),
			`${observer.name} (${observer.kind}) must be disconnected in the teardown, or it keeps the unmounted scene alive: ${disposeSource}`,
		);
	}

	assert.ok(
		/setAnimationLoop\(null\)/.test(disposeSource),
		"the teardown must stop the render loop",
	);
	assert.ok(
		/\.domElement\.remove\(\)/.test(disposeSource) &&
			/renderer\.dispose\(\)/.test(disposeSource),
		"the teardown must remove the canvas and dispose the renderer",
	);

	const cleanup = braceBlock(source, source.indexOf("return () => {"));
	assert.ok(
		/cancelled = true/.test(cleanup) && /dispose\(\)/.test(cleanup),
		`the effect cleanup must cancel the async init and dispose: ${cleanup}`,
	);
	for (const observer of observers) {
		assert.ok(
			new RegExp(`${observer.name}\\s*=\\s*new`).test(initializeSource),
			`${observer.name} must be created inside the guarded init so a cancelled mount never subscribes`,
		);
	}
});

/* ------------------------------------------------------------------ *
 * 13. The camera reframes for the viewport it actually gets.
 * ------------------------------------------------------------------ */

const resizeFunction = findFunctionBy(
	(_name, body) => /\.aspect\s*=/.test(body) && /\.setSize\(/.test(body),
	"a resize handler must reframe the camera and resize the renderer",
);
const cameraName = resizeFunction.body.match(/(\w+)\.aspect\s*=/)?.[1] ?? "";
const rendererName = resizeFunction.body.match(/(\w+)\.setSize\(/)?.[1] ?? "";
const hostRefName = resizeFunction.body.match(/(\w+)\.current\b/)?.[1] ?? "";
const liftedResize = await liftClosures([
	{ name: resizeFunction.name, text: resizeFunction.text },
]);
/** The free name that gates the reduced-motion repaint. */
const motionFlagName =
	liftedResize.deps.find((name) => /reduce|motion/i.test(name)) ?? "";
/** The free name that repaints a single frame. */
const staticPaintName =
	liftedResize.deps.find((name) => {
		const at = source.indexOf(`function ${name}(`);
		return at !== -1 && braceBlock(source, at).includes(".render(");
	}) ?? "";

type Framing = {
	aspect: number;
	fov: number;
	position: [number, number, number];
	target: [number, number, number];
	events: string[];
	sizes: [number, number, unknown][];
	staticPaints: number;
	distance: number;
};

function frameAt(
	width: number | null,
	height: number,
	options: { reduceMotion?: boolean; withRenderer?: boolean } = {},
): Framing {
	const events: string[] = [];
	const sizes: [number, number, unknown][] = [];
	let staticPaints = 0;
	let aspect = Number.NaN;
	let fov = Number.NaN;
	let position: [number, number, number] = [0, 0, 0];
	let target: [number, number, number] = [0, 0, 0];
	const camera = {
		get aspect() {
			return aspect;
		},
		set aspect(value: number) {
			aspect = value;
			events.push("aspect");
		},
		get fov() {
			return fov;
		},
		set fov(value: number) {
			fov = value;
			events.push("fov");
		},
		position: {
			set(x: number, y: number, z: number) {
				position = [x, y, z];
				events.push("position");
			},
		},
		lookAt(x: number, y: number, z: number) {
			target = [x, y, z];
			events.push("lookAt");
		},
		updateProjectionMatrix() {
			events.push("updateProjectionMatrix");
		},
	};
	const renderer = {
		setSize(nextWidth: number, nextHeight: number, updateStyle: unknown) {
			sizes.push([nextWidth, nextHeight, updateStyle]);
			events.push("setSize");
		},
	};
	const provided: Record<string, unknown> = {
		[cameraName]: camera,
		[rendererName]: options.withRenderer === false ? undefined : renderer,
		[hostRefName]: {
			current:
				width === null ? null : { clientWidth: width, clientHeight: height },
		},
	};
	if (motionFlagName) provided[motionFlagName] = options.reduceMotion === true;
	if (staticPaintName)
		provided[staticPaintName] = () => {
			staticPaints += 1;
		};
	const api = liftedResize.instantiate(provided);
	(api[resizeFunction.name] as () => void)();
	const distance = Math.hypot(
		position[0] - target[0],
		position[1] - target[1],
		position[2] - target[2],
	);
	return { aspect, fov, position, target, events, sizes, staticPaints, distance };
}

/** Half the world width the camera shows at the point it looks at. */
function visibleHalfWidth(framing: Framing): number {
	return (
		framing.distance * Math.tan((framing.fov * Math.PI) / 360) * framing.aspect
	);
}

test("hero: the camera and the drawing buffer follow the host box", () => {
	assert.ok(
		cameraName && rendererName && hostRefName,
		`the resize handler must measure the host and drive the camera and renderer: ${resizeFunction.body}`,
	);
	const wide = frameAt(1440, 760);
	assert.ok(
		near(wide.aspect, 1440 / 760, 1e-12),
		`the camera aspect must match the host box, got ${wide.aspect}`,
	);
	assert.deepEqual(
		wide.sizes,
		[[1440, 760, false]],
		"the renderer must be sized from the host, and must not write the canvas style: the ResizeObserver would see its own change and loop",
	);
	assert.equal(
		wide.events[wide.events.length - 2],
		"updateProjectionMatrix",
		`the projection must be rebuilt after the camera is moved and before the resize: ${wide.events.join(" -> ")}`,
	);
	assert.equal(
		wide.events.filter((event) => event === "updateProjectionMatrix").length,
		1,
		"one projection rebuild per resize",
	);

	// A host that has not been laid out yet must not produce a NaN projection.
	const unlaidOut = frameAt(0, 0);
	assert.ok(
		Number.isFinite(unlaidOut.aspect) && unlaidOut.aspect > 0,
		`a zero-sized host must fall back to a usable frame, got aspect ${unlaidOut.aspect}`,
	);
	assert.ok(
		unlaidOut.sizes[0][0] > 0 && unlaidOut.sizes[0][1] > 0,
		`a zero-sized host must not size the drawing buffer to nothing, got ${JSON.stringify(unlaidOut.sizes)}`,
	);

	// Nothing to reframe yet: no throw, no work.
	assert.deepEqual(frameAt(null, 0).sizes, [], "a detached host is skipped");
	assert.deepEqual(
		frameAt(800, 600, { withRenderer: false }).sizes,
		[],
		"a resize before the renderer exists is skipped",
	);
});

test("hero: narrow viewports are reframed instead of cropped", () => {
	const desktop = frameAt(1440, 760);
	const wide = frameAt(1024, 768);
	assert.deepEqual(
		[wide.fov, wide.position],
		[desktop.fov, desktop.position],
		"landscape viewports must keep the authored framing exactly",
	);

	const viewports: [number, number][] = [
		[1440, 760],
		[1180, 820],
		[900, 820],
		[800, 900],
		[600, 900],
		[390, 620],
		[320, 900],
	];
	const framings = viewports.map(([width, height]) => frameAt(width, height));
	for (let index = 1; index < framings.length; index += 1) {
		const previous = framings[index - 1];
		const current = framings[index];
		assert.ok(
			current.aspect < previous.aspect,
			"the sample viewports get narrower",
		);
		assert.ok(
			current.fov >= previous.fov - 1e-9,
			`the field of view must not shrink as the viewport narrows: ${previous.fov} -> ${current.fov} at aspect ${current.aspect.toFixed(3)}`,
		);
		assert.ok(
			current.distance >= previous.distance - 1e-9,
			`the camera must not close in as the viewport narrows: ${previous.distance} -> ${current.distance} at aspect ${current.aspect.toFixed(3)}`,
		);
		assert.deepEqual(
			current.target,
			previous.target,
			"the camera must keep looking at the same point in the factory",
		);
	}
	assert.ok(
		desktop.target[1] > 0,
		`the camera must aim at the deck, not the floor, got ${JSON.stringify(desktop.target)}`,
	);

	// A phone-portrait hero shows meaningfully more than a fixed camera would.
	const phone = framings[framings.length - 2];
	const naive =
		desktop.distance *
		Math.tan((desktop.fov * Math.PI) / 360) *
		phone.aspect;
	assert.ok(
		visibleHalfWidth(phone) > naive * 1.2,
		`a portrait hero must be pulled back and widened, it shows ${visibleHalfWidth(phone).toFixed(2)} against ${naive.toFixed(2)} for an unchanged camera`,
	);

	// And the compensation stays bounded, so the factory never becomes a speck.
	for (let width = 240; width <= 2400; width += 40) {
		const framing = frameAt(width, 900);
		assert.ok(
			framing.fov >= desktop.fov - 1e-9 && framing.fov <= 50,
			`the field of view must stay between the authored ${desktop.fov} and a hard cap, got ${framing.fov} at ${width}x900`,
		);
		assert.ok(
			framing.distance <= desktop.distance * 1.75,
			`the camera must stay near the factory, got ${framing.distance} at ${width}x900`,
		);
	}
	assert.ok(
		/Math\.min\(/.test(resizeFunction.body),
		"the widened field of view must be clamped",
	);
});

test("hero: a resize under reduced motion repaints the frozen frame", () => {
	assert.ok(
		motionFlagName && staticPaintName,
		`the resize handler must know about reduced motion and the static repaint, deps were ${liftedResize.deps.join(", ")}`,
	);
	assert.equal(
		frameAt(900, 700, { reduceMotion: true }).staticPaints,
		1,
		"with no animation loop running, a resize must repaint once or the canvas shows a stale frame",
	);
	assert.equal(
		frameAt(900, 700).staticPaints,
		0,
		"while animating, the loop already paints; the resize must not paint an extra frame",
	);
});

test("hero: the host box is observed, not just the window", () => {
	const observer = source.match(/(\w+)\s*=\s*new ResizeObserver\(\s*(\w+)\s*\)/);
	assert.ok(
		observer,
		"the stage can be resized by layout alone, so a ResizeObserver must reframe it",
	);
	assert.equal(
		observer[2],
		resizeFunction.name,
		`the ResizeObserver must reuse ${resizeFunction.name}, not a second framing path`,
	);
	const observed = source.match(
		new RegExp(`${observer[1]}\\.observe\\((\\w+)\\)`),
	);
	assert.ok(observed, `${observer[1]} must observe an element`);
	assert.equal(
		/host|stage/i.test(observed[1]),
		true,
		`the observer must watch the host element, got ${observed[1]}`,
	);
	assert.ok(
		new RegExp(
			`window\\.addEventListener\\(\\s*"resize",\\s*${resizeFunction.name}\\s*\\)`,
		).test(source),
		"the window resize path must stay, so a device rotation still reframes",
	);
});

/* ------------------------------------------------------------------ *
 * 14. Tone mapping and one bounded shadow.
 * ------------------------------------------------------------------ */

test("hero: the renderer tone maps with Neutral", () => {
	const assignments = [...source.matchAll(/\.toneMapping\s*=\s*([\w.]+)/g)].map(
		(match) => match[1],
	);
	assert.deepEqual(
		assignments,
		["THREE.NeutralToneMapping"],
		"exactly one tone mapping must be set, and it must be Neutral: the hero sits next to flat token-coloured UI, so a filmic curve would drift the palette",
	);
	const assignedAt = source.indexOf(".toneMapping =");
	const renderAt = initializeSource.indexOf(".render(");
	assert.ok(
		assignedAt !== -1 &&
			assignedAt < source.indexOf(initializeSource) + renderAt,
		"tone mapping must be set before the first frame is rendered",
	);
	for (const exposure of [
		...source.matchAll(/toneMappingExposure\s*=\s*([^;]+);/g),
	]) {
		for (const literal of exposure[1].matchAll(/\d+(?:\.\d+)?/g)) {
			const value = Number(literal[0]);
			assert.ok(
				value >= 0.5 && value <= 2,
				`the exposure trim must stay subtle, got ${value}`,
			);
		}
	}
	assert.equal(
		/toneMapping(?:Exposure)?\s*=/.test(animateSource) ||
			/toneMapping(?:Exposure)?\s*=/.test(applyPoseBody),
		false,
		"tone mapping is a setup and theme concern, never a per-frame write",
	);
});

test("hero: exactly one light casts a bounded shadow", () => {
	assert.equal(
		countOf(source, /shadowMap\.enabled\s*=\s*true/g),
		1,
		"shadows must be enabled once, on the one renderer",
	);
	const lights = [
		...source.matchAll(/const (\w+) = new THREE\.(\w*Light)\(/g),
	].map((match) => match[1]);
	const casters = [...source.matchAll(/(\w+)\.castShadow = true/g)]
		.map((match) => match[1])
		.filter((name) => lights.includes(name));
	assert.equal(
		casters.length,
		1,
		`exactly one light may cast shadows in a real-time hero, found ${casters.join(", ") || "none"}`,
	);
	const caster = casters[0];

	const frustum: Record<string, number> = {};
	for (const match of source.matchAll(
		new RegExp(`${caster}\\.shadow\\.camera\\.(\\w+) = (-?[\\d.]+)`, "g"),
	)) {
		frustum[match[1]] = Number(match[2]);
	}
	for (const side of ["left", "right", "top", "bottom", "near", "far"]) {
		assert.ok(
			Number.isFinite(frustum[side]),
			`the shadow camera must bound its ${side} plane, got ${JSON.stringify(frustum)}`,
		);
	}
	assert.ok(
		frustum.right > frustum.left && frustum.top > frustum.bottom,
		`the shadow frustum must be well formed, got ${JSON.stringify(frustum)}`,
	);
	assert.ok(
		frustum.far > frustum.near && frustum.near > 0,
		`the shadow depth range must be positive, got near ${frustum.near} far ${frustum.far}`,
	);

	// Bounded, but still wide enough for the machines it must shadow.
	const halfWidth = (frustum.right - frustum.left) / 2;
	const reach = Math.max(...STATION_X.map(Math.abs));
	assert.ok(
		halfWidth >= reach,
		`the shadow frustum (half width ${halfWidth}) must cover the stations out to ${reach}`,
	);
	assert.ok(
		halfWidth <= 3 * reach,
		`the shadow frustum must stay tight for texel density, half width ${halfWidth} against a ${reach} scene`,
	);
	const placement = source.match(
		new RegExp(`${caster}\\.position\\.set\\(([^)]*)\\)`),
	);
	assert.ok(placement, `${caster} must be placed explicitly`);
	const distance = Math.hypot(
		...placement[1].split(",").map((part) => Number(part.trim())),
	);
	assert.ok(
		frustum.near < distance && frustum.far > distance,
		`the shadow depth range ${frustum.near}..${frustum.far} must straddle the ${distance.toFixed(2)} unit throw from the light to the factory`,
	);

	const mapSize = source.match(
		new RegExp(`${caster}\\.shadow\\.mapSize\\.set\\((\\d+),\\s*(\\d+)\\)`),
	);
	assert.ok(
		mapSize,
		`${caster} must pin its shadow map size instead of taking the default`,
	);
	for (const side of [Number(mapSize[1]), Number(mapSize[2])]) {
		assert.ok(
			side > 0 && (side & (side - 1)) === 0 && side <= 2048,
			`the shadow map must be a power of two no larger than 2048, got ${side}`,
		);
	}
	assert.ok(
		new RegExp(`${caster}\\.shadow\\.bias\\s*=`).test(source),
		"a directional shadow needs a bias, or the boxes stripe themselves",
	);

	const casting = countOf(source, /\w+\.castShadow = true/g) - casters.length;
	const receiving = countOf(source, /\w+\.receiveShadow = true/g);
	assert.ok(
		casting >= 2 && receiving >= 1,
		`shadows must be opted into per mesh, found ${casting} casters and ${receiving} receivers`,
	);
	assert.equal(
		/castShadow|receiveShadow|shadow\./.test(animateSource) ||
			/castShadow|receiveShadow|shadow\./.test(applyPoseBody),
		false,
		"shadow setup happens once, never per frame",
	);
});

/* ------------------------------------------------------------------ *
 * 15. The fallback stays mounted and the stage carries the status.
 * ------------------------------------------------------------------ */

test("hero: the server renders the stage with the fallback already mounted", () => {
	const markup = renderToStaticMarkup(createElement(HeroScene));
	assert.equal(
		markup,
		renderToStaticMarkup(createElement(HeroScene)),
		"the hero must render deterministically on the server",
	);
	assert.match(
		markup,
		/class="hero-scene-stage"/,
		"the stage element must be the host the renderer later fills",
	);
	assert.match(
		markup,
		/data-status="loading"/,
		`the stage must publish its status, and start at loading: ${markup.slice(0, 200)}`,
	);
	assert.match(
		markup,
		/class="hero-scene-fallback"/,
		"the styled fallback must be part of the first paint, not swapped in after a failure",
	);
	// The visual carries exactly one accessible name, on the landing's scene
	// frame, and verify/pages.verify.ts owns it. This layer must not claim a
	// second one, so nothing is asserted about a role here.
	assert.equal(
		/canvas|webgpu|WebGPU scene unavailable/.test(markup),
		false,
		`SSR must not create a canvas or announce a failure it cannot know about: ${markup.slice(0, 200)}`,
	);
});

test("hero: status is the only thing that changes; the fallback is never unmounted", () => {
	assert.match(
		returnedMarkup,
		/data-status=\{status\}/,
		`the stage must expose the state value itself: ${returnedMarkup}`,
	);
	assert.equal(
		countOf(returnedMarkup, /<HeroSceneFallback/g),
		1,
		"one fallback, always rendered",
	);
	assert.equal(
		/\{\s*status[^}]*&&\s*\(?\s*<HeroSceneFallback/.test(returnedMarkup),
		false,
		`the fallback must not be conditionally mounted; toggling it on status makes the hero flash: ${returnedMarkup}`,
	);
	const statuses = source.match(/type HeroSceneStatus =([^;]+);/);
	assert.ok(statuses, "the stage status must be a named union");
	assert.deepEqual(
		[...statuses[1].matchAll(/"(\w+)"/g)].map((match) => match[1]).sort(),
		["fallback", "loading", "ready"],
		"loading, ready and fallback are distinct: a failed init must not look like a slow one",
	);
	assert.ok(
		/useState<HeroSceneStatus>\("loading"\)/.test(source),
		"the stage starts in loading",
	);

	// Every status transition is guarded against an unmounted component.
	for (const match of source.matchAll(/setStatus\("(\w+)"\)/g)) {
		const at = match.index ?? 0;
		assert.match(
			source.slice(Math.max(0, at - 40), at),
			/!cancelled\)\s*$/,
			`setStatus("${match[1]}") must be guarded by !cancelled`,
		);
	}
	const readyAt = initializeSource.indexOf('setStatus("ready")');
	assert.notEqual(readyAt, -1, "a working scene must reach ready");
	assert.ok(
		initializeSource.indexOf("appendChild(") < readyAt,
		"ready may only be announced once the canvas is in the document",
	);
	assert.ok(
		Math.min(
			...["setAnimationLoop(", ".render("]
				.map((marker) => initializeSource.indexOf(marker))
				.filter((index) => index !== -1),
		) < readyAt,
		"ready may only be announced once a frame has been painted, or the fallback is covered by a blank canvas",
	);
	assert.equal(
		countOf(initializeSource, /setStatus\("fallback"\)/g),
		2,
		"both the no-WebGPU path and the failed-init path must land on the fallback status",
	);
	const failure = braceBlock(source, source.indexOf("} catch {") + 8);
	assert.ok(
		/dispose\(\)/.test(failure) && /setStatus\("fallback"\)/.test(failure),
		`a failed init must clean up before falling back: ${failure}`,
	);
});

/**
 * The stage is itself an inset layer now, so "the canvas covers the fallback"
 * only holds while the containing-block chain does: a positioned frame, a
 * stage that fills it, and a stage that positions its own two layers.
 *
 * Which layer wins once they are stacked (z-index, the opacity reveal, the
 * reduced-motion opt-out) is asserted in verify/visual-system.verify.ts.
 */
test("hero: the stage fills a positioned frame and contains both layers", () => {
	const stage = braceBlock(styles, styles.indexOf(".hero-scene-stage {"));
	assert.match(
		stage,
		/position:\s*absolute/,
		".hero-scene-stage must be a layer in the scene frame, and a containing block for the canvas and the fallback it stacks",
	);
	assert.match(
		stage,
		/inset:\s*0/,
		"the stage must fill the frame, so its layers cover exactly the framed box",
	);
	assert.match(
		stage,
		/overflow:\s*hidden/,
		"the canvas is sized from the host box; the stage must clip whatever overshoots it",
	);

	// An absolutely positioned stage insets against its nearest positioned
	// ancestor. Without one it would inset against the viewport and the hero
	// would cover the page.
	const landing = readFileSync(join(repoRoot, "src/routes/index.tsx"), "utf8");
	const mountedAt = landing.search(/<HeroScene\s*\/>/);
	assert.notEqual(mountedAt, -1, "the landing must mount the hero scene");
	const frameClass = [
		...landing.slice(0, mountedAt).matchAll(/className="([^"]*)"/g),
	]
		.flatMap((match) => match[1].split(/\s+/))
		.reverse()
		.find((name) => styles.includes(`.${name} {`));
	assert.ok(
		frameClass,
		"the hero must be mounted inside a frame that src/styles.css owns",
	);
	const frame = braceBlock(styles, styles.indexOf(`.${frameClass} {`));
	assert.match(
		frame,
		/position:\s*(?:relative|absolute|fixed|sticky)/,
		`.${frameClass} wraps the inset stage, so it must be positioned; otherwise the stage insets against the viewport and covers the whole landing: ${frame}`,
	);

	// The canvas joins that stack at runtime, inside the stage.
	assert.ok(
		/\w+Ref\.current/.test(initializeSource),
		"the renderer must measure and mount into the stage host, not the document",
	);
	assert.ok(
		/\w+\.appendChild\(\s*\w+\.domElement\s*\)/.test(initializeSource),
		"the canvas must be appended into the stage after the fallback markup",
	);
	assert.ok(
		/domElement\.setAttribute\("aria-hidden", "true"\)/.test(initializeSource),
		"the canvas is decorative, so it must stay out of the accessibility tree",
	);
});

/* ------------------------------------------------------------------ *
 * 16. The per-frame budget still only moves blocks and the gantry.
 * ------------------------------------------------------------------ */

test("hero: the frame writes nothing but block, signal and carriage state", () => {
	const writes = [
		...applyPoseBody.matchAll(/(?:\b(const|let|var)\s+)?([\w.]+)\s*=[^=]/g),
	]
		.filter((match) => match[1] === undefined)
		.map((match) => match[2]);
	assert.ok(writes.length > 0, "the pose applier must write something");
	for (const write of writes) {
		assert.match(
			write,
			/\.position\.x$|\.value$/,
			`the frame may only move blocks along the line, pulse a signal uniform and ride the carriage; it writes ${write}`,
		);
	}
	assert.ok(
		/\.scale\.setScalar\(/.test(applyPoseBody),
		"the wrap still scales blocks",
	);
	for (const forbidden of [
		/\.position\.[yz]\s*=/,
		/\.intensity\s*=/,
		/\.color\b/,
		/\.fov\s*=/,
		/\.aspect\s*=/,
		/[Ll]ight/,
		/fog/i,
	]) {
		assert.equal(
			forbidden.test(applyPoseBody),
			false,
			`only the takt motion is animated; ${forbidden} must not appear in the pose applier`,
		);
	}
});

test("hero: the loop never reads the stylesheet or re-themes the scene", () => {
	for (const [label, region] of [
		["the animation loop", animateSource],
		["the pose applier", applyPoseBody],
	] as [string, string][]) {
		for (const forbidden of [
			"getComputedStyle",
			tokenReader.name,
			lumaHelper.name,
			themeHandlerName,
			"matchMedia",
			"getPropertyValue",
		]) {
			assert.equal(
				region.includes(forbidden),
				false,
				`${label} must not call ${forbidden}: resolving CSS every frame forces a style recalculation on each animation tick`,
			);
		}
	}
	// The theme refresh may repaint, but only when the loop is stopped.
	const themeBody = handlerBody(themeHandlerName);
	if (themeBody.includes(`${staticPaintName}(`)) {
		assert.match(
			themeBody,
			new RegExp(`if \\(${motionFlagName}\\)[^;]*${staticPaintName}\\(\\)`),
			"a theme change may only force a repaint while the animation loop is parked",
		);
	}
	assert.equal(
		countOf(source, /setAnimationLoop\(\s*\w+\s*\)/g) -
			countOf(source, /setAnimationLoop\(\s*null\s*\)/g),
		1,
		"exactly one callback may drive the render loop",
	);
});

await run("hero-motion");
