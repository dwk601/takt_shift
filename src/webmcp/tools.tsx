import { useWebMCP } from "@mcp-b/react-webmcp";
import { useEffect, useState } from "react";
import { diffAgainstBaseline } from "../domain/diff";
import { factoryFixture } from "../domain/fixture";
import { computeKpis } from "../domain/kpi";
import { activeScenario, asScenario, isStale } from "../domain/selectors";
import {
	MAX_REVISIONS,
	MAX_SCENARIOS,
	type SandboxState,
	type Scenario,
	type Violation,
	type ViolationCode,
} from "../domain/types";
import { authClient } from "../lib/auth-client";
import type { Command } from "../state/commands";
import {
	useScenarioSnapshot,
	useScenarioStore,
} from "../state/scenario-context";
import type { ScenarioDispatchResult } from "../state/scenario-store";

const emptyInputSchema = {
	type: "object",
	properties: {},
	additionalProperties: false,
} as const;

const createScenarioInputSchema = {
	type: "object",
	properties: {
		scenarioId: {
			type: "string",
			description: "Stable id for the isolated scenario.",
		},
		label: {
			type: "string",
			description: "Human-readable scenario label.",
		},
	},
	required: ["scenarioId", "label"],
	additionalProperties: false,
} as const;

const selectScenarioInputSchema = {
	type: "object",
	properties: {
		scenarioId: {
			type: ["string", "null"],
			description: "Stable scenario id to select, or null to deselect.",
		},
	},
	required: ["scenarioId"],
	additionalProperties: false,
} as const;

const moveOrderInputSchema = {
	type: "object",
	properties: {
		scenarioId: {
			type: "string",
			description: "The currently selected scenario id.",
		},
		orderId: {
			type: "string",
			description: "Stable order id, such as DOT-101.",
		},
		machineId: {
			type: "string",
			description: "Stable destination machine id, such as LINE-A.",
		},
		beforeOrderId: {
			type: ["string", "null"],
			description: "Stable order id to insert before, or null to append.",
		},
	},
	required: ["scenarioId", "orderId", "machineId", "beforeOrderId"],
	additionalProperties: false,
} as const;

const scenarioTargetInputSchema = {
	type: "object",
	properties: {
		scenarioId: {
			type: "string",
			description: "The currently selected scenario id.",
		},
	},
	required: ["scenarioId"],
	additionalProperties: false,
} as const;

interface ToolResult<T = unknown> {
	ok: boolean;
	data?: T;
	state?: unknown;
	improved?: boolean;
	boundExhausted?: boolean;
	reason?: string;
	rejections: Violation[];
}

function serialize<T>(value: T): T {
	return JSON.parse(JSON.stringify(value)) as T;
}

function rejection(
	code: ViolationCode,
	message: string,
	orderId?: string,
	machineId?: string,
): ToolResult {
	return serialize({
		ok: false,
		rejections: [
			{
				code,
				...(orderId ? { orderId } : {}),
				...(machineId ? { machineId } : {}),
				message,
			},
		],
	});
}

function commandResult(result: ScenarioDispatchResult): ToolResult {
	if (!result.ok) {
		return serialize({
			ok: false,
			reason: result.reason,
			rejections: "rejections" in result ? result.rejections : [],
		});
	}
	return serialize({
		ok: result.rejections.length === 0,
		state: result.state,
		...(result.improved === undefined ? {} : { improved: result.improved }),
		...(result.boundExhausted === undefined
			? {}
			: { boundExhausted: result.boundExhausted }),
		rejections: result.rejections,
	});
}

function parseString(value: unknown): string | null {
	return typeof value === "string" && value.trim() !== "" ? value : null;
}

function parseBeforeOrderId(
	value: unknown,
): { valid: true; value: string | null } | { valid: false } {
	if (value === null) return { valid: true, value: null };
	const parsed = parseString(value);
	return parsed === null ? { valid: false } : { valid: true, value: parsed };
}

function currentScenario(state: SandboxState): Scenario {
	return activeScenario(state) ?? asScenario(state.committed, state.revision);
}

