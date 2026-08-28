import { getRequestHeaders } from "@tanstack/react-start/server";
import { auth } from "./auth";

export async function getSessionUserId(): Promise<string | undefined> {
	const session = await auth.api.getSession({
		headers: getRequestHeaders(),
	});
	return session?.user.id;
}
