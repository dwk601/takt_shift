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
 *
 * The helpers are found by shape (arity + return value), not by name, so a
 * reasonable rename still passes.
 *
 *   npx tsx verify/hero-motion.verify.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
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
		.filter((line) => line.startsWith("src/") && /\.tsx?$/.test(line));
}

await run("hero-motion");
