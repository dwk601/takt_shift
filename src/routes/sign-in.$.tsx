import { SignIn } from "@clerk/tanstack-react-start";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/sign-in/$")({
	component: SignInPage,
});

function SignInPage() {
	return (
		<main className="flex min-h-screen items-center justify-center bg-canvas p-6">
			<SignIn fallbackRedirectUrl="/" path="/sign-in" routing="path" />
		</main>
	);
}
