import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { activeScenario } from "../domain/selectors";
import type { Violation } from "../domain/types";
import { useReviewBoundary } from "../routes/__root";
import { useScenarioSnapshot } from "../state/scenario-context";
import type { ScenarioDispatchResult } from "../state/scenario-store";
import { ApprovalDialog } from "./approval-dialog";
import { ComparisonView } from "./comparison-view";
import { Controls } from "./controls";
import { FactoryInspector } from "./factory-inspector";
import { KpiPanel } from "./kpi-panel";
import { ScenarioBoard } from "./scenario-board";
import { ThemeToggle } from "./theme-toggle";
import { ViolationList } from "./violation-list";

function findReviewControl(): HTMLButtonElement | null {
	if (typeof document === "undefined") return null;
	return (
		Array.from(
			document.querySelectorAll<HTMLButtonElement>("main button"),
		).find((button) => button.textContent?.trim() === "Request human review") ??
		null
	);
}

export function SandboxPage() {
	const state = useScenarioSnapshot();
	const { setInReview } = useReviewBoundary();
	const reviewOpenerRef = useRef<HTMLButtonElement | null>(null);
	const previousStatusRef = useRef<typeof state.status | null>(null);
	const [lastRejections, setLastRejections] = useState<Violation[]>([]);
	const [lastOptimization, setLastOptimization] = useState<{
		improved: boolean;
		boundExhausted: boolean;
	} | null>(null);
	const [authRequired, setAuthRequired] = useState(false);
	const scenario = activeScenario(state);
	const currentSchedule = scenario?.schedule ?? state.committed.schedule;

	useEffect(() => {
		setInReview(state.status === "in_review");
	}, [setInReview, state.status]);

	useEffect(() => {
		return () => {
			setInReview(false);
		};
	}, [setInReview]);

	useEffect(() => {
		const wasInReview = previousStatusRef.current === "in_review";
		const isInReview = state.status === "in_review";

		if (isInReview && !wasInReview) {
			reviewOpenerRef.current ??= findReviewControl();
			document
				.querySelector<HTMLButtonElement>('[role="dialog"] button')
				?.focus();
		}

		if (!isInReview && wasInReview) {
			const opener = reviewOpenerRef.current ?? findReviewControl();
			if (opener?.isConnected && !opener.disabled) {
				opener.focus();
			} else {
				const main = document.querySelector<HTMLElement>("main");
				if (main) {
					main.tabIndex = -1;
					main.focus();
				}
			}
			reviewOpenerRef.current = null;
		}

		previousStatusRef.current = state.status;
	}, [state.status]);

	function handleCommandResult(result: ScenarioDispatchResult) {
		const rejections = "rejections" in result ? result.rejections : [];
		setLastRejections(rejections);
		if (!result.ok) {
			setLastOptimization(null);
			if (result.reason === "unauthenticated") setAuthRequired(true);
			return;
		}
		setAuthRequired(false);
		setLastOptimization(
			result.improved === undefined
				? null
				: {
						improved: result.improved,
						boundExhausted: result.boundExhausted ?? false,
					},
		);
	}

	return (
		<>
			<main
				className="sandbox-shell page-wrap max-w-[1200px] px-4 py-7 md:px-6 md:py-8 lg:px-8 lg:py-9"
				onClickCapture={(event) => {
					const target = event.target;
					if (!(target instanceof HTMLElement)) return;
					const button = target.closest("button");
					if (
						button instanceof HTMLButtonElement &&
						button.textContent?.trim() === "Request human review"
					) {
						reviewOpenerRef.current = button;
					}
				}}
				inert={state.status === "in_review"}
			>
				{authRequired && (
					<div
						aria-live="assertive"
						className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-fg"
						role="alert"
					>
						<span>Your session expired. Sign in to save further changes.</span>
						<a
							className="rounded border border-line bg-surface px-3 py-2 font-semibold text-fg hover:bg-surface-raised focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
							href="/sign-in"
						>
							Sign in
						</a>
					</div>
				)}
				<header className="flex flex-wrap items-end justify-between gap-8 border-b border-line pb-8">
					<div>
						<p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
							TAKT / SHIFT
						</p>
						<h1 className="mt-3 max-w-3xl text-[clamp(2.25rem,4vw,3.25rem)] font-semibold leading-[1.08] tracking-[-0.02em] text-fg">
							A safe place to tune the line.
						</h1>
						<p className="mt-4 max-w-2xl text-sm leading-6 text-fg-muted">
							Inspect the synthetic paint cell, try deterministic schedule
							changes, and hand a candidate to a human before anything becomes
							the new baseline.
						</p>
					</div>
					<div className="flex items-end gap-3">
						<div className="border-l border-line py-1 pl-4 text-sm">
							<p className="text-xs font-medium uppercase tracking-[0.08em] text-fg-muted">
								Sandbox status
							</p>
							<p className="mt-2 text-fg-muted">
								<span className="status-fade capitalize text-fg">
									{state.status.replace("_", " ")}
								</span>{" "}
								· revision{" "}
								<span className="status-fade font-mono tabular-nums text-fg">
									{state.revision}
								</span>
							</p>
						</div>
						<ThemeToggle />
					</div>
				</header>

				{scenario ? (
					<div className="space-y-8 border-t border-line pt-8 lg:space-y-9">
						<FactoryInspector state={state} />
						<Controls onCommandResult={handleCommandResult} />
						<ViolationList violations={lastRejections} />
						{lastOptimization && (
							<section
								aria-live="polite"
								className="border-t border-line py-4 text-sm text-fg-muted"
							>
								<p className="font-extrabold">
									{lastOptimization.improved
										? "Optimizer found a feasible improvement."
										: "Optimizer found no feasible improvement; the draft is unchanged."}
								</p>
								{lastOptimization.boundExhausted && (
									<p className="mt-1">
										The bounded search stopped after reaching its candidate
										limit.
									</p>
								)}
							</section>
						)}
						<ScenarioBoard
							scenario={scenario}
							catalog={state.catalog}
							canEdit={state.status === "draft"}
							onCommandResult={handleCommandResult}
						/>
						<KpiPanel catalog={state.catalog} schedule={currentSchedule} />
						<ComparisonView
							scenario={scenario}
							baseline={state.committed}
							catalog={state.catalog}
						/>
					</div>
				) : (
					<>
						<section className="border-t border-line pt-8">
							<div className="rounded border border-line bg-surface p-6 sm:p-8">
								<h2 className="text-xl font-semibold text-fg">
									No scenario selected
								</h2>
								<p className="mt-2 max-w-xl text-sm leading-6 text-fg-muted">
									Choose a draft from the scenario workspace to inspect and edit
									its schedule.
								</p>
								<Link
									className="mt-5 inline-flex rounded border border-line bg-surface-raised px-4 py-2.5 text-sm font-semibold text-fg outline-hidden hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-accent"
									to="/workspace/scenarios"
								>
									Open scenarios
								</Link>
							</div>
						</section>
						<Controls onCommandResult={handleCommandResult} />
					</>
				)}
			</main>
			<ApprovalDialog onCommandResult={handleCommandResult} />
		</>
	);
}
