import { ClientOnly, createFileRoute } from "@tanstack/react-router";
import { SandboxPage } from "../components/sandbox-page";
import { ScenarioProvider } from "../state/scenario-context";
import { WebMcpBootstrap } from "../webmcp/tools";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
	return (
		<ScenarioProvider>
			<SandboxPage />
			<ClientOnly fallback={null}>
				<WebMcpBootstrap />
			</ClientOnly>
		</ScenarioProvider>
	);
}
