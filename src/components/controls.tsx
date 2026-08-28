import { useState } from "react";
import {
	useScenarioSnapshot,
	useScenarioStore,
} from "../state/scenario-context";
import type { ScenarioDispatchResult } from "../state/scenario-store";

interface ControlsProps {
	onCommandResult: (result: ScenarioDispatchResult) => void;
}

const buttonBaseClass =
	"rounded border px-4 py-2.5 text-sm font-semibold outline-hidden focus-visible:ring-2 focus-visible:ring-accent active:translate-y-px ui-transition disabled:cursor-not-allowed disabled:opacity-45";
const primaryButtonClass = `${buttonBaseClass} border-accent bg-accent text-accent-fg hover:bg-accent/90`;
const secondaryButtonClass = `${buttonBaseClass} border-line bg-surface text-fg hover:bg-surface-raised`;
const quietButtonClass = `${buttonBaseClass} border-transparent bg-transparent text-fg-muted hover:bg-surface-raised hover:text-fg`;

export function Controls({ onCommandResult }: ControlsProps) {
	const state = useScenarioSnapshot();
	const { dispatchCommand } = useScenarioStore();
	const [scenarioId, setScenarioId] = useState("sandbox-1");
	const [label, setLabel] = useState("Balanced paint run");
	const createScenarioClass =
		state.status === "committed" ? primaryButtonClass : quietButtonClass;
	const resetScenarioClass =
		state.status === "committed" ? secondaryButtonClass : quietButtonClass;
	const optimizeScenarioClass =
		state.status === "draft" ? primaryButtonClass : quietButtonClass;
	const requestReviewClass =
		state.status === "draft" ? secondaryButtonClass : quietButtonClass;
	const rejectReviewClass =
		state.status === "in_review" ? secondaryButtonClass : quietButtonClass;

	async function dispatch(command: Parameters<typeof dispatchCommand>[0]) {
		onCommandResult(await dispatchCommand(command));
	}

	return (
		<section className="rounded border border-line bg-surface p-5 sm:p-6">
			<div>
				<h2 className="text-xl font-semibold text-fg">Operate deliberately</h2>
				<p className="mt-2 max-w-2xl text-sm leading-6 text-fg-muted">
					Every edit is a replayable command. Review is a handoff; only the
					human approval action changes the committed revision.
				</p>
			</div>

			<div className="mt-5 grid grid-cols-1 gap-3 lg:grid-cols-[1fr_1fr_auto_auto] lg:items-end">
				<label className="text-xs font-semibold uppercase tracking-[0.08em] text-fg-muted">
					Scenario id
					<input
						className="mt-1 block w-full rounded border border-line bg-surface px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-fg outline-hidden focus-visible:ring-2 focus-visible:ring-accent ui-transition"
						disabled={state.status !== "committed"}
						value={scenarioId}
						onChange={(event) => setScenarioId(event.target.value)}
					/>
				</label>
				<label className="text-xs font-semibold uppercase tracking-[0.08em] text-fg-muted">
					Label
					<input
						className="mt-1 block w-full rounded border border-line bg-surface px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-fg outline-hidden focus-visible:ring-2 focus-visible:ring-accent ui-transition"
						disabled={state.status !== "committed"}
						value={label}
						onChange={(event) => setLabel(event.target.value)}
					/>
				</label>
				<button
					className={createScenarioClass}
					disabled={state.status !== "committed" || scenarioId.trim() === ""}
					onClick={() => {
						void dispatch({
							type: "create_scenario",
							scenarioId: scenarioId.trim(),
							label,
						});
					}}
					type="button"
				>
					Create scenario
				</button>
				<button
					className={resetScenarioClass}
					disabled={state.status === "in_review"}
					onClick={() => {
						void dispatch({ type: "reset_sandbox" });
					}}
					type="button"
				>
					Reset sandbox
				</button>
			</div>

			<div className="mt-4 flex flex-wrap gap-3">
				<button
					className={optimizeScenarioClass}
					disabled={state.status !== "draft"}
					onClick={() => {
						void dispatch({ type: "optimize_scenario" });
					}}
					type="button"
				>
					Optimize scenario
				</button>
				<button
					className={requestReviewClass}
					disabled={state.status !== "draft"}
					onClick={() => {
						void dispatch({ type: "request_review" });
					}}
					type="button"
				>
					Request human review
				</button>
				<button
					className={rejectReviewClass}
					disabled={state.status !== "in_review"}
					onClick={() => {
						void dispatch({
							type: "reject_review",
							reason: "Human requested changes",
						});
					}}
					type="button"
				>
					Reject review
				</button>
			</div>
		</section>
	);
}
