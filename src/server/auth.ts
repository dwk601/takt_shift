import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { db } from "../db";
import * as authSchema from "../db/auth-schema";

export const auth = betterAuth({
	database: drizzleAdapter(db, { provider: "sqlite", schema: authSchema }),
	emailAndPassword: { enabled: true },
	plugins: [tanstackStartCookies()],
});
