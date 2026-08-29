import assert from "node:assert/strict";
import { createInitialState } from "#/domain/fixture";
import { isStale } from "#/domain/selectors";
import { MAX_REVISIONS, MAX_SCENARIOS } from "#/domain/types";
import type { SandboxState } from "#/domain/types";
import type { Command } from "#/state/commands";
import { reducer } from "#/state/reducer";
import { createScenarioStore } from "#/state/scenario-store";
import { run, test } from "./harness";
import {
	baselinePlacements,
	clone,
	codes,
	committedState as fixtureCommittedState,
	draftScenario,
	draftState as fixtureDraftState,
	scheduleOf,
	withPlacement,
} from "./support";

const CREATE: Command = {
	type: "create_scenario",
	scenarioId: "sandbox-1",
	label: "Verify scenario",
};
const MOVE: Command = {
	type: "move_order",
	scenarioId: "sandbox-1",
	orderId: "DOT-101",
	machineId: "LINE-B",
	beforeOrderId: null,
};
const OPTIMIZE: Command = {
	type: "optimize_scenario",
	scenarioId: "sandbox-1",
};
const REQUEST: Command = {
	type: "request_review",
	scenarioId: "sandbox-1",
};
const SELECT: Command = {
	type: "select_scenario",
	scenarioId: "sandbox-1",
};
const RENAME: Command = {
	type: "rename_scenario",
	scenarioId: "sandbox-1",
	label: "Renamed",
};
const DELETE: Command = {
	type: "delete_scenario",
	scenarioId: "sandbox-1",
};
const REJECT: Command = { type: "reject_review" };
const APPROVE: Command = { type: "approve_and_commit" };
const RESET: Command = { type: "reset_sandbox" };

function committedState(): SandboxState {
	return createInitialState();
}

function draftState(): SandboxState {
	return reducer(committedState(), CREATE).state;
}

function inReviewState(): SandboxState {
	return reducer(draftState(), REQUEST).state;
}

test("reducer: replaying a command against the same state gives the same result", () => {
	for (const command of [CREATE, RESET] as Command[]) {
		assert.deepEqual(
			reducer(committedState(), command),
			reducer(committedState(), command),
		);
	}
	for (const command of [MOVE, OPTIMIZE, REQUEST] as Command[]) {
		assert.deepEqual(
			reducer(draftState(), command),
			reducer(draftState(), command),
		);
	}
	for (const command of [REJECT, APPROVE] as Command[]) {
		assert.deepEqual(
			reducer(inReviewState(), command),
			reducer(inReviewState(), command),
		);
	}
});

test("reducer: does not mutate the state it is given", () => {
	const state = draftState();
	const snapshot = JSON.stringify(state);
	reducer(state, OPTIMIZE);
	reducer(state, MOVE);
	reducer(state, REQUEST);
	reducer(state, APPROVE);
	assert.equal(JSON.stringify(state), snapshot);
});

test("reducer: illegal-in-status from committed leaves state unchanged", () => {
	for (const command of [MOVE, OPTIMIZE, REQUEST, REJECT, APPROVE] as Command[]) {
		const state = committedState();
		const result = reducer(state, command);
		assert.equal(result.state, state, `${command.type} returns the same state`);
		assert.deepEqual(
			codes(result.rejections),
			["ILLEGAL_IN_STATUS"],
			`${command.type} from committed is ILLEGAL_IN_STATUS`,
		);
	}
});

test("reducer: illegal-in-status from draft leaves state unchanged", () => {
	for (const command of [REJECT, APPROVE] as Command[]) {
		const state = draftState();
		const result = reducer(state, command);
		assert.equal(result.state, state, `${command.type} returns the same state`);
		assert.deepEqual(
			codes(result.rejections),
			["ILLEGAL_IN_STATUS"],
			`${command.type} from draft is ILLEGAL_IN_STATUS`,
		);
	}
});

