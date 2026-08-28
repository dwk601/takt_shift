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

	function moveSelectedOrder(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const result = dispatchCommand({
			type: "move_order",
			orderId: selectedOrderId,
			machineId: targetMachineId,
			beforeOrderId: beforeOrderId || null,
		});
		onCommandResult(result);
	}

	return (
		<section className="island-shell rounded-3xl p-5 sm:p-6">
			<div className="flex flex-wrap items-end justify-between gap-4">
				<div>
					<p className="island-kicker">Scenario board</p>
					<h2 className="display-title mt-1 text-2xl font-bold">
						Line-by-line sequence
					</h2>
				</div>
				<span className="rounded-full bg-teal-100/80 px-3 py-1.5 text-xs font-extrabold uppercase tracking-[0.12em] text-teal-950 dark:bg-teal-300/20 dark:text-teal-100">
					{state.status.replace("_", " ")}
				</span>
			</div>

			<div className="mt-5 grid gap-4 lg:grid-cols-3">
				{factoryFixture.machines.map((machine) => {
					const sequence = schedule.placements
						.filter((placement) => placement.machineId === machine.id)
						.slice()
						.sort(comparePlacements);
					return (
						<div
							className="overflow-hidden rounded-2xl border border-emerald-900/10 bg-white/55 dark:border-white/10 dark:bg-white/5"
							key={machine.id}
						>
							<div className="flex items-center justify-between border-b border-emerald-900/10 bg-emerald-50/75 px-4 py-3 dark:border-white/10 dark:bg-emerald-950/35">
								<div>
									<p className="font-extrabold">{machine.name}</p>
									<p className="text-xs text-slate-500 dark:text-slate-300">
										{machine.id}
									</p>
								</div>
								<p className="text-xs font-bold text-slate-500 dark:text-slate-300">
									{sequence.length} orders
								</p>
							</div>
							<ol className="divide-y divide-emerald-900/10 dark:divide-white/10">
								{sequence.map((placement, index) => {
									const order = factoryFixture.orders.find(
										(candidate) => candidate.id === placement.orderId,
									);
									return (
										<li
											className="flex gap-3 px-4 py-3"
											key={placement.orderId}
										>
											<span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-extrabold text-slate-600 dark:bg-white/10 dark:text-slate-200">
												{index + 1}
											</span>
											<div className="min-w-0 flex-1">
												<div className="flex flex-wrap items-center gap-2">
													<p className="font-extrabold">{placement.orderId}</p>
													{order?.protected && (
														<span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.08em] text-amber-950 dark:bg-amber-300/20 dark:text-amber-100">
															Locked
														</span>
													)}
												</div>
												<p className="mt-1 text-xs capitalize text-slate-500 dark:text-slate-300">
													{order?.color ?? "unknown"} · {placement.startMinute}–
													{placement.endMinute} min
												</p>
											</div>
										</li>
									);
								})}
							</ol>
						</div>
					);
				})}
			</div>

			<form
				className="mt-5 rounded-2xl border border-teal-900/10 bg-teal-50/65 p-4 dark:border-white/10 dark:bg-teal-950/25"
				onSubmit={moveSelectedOrder}
			>
				<div>
					<p className="text-sm font-extrabold">Manual move</p>
					<p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
						Move by stable order and machine ids. Choose append or a sequence
						anchor; protected orders remain locked.
					</p>
				</div>
				<div className="mt-3 grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto] md:items-end">
					<label className="text-xs font-bold uppercase tracking-[0.08em] text-slate-600 dark:text-slate-300">
						Order
						<select
							className="mt-1 block w-full rounded-xl border border-teal-900/15 bg-white/80 px-3 py-2 text-sm font-semibold normal-case tracking-normal dark:border-white/15 dark:bg-white/10"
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
					<label className="text-xs font-bold uppercase tracking-[0.08em] text-slate-600 dark:text-slate-300">
						Target machine
						<select
							className="mt-1 block w-full rounded-xl border border-teal-900/15 bg-white/80 px-3 py-2 text-sm font-semibold normal-case tracking-normal dark:border-white/15 dark:bg-white/10"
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
					<label className="text-xs font-bold uppercase tracking-[0.08em] text-slate-600 dark:text-slate-300">
						Before order
						<select
							className="mt-1 block w-full rounded-xl border border-teal-900/15 bg-white/80 px-3 py-2 text-sm font-semibold normal-case tracking-normal dark:border-white/15 dark:bg-white/10"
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
						className="rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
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
