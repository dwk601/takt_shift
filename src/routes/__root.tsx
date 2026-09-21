import {
	createRootRoute,
	HeadContent,
	Link,
	Scripts,
	useRouterState,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { createContext, useContext, useState } from "react";
import { AppNav } from "../components/app-nav";
import { AppStatus } from "../components/app-status";
import { ThemeToggle } from "../components/theme-toggle";
import { THEME_INIT_SCRIPT } from "../lib/theme";
import appCss from "../styles.css?url";

interface ReviewBoundaryContextValue {
	setInReview: (inReview: boolean) => void;
}

const ReviewBoundaryContext = createContext<ReviewBoundaryContextValue | null>(
	null,
);

export function useReviewBoundary() {
	const context = useContext(ReviewBoundaryContext);
	if (!context) {
		throw new Error("useReviewBoundary must be used inside RootDocument.");
	}
	return context;
}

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
				title: "takt_shift",
			},
			{
				name: "description",
				content:
					"A WebMCP production-scheduling sandbox with a human approval gate.",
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
			{
				rel: "icon",
				type: "image/x-icon",
				href: "/favicon.ico",
			},
		],
	}),
	notFoundComponent: () => <AppStatus kind="not-found" />,
	errorComponent: () => <AppStatus kind="error" />,
	shellComponent: RootDocument,
});

function RootDocument({ children }: { children: ReactNode }) {
	const [inReview, setInReview] = useState(false);
	const pathname = useRouterState({
		select: (state) => state.location.pathname,
	});
	const isWorkspaceRoute =
		pathname === "/workspace" || pathname.startsWith("/workspace/");

	return (
		<html lang="en" suppressHydrationWarning>
			<head>
				<HeadContent />
				{/* biome-ignore lint/security/noDangerouslySetInnerHtml: static, non-user-derived theme bootstrap */}
				<script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
				<script
					defer
					src="https://analytics.gongu.xyz/script.js"
					data-website-id="a2870e43-106d-4045-ac94-6092346215d7"
				/>
			</head>
			<body>
				<ReviewBoundaryContext.Provider value={{ setInReview }}>
					<header
						aria-hidden={inReview}
						className="app-chrome mx-auto flex w-full max-w-[1200px] justify-between gap-4 px-4 py-3 md:px-6 lg:px-8"
						inert={inReview}
					>
						{isWorkspaceRoute ? (
							<AppNav />
						) : (
							<Link
								className="app-brand rounded px-2 py-2 text-sm font-semibold tracking-[-0.01em] text-fg outline-hidden focus-visible:ring-2 focus-visible:ring-accent"
								to="/"
							>
								takt_shift
							</Link>
						)}
						<div className="flex items-center gap-3">
							{!isWorkspaceRoute && <ThemeToggle />}
						</div>
					</header>
					{children}
					<Scripts />
				</ReviewBoundaryContext.Provider>
			</body>
		</html>
	);
}
