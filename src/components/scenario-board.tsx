import { Lock } from "lucide-react";
import { useState } from "react";
import { factoryFixture } from "../domain/fixture";
import type { SandboxState } from "../domain/types";
import { useScenarioStore } from "../state/scenario-context";
import type { ScenarioDispatchResult } from "../state/scenario-store";

interface ScenarioBoardProps {
	state: SandboxState;
	onCommandResult: (result: ScenarioDispatchResult) => void;
}

function comparePlacements(
	left: { orderId: string; startMinute: number; endMinute: number },
	right: { orderId: string; startMinute: number; endMinute: number },
): number {
	if (left.startMinute !== right.startMinute) {
		return left.startMinute - right.startMinute;
	}
	if (left.orderId < right.orderId) return -1;
	if (left.orderId > right.orderId) return 1;
	return left.endMinute - right.endMinute;
}

export function ScenarioBoard({ state, onCommandResult }: ScenarioBoardProps) {
	const { dispatchCommand } = useScenarioStore();
	const schedule = state.scenario?.schedule ?? state.committed.schedule;
	const [selectedOrderId, setSelectedOrderId] = useState("DOT-101");
	const [targetMachineId, setTargetMachineId] = useState("LINE-A");
	const [beforeOrderId, setBeforeOrderId] = useState("");
	const selectedOrder = factoryFixture.orders.find(
		(order) => order.id === selectedOrderId,
	);
	const targetSequence = schedule.placements
		.filter((placement) => placement.machineId === targetMachineId)
		.slice()
		.sort(comparePlacements);
	const canEdit = state.status === "draft";

	async function moveSelectedOrder(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const result = await dispatchCommand({
			type: "move_order",
			orderId: selectedOrderId,
			machineId: targetMachineId,
			beforeOrderId: beforeOrderId || null,
		});
		onCommandResult(result);
	}

	return (
		<section className="border-t border-line pt-6">
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div>
					<h2 className="text-xl font-semibold tracking-tight text-fg">
						Line-by-line sequence
					</h2>
				</div>
				<span className="rounded-sm border border-line bg-surface-raised px-2 py-1 text-xs font-semibold uppercase tracking-[0.12em] text-fg-muted">
					{state.status.replace("_", " ")}
				</span>
			</div>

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

			<form
				className="mt-5 border-t border-line pt-5"
				onSubmit={moveSelectedOrder}
			>
				<div>
					<p className="text-sm font-semibold text-fg">Manual move</p>
					<p className="mt-1 text-xs leading-5 text-fg-muted">
						Move by stable order and machine ids. Choose append or a sequence
						anchor; protected orders remain locked.
					</p>
				</div>
				<div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[1fr_1fr_1fr_auto] md:items-end">
					<label className="text-xs font-semibold uppercase tracking-[0.08em] text-fg-muted">
						Order
						<select
							className="mt-1 block w-full rounded border border-line bg-surface px-3 py-2 text-sm font-semibold text-fg normal-case tracking-normal outline-hidden ui-transition focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45"
							disabled={!canEdit}
							value={selectedOrderId}
							onChange={(event) => setSelectedOrderId(event.target.value)}
						>
							{factoryFixture.orders.map((order) => (
								<option key={order.id} value={order.id}>
									{order.id}
									{order.protected ? " · protected" : ""}
								</option>
							))}
						</select>
					</label>
					<label className="text-xs font-semibold uppercase tracking-[0.08em] text-fg-muted">
						Target machine
						<select
							className="mt-1 block w-full rounded border border-line bg-surface px-3 py-2 text-sm font-semibold text-fg normal-case tracking-normal outline-hidden ui-transition focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45"
							disabled={!canEdit}
							value={targetMachineId}
							onChange={(event) => {
								setTargetMachineId(event.target.value);
								setBeforeOrderId("");
							}}
						>
							{factoryFixture.machines.map((machine) => (
								<option key={machine.id} value={machine.id}>
									{machine.name} ({machine.id})
								</option>
							))}
						</select>
					</label>
					<label className="text-xs font-semibold uppercase tracking-[0.08em] text-fg-muted">
						Before order
						<select
							className="mt-1 block w-full rounded border border-line bg-surface px-3 py-2 text-sm font-semibold text-fg normal-case tracking-normal outline-hidden ui-transition focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45"
							disabled={!canEdit}
							value={beforeOrderId}
							onChange={(event) => setBeforeOrderId(event.target.value)}
						>
							<option value="">Append to line</option>
							{targetSequence
								.filter((placement) => placement.orderId !== selectedOrderId)
								.map((placement) => (
									<option key={placement.orderId} value={placement.orderId}>
										Before {placement.orderId}
									</option>
								))}
						</select>
					</label>
					<button
						className="rounded border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-fg ui-transition hover:bg-surface-raised active:translate-y-px focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45"
						disabled={!canEdit || selectedOrder?.protected}
						type="submit"
					>
						Move order
					</button>
				</div>
			</form>
		</section>
	);
}
