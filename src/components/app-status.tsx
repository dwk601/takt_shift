import { Link } from "@tanstack/react-router";

interface AppStatusProps {
	kind: "not-found" | "error";
}

export function AppStatus({ kind }: AppStatusProps) {
	const isNotFound = kind === "not-found";

	return (
		<main className="page-wrap flex min-h-[70vh] items-center bg-canvas px-4 py-12 text-fg md:px-6 lg:px-8">
			<section className="w-full max-w-xl rounded border border-line bg-surface p-6 sm:p-8">
				<p className="text-xs font-semibold uppercase tracking-[0.14em] text-fg-muted">
					TAKT / SHIFT
				</p>
				<h1 className="mt-3 text-2xl font-semibold tracking-tight">
					{isNotFound
						? "That page is not on the schedule."
						: "We could not load the workspace."}
				</h1>
				<p className="mt-3 max-w-lg text-sm leading-6 text-fg-muted">
					{isNotFound
						? "The address may be out of date. Return to the workspace and pick up where you left off."
						: "Something went wrong while opening this workspace. Return to the workspace and try again."}
				</p>
				<div className="mt-6 flex flex-wrap gap-3">
					<Link
						className="inline-flex rounded border border-line bg-surface-raised px-4 py-2.5 text-sm font-semibold text-fg outline-hidden hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-accent"
						to="/"
					>
						Return to public landing
					</Link>
					<Link
						className="inline-flex rounded border border-line bg-surface-raised px-4 py-2.5 text-sm font-semibold text-fg outline-hidden hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-accent"
						to="/workspace"
					>
						Return to workspace
					</Link>
				</div>
			</section>
		</main>
	);
}
