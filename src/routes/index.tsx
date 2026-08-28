import { Show, SignInButton } from "@clerk/tanstack-react-start";
import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { SandboxPage } from "../components/sandbox-page";
import { loadSandbox } from "../server/sandbox";
import { ScenarioProvider } from "../state/scenario-context";
import { AuthenticatedWebMcpBootstrap, WebMcpBootstrap } from "../webmcp/tools";

export const Route = createFileRoute("/")({
	loader: () => loadSandbox(),
	component: Home,
});

function Home() {
	const initialState = Route.useLoaderData();

	return (
		<>
			<ClientOnly fallback={null}>
				<WebMcpBootstrap />
			</ClientOnly>
			<Show when="signed-in">
				<ScenarioProvider initialState={initialState}>
					<SandboxPage />
					<ClientOnly fallback={null}>
						<AuthenticatedWebMcpBootstrap />
					</ClientOnly>
				</ScenarioProvider>
			</Show>
			<Show when="signed-out">
				<section className="page-wrap max-w-[1200px] px-4 py-12 md:px-6 lg:px-8">
					<h1 className="text-2xl font-semibold text-fg">
						Sign in to open your sandbox.
					</h1>
					<div className="mt-4">
						<SignInButton />
					</div>
				</section>
			</Show>
		</>
	);
}