function AlwaysTools() {
	useWebMCP({
		name: "list_factory",
		description:
			"Read the static synthetic factory catalog. Protected orders cannot move. Overtime is capped at 360 minutes. Requesting review is not committing.",
		inputSchema: emptyInputSchema,
		execute: () =>
			serialize({
				factory: {
					machines: factoryFixture.machines,
					orders: factoryFixture.orders,
					calendar: factoryFixture.calendar,
				},
			}),
	});

	return null;
}

function AuthenticatedReadTools() {
	const { getState } = useScenarioStore();

	useWebMCP(
		{
			name: "get_scenario",
			description:
				"Read the currently selected schedule or committed view by stable ids. Protected orders cannot move. Overtime is capped at 360 minutes. Requesting review is not committing.",
			inputSchema: emptyInputSchema,
			execute: () => {
				const state = getState();
				const scenario = currentScenario(state);
				return serialize({
					status: state.status,
					revision: state.revision,
					activeScenarioId: state.activeScenarioId,
					scenario,
					schedule: scenario.schedule,
				});
			},
		},
		[getState],
	);

	useWebMCP(
		{
			name: "compare_to_baseline",
			description:
				"Compare the current schedule with the committed revision and return KPI deltas and order changes. Protected orders cannot move. Overtime is capped at 360 minutes. Requesting review is not committing.",
			inputSchema: emptyInputSchema,
			execute: () => {
				const state = getState();
				const scenario = currentScenario(state);
				const comparison = diffAgainstBaseline(scenario, state.committed);
				return serialize({
					baselineRevision: state.committed.number,
					currentKpis: computeKpis(scenario.schedule),
					comparison,
				});
			},
		},
		[getState],
	);

	useWebMCP(
		{
			name: "list_scenarios",
			description:
				"List the user's isolated scenarios and the active selection. Protected orders cannot move. Overtime is capped at 360 minutes. Requesting review is not committing.",
			inputSchema: emptyInputSchema,
			execute: () => {
				const state = getState();
				return serialize({
					activeScenarioId: state.activeScenarioId,
					scenarios: state.scenarios.map((scenario) => ({
						id: scenario.id,
						label: scenario.label,
						status: scenario.status,
						branchedFromRevision: scenario.branchedFromRevision,
						stale: isStale(scenario, state),
						placementCount: scenario.schedule.placements.length,
					})),
				});
			},
		},
		[getState],
	);

	useWebMCP(
		{
			name: "list_revisions",
			description:
				"List retained committed revisions with KPI summaries, newest first. Protected orders cannot move. Overtime is capped at 360 minutes. Requesting review is not committing.",
			inputSchema: emptyInputSchema,
			execute: () => {
				const state = getState();
				return serialize({
					currentRevision: state.revision,
					revisions: state.revisions
						.slice()
						.reverse()
						.map((revision) => ({
							number: revision.number,
							current: revision.number === state.revision,
							kpis: computeKpis(revision.schedule),
						})),
					retention: `Only the newest ${MAX_REVISIONS} committed revisions are retained.`,
				});
			},
		},
		[getState],
	);

	return null;
}

function CreateScenarioTool() {
	const { dispatchCommand } = useScenarioStore();

	useWebMCP(
		{
			name: "create_scenario",
			description:
				"Create an isolated draft from the current committed schedule using a scenario id and label. Protected orders cannot move. Overtime is capped at 360 minutes. Requesting review is not committing.",
			inputSchema: createScenarioInputSchema,
			execute: async (input) => {
				const scenarioId = parseString(input.scenarioId);
				const label = parseString(input.label);
				if (!scenarioId || !label) {
					return rejection(
						"INVALID_INPUT",
						"scenarioId and label must be non-empty strings.",
					);
				}
				const command: Command = {
					type: "create_scenario",
					scenarioId,
					label,
				};
				return commandResult(await dispatchCommand(command));
			},
		},
		[dispatchCommand],
	);

	return null;
}