test("reducer: illegal-in-status from in_review leaves state unchanged", () => {
	for (const command of [CREATE, MOVE, OPTIMIZE, REQUEST] as Command[]) {
		const state = inReviewState();
		const result = reducer(state, command);
		assert.equal(result.state, state, `${command.type} returns the same state`);
		assert.deepEqual(
			codes(result.rejections),
			["ILLEGAL_IN_STATUS"],
			`${command.type} from in_review is ILLEGAL_IN_STATUS`,
		);
	}
});

test("reducer: every scenario CRUD command is refused while in_review", () => {
	const crud: Command[] = [
		CREATE,
		{ type: "create_scenario", scenarioId: "sandbox-9", label: "Nine" },
		SELECT,
		{ type: "select_scenario", scenarioId: null },
		RENAME,
		DELETE,
	];
	for (const command of crud) {
		const state = inReviewState();
		const result = reducer(state, command);
		assert.equal(result.state, state, `${command.type} returns the same state`);
		assert.deepEqual(
			codes(result.rejections),
			["ILLEGAL_IN_STATUS"],
			`${command.type} from in_review is ILLEGAL_IN_STATUS`,
		);
		assert.equal(state.scenarios.length, 1, "no scenario was added or removed");
		assert.equal(state.activeScenarioId, "sandbox-1");
	}
});

test("reducer: scenarios can be created up to the limit, then refused", () => {
	let state = committedState();
	for (let index = 0; index < MAX_SCENARIOS; index += 1) {
		const result = reducer(state, {
			type: "create_scenario",
			scenarioId: `sandbox-${index + 1}`,
			label: `Scenario ${index + 1}`,
		});
		assert.deepEqual(
			result.rejections,
			[],
			`creating scenario ${index + 1} must succeed`,
		);
		state = result.state;
		assert.equal(state.scenarios.length, index + 1);
		assert.equal(state.activeScenarioId, `sandbox-${index + 1}`);
	}

	const overflow = reducer(state, {
		type: "create_scenario",
		scenarioId: "sandbox-overflow",
		label: "One too many",
	});
	assert.deepEqual(codes(overflow.rejections), ["SCENARIO_LIMIT_REACHED"]);
	assert.equal(overflow.state, state, "the refused create changes nothing");
	assert.equal(state.scenarios.length, MAX_SCENARIOS);
});

test("reducer: a duplicate scenario id is INVALID_INPUT", () => {
	const state = draftState();
	const result = reducer(state, {
		type: "create_scenario",
		scenarioId: "sandbox-1",
		label: "Different label, same id",
	});
	assert.deepEqual(codes(result.rejections), ["INVALID_INPUT"]);
	assert.equal(result.state, state, "state is unchanged");
	assert.equal(result.state.scenarios.length, 1);
	assert.equal(result.state.scenarios[0]?.label, "Verify scenario");
});

test("reducer: select, rename and delete of an unknown id are UNKNOWN_SCENARIO", () => {
	const commands: Command[] = [
		{ type: "select_scenario", scenarioId: "ghost" },
		{ type: "rename_scenario", scenarioId: "ghost", label: "Ghost" },
		{ type: "delete_scenario", scenarioId: "ghost" },
	];
	for (const state of [committedState(), draftState()]) {
		for (const command of commands) {
			const result = reducer(state, command);
			assert.deepEqual(
				codes(result.rejections),
				["UNKNOWN_SCENARIO"],
				`${command.type} on a missing id is UNKNOWN_SCENARIO`,
			);
			assert.equal(
				result.state,
				state,
				`${command.type} on a missing id changes nothing`,
			);
		}
	}
});

test("reducer: naming a non-active scenario is SCENARIO_NOT_ACTIVE", () => {
	let state = committedState();
	state = reducer(state, CREATE).state;
	state = reducer(state, {
		type: "create_scenario",
		scenarioId: "sandbox-2",
		label: "Second",
	}).state;
	assert.equal(state.activeScenarioId, "sandbox-2");

	for (const command of [MOVE, OPTIMIZE, REQUEST] as Command[]) {
		const result = reducer(state, command);
		assert.deepEqual(
			codes(result.rejections),
			["SCENARIO_NOT_ACTIVE"],
			`${command.type} against a non-active scenario is SCENARIO_NOT_ACTIVE`,
		);
		assert.equal(
			result.state,
			state,
			`${command.type} against a non-active scenario changes nothing`,
		);
		assert.equal(result.improved, undefined);
	}
});

