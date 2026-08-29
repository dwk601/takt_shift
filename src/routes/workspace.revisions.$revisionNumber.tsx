import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { ComparisonView } from "../components/comparison-view";
import { KpiPanel } from "../components/kpi-panel";
import { ScheduleBoard } from "../components/schedule-board";
import {
	asScenario,
	previousRevision,
	revisionByNumber,
} from "../domain/selectors";
import { loadSandbox } from "../server/sandbox";

export const Route = createFileRoute("/workspace/revisions/$revisionNumber")({
	loader: async ({ params }) => {
		const state = await loadSandbox();
		const revision = revisionByNumber(state, Number(params.revisionNumber));
		if (!revision) throw notFound();
		return { state, revision };
	},
	component: RevisionDetail,
});

function RevisionDetail() {
	const { state, revision } = Route.useLoaderData();
	const previous = previousRevision(state, revision.number);

	return (
		<main className="sandbox-shell page-wrap max-w-[1200px] px-4 py-7 md:px-6 md:py-8 lg:px-8 lg:py-9">
			<header className="border-b border-line pb-8">
				<Link
					className="text-sm font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
					to="/workspace/revisions"
				>
					← Revision history
				</Link>
				<div className="mt-5 flex flex-wrap items-end justify-between gap-4">
					<div>
						<p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
							TAKT / SHIFT
						</p>
						<h1 className="mt-3 text-[clamp(2.25rem,4vw,3.25rem)] font-semibold leading-[1.08] tracking-[-0.02em] text-fg">
							Committed revision {revision.number}
						</h1>
						<p className="mt-4 max-w-2xl text-sm leading-6 text-fg-muted">
							Read-only view of the schedule committed at revision{" "}
							<span className="font-mono tabular-nums">{revision.number}</span>.
						</p>
					</div>
					{revision.number === state.revision && (
						<span className="rounded-sm border border-ok/40 bg-ok/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-ok">
							Current
						</span>
					)}
				</div>
			</header>

			<div className="mt-8 space-y-8 lg:space-y-9">
				<ScheduleBoard catalog={state.catalog} schedule={revision.schedule} />
				<KpiPanel catalog={state.catalog} schedule={revision.schedule} />
				{previous ? (
					<ComparisonView
						scenario={asScenario(revision, previous.number)}
						baseline={previous}
						catalog={state.catalog}
					/>
				) : (
					<p className="border-t border-line pt-6 text-sm text-fg-muted">
						Previous revision not retained; nothing to compare.
					</p>
				)}
			</div>
		</main>
	);
}
