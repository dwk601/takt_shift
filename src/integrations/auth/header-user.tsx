import { authClient } from "../../lib/auth-client";

export default function HeaderUser() {
	const { data: session, isPending } = authClient.useSession();

	if (isPending) return null;
	if (!session) {
		return (
			<a
				className="rounded border border-line bg-surface px-3 py-2 text-sm font-semibold text-fg hover:bg-surface-raised focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
				href="/sign-in"
			>
				Sign in
			</a>
		);
	}

	return (
		<div className="flex items-center gap-3 text-sm">
			<span className="text-fg-muted">{session.user.email}</span>
			<button
				className="rounded border border-line bg-surface px-3 py-2 font-semibold text-fg hover:bg-surface-raised focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
				onClick={() => {
					void authClient.signOut();
				}}
				type="button"
			>
				Sign out
			</button>
		</div>
	);
}
