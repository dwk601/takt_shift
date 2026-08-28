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
			className="rounded-2xl border border-red-300/60 bg-red-50/80 p-4 text-red-950 shadow-sm dark:border-red-400/30 dark:bg-red-950/30 dark:text-red-100"
		>
			<h2 className="font-bold">{label}</h2>
			<ul className="mt-2 space-y-2 text-sm">
				{violations.map((violation) => (
					<li
						key={`${violation.code}-${violation.orderId ?? ""}-${violation.machineId ?? ""}-${violation.message}`}
					>
						<strong className="mr-2 font-extrabold tracking-wide">
							{violation.code}
						</strong>
						<span>{violation.message}</span>
					</li>
				))}
			</ul>
		</section>
	);
}