function SelectScenarioTool() {
	const { dispatchCommand } = useScenarioStore();

	useWebMCP(
		{
			name: "select_scenario",
			description:
				"Select an isolated scenario by id; null deselects it and returns the committed view. Protected orders cannot move. Overtime is capped at 360 minutes. Requesting review is not committing.",
			inputSchema: selectScenarioInputSchema,
			execute: async (input) => {
				const scenarioId = input.scenarioId;
				if (scenarioId !== null && !parseString(scenarioId)) {
					return rejection(
						"INVALID_INPUT",
						"scenarioId must be a non-empty string or null.",
					);
				}
				const command: Command = {
					type: "select_scenario",
					scenarioId,
				};
				return commandResult(await dispatchCommand(command));
			},
		},
		[dispatchCommand],
	);

	return null;
}

function DraftTools() {
	const { dispatchCommand } = useScenarioStore();

	useWebMCP(
		{
			name: "move_order",
			description:
				"Move an order in the currently selected scenario; null beforeOrderId appends. The scenarioId must be the currently selected scenario; SCENARIO_NOT_ACTIVE means state moved underneath the caller. Protected orders cannot move. Overtime is capped at 360 minutes. Requesting review is not committing.",
			inputSchema: moveOrderInputSchema,
			execute: async (input) => {
				const scenarioId = parseString(input.scenarioId);
				const orderId = parseString(input.orderId);
				const machineId = parseString(input.machineId);
				const before = parseBeforeOrderId(input.beforeOrderId);
				if (!scenarioId || !orderId || !machineId || !before.valid) {
					return rejection(
						"INVALID_INPUT",
						"scenarioId, orderId, and machineId must be strings; beforeOrderId must be a string or null.",
					);
				}
				const command: Command = {
					type: "move_order",
					scenarioId,
					orderId,
					machineId,
					beforeOrderId: before.value,
				};
				return commandResult(await dispatchCommand(command));
			},
		},
		[dispatchCommand],
	);

	useWebMCP(
		{
			name: "optimize_scenario",
			description:
				"Deterministically optimize the currently selected draft. The scenarioId must be the currently selected scenario; SCENARIO_NOT_ACTIVE means state moved underneath the caller. Protected orders cannot move. Overtime is capped at 360 minutes. Requesting review is not committing.",
			inputSchema: scenarioTargetInputSchema,
			execute: async (input) => {
				const scenarioId = parseString(input.scenarioId);
				if (!scenarioId) {
					return rejection(
						"INVALID_INPUT",
						"scenarioId must be a non-empty string.",
					);
				}
				return commandResult(
					await dispatchCommand({ type: "optimize_scenario", scenarioId }),
				);
			},
		},
		[dispatchCommand],
	);

	useWebMCP(
		{
			name: "request_review",
			description:
				"Request human review for the currently selected valid draft. The scenarioId must be the currently selected scenario; SCENARIO_NOT_ACTIVE means state moved underneath the caller. Protected orders cannot move. Overtime is capped at 360 minutes. Requesting review is not committing.",
			inputSchema: scenarioTargetInputSchema,
			execute: async (input) => {
				const scenarioId = parseString(input.scenarioId);
				if (!scenarioId) {
					return rejection(
						"INVALID_INPUT",
						"scenarioId must be a non-empty string.",
					);
				}
				return commandResult(
					await dispatchCommand({ type: "request_review", scenarioId }),
				);
			},
		},
		[dispatchCommand],
	);

	return null;
}

function AuthenticatedTools() {
	const state = useScenarioSnapshot();

	return (
		<>
			<AuthenticatedReadTools />
			{state.status !== "in_review" &&
				state.scenarios.length < MAX_SCENARIOS && <CreateScenarioTool />}
			{state.status !== "in_review" && state.scenarios.length > 0 && (
				<SelectScenarioTool />
			)}
			{state.status === "draft" && <DraftTools />}
		</>
	);
}

function useMcpRuntimeReady(): boolean {
	const [ready, setReady] = useState(false);

	useEffect(() => {
		let active = true;
		void import("@mcp-b/global").then(() => {
			if (active) setReady(true);
		});
		return () => {
			active = false;
		};
	}, []);

	return ready;
}

export function WebMcpBootstrap() {
	const ready = useMcpRuntimeReady();
	if (!ready) return null;
	return <AlwaysTools />;
}

export function AuthenticatedWebMcpBootstrap() {
	const { isPending, data } = authClient.useSession();
	const ready = useMcpRuntimeReady();
	if (!ready || isPending || !data) return null;
	return <AuthenticatedTools />;
}
