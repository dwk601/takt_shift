import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { isStale } from "../domain/selectors";
import { MAX_SCENARIOS, type Violation } from "../domain/types";
import {
	useScenarioSnapshot,
	useScenarioStore,
} from "../state/scenario-context";
import type { ScenarioDispatchResult } from "../state/scenario-store";
import { ViolationList } from "./violation-list";

const buttonClass =
	"rounded border border-line bg-surface px-3 py-2 text-sm font-semibold text-fg outline-hidden hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45";
const primaryButtonClass =
	"rounded border border-accent bg-accent px-3 py-2 text-sm font-semibold text-accent-fg outline-hidden hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45";

function statusClass(status: string): string {
	if (status === "in_review") {
		return "border-warn/40 bg-warn/10 text-warn";
	}
	return "border-line bg-surface-raised text-fg-muted";
}

export function ScenarioList() {
	const state = useScenarioSnapshot();
	const { dispatchCommand } = useScenarioStore();
	const navigate = useNavigate();
	const [scenarioId, setScenarioId] = useState("scenario-1");
	const [label, setLabel] = useState("Balanced paint run");
	const [renamingId, setRenamingId] = useState<string | null>(null);
	const [renameLabel, setRenameLabel] = useState("");
	const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
	const [lastRejections, setLastRejections] = useState<Violation[]>([]);
	const [authRequired, setAuthRequired] = useState(false);
	const inReview = state.status === "in_review";
	const atLimit = state.scenarios.length >= MAX_SCENARIOS;

	function recordResult(result: ScenarioDispatchResult): void {
		setLastRejections("rejections" in result ? result.rejections : []);
		if (!result.ok) {
			if (result.reason === "unauthenticated") setAuthRequired(true);
			return;
		}
		setAuthRequired(false);
	}

	async function createScenario(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const result = await dispatchCommand({
			type: "create_scenario",
			scenarioId: scenarioId.trim(),
			label,
		});
		recordResult(result);
	}

	async function openScenario(id: string): Promise<void> {
		const result = await dispatchCommand({
			type: "select_scenario",
			scenarioId: id,
		});
		recordResult(result);
		if (!result.ok) return;
		if (result.rejections.length === 0) {
			await navigate({ to: "/workspace" });
		}
	}

	async function renameScenario(
		event: React.FormEvent<HTMLFormElement>,
		id: string,
	): Promise<void> {
		event.preventDefault();
		const result = await dispatchCommand({
			type: "rename_scenario",
			scenarioId: id,
			label: renameLabel,
		});
		recordResult(result);
		if (result.ok && result.rejections.length === 0) {
			setRenamingId(null);
		}
	}

	async function deleteScenario(id: string): Promise<void> {
		const result = await dispatchCommand({
			type: "delete_scenario",
			scenarioId: id,
		});
		recordResult(result);
		if (result.ok && result.rejections.length === 0) {
			setConfirmDeleteId(null);
		}
	}

	return (
		<main className="sandbox-shell page-wrap max-w-[1200px] px-4 py-7 md:px-6 md:py-8 lg:px-8 lg:py-9">
			<header className="border-b border-line pb-8">
				<p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
					TAKT / SHIFT
				</p>
				<h1 className="mt-3 text-[clamp(2.25rem,4vw,3.25rem)] font-semibold leading-[1.08] tracking-[-0.02em] text-fg">
					Scenario workspace
				</h1>
				<p className="mt-4 max-w-2xl text-sm leading-6 text-fg-muted">
					Keep independent scheduling drafts separate from the committed
					baseline. Open one scenario in the workspace when you are ready to
					edit it.
				</p>
			</header>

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

			<div className="mt-8 space-y-8">
				{inReview && (
					<div className="flex flex-wrap items-center justify-between gap-3 rounded border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-fg">
						<span>A scenario is awaiting human review.</span>
						<Link
							className="rounded border border-line bg-surface px-3 py-2 font-semibold text-fg outline-hidden hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-accent"
							to="/workspace"
						>
							Open workspace
						</Link>
					</div>
				)}

				<form
					className="rounded border border-line bg-surface p-5 sm:p-6"
					id="create-scenario-form"
					onSubmit={createScenario}
				>
					<div>
						<h2 className="text-xl font-semibold text-fg">Create a scenario</h2>
						<p className="mt-2 max-w-2xl text-sm leading-6 text-fg-muted">
							Start from the current committed schedule. The catalog stays fixed
							while each draft remains isolated.
						</p>
					</div>
					<div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-[1fr_1.4fr_auto] md:items-end">
						<label className="text-xs font-semibold uppercase tracking-[0.08em] text-fg-muted">
							Scenario id
							<input
								className="mt-1 block w-full rounded border border-line bg-surface px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-fg outline-hidden focus-visible:ring-2 focus-visible:ring-accent ui-transition disabled:cursor-not-allowed disabled:opacity-45"
								disabled={inReview || atLimit}
								value={scenarioId}
								onChange={(event) => setScenarioId(event.target.value)}
							/>
						</label>
						<label className="text-xs font-semibold uppercase tracking-[0.08em] text-fg-muted">
							Label
							<input
								className="mt-1 block w-full rounded border border-line bg-surface px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-fg outline-hidden focus-visible:ring-2 focus-visible:ring-accent ui-transition disabled:cursor-not-allowed disabled:opacity-45"
								disabled={inReview || atLimit}
								value={label}
								onChange={(event) => setLabel(event.target.value)}
							/>
						</label>
						<button
							className={primaryButtonClass}
							disabled={
								inReview ||
								atLimit ||
								scenarioId.trim() === "" ||
								label.trim() === ""
							}
							type="submit"
						>
							Create scenario
						</button>
					</div>
					<p className="mt-3 text-xs text-fg-muted">
						{inReview
							? "Scenario changes are disabled while a scenario is awaiting review."
							: atLimit
								? `Scenario limit reached: ${MAX_SCENARIOS} scenarios maximum.`
								: `You can retain up to ${MAX_SCENARIOS} scenarios.`}
					</p>
				</form>

				<ViolationList violations={lastRejections} />

				<section>
					<div className="flex flex-wrap items-end justify-between gap-3">
						<div>
							<h2 className="text-xl font-semibold text-fg">Your scenarios</h2>
							<p className="mt-1 text-sm text-fg-muted">
								<span className="font-mono tabular-nums">
									{state.scenarios.length}
								</span>{" "}
								of{" "}
								<span className="font-mono tabular-nums">{MAX_SCENARIOS}</span>{" "}
								available
							</p>
						</div>
					</div>

					{state.scenarios.length === 0 ? (
						<div className="mt-4 rounded border border-line bg-surface p-6 sm:p-8">
							<h3 className="font-semibold text-fg">No scenarios yet</h3>
							<p className="mt-2 text-sm leading-6 text-fg-muted">
								Create a scenario to make an isolated schedule draft.
							</p>
							<a
								className="mt-4 inline-flex text-sm font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
								href="#create-scenario-form"
							>
								Jump to the create form
							</a>
						</div>
					) : (
						<ul className="mt-4 divide-y divide-line border-y border-line">
							{state.scenarios.map((scenario) => (
								<li className="py-4" key={scenario.id}>
									<div className="flex flex-wrap items-start justify-between gap-4">
										<div className="min-w-0">
											<p className="font-mono text-sm font-semibold tabular-nums text-fg">
												{scenario.id}
											</p>
											{renamingId === scenario.id ? (
												<form
													className="mt-2 flex flex-wrap items-center gap-2"
													onSubmit={(event) => {
														void renameScenario(event, scenario.id);
													}}
												>
													<input
														aria-label={`Rename ${scenario.id}`}
														className="rounded border border-line bg-surface px-3 py-2 text-sm font-medium text-fg outline-hidden focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45"
														disabled={inReview}
														value={renameLabel}
														onChange={(event) =>
															setRenameLabel(event.target.value)
														}
													/>
													<button
														className={buttonClass}
														disabled={inReview || renameLabel.trim() === ""}
														type="submit"
													>
														Save name
													</button>
													<button
														className={buttonClass}
														disabled={inReview}
														onClick={() => setRenamingId(null)}
														type="button"
													>
														Cancel
													</button>
												</form>
											) : (
												<p className="mt-1 text-sm text-fg">{scenario.label}</p>
											)}
											<p className="mt-2 text-xs text-fg-muted">
												Branched from revision{" "}
												<span className="font-mono tabular-nums">
													{scenario.branchedFromRevision}
												</span>{" "}
												·{" "}
												<span className="font-mono tabular-nums">
													{scenario.schedule.placements.length}
												</span>{" "}
												orders
											</p>
										</div>
										<div className="flex flex-wrap items-center justify-end gap-2">
											<span
												className={`rounded-sm border px-2 py-1 text-xs font-semibold uppercase tracking-[0.08em] ${statusClass(scenario.status)}`}
											>
												{scenario.status.replace("_", " ")}
											</span>
											{isStale(scenario, state) && (
												<span className="rounded-sm border border-warn/40 bg-warn/10 px-2 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-warn">
													Stale
												</span>
											)}
										</div>
									</div>
									<div className="mt-3 flex flex-wrap gap-2">
										<button
											className={buttonClass}
											disabled={inReview}
											onClick={() => {
												setRenamingId(scenario.id);
												setRenameLabel(scenario.label);
											}}
											type="button"
										>
											Rename
										</button>
										<button
											className={buttonClass}
											disabled={inReview}
											onClick={() => void openScenario(scenario.id)}
											type="button"
										>
											Open
										</button>
										{confirmDeleteId === scenario.id ? (
											<button
												className="rounded border border-danger bg-danger/10 px-3 py-2 text-sm font-semibold text-danger outline-hidden hover:bg-danger/20 focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45"
												disabled={inReview}
												onClick={() => void deleteScenario(scenario.id)}
												type="button"
											>
												Confirm delete
											</button>
										) : (
											<button
												className={buttonClass}
												disabled={inReview}
												onClick={() => setConfirmDeleteId(scenario.id)}
												type="button"
											>
												Delete
											</button>
										)}
									</div>
								</li>
							))}
						</ul>
					)}
				</section>
			</div>
		</main>
	);
}
