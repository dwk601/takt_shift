import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { SandboxPage } from "../components/sandbox-page";
import { loadSandbox } from "../server/sandbox";
import { ScenarioProvider } from "../state/scenario-context";
import { AuthenticatedWebMcpBootstrap } from "../webmcp/tools";

export const Route = createFileRoute("/workspace/")({
	loader: () => loadSandbox(),
	component: Workspace,
});

function Workspace() {
	const initialState = Route.useLoaderData();

	return (
		<ScenarioProvider initialState={initialState}>
			<SandboxPage />
			<ClientOnly fallback={null}>
				<AuthenticatedWebMcpBootstrap />
			</ClientOnly>
		</ScenarioProvider>
	);
}
