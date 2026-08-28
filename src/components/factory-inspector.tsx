import { factoryFixture } from "../domain/fixture";
import type { SandboxState } from "../domain/types";

interface FactoryInspectorProps {
	state: SandboxState;
}

export function FactoryInspector({ state }: FactoryInspectorProps) {
	return (
		<section className="island-shell rounded-3xl p-5 sm:p-6">
			<div className="flex flex-wrap items-start justify-between gap-4">
				<div>
					<p className="island-kicker">Factory inspector</p>
					<h2 className="display-title mt-1 text-2xl font-bold sm:text-3xl">
						Synthetic paint cell
					</h2>
				</div>
				<div className="rounded-2xl bg-white/70 px-4 py-3 text-right shadow-sm dark:bg-white/10">
					<p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-300">
						Committed revision
					</p>
					<p className="mt-1 text-2xl font-extrabold">{state.revision}</p>
				</div>
			</div>

			<div className="mt-6 grid gap-4 lg:grid-cols-[1fr_1.4fr]">
				<div>
					<h3 className="text-sm font-extrabold uppercase tracking-[0.12em] text-slate-600 dark:text-slate-300">
						Machines
					</h3>
					<div className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-1">
						{factoryFixture.machines.map((machine) => (
							<div
								className="rounded-2xl border border-emerald-900/10 bg-emerald-50/70 p-3 dark:border-white/10 dark:bg-emerald-950/30"
								key={machine.id}
							>
								<p className="font-extrabold">{machine.name}</p>
								<p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
									<code>{machine.id}</code> · {machine.capabilities.join(", ")}
								</p>
							</div>
						))}
					</div>
					<div className="mt-4 rounded-2xl border border-teal-900/10 bg-teal-50/70 p-3 text-sm dark:border-white/10 dark:bg-teal-950/30">
						<p className="font-bold">{factoryFixture.calendar.id}</p>
						<p className="mt-1 text-slate-600 dark:text-slate-300">
							Working window: [{factoryFixture.calendar.shiftStartMinute},{" "}
							{factoryFixture.calendar.shiftEndMinute}) minutes · overtime cap:
							360 minutes
						</p>
					</div>
				</div>

				<div>
					<h3 className="text-sm font-extrabold uppercase tracking-[0.12em] text-slate-600 dark:text-slate-300">
						Orders
					</h3>
					<div className="mt-2 overflow-x-auto rounded-2xl border border-emerald-900/10 dark:border-white/10">
						<table className="w-full min-w-[580px] text-left text-sm">
							<thead className="bg-emerald-100/70 text-xs uppercase tracking-[0.08em] text-slate-600 dark:bg-emerald-950/40 dark:text-slate-300">
								<tr>
									<th className="px-3 py-3">Order</th>
									<th className="px-3 py-3">Color</th>
									<th className="px-3 py-3">Duration</th>
									<th className="px-3 py-3">Due</th>
									<th className="px-3 py-3">Guard</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-emerald-900/10 dark:divide-white/10">
								{factoryFixture.orders.map((order) => (
									<tr key={order.id}>
										<td className="px-3 py-2.5 font-bold">{order.id}</td>
										<td className="px-3 py-2.5 capitalize">{order.color}</td>
										<td className="px-3 py-2.5">{order.durationMinutes} min</td>
										<td className="px-3 py-2.5">{order.dueAtMinute} min</td>
										<td className="px-3 py-2.5">
											{order.protected ? (
												<span className="rounded-full bg-amber-200/80 px-2 py-1 text-xs font-extrabold text-amber-950 dark:bg-amber-300/20 dark:text-amber-100">
													Protected
												</span>
											) : (
												<span className="text-slate-500 dark:text-slate-400">
													Open
												</span>
											)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</div>
			</div>
		</section>
	);
}