test("reducer: deleting the active scenario clears the selection", () => {
	let state = committedState();
	state = reducer(state, CREATE).state;
	state = reducer(state, {
		type: "create_scenario",
		scenarioId: "sandbox-2",
		label: "Second",
	}).state;
	assert.equal(state.activeScenarioId, "sandbox-2");

	const other = reducer(state, DELETE);
	assert.deepEqual(other.rejections, []);
	assert.equal(
		other.state.activeScenarioId,
		"sandbox-2",
		"deleting an inactive scenario keeps the selection",
	);
	assert.deepEqual(
		other.state.scenarios.map((scenario) => scenario.id),
		["sandbox-2"],
	);
	assert.equal(other.state.status, "draft");

	const active = reducer(state, {
		type: "delete_scenario",
		scenarioId: "sandbox-2",
	});
	assert.deepEqual(active.rejections, []);
	assert.equal(active.state.activeScenarioId, null);
	assert.deepEqual(
		active.state.scenarios.map((scenario) => scenario.id),
		["sandbox-1"],
	);
	assert.equal(
		active.state.status,
		"committed",
		"no active scenario means the sandbox is back to the committed view",
	);
});

test("reducer: rename changes only the label of the named scenario", () => {
	const state = draftState();
	const before = state.scenarios[0];
	assert.ok(before);
	const result = reducer(state, RENAME);
	assert.deepEqual(result.rejections, []);
	const after = result.state.scenarios[0];
	assert.ok(after);
	assert.equal(after.label, "Renamed");
	assert.deepEqual({ ...after, label: before.label }, before);
	assert.deepEqual(result.state.committed, state.committed);
	assert.equal(result.state.revision, state.revision);
});

test("reducer: the support helpers describe the shape the reducer produces", () => {
	assert.deepEqual(
		fixtureCommittedState(),
		committedState(),
		"the hand-written committed state matches createInitialState()",
	);
	const drafted = draftState();
	const scenario = drafted.scenarios[0];
	assert.ok(scenario);
	assert.deepEqual(
		drafted,
		fixtureDraftState(scenario.schedule),
		"the hand-written draft state matches what create_scenario returns",
	);
});

test("reducer: create_scenario branches from the committed revision", () => {
	const state = committedState();
	const result = reducer(state, CREATE);
	assert.equal(result.state.status, "draft");
	assert.deepEqual(result.rejections, []);
	const scenario = result.state.scenarios[0];
	assert.ok(scenario, "a scenario exists");
	assert.equal(scenario.id, "sandbox-1");
	assert.equal(scenario.label, "Verify scenario");
	assert.equal(scenario.status, "draft");
	assert.equal(scenario.branchedFromRevision, state.revision);
	assert.deepEqual(scenario.schedule, state.committed.schedule);
	assert.notEqual(
		scenario.schedule,
		result.state.committed.schedule,
		"the draft schedule is a clone, not an alias",
	);
	assert.equal(result.state.revision, 1);
});

test("reducer: move_order and optimize_scenario stay in draft", () => {
	const moved = reducer(draftState(), MOVE);
	assert.equal(moved.state.status, "draft");
	assert.deepEqual(moved.rejections, []);
	assert.notDeepEqual(
		moved.state.scenarios[0]?.schedule,
		draftState().scenarios[0]?.schedule,
	);

	const optimized = reducer(draftState(), OPTIMIZE);
	assert.equal(optimized.state.status, "draft");
	assert.equal(optimized.state.revision, 1);
});

