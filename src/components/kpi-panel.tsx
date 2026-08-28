import { computeKpis } from "../domain/kpi";
import type { Schedule } from "../domain/types";

interface KpiPanelProps {
	schedule: Schedule;
}

function KpiCard({
	label,
	value,
	suffix,
}: {
	label: string;
	value: number;
	suffix: string;
}) {
	return (
		<div className="rounded-2xl border border-emerald-900/10 bg-white/65 p-4 dark:border-white/10 dark:bg-white/10">
			<p className="text-xs font-extrabold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-300">
				{label}
			</p>
			<p className="mt-2 text-2xl font-extrabold">
				{value}{" "}
				<span className="text-sm font-semibold text-slate-500 dark:text-slate-300">
					{suffix}
				</span>
			</p>
		</div>
	);
}

export function KpiPanel({ schedule }: KpiPanelProps) {
	const kpis = computeKpis(schedule);
	return (
		<section className="island-shell rounded-3xl p-5 sm:p-6">
			<div className="flex items-end justify-between gap-4">
				<div>
					<p className="island-kicker">Current schedule</p>
					<h2 className="display-title mt-1 text-2xl font-bold">
						Operating KPIs
					</h2>
				</div>
				<p className="text-right text-xs text-slate-500 dark:text-slate-300">
					Integer minutes · calculated live
				</p>
			</div>
			<div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
				<KpiCard label="Makespan" value={kpis.makespanMinutes} suffix="min" />
				<KpiCard label="Overtime" value={kpis.overtimeMinutes} suffix="min" />
				<KpiCard
					label="Paint changes"
					value={kpis.paintChanges}
					suffix="changes"
				/>
				<KpiCard label="Late orders" value={kpis.lateOrders} suffix="orders" />
				<KpiCard label="On time" value={kpis.onTimeOrders} suffix="orders" />
			</div>
		</section>
	);
}
