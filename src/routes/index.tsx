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
			<ScenarioProvider initialState={initialState}>
				<SandboxPage />
				<ClientOnly fallback={null}>
					<AuthenticatedWebMcpBootstrap />
				</ClientOnly>
			</ScenarioProvider>
		</>
	);
}