test("reducer: optimize_scenario surfaces improved and boundExhausted", () => {
	const improvedResult = reducer(draftState(), OPTIMIZE);
	assert.equal(improvedResult.improved, true);
	assert.equal(typeof improvedResult.boundExhausted, "boolean");
	assert.equal(improvedResult.boundExhausted, false);
	assert.deepEqual(improvedResult.rejections, []);

	const optimized = improvedResult.state;
	const secondPass = reducer(optimized, OPTIMIZE);
	assert.equal(
		secondPass.improved,
		false,
		"a no-op optimize still reports improved: false",
	);
	assert.equal(typeof secondPass.boundExhausted, "boolean");
	assert.equal(secondPass.state, optimized, "state is unchanged");
});

test("reducer: only optimize_scenario carries the optimizer signals", () => {
	const cases: { state: SandboxState; command: Command }[] = [
		{ state: committedState(), command: CREATE },
		{ state: committedState(), command: OPTIMIZE },
		{ state: draftState(), command: MOVE },
		{ state: draftState(), command: REQUEST },
		{ state: inReviewState(), command: REJECT },
		{ state: inReviewState(), command: APPROVE },
		{ state: draftState(), command: RESET },
	];
	for (const { state, command } of cases) {
		const result = reducer(state, command);
		assert.equal(
			result.improved,
			undefined,
			`${command.type} from ${state.status} must not report improved`,
		);
		assert.equal(
			result.boundExhausted,
			undefined,
			`${command.type} from ${state.status} must not report boundExhausted`,
		);
	}
});

test("reducer: a rejected move_order leaves state unchanged with violations", () => {
	const state = draftState();
	const result = reducer(state, {
		type: "move_order",
		scenarioId: "sandbox-1",
		orderId: "DOT-104",
		machineId: "LINE-A",
		beforeOrderId: null,
	});
	assert.equal(result.state, state);
	assert.ok(
		result.rejections.some(
			(violation) => violation.code === "PROTECTED_ORDER_MOVED",
		),
		`expected PROTECTED_ORDER_MOVED, got ${JSON.stringify(codes(result.rejections))}`,
	);
});

test("reducer: request_review on a valid schedule moves to in_review", () => {
	const result = reducer(draftState(), REQUEST);
	assert.equal(result.state.status, "in_review");
	assert.equal(result.state.scenarios[0]?.status, "in_review");
	assert.deepEqual(result.rejections, []);
	assert.equal(result.state.revision, 1);
});

test("reducer: request_review on an invalid schedule stays draft", () => {
	const state: SandboxState = {
		...committedState(),
		status: "draft",
		scenarios: [
			draftScenario(
				scheduleOf(
					withPlacement(baselinePlacements(), "DOT-101", {
						startMinute: 940,
						endMinute: 1000,
					}),
				),
			),
		],
		activeScenarioId: "sandbox-1",
	};
	const result = reducer(state, REQUEST);
	assert.equal(result.state.status, "draft");
	assert.equal(result.state.scenarios[0]?.status, "draft");
	assert.equal(result.state, state, "state is unchanged");
	assert.ok(
		result.rejections.some(
			(violation) => violation.code === "OVERTIME_CAP_EXCEEDED",
		),
		`expected OVERTIME_CAP_EXCEEDED, got ${JSON.stringify(codes(result.rejections))}`,
	);
});

test("reducer: approve_and_commit increments the revision by exactly 1", () => {
	const state = inReviewState();
	const result = reducer(state, APPROVE);
	assert.deepEqual(result.rejections, []);
	assert.equal(result.state.status, "committed");
	assert.equal(result.state.revision, state.revision + 1);
	assert.equal(result.state.revision, 2);
	assert.equal(result.state.committed.number, 2);
	assert.deepEqual(result.state.scenarios, []);
	assert.deepEqual(result.state.committed.schedule, state.scenarios[0]?.schedule);
});

