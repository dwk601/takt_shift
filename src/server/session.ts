import { getRequestHeaders } from "@tanstack/react-start/server";
import { auth } from "./auth";

export const PUBLIC_DEMO_USER_ID = "public-demo";

export async function getSessionUserId(): Promise<string> {
	const session = await auth.api.getSession({
		headers: getRequestHeaders(),
	});
	return session?.user.id ?? PUBLIC_DEMO_USER_ID;
}
