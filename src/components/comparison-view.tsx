import { Check } from "lucide-react";
import { diffAgainstBaseline } from "../domain/diff";
import type { FactoryCatalog, Revision, Scenario } from "../domain/types";

interface ComparisonViewProps {
	scenario: Scenario;
	baseline: Revision;
	catalog: FactoryCatalog;
}

const KPI_LABELS = [
	["makespanMinutes", "Makespan"],
	["overtimeMinutes", "Overtime"],
	["paintChanges", "Paint changes"],
	["lateOrders", "Late orders"],
	["onTimeOrders", "On time"],
] as const;

type KpiKey = (typeof KPI_LABELS)[number][0];

const KPI_DIRECTION: Record<KpiKey, "lower" | "higher"> = {
	makespanMinutes: "lower",
	overtimeMinutes: "lower",
	paintChanges: "lower",
	lateOrders: "lower",
	onTimeOrders: "higher",
};

function signed(value: number): string {
	return value > 0 ? `+${value}` : `${value}`;
}

function deltaTone(key: KpiKey, delta: number): string {
	if (delta === 0) return "text-fg-muted";
	const improved = KPI_DIRECTION[key] === "lower" ? delta < 0 : delta > 0;
	return improved ? "text-ok" : "text-danger";
}

export function ComparisonView({
	scenario,
	baseline,
	catalog,
}: ComparisonViewProps) {
	const comparison = diffAgainstBaseline(scenario, baseline, catalog);

	return (
		<section className="font-sans text-fg">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<h2 className="text-xl font-semibold">What will change?</h2>
				<p className="text-right text-xs text-fg-muted">
					Branched from revision{" "}
					<span className="font-mono tabular-nums">
						{scenario.branchedFromRevision}
					</span>
				</p>
			</div>

			<div className="mt-5 grid grid-cols-1 divide-y divide-line border-y border-line md:grid-cols-5 md:divide-x md:divide-y-0">
				{KPI_LABELS.map(([key, label]) => {
					const metric = comparison.kpis[key];
					return (
						<div
							className="py-4 md:px-4 md:py-5 md:first:pl-0 md:last:pr-0"
							key={key}
						>
							<p className="text-xs text-fg-muted">{label}</p>
							<p className="mt-2 flex items-baseline gap-2 font-mono tabular-nums text-sm text-fg">
								<span>{metric.before}</span>
								<span aria-hidden="true" className="text-fg-muted">
									→
								</span>
								<span>{metric.after}</span>
							</p>
							<p
								className={`mt-1 font-mono tabular-nums text-sm ${deltaTone(key, metric.delta)}`}
							>
								Δ {signed(metric.delta)}
							</p>
						</div>
					);
				})}
			</div>

			<div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
				<div>
					<h3 className="text-sm font-semibold text-fg">
						Order changes{" "}
						<span className="font-mono tabular-nums text-fg-muted">
							({comparison.changes.length})
						</span>
					</h3>
					{comparison.changes.length === 0 ? (
						<p className="mt-3 border-y border-line py-4 text-sm text-fg-muted">
							No order-level changes from the committed revision.
						</p>
					) : (
						<ul className="mt-3 divide-y divide-line border-y border-line">
							{comparison.changes.map((change) => (
								<li className="py-3 text-sm" key={change.orderId}>
									<div className="flex flex-wrap items-center justify-between gap-2">
										<strong className="font-mono tabular-nums font-semibold">
											{change.orderId}
										</strong>
										<span className="rounded-sm border border-line bg-surface-raised px-2 py-1 text-xs font-medium capitalize text-fg-muted">
											{change.kind}
										</span>
									</div>
									<p className="mt-2 font-mono tabular-nums text-xs text-fg-muted">
										{change.from.machineId || "unplaced"}{" "}
										{change.from.startMinute}-{change.from.endMinute} →{" "}
										{change.to.machineId || "unplaced"} {change.to.startMinute}-
										{change.to.endMinute}
									</p>
								</li>
							))}
						</ul>
					)}
				</div>

				<div>
					<h3 className="text-sm font-semibold text-fg">Constraint check</h3>
					{comparison.violations.length === 0 ? (
						<p className="mt-3 flex items-start gap-2 border border-ok bg-ok/10 p-4 text-sm text-ok">
							<Check
								aria-hidden="true"
								className="mt-0.5 size-4 shrink-0"
								strokeWidth={1.5}
							/>
							<span>
								Valid candidate: protected placements are locked and overtime is
								within the <span className="font-mono tabular-nums">360</span>
								-minute cap.
							</span>
						</p>
					) : (
						<ul className="mt-3 divide-y divide-line border border-danger bg-danger/10 text-sm text-danger">
							{comparison.violations.map((violation) => (
								<li
									className="p-3"
									key={`${violation.code}-${violation.orderId ?? ""}-${violation.machineId ?? ""}-${violation.message}`}
								>
									<strong className="mr-2 font-mono tabular-nums">
										{violation.code}
									</strong>
									<span>{violation.message}</span>
								</li>
							))}
						</ul>
					)}
				</div>
			</div>
		</section>
	);
}