test("reducer: a commit appends a revision and keeps the other drafts", () => {
	let state = committedState();
	state = reducer(state, CREATE).state;
	state = reducer(state, {
		type: "create_scenario",
		scenarioId: "sandbox-2",
		label: "Second",
	}).state;
	state = reducer(state, SELECT).state;
	state = reducer(state, MOVE).state;
	state = reducer(state, REQUEST).state;
	assert.equal(state.status, "in_review");
	const reviewed = state.scenarios.find(
		(scenario) => scenario.id === "sandbox-1",
	);
	const untouched = state.scenarios.find(
		(scenario) => scenario.id === "sandbox-2",
	);
	assert.ok(reviewed && untouched);

	const result = reducer(state, APPROVE);
	assert.deepEqual(result.rejections, []);
	const next = result.state;

	assert.deepEqual(
		next.revisions.map((revision) => revision.number),
		[1, 2],
		"the commit appends exactly one revision",
	);
	assert.deepEqual(next.revisions[1]?.schedule, reviewed.schedule);
	assert.deepEqual(next.revisions[0], state.revisions[0]);
	assert.deepEqual(next.committed, next.revisions[1]);

	assert.deepEqual(
		next.scenarios.map((scenario) => scenario.id),
		["sandbox-2"],
		"only the reviewed scenario is removed",
	);
	assert.deepEqual(next.scenarios[0], untouched, "the other draft is intact");
	assert.equal(
		isStale(untouched, next),
		true,
		"a draft branched from the old revision is now stale",
	);
	assert.equal(isStale(untouched, state), false);
	assert.equal(next.activeScenarioId, null);
	assert.equal(next.status, "committed");
});

test("reducer: revision history trims to the newest 25", () => {
	let state = committedState();
	const commits = MAX_REVISIONS + 4;
	for (let index = 0; index < commits; index += 1) {
		const scenarioId = `sandbox-${index + 1}`;
		state = reducer(state, {
			type: "create_scenario",
			scenarioId,
			label: `Pass ${index + 1}`,
		}).state;
		state = reducer(state, { type: "request_review", scenarioId }).state;
		const committed = reducer(state, APPROVE);
		assert.deepEqual(
			committed.rejections,
			[],
			`commit ${index + 1} must succeed`,
		);
		state = committed.state;
		assert.ok(
			state.revisions.length <= MAX_REVISIONS,
			`retention must never exceed ${MAX_REVISIONS}`,
		);
	}

	assert.equal(state.revision, commits + 1);
	assert.equal(state.revisions.length, MAX_REVISIONS);
	assert.deepEqual(
		state.revisions.map((revision) => revision.number),
		Array.from(
			{ length: MAX_REVISIONS },
			(_unused, index) => state.revision - MAX_REVISIONS + 1 + index,
		),
		"the newest revisions are kept and the oldest are dropped",
	);
	const newest = state.revisions[state.revisions.length - 1];
	assert.ok(newest);
	assert.deepEqual(
		state.committed,
		newest,
		"committed deep-equals the last retained revision",
	);
	assert.notEqual(
		state.committed,
		newest,
		"committed must be a clone, never the same object as the retained revision",
	);
	assert.notEqual(state.committed.schedule, newest.schedule);
	assert.notEqual(
		state.committed.schedule.placements,
		newest.schedule.placements,
	);
});

test("reducer: approve_and_commit is the sole writer of revision", () => {
	const cases: { state: SandboxState; command: Command }[] = [
		{ state: committedState(), command: CREATE },
		{ state: committedState(), command: MOVE },
		{ state: committedState(), command: APPROVE },
		{ state: committedState(), command: RESET },
		{ state: draftState(), command: MOVE },
		{ state: draftState(), command: OPTIMIZE },
		{ state: draftState(), command: REQUEST },
		{ state: draftState(), command: APPROVE },
		{ state: inReviewState(), command: REJECT },
		{ state: inReviewState(), command: RESET },
	];
	for (const { state, command } of cases) {
		const result = reducer(state, command);
		assert.equal(
			result.state.revision,
			state.revision,
			`${command.type} from ${state.status} must not change the revision`,
		);
	}
});

test("reducer: two commits increment the revision once each", () => {
	let state = createInitialState();
	for (const expected of [2, 3]) {
		state = reducer(state, CREATE).state;
		state = reducer(state, REQUEST).state;
		state = reducer(state, APPROVE).state;
		assert.equal(state.revision, expected);
		assert.equal(state.committed.number, expected);
	}
});

