import { createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";

import { THEME_INIT_SCRIPT } from "../lib/theme";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
	head: () => ({
		meta: [
			{
				charSet: "utf-8",
			},
			{
				name: "viewport",
				content: "width=device-width, initial-scale=1",
			},
			{
				title: "TanStack Start Starter",
			},
		],
		links: [
			{
				rel: "preload",
				as: "font",
				type: "font/woff2",
				crossOrigin: "",
				href: "/fonts/geist-variable.woff2",
			},
			{
				rel: "preload",
				as: "font",
				type: "font/woff2",
				crossOrigin: "",
				href: "/fonts/geist-mono-variable.woff2",
			},
			{
				rel: "stylesheet",
				href: appCss,
			},
		],
	}),
	shellComponent: RootDocument,
});

function RootDocument({ children }: { children: React.ReactNode }) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<HeadContent />
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: static, non-user-derived theme bootstrap */}
				<script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
			</head>
			<body>
				{children}
				<Scripts />
			</body>
		</html>
	);
}
