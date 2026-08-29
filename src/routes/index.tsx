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
		<main className="landing-page min-h-[100dvh] bg-canvas text-fg">
			<section className="landing-hero page-wrap grid min-h-[calc(100dvh-4.5rem)] grid-cols-1 items-center gap-8 px-4 py-8 md:px-6 md:py-10 lg:grid-cols-[0.9fr_1.1fr] lg:gap-12 lg:px-8 lg:py-12">
				<div className="landing-copy max-w-xl">
					<p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">
						takt_shift / production scheduling
					</p>
					<h1 className="mt-5 max-w-[16ch] text-[clamp(2.75rem,5vw,4rem)] font-semibold leading-[0.98] tracking-[-0.045em] text-fg">
						Tune the line. Keep control.
					</h1>
					<p className="mt-6 max-w-[34rem] text-base leading-7 text-fg-muted">
						Inspect a synthetic factory, test deterministic changes, and keep
						human approval in the loop.
					</p>
					{isPending ? (
						<button
							className="mt-8 inline-flex min-h-11 items-center justify-center rounded border border-line bg-surface-raised px-5 py-3 text-sm font-semibold text-fg-muted outline-hidden disabled:cursor-wait disabled:opacity-70"
							disabled
							type="button"
						>
							Checking session
						</button>
					) : session ? (
						<Link
							className="mt-8 inline-flex min-h-11 items-center justify-center rounded border border-accent bg-accent px-5 py-3 text-sm font-semibold text-accent-fg outline-hidden transition-[background-color,border-color,transform] duration-150 hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-accent active:translate-y-px"
							to="/workspace"
						>
							Open workspace
						</Link>
					) : (
						<a
							className="mt-8 inline-flex min-h-11 items-center justify-center rounded border border-accent bg-accent px-5 py-3 text-sm font-semibold text-accent-fg outline-hidden transition-[background-color,border-color,transform] duration-150 hover:bg-accent/90 focus-visible:ring-2 focus-visible:ring-accent active:translate-y-px"
							href="/sign-in"
						>
							Sign in
						</a>
					)}
				</div>

				<div className="landing-scene-frame min-h-[24rem] overflow-hidden rounded border border-line bg-surface lg:min-h-[34rem]">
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
