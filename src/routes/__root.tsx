import { createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import type { ReactNode } from "react";
import HeaderUser from "../integrations/clerk/header-user";
import AppClerkProvider from "../integrations/clerk/provider";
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

function RootDocument({ children }: { children: ReactNode }) {
	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<HeadContent />
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: static, non-user-derived theme bootstrap */}
				<script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
			</head>
			<body>
				<AppClerkProvider>
					<header className="mx-auto flex w-full max-w-[1200px] justify-end px-4 py-3 md:px-6 lg:px-8">
						<HeaderUser />
					</header>
					{children}
				</AppClerkProvider>
				<Scripts />
			</body>
		</html>
	);
}
