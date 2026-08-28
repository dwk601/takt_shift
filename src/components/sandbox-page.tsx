import { useState } from "react";
import type { Violation } from "../domain/types";
import { useScenarioSnapshot } from "../state/scenario-context";
import type { ScenarioDispatchResult } from "../state/scenario-store";
import { ApprovalDialog } from "./approval-dialog";
import { ComparisonView } from "./comparison-view";
import { Controls } from "./controls";
import { FactoryInspector } from "./factory-inspector";
import { KpiPanel } from "./kpi-panel";
import { ScenarioBoard } from "./scenario-board";
import { ViolationList } from "./violation-list";

export function SandboxPage() {
	const state = useScenarioSnapshot();
	const [lastRejections, setLastRejections] = useState<Violation[]>([]);
	const [lastOptimization, setLastOptimization] = useState<{
		improved: boolean;
		boundExhausted: boolean;
	} | null>(null);
	const currentSchedule = state.scenario?.schedule ?? state.committed.schedule;

	function handleCommandResult(result: ScenarioDispatchResult) {
		setLastRejections(result.rejections);
		setLastOptimization(
			result.improved === undefined
				? null
				: {
						improved: result.improved,
						boundExhausted: result.boundExhausted ?? false,
					},
		);
	}

	return (
		<>
			<main
				className="page-wrap py-6 sm:py-10"
				inert={state.status === "in_review"}
			>
			<header className="rise-in mb-8 flex flex-wrap items-end justify-between gap-5">
				<div>
					<p className="island-kicker">TAKT / SHIFT</p>
					<h1 className="display-title mt-2 max-w-3xl text-4xl font-bold leading-tight sm:text-6xl">
						A safe place to tune the line.
					</h1>
					<p className="mt-4 max-w-2xl text-base leading-7 text-slate-600 dark:text-slate-300 sm:text-lg">
						Inspect the synthetic paint cell, try deterministic schedule
						changes, and hand a candidate to a human before anything becomes the
						new baseline.
					</p>
				</div>
				<div className="rounded-3xl border border-emerald-900/10 bg-white/65 px-5 py-4 text-sm shadow-sm dark:border-white/10 dark:bg-white/10">
					<p className="font-extrabold">Sandbox status</p>
					<p className="mt-1 capitalize text-slate-600 dark:text-slate-300">
						{state.status.replace("_", " ")} · revision {state.revision}
					</p>
				</div>
			</header>

			<div className="space-y-6">
				<FactoryInspector state={state} />
				<Controls onCommandResult={handleCommandResult} />
				<ViolationList violations={lastRejections} />
				{lastOptimization && (
					<section
						aria-live="polite"
						className="rounded-2xl border border-teal-900/10 bg-teal-50/70 p-4 text-sm text-teal-950 dark:border-white/10 dark:bg-teal-950/25 dark:text-teal-100"
					>
						<p className="font-extrabold">
							{lastOptimization.improved
								? "Optimizer found a feasible improvement."
								: "Optimizer found no feasible improvement; the draft is unchanged."}
						</p>
						{lastOptimization.boundExhausted && (
							<p className="mt-1">
								The bounded search stopped after reaching its candidate limit.
							</p>
						)}
					</section>
				)}
				<ScenarioBoard state={state} onCommandResult={handleCommandResult} />
				<KpiPanel schedule={currentSchedule} />
				<ComparisonView state={state} />
			</div>

			</main>
			<ApprovalDialog onCommandResult={handleCommandResult} />
		</>
	);
}
