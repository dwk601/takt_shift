import { computeKpis } from "../domain/kpi";
import type { FactoryCatalog, Schedule } from "../domain/types";

interface KpiPanelProps {
	schedule: Schedule;
	catalog: FactoryCatalog;
}

function KpiMetric({
	label,
	value,
	suffix,
}: {
	label: string;
	value: number;
	suffix: string;
}) {
	return (
		<div className="py-4 md:px-4 md:py-5 md:first:pl-0 md:last:pr-0">
			<p className="text-xs text-fg-muted">{label}</p>
			<p className="mt-2 font-mono tabular-nums text-2xl font-medium leading-none text-fg">
				{value} <span className="text-xs text-fg-muted">{suffix}</span>
			</p>
		</div>
	);
}

export function KpiPanel({ schedule, catalog }: KpiPanelProps) {
	const kpis = computeKpis(schedule, catalog);
	return (
		<section className="font-sans text-fg">
			<div className="flex items-end justify-between gap-4">
				<h2 className="text-xl font-semibold">Operating KPIs</h2>
				<p className="text-right text-xs text-fg-muted">
					Integer minutes · calculated live
				</p>
			</div>
			<div className="mt-5 grid grid-cols-1 divide-y divide-line border-y border-line md:grid-cols-5 md:divide-x md:divide-y-0">
				<KpiMetric label="Makespan" value={kpis.makespanMinutes} suffix="min" />
				<KpiMetric label="Overtime" value={kpis.overtimeMinutes} suffix="min" />
				<KpiMetric
					label="Paint changes"
					value={kpis.paintChanges}
					suffix="changes"
				/>
				<KpiMetric
					label="Late orders"
					value={kpis.lateOrders}
					suffix="orders"
				/>
				<KpiMetric label="On time" value={kpis.onTimeOrders} suffix="orders" />
			</div>
		</section>
	);
}
