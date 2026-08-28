import { redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import type { MutatingServerResult } from "./auth-result";
import { dispatchForUser, loadOrSeed } from "./sandbox-repo";
import { getSessionUserId } from "./session";
import { validateCommand } from "./validate-command";

export const loadSandbox = createServerFn({ method: "GET" }).handler(
	async () => {
		const userId = await getSessionUserId();
		if (!userId) throw redirect({ href: "/sign-in" });
		return loadOrSeed(userId);
	},
);

export const dispatchCommand = createServerFn({ method: "POST" })
	.validator((data: unknown) => data)
	.handler(async ({ data }): Promise<MutatingServerResult> => {
		const userId = await getSessionUserId();
		if (!userId) return { ok: false, reason: "unauthenticated" };

		const parsed = validateCommand(data);
		if (!parsed.ok) {
			return {
				ok: false,
				reason: "invalid_input",
				rejections: [parsed.rejection],
			};
		}

		return { ok: true, ...dispatchForUser(userId, parsed.command) };
	});
