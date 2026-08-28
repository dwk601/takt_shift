import { Lock } from "lucide-react";
import { factoryFixture } from "../domain/fixture";
import type { Placement, Schedule } from "../domain/types";

interface ScheduleBoardProps {
	schedule: Schedule;
	emptyNote?: string;
}

function comparePlacements(left: Placement, right: Placement): number {
	if (left.startMinute !== right.startMinute) {
		return left.startMinute - right.startMinute;
	}
	if (left.orderId < right.orderId) return -1;
	if (left.orderId > right.orderId) return 1;
	return left.endMinute - right.endMinute;
}

export function ScheduleBoard({ schedule, emptyNote }: ScheduleBoardProps) {
	return (
		<section className="border-t border-line pt-6">
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div>
					<h2 className="text-xl font-semibold tracking-tight text-fg">
						Line-by-line sequence
					</h2>
				</div>
			</div>

			{schedule.placements.length === 0 && emptyNote && (
				<p className="mt-4 border border-line bg-surface-raised px-4 py-3 text-sm text-fg-muted">
					{emptyNote}
				</p>
			)}

			<div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
				{factoryFixture.machines.map((machine) => {
					const sequence = schedule.placements
						.filter((placement) => placement.machineId === machine.id)
						.slice()
						.sort(comparePlacements);
					return (
						<div
							className="overflow-hidden border border-line rounded bg-surface"
							key={machine.id}
						>
							<div className="flex items-center justify-between border-b border-line bg-surface-raised px-4 py-3">
								<div>
									<p className="font-semibold text-fg">{machine.name}</p>
									<p className="font-mono text-xs tabular-nums text-fg-muted">
										{machine.id}
									</p>
								</div>
								<p className="text-xs text-fg-muted">
									<span className="font-mono tabular-nums">
										{sequence.length}
									</span>{" "}
									orders
								</p>
							</div>
							{sequence.length > 0 ? (
								<ol>
									{sequence.map((placement, index) => {
										const order = factoryFixture.orders.find(
											(candidate) => candidate.id === placement.orderId,
										);
										return (
											<li
												className="flex gap-3 border-b border-line px-4 py-3 last:border-b-0"
												key={placement.orderId}
											>
												<span className="w-5 shrink-0 pt-0.5 text-right font-mono text-xs tabular-nums text-fg-muted">
													{index + 1}
												</span>
												<div className="min-w-0 flex-1">
													<div className="flex flex-wrap items-center gap-2">
														<p className="font-mono font-semibold tabular-nums text-fg">
															{placement.orderId}
														</p>
														{order?.protected && (
															<span className="inline-flex items-center gap-1 rounded-sm border border-warn/40 bg-warn/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-warn">
																<Lock
																	aria-hidden="true"
																	size={12}
																	strokeWidth={1.5}
																/>
																Locked
															</span>
														)}
													</div>
													<p className="mt-1 text-xs capitalize text-fg-muted">
														{order?.color ?? "unknown"} ·{" "}
														<span className="font-mono tabular-nums">
															{placement.startMinute}-{placement.endMinute}
														</span>{" "}
														min
													</p>
												</div>
											</li>
										);
									})}
								</ol>
							) : (
								<p className="px-4 py-4 text-sm text-fg-muted">
									No orders on this line
								</p>
							)}
						</div>
					);
				})}
			</div>
		</section>
	);
}
