import type { FormEvent } from "react";
import { useState } from "react";
import type { FactoryCatalog, Scenario } from "../domain/types";
import { useScenarioStore } from "../state/scenario-context";
import type { ScenarioDispatchResult } from "../state/scenario-store";
import { ScheduleBoard } from "./schedule-board";

interface ScenarioBoardProps {
	scenario: Scenario;
	catalog: FactoryCatalog;
	canEdit: boolean;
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

export function ScenarioBoard({
	scenario,
	catalog,
	canEdit,
	onCommandResult,
}: ScenarioBoardProps) {
	const { dispatchCommand } = useScenarioStore();
	const [selectedOrderId, setSelectedOrderId] = useState(catalog.orders[0].id);
	const [targetMachineId, setTargetMachineId] = useState(
		catalog.machines[0].id,
	);
	const [beforeOrderId, setBeforeOrderId] = useState("");
	const selectedOrder = catalog.orders.find(
		(order) => order.id === selectedOrderId,
	);
	const targetSequence = scenario.schedule.placements
		.filter((placement) => placement.machineId === targetMachineId)
		.slice()
		.sort(comparePlacements);

	async function moveSelectedOrder(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const result = await dispatchCommand({
			type: "move_order",
			scenarioId: scenario.id,
			orderId: selectedOrderId,
			machineId: targetMachineId,
			beforeOrderId: beforeOrderId || null,
		});
		onCommandResult(result);
	}

	return (
		<>
			<ScheduleBoard catalog={catalog} schedule={scenario.schedule} />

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
							{catalog.orders.map((order) => (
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
							{catalog.machines.map((machine) => (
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
		</>
	);
}