test("reducer: reject_review leaves the baseline and revision untouched", () => {
	const state = inReviewState();
	const committedBefore = clone(state.committed);
	const result = reducer(state, { type: "reject_review", reason: "not yet" });
	assert.equal(result.state.status, "draft");
	assert.equal(result.state.scenarios[0]?.status, "draft");
	assert.equal(result.state.revision, state.revision);
	assert.deepEqual(result.state.committed, committedBefore);
	assert.deepEqual(
		result.state.scenarios[0]?.schedule,
		state.scenarios[0]?.schedule,
		"the draft schedule survives a rejection",
	);
	assert.deepEqual(result.rejections, []);
});

test("reducer: the reject reason is not persisted in state", () => {
	const withReason = reducer(inReviewState(), {
		type: "reject_review",
		reason: "secret-reason-token",
	}).state;
	assert.equal(
		JSON.stringify(withReason).includes("secret-reason-token"),
		false,
		"reject reasons must not be stored on state",
	);
	assert.deepEqual(withReason, reducer(inReviewState(), REJECT).state);
});

test("reducer: reset_sandbox is legal from every status", () => {
	for (const state of [committedState(), draftState(), inReviewState()]) {
		const result = reducer(state, RESET);
		assert.deepEqual(result.rejections, []);
		assert.deepEqual(result.state, createInitialState());
	}
});

test("reducer: reset_sandbox deep-equals createInitialState() after a commit", () => {
	let state = createInitialState();
	state = reducer(state, CREATE).state;
	state = reducer(state, OPTIMIZE).state;
	state = reducer(state, REQUEST).state;
	state = reducer(state, APPROVE).state;
	assert.equal(state.revision, 2);
	state = reducer(state, {
		type: "create_scenario",
		scenarioId: "sandbox-2",
		label: "Left over",
	}).state;
	assert.equal(state.scenarios.length, 1);
	assert.equal(state.revisions.length, 2);

	const reset = reducer(state, RESET).state;
	assert.deepEqual(reset, createInitialState());
	assert.equal(reset.revision, 1);
	assert.equal(reset.status, "committed");
	assert.deepEqual(reset.scenarios, [], "reset empties the scenario list");
	assert.deepEqual(
		reset.revisions,
		[createInitialState().committed],
		"reset restores the revision history to the baseline alone",
	);
	assert.equal(reset.activeScenarioId, null);
	assert.notEqual(
		reset.committed.schedule,
		createInitialState().committed.schedule,
	);
});

test("reducer: commands read the catalog off state, not the fixture", () => {
	const state = draftState();
	const dot101 = state.catalog.orders.find((order) => order.id === "DOT-101");
	assert.ok(dot101);
	dot101.durationMinutes = 15;

	const result = reducer(state, MOVE);
	assert.deepEqual(result.rejections, []);
	const scenario = result.state.scenarios[0];
	assert.ok(scenario);
	const moved = scenario.schedule.placements.find(
		(placement) => placement.orderId === "DOT-101",
	);
	assert.ok(moved);
	assert.equal(moved.machineId, "LINE-B");
	assert.equal(
		moved.endMinute - moved.startMinute,
		15,
		"the move is timed from state.catalog, not the frozen fixture",
	);
	assert.deepEqual(
		result.state.catalog,
		state.catalog,
		"a move never rewrites the catalog",
	);
});

test("reducer: reset_sandbox restores the seed catalog", () => {
	const state = draftState();
	state.catalog.orders = state.catalog.orders.filter(
		(order) => order.id !== "DOT-110",
	);
	state.catalog.calendar.shiftEndMinute = 60;
	const reset = reducer(state, RESET).state;
	assert.deepEqual(reset.catalog, createInitialState().catalog);
	assert.deepEqual(reset, createInitialState());
});

