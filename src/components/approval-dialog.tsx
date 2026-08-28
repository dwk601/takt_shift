import { diffAgainstBaseline } from "../domain/diff";
import {
	useScenarioSnapshot,
	useScenarioStore,
} from "../state/scenario-context";
import type { ScenarioDispatchResult } from "../state/scenario-store";

interface ApprovalDialogProps {
	onCommandResult: (result: ScenarioDispatchResult) => void;
}

function signed(value: number): string {
	return value > 0 ? `+${value}` : `${value}`;
}

export function ApprovalDialog({ onCommandResult }: ApprovalDialogProps) {
	const state = useScenarioSnapshot();
	const { dispatchCommand } = useScenarioStore();
	const scenario = state.status === "in_review" ? state.scenario : null;
	const comparison = scenario
		? diffAgainstBaseline(scenario, state.committed)
		: null;
	const diffRendered = comparison !== null;

	if (!scenario || !comparison) return null;

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/45 p-4 backdrop-blur-sm">
			<div
				aria-labelledby="approval-dialog-title"
				aria-modal="true"
				className="island-shell my-auto w-full max-w-3xl rounded-3xl p-5 shadow-2xl sm:p-7"
				role="dialog"
			>
				<div className="flex flex-wrap items-start justify-between gap-4">
					<div>
						<p className="island-kicker">Human checkpoint</p>
						<h2
							className="display-title mt-1 text-3xl font-bold"
							id="approval-dialog-title"
						>
							Review before commit
						</h2>
						<p className="mt-2 max-w-xl text-sm leading-6 text-slate-600 dark:text-slate-300">
							{scenario.label} is ready for a human decision. This diff is
							recomputed from the current committed baseline.
						</p>
					</div>
					<span className="rounded-full bg-amber-200/80 px-3 py-1.5 text-xs font-extrabold uppercase tracking-[0.12em] text-amber-950 dark:bg-amber-300/20 dark:text-amber-100">
						Awaiting decision
					</span>
				</div>

				<div className="mt-6 rounded-2xl border border-slate-900/10 bg-white/60 p-4 dark:border-white/10 dark:bg-white/5">
					<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
						{(
							[
								["Makespan", comparison.kpis.makespanMinutes],
								["Overtime", comparison.kpis.overtimeMinutes],
								["Paint changes", comparison.kpis.paintChanges],
								["Late orders", comparison.kpis.lateOrders],
								["On time", comparison.kpis.onTimeOrders],
							] as const
						).map(([label, metric]) => (
							<div key={label}>
								<p className="text-xs font-extrabold uppercase tracking-[0.08em] text-slate-500 dark:text-slate-300">
									{label}
								</p>
								<p className="mt-1 text-sm font-bold">
									{metric.before} → {metric.after} ({signed(metric.delta)})
								</p>
							</div>
						))}
					</div>
					<div className="mt-4 border-t border-slate-900/10 pt-4 text-sm dark:border-white/10">
						<p className="font-bold">
							{comparison.changes.length} order-level changes
						</p>
						<p className="mt-1 text-slate-600 dark:text-slate-300">
							Protected orders cannot move. Overtime above 360 minutes is
							invalid.
						</p>
					</div>
				</div>

				{comparison.violations.length > 0 && (
					<div className="mt-4 rounded-2xl border border-red-300/60 bg-red-50/80 p-4 text-sm text-red-950 dark:border-red-400/30 dark:bg-red-950/30 dark:text-red-100">
						<p className="font-extrabold">
							This candidate cannot be committed.
						</p>
						<ul className="mt-2 space-y-1">
							{comparison.violations.map((violation) => (
								<li key={`${violation.code}-${violation.orderId ?? ""}`}>
									<strong className="mr-2">{violation.code}</strong>
									{violation.message}
								</li>
							))}
						</ul>
					</div>
				)}

				<div className="mt-6 flex flex-wrap justify-end gap-3">
					<button
						className="rounded-xl border border-slate-900/15 bg-white/70 px-4 py-2.5 text-sm font-extrabold text-slate-800 shadow-sm hover:bg-white dark:border-white/15 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
						onClick={() =>
							onCommandResult(dispatchCommand({ type: "reject_review" }))
						}
						type="button"
					>
						Reject and return to draft
					</button>
					<button
						className="rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
						disabled={!diffRendered || comparison.violations.length > 0}
						onClick={() => {
							if (!comparison) return;
							onCommandResult(dispatchCommand({ type: "approve_and_commit" }));
						}}
						type="button"
					>
						Approve and commit
					</button>
				</div>
			</div>
		</div>
	);
}
