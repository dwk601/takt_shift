import { diffAgainstBaseline } from "../domain/diff";
import type { SandboxState } from "../domain/types";

interface ComparisonViewProps {
	state: SandboxState;
}

const KPI_LABELS = [
	["makespanMinutes", "Makespan"],
	["overtimeMinutes", "Overtime"],
	["paintChanges", "Paint changes"],
	["lateOrders", "Late orders"],
	["onTimeOrders", "On time"],
] as const;

function signed(value: number): string {
	return value > 0 ? `+${value}` : `${value}`;
}

export function ComparisonView({ state }: ComparisonViewProps) {
	if (!state.scenario || state.status === "committed") return null;

	const comparison = diffAgainstBaseline(state.scenario, state.committed);
	return (
		<section className="island-shell rounded-3xl p-5 sm:p-6">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<p className="island-kicker">Baseline comparison</p>
					<h2 className="display-title mt-1 text-2xl font-bold">
						What will change?
					</h2>
				</div>
				<p className="text-right text-xs text-slate-500 dark:text-slate-300">
					Branched from revision {state.scenario.branchedFromRevision}
				</p>
			</div>

			<div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
				{KPI_LABELS.map(([key, label]) => {
					const metric = comparison.kpis[key];
					return (
						<div
							className="rounded-2xl border border-slate-900/10 bg-white/60 p-3 dark:border-white/10 dark:bg-white/5"
							key={key}
						>
							<p className="text-xs font-extrabold uppercase tracking-[0.1em] text-slate-500 dark:text-slate-300">
								{label}
							</p>
							<p className="mt-2 text-sm font-bold">
								{metric.before} → {metric.after}{" "}
								<span className="text-slate-500 dark:text-slate-300">
									({signed(metric.delta)})
								</span>
							</p>
						</div>
					);
				})}
			</div>

			<div className="mt-5 grid gap-5 lg:grid-cols-[1.3fr_1fr]">
				<div>
					<h3 className="text-sm font-extrabold uppercase tracking-[0.12em] text-slate-600 dark:text-slate-300">
						Order changes ({comparison.changes.length})
					</h3>
					{comparison.changes.length === 0 ? (
						<p className="mt-3 rounded-2xl bg-emerald-50/70 p-4 text-sm text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-100">
							No order-level changes from the committed revision.
						</p>
					) : (
						<ul className="mt-3 space-y-2">
							{comparison.changes.map((change) => (
								<li
									className="rounded-2xl border border-slate-900/10 bg-white/55 p-3 text-sm dark:border-white/10 dark:bg-white/5"
									key={change.orderId}
								>
									<div className="flex flex-wrap items-center justify-between gap-2">
										<strong>{change.orderId}</strong>
										<span className="rounded-full bg-teal-100/80 px-2 py-1 text-xs font-extrabold capitalize text-teal-950 dark:bg-teal-300/20 dark:text-teal-100">
											{change.kind}
										</span>
									</div>
									<p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
										{change.from.machineId || "unplaced"}{" "}
										{change.from.startMinute}–{change.from.endMinute} →{" "}
										{change.to.machineId || "unplaced"} {change.to.startMinute}–
										{change.to.endMinute}
									</p>
								</li>
							))}
						</ul>
					)}
				</div>
				<div>
					<h3 className="text-sm font-extrabold uppercase tracking-[0.12em] text-slate-600 dark:text-slate-300">
						Constraint check
					</h3>
					{comparison.violations.length === 0 ? (
						<p className="mt-3 rounded-2xl bg-emerald-50/70 p-4 text-sm text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-100">
							Valid candidate: protected placements are locked and overtime is
							within the 360-minute cap.
						</p>
					) : (
						<ul className="mt-3 space-y-2 text-sm text-red-950 dark:text-red-100">
							{comparison.violations.map((violation) => (
								<li
									className="rounded-2xl border border-red-300/50 bg-red-50/75 p-3 dark:border-red-300/20 dark:bg-red-950/25"
									key={`${violation.code}-${violation.orderId ?? ""}-${violation.machineId ?? ""}-${violation.message}`}
								>
									<strong className="mr-2">{violation.code}</strong>
									{violation.message}
								</li>
							))}
						</ul>
					)}
				</div>
			</div>
		</section>
	);
}
