import { createFileRoute, Link } from "@tanstack/react-router";
import { computeKpis } from "../domain/kpi";
import { MAX_REVISIONS } from "../domain/types";
import { loadSandbox } from "../server/sandbox";

export const Route = createFileRoute("/workspace/revisions/")({
	loader: () => loadSandbox(),
	component: Revisions,
});

function Revisions() {
	const state = Route.useLoaderData();
	const revisions = state.revisions.slice().reverse();

	return (
		<main className="sandbox-shell page-wrap max-w-[1200px] px-4 py-7 md:px-6 md:py-8 lg:px-8 lg:py-9">
			<header className="border-b border-line pb-8">
				<p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
					TAKT / SHIFT
				</p>
				<h1 className="mt-3 text-[clamp(2.25rem,4vw,3.25rem)] font-semibold leading-[1.08] tracking-[-0.02em] text-fg">
					Committed revisions
				</h1>
				<p className="mt-4 max-w-2xl text-sm leading-6 text-fg-muted">
					Review the committed schedule history without changing the active
					scenario or baseline.
				</p>
			</header>

			<section className="mt-8">
				<div className="flex flex-wrap items-end justify-between gap-3">
					<div>
						<h2 className="text-xl font-semibold text-fg">Revision history</h2>
						<p className="mt-1 text-sm text-fg-muted">
							<span className="font-mono tabular-nums">{revisions.length}</span>{" "}
							retained revisions
						</p>
					</div>
				</div>

				<ul className="mt-4 divide-y divide-line border-y border-line">
					{revisions.map((revision) => {
						const kpis = computeKpis(revision.schedule, state.catalog);
						return (
							<li className="py-4" key={revision.number}>
								<div className="flex flex-wrap items-start justify-between gap-4">
									<div>
										<div className="flex flex-wrap items-center gap-2">
											<span className="font-mono text-lg font-semibold tabular-nums text-fg">
												Revision {revision.number}
											</span>
											{revision.number === state.revision && (
												<span className="rounded-sm border border-ok/40 bg-ok/10 px-2 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-ok">
													Current
												</span>
											)}
										</div>
										<p className="mt-2 text-xs text-fg-muted">
											<span className="font-mono tabular-nums">
												{revision.schedule.placements.length}
											</span>{" "}
											placements
										</p>
									</div>
									<Link
										className="rounded border border-line bg-surface px-3 py-2 text-sm font-semibold text-fg outline-hidden hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-accent"
										params={{ revisionNumber: String(revision.number) }}
										to="/workspace/revisions/$revisionNumber"
									>
										View revision
									</Link>
								</div>
								<div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 border-t border-line pt-3 text-xs text-fg-muted sm:grid-cols-4">
									<span>
										Makespan{" "}
										<strong className="font-mono font-semibold tabular-nums text-fg">
											{kpis.makespanMinutes} min
										</strong>
									</span>
									<span>
										Overtime{" "}
										<strong className="font-mono font-semibold tabular-nums text-fg">
											{kpis.overtimeMinutes} min
										</strong>
									</span>
									<span>
										Paint changes{" "}
										<strong className="font-mono font-semibold tabular-nums text-fg">
											{kpis.paintChanges}
										</strong>
									</span>
									<span>
										Late{" "}
										<strong className="font-mono font-semibold tabular-nums text-fg">
											{kpis.lateOrders}
										</strong>
									</span>
								</div>
							</li>
						);
					})}
				</ul>
				<p className="mt-4 text-xs text-fg-muted">
					History keeps the newest {MAX_REVISIONS} committed revisions.
				</p>
			</section>
		</main>
	);
}
