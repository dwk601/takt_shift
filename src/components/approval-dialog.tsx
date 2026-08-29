import { diffAgainstBaseline } from "../domain/diff";
import { reviewScenario } from "../domain/selectors";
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
	const scenario = state.status === "in_review" ? reviewScenario(state) : null;
	const comparison = scenario
		? diffAgainstBaseline(scenario, state.committed, state.catalog)
		: null;
	if (!scenario || !comparison) return null;

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-scrim p-4">
			<div
				aria-labelledby="approval-dialog-title"
				aria-modal="true"
				className="dialog-enter my-auto w-full max-w-3xl rounded border border-line bg-surface p-5 text-fg sm:p-7"
				role="dialog"
			>
				<div className="flex flex-wrap items-start justify-between gap-4">
					<div>
						<h2 className="text-xl font-semibold" id="approval-dialog-title">
							Review before commit
						</h2>
						<p className="mt-2 max-w-xl text-sm leading-6 text-fg-muted">
							{scenario.label} is ready for a human decision. This diff is
							recomputed from the current committed baseline.
						</p>
					</div>
					<span className="rounded-sm border border-warn/30 bg-warn/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-warn">
						Awaiting decision
					</span>
				</div>

				<div className="mt-6 rounded border border-line bg-surface-raised p-4">
					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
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
								<p className="text-xs font-semibold uppercase tracking-[0.08em] text-fg-muted">
									{label}
								</p>
								<p className="mt-1 font-mono text-sm font-semibold tabular-nums text-fg">
									{metric.before} → {metric.after} ({signed(metric.delta)})
								</p>
							</div>
						))}
					</div>
					<div className="mt-4 border-t border-line pt-4 text-sm">
						<p className="font-semibold text-fg">
							{comparison.changes.length} order-level changes
						</p>
						<p className="mt-1 text-fg-muted">
							Protected orders cannot move. Overtime above 360 minutes is
							invalid.
						</p>
					</div>
				</div>

				{comparison.violations.length > 0 && (
					<div className="mt-4 rounded border border-danger bg-danger/10 p-4 text-sm text-danger">
						<p className="font-extrabold">
							This candidate cannot be committed.
						</p>
						<ul className="mt-2 space-y-1">
							{comparison.violations.map((violation) => (
								<li key={`${violation.code}-${violation.orderId ?? ""}`}>
									<strong className="mr-2 font-mono font-semibold">
										{violation.code}
									</strong>
									{violation.message}
								</li>
							))}
						</ul>
					</div>
				)}

				<div className="mt-6 flex flex-wrap justify-end gap-3">
					<button
						className="rounded border border-transparent bg-transparent px-4 py-2.5 text-sm font-semibold text-fg-muted outline-hidden hover:bg-surface-raised hover:text-fg focus-visible:ring-2 focus-visible:ring-accent active:translate-y-px ui-transition"
						onClick={async () => {
							onCommandResult(await dispatchCommand({ type: "reject_review" }));
						}}
						type="button"
					>
						Reject and return to draft
					</button>
					<button
						className="rounded border border-accent bg-accent px-5 py-2.5 text-sm font-semibold text-accent-fg outline-hidden hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-accent active:translate-y-px ui-transition disabled:cursor-not-allowed disabled:opacity-45"
						disabled={comparison.violations.length > 0}
						onClick={async () => {
							if (!comparison) return;
							onCommandResult(
								await dispatchCommand({ type: "approve_and_commit" }),
							);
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
