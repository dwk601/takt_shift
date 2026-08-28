import { useAuth } from "@clerk/tanstack-react-start";
import { useWebMCP } from "@mcp-b/react-webmcp";
import { useEffect, useState } from "react";
import { diffAgainstBaseline } from "../domain/diff";
import { factoryFixture } from "../domain/fixture";
import { computeKpis } from "../domain/kpi";
import type {
	SandboxState,
	Scenario,
	Violation,
	ViolationCode,
} from "../domain/types";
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

const moveOrderInputSchema = {
	type: "object",
	properties: {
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
	required: ["orderId", "machineId", "beforeOrderId"],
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
	return (
		state.scenario ?? {
			id: "committed-view",
			label: "Committed view",
			status: "committed",
			branchedFromRevision: state.revision,
			schedule: state.committed.schedule,
		}
	);
}

function AlwaysTools() {
	useWebMCP({
		name: "list_factory",
		description:
			"Read the static synthetic factory and its committed fixture. Protected orders cannot move; total overtime is capped at 360 minutes.",
		inputSchema: emptyInputSchema,
		execute: () =>
			serialize({
				factory: {
					machines: factoryFixture.machines,
					orders: factoryFixture.orders,
					calendar: factoryFixture.calendar,
				},
				committedRevision: factoryFixture.baseline.number,
				committed: factoryFixture.baseline,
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
				"Read the current schedule or committed view by stable ids. Protected orders cannot move; total overtime is capped at 360 minutes.",
			inputSchema: emptyInputSchema,
			execute: () => {
				const state = getState();
				const scenario = currentScenario(state);
				return serialize({
					status: state.status,
					revision: state.revision,
					scenario: state.scenario,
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
				"Compare the current schedule with the committed revision and return KPI deltas and order changes. Protected orders cannot move; total overtime is capped at 360 minutes.",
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

	return null;
}

function CommittedTools() {
	const { dispatchCommand, getState } = useScenarioStore();

	useWebMCP(
		{
			name: "create_scenario",
			description:
				"Create an isolated draft from the current committed schedule using a scenario id and label. Protected orders cannot move; total overtime is capped at 360 minutes.",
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
		[dispatchCommand, getState],
	);

	return null;
}

function DraftTools() {
	const { dispatchCommand, getState } = useScenarioStore();

	useWebMCP(
		{
			name: "move_order",
			description:
				"Move an order by stable order and machine ids; null beforeOrderId appends. Protected orders cannot move; total overtime is capped at 360 minutes.",
			inputSchema: moveOrderInputSchema,
			execute: async (input) => {
				const orderId = parseString(input.orderId);
				const machineId = parseString(input.machineId);
				const before = parseBeforeOrderId(input.beforeOrderId);
				if (!orderId || !machineId || !before.valid) {
					return rejection(
						"INVALID_INPUT",
						"orderId and machineId must be strings; beforeOrderId must be a string or null.",
					);
				}
				const command: Command = {
					type: "move_order",
					orderId,
					machineId,
					beforeOrderId: before.value,
				};
				return commandResult(await dispatchCommand(command));
			},
		},
		[dispatchCommand, getState],
	);

	useWebMCP(
		{
			name: "optimize_scenario",
			description:
				"Deterministically optimize the draft around protected placements. Protected orders cannot move; total overtime is capped at 360 minutes.",
			inputSchema: emptyInputSchema,
			execute: async () =>
				commandResult(await dispatchCommand({ type: "optimize_scenario" })),
		},
		[dispatchCommand, getState],
	);

	useWebMCP(
		{
			name: "request_review",
			description:
				"Ask for human review of the valid draft. Protected orders cannot move; total overtime is capped at 360 minutes; requesting review is not committing and a human must decide.",
			inputSchema: emptyInputSchema,
			execute: async () =>
				commandResult(await dispatchCommand({ type: "request_review" })),
		},
		[dispatchCommand, getState],
	);

	return null;
}

function AuthenticatedTools() {
	const state = useScenarioSnapshot();

	return (
		<>
			<AuthenticatedReadTools />
			{state.status === "committed" && <CommittedTools />}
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
	const { isLoaded, isSignedIn } = useAuth();
	const ready = useMcpRuntimeReady();
	if (!ready || !isLoaded || !isSignedIn) return null;
	return <AuthenticatedTools />;
}
