import { AlertTriangle } from "lucide-react";
import type { Violation } from "../domain/types";

interface ViolationListProps {
	violations: Violation[];
	label?: string;
}

export function ViolationList({
	violations,
	label = "Action rejected",
}: ViolationListProps) {
	if (violations.length === 0) return null;

	return (
		<section
			aria-live="polite"
			className="rounded border border-danger bg-danger/10 p-4 font-sans text-danger"
		>
			<div className="flex items-center gap-2">
				<AlertTriangle
					aria-hidden="true"
					className="size-4 shrink-0"
					strokeWidth={1.5}
				/>
				<h2 className="font-semibold">{label}</h2>
			</div>
			<ul className="mt-2 space-y-2 text-sm">
				{violations.map((violation) => (
					<li
						key={`${violation.code}-${violation.orderId ?? ""}-${violation.machineId ?? ""}-${violation.message}`}
					>
						<strong className="mr-2 font-mono font-semibold tracking-wide">
							{violation.code}
						</strong>
						<span>{violation.message}</span>
					</li>
				))}
			</ul>
		</section>
	);
}
