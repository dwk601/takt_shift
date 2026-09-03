---
name: auth-better-auth
description: Covers Better Auth for takt_shift — local email+password, session cookies, `getSessionUserId()` with the public-demo fallback for public judging access, and the optional /sign-in route. Loads when work mentions Better Auth, sessions, userId, the public demo user, sign-in/out, or "is this user logged in". Not for SQLite/schema (persistence), reducer commands (scenario-state), or WebMCP tool schemas (webmcp-tools).
---

# Auth (Better Auth)

Better Auth provides local email-and-password accounts and cookie-backed sessions. The workspace, however, does **not** require a session: for public judging access, any visitor without a session shares the stable `public-demo` sandbox. A signed-in human (and the browser agent in that browser) still gets their own session user id. There are no roles.

## Wiring

- Install `better-auth` and `@better-auth/drizzle-adapter`.
- `src/server/auth.ts` configures Better Auth with the Drizzle adapter against the existing `db`, `emailAndPassword: { enabled: true }`, and `tanstackStartCookies()` **last** in the plugins array. Do not create a second database connection for auth.
- `src/server/session.ts` owns `getSessionUserId()` and the `PUBLIC_DEMO_USER_ID` constant. It is the only place a user id is derived.
- The `/api/auth/$` route handler at `src/routes/api/auth/$.ts` forwards Better Auth's same-origin auth endpoints.
- `src/lib/auth-client.ts` calls `createAuthClient()` from `better-auth/react` and uses the app's same origin. It is used only by the optional `/sign-in` route; no auth value is exposed through a `VITE_` variable.
- Configure `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`, alongside the existing `DATABASE_URL`. `BETTER_AUTH_SECRET` is server-only; `BETTER_AUTH_URL` is the canonical app origin. There are no `VITE_CLERK_*` or `CLERK_*` variables.
- Better Auth's `user`, `session`, `account`, and `verification` tables live in the **same SQLite file** and the same `drizzle/` journal as `sandboxes`.

## Security boundary

- Call `getSessionUserId()` inside **every server function**, first. It returns the session user's id, or `PUBLIC_DEMO_USER_ID` (`"public-demo"`) when there is no session. It never returns `undefined`.
- Public judging path: loaders load-or-seed the demo user's sandbox; mutations dispatch against it. There is no redirect to `/sign-in` and no `{ ok: false, reason: "unauthenticated" }` result — that reason is not part of `MutatingServerResult`.
- Do not reintroduce a signed-out gate: no redirect to `/sign-in` from a loader, no session-gated WebMCP bootstrap, no "Sign in" chrome on the landing or in the workspace header. `/sign-in` stays as an optional route that must not be required.
- Never accept `userId` from a command payload, query string, hidden input, WebMCP argument, or any other client-controlled value.
- `authClient.useSession()` must not gate access anywhere; the session cookie is resolved server-side only. Do not add session-gated tool registration.
- Keep `createCsrfMiddleware` enabled and filtered to `serverFn`.

## Product rules that stay

- No RBAC, invitations, or multi-tenant organizations unless explicitly asked. Real authenticated users keep an isolated sandbox; anonymous judges share the demo row.
- Signing in is not a second mutation path. After the session check, mutations still use load → reduce → save.
- Do not auto-commit, auto-create a scenario, or reset on login.
- An agent may request review but can never commit. Commit remains a human click in the approval dialog.

## Pitfalls

- Trusting a client-supplied `userId`; always use `getSessionUserId()`.
- Taking the fallback out of the session helper or duplicating `PUBLIC_DEMO_USER_ID` elsewhere — the demo id lives in `src/server/session.ts` only.
- Restoring a signed-out redirect, an `unauthenticated` result variant, or a "Checking session" / "Sign in" CTA; those are locked out by `verify/`.
- Disabling CSRF to make server functions easier. Keep `createCsrfMiddleware` enabled and filtered to `serverFn`.
- Registering another auth cookie plugin after `tanstackStartCookies()`; that plugin must be last.
- Creating a second database for auth or keeping auth tables outside the app's SQLite file and `drizzle/` journal.
- Adding TanStack Devtools as part of auth wiring. Devtools stay out.
- Reintroducing Clerk. Better Auth with local email and password is the only supported auth path.

verify: `npx tsx verify/run-all.ts`, `npx tsc --noEmit`, and `npm run check`. Manually verify that `/` and `/workspace` work signed-out (the shared demo sandbox), that a real sign-in still yields an isolated sandbox, and that an agent request for review never commits without a human click.
