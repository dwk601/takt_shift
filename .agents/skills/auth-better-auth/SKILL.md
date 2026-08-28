---
name: auth-better-auth
description: Covers Better Auth for takt_shift — local email+password, session cookies, `getSessionUserId()`, sign-in UI, and the signed-in vs signed-out boundary. Loads when work mentions Better Auth, sessions, userId, protecting routes or server functions, sign-in/out, or "is this user logged in". Not for SQLite/schema (persistence), reducer commands (scenario-state), or WebMCP tool schemas (webmcp-tools).
---

# Auth (Better Auth)

Better Auth provides local email-and-password accounts and cookie-backed sessions. A signed-in human and the browser agent in that human's session share the same session user id. The MVP has only signed-in vs signed-out; it has no roles, invitations, or organization model.

## Wiring

- Install `better-auth` and `@better-auth/drizzle-adapter`.
- `src/server/auth.ts` configures Better Auth with the Drizzle adapter against the existing `db`, `emailAndPassword: { enabled: true }`, and `tanstackStartCookies()` **last** in the plugins array. Do not create a second database connection for auth.
- `src/server/session.ts` owns `getSessionUserId()`, the server-side helper used to obtain the current session user's id.
- The `/api/auth/$` route handler at `src/routes/api/auth/$.ts` forwards Better Auth's same-origin auth endpoints.
- `src/lib/auth-client.ts` calls `createAuthClient()` from `better-auth/react` and uses the app's same origin. The sign-in/sign-out UI uses this client; no auth value is exposed through a `VITE_` variable.
- Configure `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`, alongside the existing `DATABASE_URL`. `BETTER_AUTH_SECRET` is server-only; `BETTER_AUTH_URL` is the canonical app origin. There are no `VITE_CLERK_*` or `CLERK_*` variables.
- Better Auth's `user`, `session`, `account`, and `verification` tables live in the **same SQLite file** and the same `drizzle/` journal as `sandboxes`.

## Security boundary

- Call `getSessionUserId()` inside **every server function**. The server, not the browser, binds identity to the session.
- `authClient.useSession()` is presentation only. It can decide whether to render signed-in or signed-out UI, but it is not access control.
- Loaders with no session redirect to `/sign-in`. Mutations with no session return `{ ok: false, reason: "unauthenticated" }` and do not read or write a sandbox.
- Never accept `userId` from a command payload, query string, hidden input, WebMCP argument, or any other client-controlled value.
- Session cookies authenticate the same user for the UI, server functions, and WebMCP dispatch. Signed-out users must not receive mutating WebMCP tools; the reducer and server boundary still reject unauthorized requests.

## Product rules that stay

- No RBAC, invitations, or multi-tenant organizations unless explicitly asked. Each authenticated user has an isolated sandbox.
- Signing in is not a second mutation path. After the session check, mutations still use load → reduce → save.
- Do not auto-commit, auto-create a scenario, or reset on login.
- An agent may request review but can never commit. Commit remains a human click in the approval dialog.

## Pitfalls

- Trusting a client-supplied `userId`; always use `getSessionUserId()`.
- Disabling CSRF to make server functions easier. Keep `createCsrfMiddleware` enabled and filtered to `serverFn`.
- Registering another auth cookie plugin after `tanstackStartCookies()`; that plugin must be last.
- Creating a second database for auth or keeping auth tables outside the app's SQLite file and `drizzle/` journal.
- Adding TanStack Devtools as part of auth wiring. Devtools stay out.
- Reintroducing Clerk. Better Auth with local email and password is the only supported auth path.

verify: `npx tsx verify/run-all.ts`, `npx tsc --noEmit`, and `npm run check`. Manually verify local email/password sign-in, signed-out redirects and rejection responses, per-user sandbox isolation after a reload, and that an agent request for review never commits without a human click.
