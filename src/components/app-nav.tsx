import { Link } from "@tanstack/react-router";

const linkClass =
	"rounded px-2.5 py-2 text-sm font-semibold text-fg-muted outline-hidden hover:bg-surface-raised hover:text-fg focus-visible:ring-2 focus-visible:ring-accent";
const activeLinkClass =
	"rounded bg-surface-raised px-2.5 py-2 text-sm font-semibold text-fg outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

export function AppNav() {
	return (
		<nav aria-label="Primary" className="app-nav flex items-center gap-1">
			<Link
				activeOptions={{ exact: true }}
				activeProps={{ className: activeLinkClass }}
				className={linkClass}
				to="/workspace"
			>
				Workspace
			</Link>
			<Link
				activeProps={{ className: activeLinkClass }}
				className={linkClass}
				to="/workspace/scenarios"
			>
				Scenarios
			</Link>
			<Link
				activeProps={{ className: activeLinkClass }}
				className={linkClass}
				to="/workspace/revisions"
			>
				Revisions
			</Link>
		</nav>
	);
}
