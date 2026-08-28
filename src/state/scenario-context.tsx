import { useServerFn } from "@tanstack/react-start";
import type { ReactNode } from "react";
import {
	createContext,
	useCallback,
	useContext,
	useRef,
	useSyncExternalStore,
} from "react";
import type { SandboxState } from "../domain/types";
import { dispatchCommand as dispatchCommandOnServer } from "../server/sandbox";
import type { Command } from "./commands";
import type { ScenarioDispatchFn, ScenarioStore } from "./scenario-store";
import { createScenarioStore } from "./scenario-store";

const ScenarioStoreContext = createContext<ScenarioStore | null>(null);

export interface ScenarioProviderProps {
	children: ReactNode;
	initialState: SandboxState;
}

export function ScenarioProvider({
	children,
	initialState,
}: ScenarioProviderProps) {
	const dispatchOnServer = useServerFn(dispatchCommandOnServer);
	const dispatchFn = useCallback<ScenarioDispatchFn>(
		(command: Command) => dispatchOnServer({ data: command }),
		[dispatchOnServer],
	);
	const storeRef = useRef<ScenarioStore | null>(null);
	if (!storeRef.current) {
		storeRef.current = createScenarioStore(initialState, dispatchFn);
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
