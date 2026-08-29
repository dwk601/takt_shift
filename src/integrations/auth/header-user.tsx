import { useRouter, useRouterState } from "@tanstack/react-router";
import { useState } from "react";
import { authClient } from "../../lib/auth-client";

export default function HeaderUser() {
	const router = useRouter();
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const { data: session, isPending } = authClient.useSession();
	const isWorkspaceRoute =
		pathname === "/workspace" || pathname.startsWith("/workspace/");
	const [error, setError] = useState<string | null>(null);

	if (isPending || !isWorkspaceRoute) return null;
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

	async function handleSignOut() {
		setError(null);
		try {
			const result = await authClient.signOut();
			if (result.error) {
				setError(result.error.message ?? "Could not sign out.");
				return;
			}
			await router.invalidate();
			window.location.assign("/sign-in");
		} catch (caught) {
			setError(
				caught instanceof Error ? caught.message : "Could not sign out.",
			);
		}
	}

	return (
		<div className="session-chrome flex items-center gap-3 text-sm">
			<span className="text-fg-muted">{session.user.email}</span>
			{error && (
				<span aria-live="polite" className="text-danger" role="alert">
					{error}
				</span>
			)}
			<button
				className="rounded border border-line bg-surface px-3 py-2 font-semibold text-fg hover:bg-surface-raised focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
				onClick={() => void handleSignOut()}
				type="button"
			>
				Sign out
			</button>
		</div>
	);
}