test("reducer: no KPI or diff values are stored on state", () => {
	let state = createInitialState();
	state = reducer(state, CREATE).state;
	state = reducer(state, OPTIMIZE).state;
	state = reducer(state, REQUEST).state;
	const serialized = JSON.stringify(state);
	for (const forbidden of [
		"makespanMinutes",
		"overtimeMinutes",
		"paintChanges",
		"lateOrders",
		"onTimeOrders",
		"kpis",
		"diff",
		"changes",
	]) {
		assert.equal(
			serialized.includes(forbidden),
			false,
			`state must not carry derived field ${forbidden}`,
		);
	}
	assert.deepEqual(Object.keys(state).sort(), [
		"activeScenarioId",
		"catalog",
		"committed",
		"revision",
		"revisions",
		"scenarios",
		"status",
	]);
});

test("reducer: a full two-cycle flow replays identically", () => {
	const script: Command[] = [
		CREATE,
		MOVE,
		OPTIMIZE,
		REQUEST,
		REJECT,
		REQUEST,
		APPROVE,
		{ type: "create_scenario", scenarioId: "sandbox-2", label: "Second pass" },
		{ type: "optimize_scenario", scenarioId: "sandbox-2" },
		{ type: "request_review", scenarioId: "sandbox-2" },
		APPROVE,
	];
	const replay = (): { state: SandboxState; log: string[] } => {
		let state = createInitialState();
		const log: string[] = [];
		for (const command of script) {
			const result = reducer(state, command);
			state = result.state;
			log.push(`${command.type}:${state.status}:${state.revision}:${JSON.stringify(codes(result.rejections))}`);
		}
		return { state, log };
	};
	const first = replay();
	const second = replay();
	assert.deepEqual(first, second);
	assert.equal(first.state.status, "committed");
	assert.equal(first.state.revision, 3);
	assert.deepEqual(first.state.scenarios, []);
	assert.deepEqual(
		first.log.filter((entry) => entry.includes("ILLEGAL_IN_STATUS")),
		[],
		"every command in the happy-path script is legal",
	);
});

test("reducer: state stays JSON-serializable plain data", () => {
	let state = createInitialState();
	for (const command of [CREATE, OPTIMIZE, REQUEST, APPROVE] as Command[]) {
		state = reducer(state, command).state;
		assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
	}
});

function testStore(): ReturnType<typeof createScenarioStore> {
	let serverState = createInitialState();
	return createScenarioStore(serverState, async (command) => {
		const result = reducer(serverState, command);
		if (result.rejections.length === 0) serverState = result.state;
		return { ok: true, ...result };
	});
}

test("store: dispatchCommand returns that command's own result and notifies", async () => {
	const store = testStore();
	let notifications = 0;
	const unsubscribe = store.subscribe(() => {
		notifications += 1;
	});

	const created = await store.dispatchCommand(CREATE);
	assert.equal(created.ok, true);
	if (!created.ok) return;
	assert.deepEqual(created.rejections, []);
	assert.equal(created.state.status, "draft");
	assert.equal(store.getState(), created.state);

	const optimized = await store.dispatchCommand(OPTIMIZE);
	assert.equal(optimized.ok, true);
	if (!optimized.ok) return;
	assert.equal(optimized.improved, true, "the store passes improved through");
	assert.equal(typeof optimized.boundExhausted, "boolean");

	const rejected = await store.dispatchCommand(CREATE);
	assert.equal(rejected.ok, true);
	if (!rejected.ok) return;
	assert.deepEqual(codes(rejected.rejections), ["INVALID_INPUT"]);
	assert.equal(store.getState().status, "draft");
	assert.equal(store.getState().scenarios.length, 1);
	assert.equal(rejected.improved, undefined);
	assert.equal(notifications, 3);

	unsubscribe();
	await store.dispatchCommand(RESET);
	assert.equal(notifications, 3, "unsubscribed listeners stop firing");
	assert.deepEqual(store.getState(), createInitialState());
});

test("store: instances are independent, not a module-global singleton", async () => {
	const first = testStore();
	const second = testStore();
	await first.dispatchCommand(CREATE);
	assert.equal(first.getState().status, "draft");
	assert.equal(second.getState().status, "committed");
	assert.notEqual(first.getState(), second.getState());
});

await run("reducer");
