import { useState } from "react";
import {
	useScenarioSnapshot,
	useScenarioStore,
} from "../state/scenario-context";
import type { ScenarioDispatchResult } from "../state/scenario-store";

interface ControlsProps {
	onCommandResult: (result: ScenarioDispatchResult) => void;
}

export function Controls({ onCommandResult }: ControlsProps) {
	const state = useScenarioSnapshot();
	const { dispatchCommand } = useScenarioStore();
	const [scenarioId, setScenarioId] = useState("sandbox-1");
	const [label, setLabel] = useState("Balanced paint run");

	function dispatch(command: Parameters<typeof dispatchCommand>[0]) {
		onCommandResult(dispatchCommand(command));
	}

	return (
		<section className="island-shell rounded-3xl p-5 sm:p-6">
			<div className="flex flex-wrap items-start justify-between gap-4">
				<div>
					<p className="island-kicker">Sandbox controls</p>
					<h2 className="display-title mt-1 text-2xl font-bold">
						Operate deliberately
					</h2>
				</div>
				<p className="max-w-sm text-sm leading-6 text-slate-600 dark:text-slate-300">
					Every edit is a replayable command. Review is a handoff; only the
					human approval action changes the committed revision.
				</p>
			</div>

			<div className="mt-5 grid gap-3 lg:grid-cols-[1fr_1fr_auto_auto] lg:items-end">
				<label className="text-xs font-bold uppercase tracking-[0.08em] text-slate-600 dark:text-slate-300">
					Scenario id
					<input
						className="mt-1 block w-full rounded-xl border border-emerald-900/15 bg-white/80 px-3 py-2.5 text-sm font-semibold normal-case tracking-normal outline-none ring-teal-500 focus:ring-2 dark:border-white/15 dark:bg-white/10"
						disabled={state.status !== "committed"}
						value={scenarioId}
						onChange={(event) => setScenarioId(event.target.value)}
					/>
				</label>
				<label className="text-xs font-bold uppercase tracking-[0.08em] text-slate-600 dark:text-slate-300">
					Label
					<input
						className="mt-1 block w-full rounded-xl border border-emerald-900/15 bg-white/80 px-3 py-2.5 text-sm font-semibold normal-case tracking-normal outline-none ring-teal-500 focus:ring-2 dark:border-white/15 dark:bg-white/10"
						disabled={state.status !== "committed"}
						value={label}
						onChange={(event) => setLabel(event.target.value)}
					/>
				</label>
				<button
					className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
					disabled={state.status !== "committed" || scenarioId.trim() === ""}
					onClick={() =>
						dispatch({
							type: "create_scenario",
							scenarioId: scenarioId.trim(),
							label,
						})
					}
					type="button"
				>
					Create scenario
				</button>
				<button
					className="rounded-xl border border-emerald-900/15 bg-white/70 px-4 py-2.5 text-sm font-extrabold text-slate-800 shadow-sm hover:bg-white disabled:cursor-not-allowed disabled:opacity-45 dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
					disabled={state.status === "in_review"}
					onClick={() => dispatch({ type: "reset_sandbox" })}
					type="button"
				>
					Reset sandbox
				</button>
			</div>

			<div className="mt-4 flex flex-wrap gap-3">
				<button
					className="rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
					disabled={state.status !== "draft"}
					onClick={() => dispatch({ type: "optimize_scenario" })}
					type="button"
				>
					Optimize scenario
				</button>
				<button
					className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-extrabold text-amber-950 shadow-sm hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-45"
					disabled={state.status !== "draft"}
					onClick={() => dispatch({ type: "request_review" })}
					type="button"
				>
					Request human review
				</button>
				<button
					className="rounded-xl border border-amber-700/25 bg-amber-50/70 px-4 py-2.5 text-sm font-extrabold text-amber-950 shadow-sm hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-amber-300/20 dark:bg-amber-300/10 dark:text-amber-100 dark:hover:bg-amber-300/20"
					disabled={state.status !== "in_review"}
					onClick={() =>
						dispatch({
							type: "reject_review",
							reason: "Human requested changes",
						})
					}
					type="button"
				>
					Reject review
				</button>
			</div>
		</section>
	);
}
