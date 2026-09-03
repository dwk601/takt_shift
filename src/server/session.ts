import {
	getCookie,
	getRequestHeaders,
	setCookie,
} from "@tanstack/react-start/server";
import { auth } from "./auth";

const ANONYMOUS_COOKIE = "takt_anon_id";
const ANONYMOUS_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

function anonymousUserId(): string {
	const existing = getCookie(ANONYMOUS_COOKIE);
	if (existing) return existing;

	const anonymousId = crypto.randomUUID();
	setCookie(ANONYMOUS_COOKIE, anonymousId, {
		httpOnly: true,
		maxAge: ANONYMOUS_MAX_AGE_SECONDS,
		path: "/",
		sameSite: "lax",
	});
	return anonymousId;
}

export async function getSessionUserId(): Promise<string> {
	const session = await auth.api.getSession({
		headers: getRequestHeaders(),
	});
	return session?.user.id ?? anonymousUserId();
}
