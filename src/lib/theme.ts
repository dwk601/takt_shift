export type Theme = "light" | "dark";

export const STORAGE_KEY = "takt-shift-theme";

export function isTheme(value: unknown): value is Theme {
	return value === "light" || value === "dark";
}

export function readStoredTheme(): Theme | null {
	if (typeof window === "undefined") {
		return null;
	}

	try {
		const storedTheme = window.localStorage.getItem(STORAGE_KEY);
		return isTheme(storedTheme) ? storedTheme : null;
	} catch {
		return null;
	}
}

export function readCurrentTheme(): Theme {
	const documentTheme =
		typeof document === "undefined"
			? undefined
			: document.documentElement.dataset.theme;

	if (isTheme(documentTheme)) {
		return documentTheme;
	}

	return typeof window !== "undefined" &&
		window.matchMedia("(prefers-color-scheme: dark)").matches
		? "dark"
		: "light";
}

export function applyTheme(theme: Theme): void {
	if (typeof document === "undefined") {
		return;
	}

	document.documentElement.dataset.theme = theme;

	if (typeof window === "undefined") {
		return;
	}

	try {
		window.localStorage.setItem(STORAGE_KEY, theme);
	} catch {
		// Ignore unavailable storage.
	}
}

export const THEME_INIT_SCRIPT = `(()=>{try{const e="light",t="dark";let n=null;try{n=window.localStorage.getItem(${JSON.stringify(STORAGE_KEY)})}catch{}document.documentElement.dataset.theme=n===e||n===t?n:window.matchMedia("(prefers-color-scheme: dark)").matches?t:e}catch{}})()`;
