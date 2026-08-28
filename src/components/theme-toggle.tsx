import { Moon, Sun } from "lucide-react";

import { applyTheme, readCurrentTheme } from "../lib/theme";

const quietButtonClass =
	"rounded border px-4 py-2.5 text-sm font-semibold outline-hidden focus-visible:ring-2 focus-visible:ring-accent active:translate-y-px ui-transition disabled:cursor-not-allowed disabled:opacity-45 border-transparent bg-transparent text-fg-muted hover:bg-surface-raised hover:text-fg";

export function ThemeToggle() {
	return (
		<button
			aria-label="Toggle light and dark theme"
			className={quietButtonClass}
			onClick={() => {
				const currentTheme = readCurrentTheme();
				applyTheme(currentTheme === "dark" ? "light" : "dark");
			}}
			type="button"
		>
			<Sun
				aria-hidden="true"
				className="theme-icon-light size-4"
				strokeWidth={1.5}
			/>
			<Moon
				aria-hidden="true"
				className="theme-icon-dark size-4"
				strokeWidth={1.5}
			/>
		</button>
	);
}
