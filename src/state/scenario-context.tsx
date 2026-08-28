import type { ReactNode } from "react";
import { createContext, useContext, useRef, useSyncExternalStore } from "react";
import type { SandboxState } from "../domain/types";
import type { ScenarioStore } from "./scenario-store";
import { createScenarioStore } from "./scenario-store";

const ScenarioStoreContext = createContext<ScenarioStore | null>(null);

export interface ScenarioProviderProps {
	children: ReactNode;
	initialState?: SandboxState;
}

export function ScenarioProvider({
	children,
	initialState,
}: ScenarioProviderProps) {
	const storeRef = useRef<ScenarioStore | null>(null);
	if (!storeRef.current) {
		storeRef.current = createScenarioStore(initialState);
	}

	return (
		<ScenarioStoreContext.Provider value={storeRef.current}>
			{children}
		</ScenarioStoreContext.Provider>
	);
}

function useRequiredScenarioStore(): ScenarioStore {
	const store = useContext(ScenarioStoreContext);
	if (!store) {
		throw new Error("useScenarioStore must be used inside ScenarioProvider.");
	}
	return store;
}

export function useScenarioStore(): ScenarioStore {
	return useRequiredScenarioStore();
}

export function useScenarioSnapshot(): SandboxState {
	const store = useRequiredScenarioStore();
	return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
