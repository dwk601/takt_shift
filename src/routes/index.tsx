import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { SandboxPage } from "../components/sandbox-page";
import { authClient } from "../lib/auth-client";
import { loadSandbox } from "../server/sandbox";
import { ScenarioProvider } from "../state/scenario-context";
import { AuthenticatedWebMcpBootstrap, WebMcpBootstrap } from "../webmcp/tools";

export const Route = createFileRoute("/")({
	loader: () => loadSandbox(),
	component: Home,
});

function Home() {
	const initialState = Route.useLoaderData();
	const { data: session } = authClient.useSession();

	return (
		<>
			<ClientOnly fallback={null}>
				<WebMcpBootstrap />
			</ClientOnly>
			{session ? (
				<ScenarioProvider initialState={initialState}>
					<SandboxPage />
					<ClientOnly fallback={null}>
						<AuthenticatedWebMcpBootstrap />
					</ClientOnly>
				</ScenarioProvider>
			) : (
				<section className="page-wrap max-w-[1200px] px-4 py-12 md:px-6 lg:px-8">
					<h1 className="text-2xl font-semibold text-fg">
						Sign in to open your sandbox.
					</h1>
					<div className="mt-4">
						<a
							className="rounded border border-accent bg-accent px-4 py-2.5 text-sm font-semibold text-accent-fg hover:bg-accent/90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
							href="/sign-in"
						>
							Sign in
						</a>
					</div>
				</section>
			)}
		</>
	);
}
