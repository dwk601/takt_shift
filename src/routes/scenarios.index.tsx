import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { ScenarioList } from "../components/scenario-list";
import { loadSandbox } from "../server/sandbox";
import { ScenarioProvider } from "../state/scenario-context";
import { AuthenticatedWebMcpBootstrap, WebMcpBootstrap } from "../webmcp/tools";

export const Route = createFileRoute("/scenarios/")({
	loader: () => loadSandbox(),
	component: Scenarios,
});

function Scenarios() {
	const initialState = Route.useLoaderData();

	return (
		<>
			<ClientOnly fallback={null}>
				<WebMcpBootstrap />
			</ClientOnly>
			<ScenarioProvider initialState={initialState}>
				<ScenarioList />
				<ClientOnly fallback={null}>
					<AuthenticatedWebMcpBootstrap />
				</ClientOnly>
			</ScenarioProvider>
		</>
	);
}
