import { Lock } from "lucide-react";
import { factoryFixture } from "../domain/fixture";
import type { SandboxState } from "../domain/types";

interface FactoryInspectorProps {
	state: SandboxState;
}

export function FactoryInspector({ state }: FactoryInspectorProps) {
	return (
		<section className="border-t border-line pt-6">
			<div className="flex flex-wrap items-start justify-between gap-4">
				<div>
					<h2 className="text-xl font-semibold tracking-tight text-fg">
						Synthetic paint cell
					</h2>
				</div>
				<div className="text-right">
					<p className="text-xs font-semibold uppercase tracking-[0.12em] text-fg-muted">
						Committed revision
					</p>
					<p className="mt-1 font-mono text-xl font-semibold tabular-nums text-fg">
						{state.revision}
					</p>
				</div>
			</div>

			<div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_1.4fr]">
				<div>
					<h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-fg-muted">
						Machines
					</h3>
					<div className="mt-2">
						{factoryFixture.machines.map((machine) => (
							<div className="border-b border-line py-3" key={machine.id}>
								<p className="font-semibold text-fg">{machine.name}</p>
								<p className="mt-1 font-mono text-xs tabular-nums text-fg-muted">
									{machine.id}
								</p>
								<p className="mt-1 text-xs text-fg-muted">
									{machine.capabilities.join(", ")}
								</p>
							</div>
						))}
					</div>
					<div className="mt-4 border-t border-line pt-4 text-sm">
						<p className="font-semibold font-mono tabular-nums text-fg">
							{factoryFixture.calendar.id}
						</p>
						<p className="mt-1 text-xs leading-5 text-fg-muted">
							Working window: [
							<span className="font-mono tabular-nums">
								{factoryFixture.calendar.shiftStartMinute}
							</span>
							,{" "}
							<span className="font-mono tabular-nums">
								{factoryFixture.calendar.shiftEndMinute}
							</span>
							) minutes · overtime cap:{" "}
							<span className="font-mono tabular-nums">360</span> minutes
						</p>
					</div>
				</div>

				<div>
					<h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-fg-muted">
						Orders
					</h3>
					<div className="mt-2 overflow-x-auto">
						<table className="w-full min-w-[580px] border-collapse text-left text-sm">
							<thead className="border-b border-line text-xs uppercase tracking-[0.08em] text-fg-muted">
								<tr>
									<th className="px-3 py-2.5">Order</th>
									<th className="px-3 py-2.5">Color</th>
									<th className="px-3 py-2.5">Duration</th>
									<th className="px-3 py-2.5">Due</th>
									<th className="px-3 py-2.5">Guard</th>
								</tr>
							</thead>
							<tbody>
								{factoryFixture.orders.map((order) => (
									<tr
										className="border-b border-line last:border-b-0"
										key={order.id}
									>
										<td className="px-3 py-2 font-mono font-semibold tabular-nums text-fg">
											{order.id}
										</td>
										<td className="px-3 py-2 capitalize text-fg">
											{order.color}
										</td>
										<td className="px-3 py-2 text-fg">
											<span className="font-mono tabular-nums">
												{order.durationMinutes}
											</span>{" "}
											min
										</td>
										<td className="px-3 py-2 text-fg">
											<span className="font-mono tabular-nums">
												{order.dueAtMinute}
											</span>{" "}
											min
										</td>
										<td className="px-3 py-2">
											{order.protected ? (
												<span className="inline-flex items-center gap-1 rounded-sm border border-warn/40 bg-warn/10 px-1.5 py-0.5 text-xs font-semibold text-warn">
													<Lock
														aria-hidden="true"
														size={13}
														strokeWidth={1.5}
													/>
													Protected
												</span>
											) : (
												<span className="text-fg-muted">Open</span>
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
