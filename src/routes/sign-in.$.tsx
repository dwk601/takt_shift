import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { authClient } from "../lib/auth-client";

export const Route = createFileRoute("/sign-in/$")({
	component: SignInPage,
});

function SignInPage() {
	const router = useRouter();
	const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
	const [name, setName] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [isSubmitting, setIsSubmitting] = useState(false);

	async function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setError(null);
		setIsSubmitting(true);

		try {
			const result =
				mode === "sign-in"
					? await authClient.signIn.email({ email, password })
					: await authClient.signUp.email({ name, email, password });

			if (result.error) {
				setError(result.error.message ?? "Authentication failed.");
				return;
			}

			await router.invalidate();
			await router.navigate({ to: "/workspace" });
		} catch (caught) {
			setError(
				caught instanceof Error ? caught.message : "Authentication failed.",
			);
		} finally {
			setIsSubmitting(false);
		}
	}

	function switchMode(nextMode: "sign-in" | "sign-up") {
		setMode(nextMode);
		setError(null);
	}

	return (
		<main className="auth-page flex min-h-[100dvh] items-center justify-center bg-canvas p-6">
			<section className="auth-panel w-full max-w-md rounded border border-line bg-surface p-6 text-fg sm:p-8">
				<p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
					TAKT / SHIFT
				</p>
				<h1 className="mt-3 text-2xl font-semibold">
					{mode === "sign-in" ? "Sign in" : "Create your account"}
				</h1>
				<p className="mt-2 text-sm leading-6 text-fg-muted">
					{mode === "sign-in"
						? "Sign in to open your production-scheduling sandbox."
						: "Create a local account to open your production-scheduling sandbox."}
				</p>

				<form
					className="mt-6 space-y-4"
					onSubmit={(event) => void handleSubmit(event)}
				>
					{mode === "sign-up" && (
						<label className="block text-xs font-semibold uppercase tracking-[0.08em] text-fg-muted">
							Name
							<input
								autoComplete="name"
								className="mt-1 block w-full rounded border border-line bg-surface px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-fg outline-hidden focus-visible:ring-2 focus-visible:ring-accent ui-transition"
								required
								value={name}
								onChange={(event) => setName(event.target.value)}
							/>
						</label>
					)}
					<label className="block text-xs font-semibold uppercase tracking-[0.08em] text-fg-muted">
						Email
						<input
							autoComplete="email"
							className="mt-1 block w-full rounded border border-line bg-surface px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-fg outline-hidden focus-visible:ring-2 focus-visible:ring-accent ui-transition"
							required
							type="email"
							value={email}
							onChange={(event) => setEmail(event.target.value)}
						/>
					</label>
					<label className="block text-xs font-semibold uppercase tracking-[0.08em] text-fg-muted">
						Password
						<input
							autoComplete={
								mode === "sign-in" ? "current-password" : "new-password"
							}
							className="mt-1 block w-full rounded border border-line bg-surface px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-fg outline-hidden focus-visible:ring-2 focus-visible:ring-accent ui-transition"
							minLength={8}
							required
							type="password"
							value={password}
							onChange={(event) => setPassword(event.target.value)}
						/>
					</label>

					{error && (
						<p aria-live="polite" className="text-sm text-danger" role="alert">
							{error}
						</p>
					)}

					<button
						className="w-full rounded border border-accent bg-accent px-4 py-2.5 text-sm font-semibold text-accent-fg outline-hidden hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45 ui-transition"
						disabled={isSubmitting}
						type="submit"
					>
						{isSubmitting
							? "Working..."
							: mode === "sign-in"
								? "Sign in"
								: "Create account"}
					</button>
				</form>

				<div className="mt-6 border-t border-line pt-5 text-center text-sm text-fg-muted">
					{mode === "sign-in" ? "Need an account?" : "Already have an account?"}{" "}
					<button
						className="font-semibold text-accent hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
						onClick={() =>
							switchMode(mode === "sign-in" ? "sign-up" : "sign-in")
						}
						type="button"
					>
						{mode === "sign-in" ? "Create one" : "Sign in"}
					</button>
				</div>
			</section>
		</main>
	);
}
