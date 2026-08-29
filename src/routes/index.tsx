import { ClientOnly, createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { HeroSceneFallback } from "../components/landing/hero-scene-fallback";
import { authClient } from "../lib/auth-client";

const HeroScene = lazy(() =>
	import("../components/landing/hero-scene").then(({ HeroScene: Scene }) => ({
		default: Scene,
	})),
);

export const Route = createFileRoute("/")({
	component: LandingPage,
});

function LandingPage() {
	const { data: session, isPending } = authClient.useSession();
	return (
		<main className="landing-page bg-canvas text-fg">
			<section className="landing-hero page-wrap grid grid-cols-1 items-start gap-6 px-4 py-5 md:px-6 md:py-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-stretch lg:gap-8 lg:px-8 lg:py-6">
				<div className="landing-copy max-w-xl">
					<p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
						takt_shift / production scheduling
					</p>
					<h1 className="mt-3 max-w-[16ch] text-[clamp(2.25rem,4.2vw,3.25rem)] font-semibold leading-[1.05] tracking-[-0.04em] text-fg">
						Tune the line. Keep control.
					</h1>
					<p className="mt-4 max-w-[30rem] text-base leading-6 text-fg-muted">
						Inspect a synthetic factory, test deterministic changes, and keep
						human approval in the loop.
					</p>
					{isPending ? (
						<button
							className="mt-5 inline-flex min-h-11 items-center justify-center rounded border border-line bg-surface-raised px-5 py-3 text-sm font-semibold text-fg-muted outline-hidden disabled:cursor-wait disabled:opacity-70"
							disabled
							type="button"
						>
							Checking session
						</button>
					) : session ? (
						<Link
							className="mt-5 inline-flex min-h-11 items-center justify-center rounded border border-accent bg-accent px-5 py-3 text-sm font-semibold text-accent-fg outline-hidden transition-[background-color,border-color,transform] duration-150 hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-accent active:translate-y-px"
							to="/workspace"
						>
							Open workspace
						</Link>
					) : (
						<a
							className="mt-5 inline-flex min-h-11 items-center justify-center rounded border border-accent bg-accent px-5 py-3 text-sm font-semibold text-accent-fg outline-hidden transition-[background-color,border-color,transform] duration-150 hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-accent active:translate-y-px"
							href="/sign-in"
						>
							Sign in
						</a>
					)}
				</div>

				<div
					aria-label="Factory schedule visual"
					className="landing-scene-frame overflow-hidden rounded border border-line bg-surface"
					role="img"
				>
					<ClientOnly
						fallback={<HeroSceneFallback message="Preparing factory view" />}
					>
						<Suspense
							fallback={<HeroSceneFallback message="Preparing factory view" />}
						>
							<HeroScene />
						</Suspense>
					</ClientOnly>
				</div>
			</section>
		</main>
	);
}
