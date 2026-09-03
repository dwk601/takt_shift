---
name: auth-better-auth
description: Covers Better Auth for takt_shift — local email+password, session cookies, `getSessionUserId()` with the per-visitor anonymous cookie fallback for public judging access, and the /sign-in redirect. Loads when work mentions Better Auth, sessions, userId, the anonymous cookie, sign-in/out, or "is this user logged in". Not for SQLite/schema (persistence), reducer commands (scenario-state), or WebMCP tool schemas (webmcp-tools).
---

# Auth (Better Auth)

Better Auth provides local email-and-password accounts and cookie-backed sessions. The workspace, however, does **not** require a session: for public judging access, a visitor without a session gets a per-visitor anonymous id minted server-side (`crypto.randomUUID()`) and delivered in the httpOnly `takt_anon_id` cookie, so each judge has an isolated sandbox and a refresh keeps theirs. A signed-in human (and the browser agent in that browser) still gets their own session user id. There are no roles.

## Wiring

- Install `better-auth` and `@better-auth/drizzle-adapter`.
- `src/server/auth.ts` configures Better Auth with the Drizzle adapter against the existing `db`, `emailAndPassword: { enabled: true }`, and `tanstackStartCookies()` **last** in the plugins array. Do not create a second database connection for auth.
- `src/server/session.ts` owns `getSessionUserId()` and the anonymous-id cookie minting. It is the only place a user id is derived.
- The `/api/auth/$` route handler at `src/routes/api/auth/$.ts` forwards Better Auth's same-origin auth endpoints.
- `src/lib/auth-client.ts` calls `createAuthClient()` from `better-auth/react` and uses the app's same origin. The credential form is gone, so no route imports it today; keep it wired for Better Auth's client surface. No auth value is exposed through a `VITE_` variable.
- Configure `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`, alongside the existing `DATABASE_URL`. `BETTER_AUTH_SECRET` is server-only; `BETTER_AUTH_URL` is the canonical app origin. There are no `VITE_CLERK_*` or `CLERK_*` variables.
- Better Auth's `user`, `session`, `account`, and `verification` tables live in the **same SQLite file** and the same `drizzle/` journal as `sandboxes`.

## Security boundary

- Call `getSessionUserId()` inside **every server function**, first. It returns the session user's id, or the per-visitor anonymous id from the server-set httpOnly `takt_anon_id` cookie when there is no session. It never returns `undefined`.
- Public judging path: loaders load-or-seed that visitor's sandbox; mutations dispatch against it. There is no redirect to `/sign-in` and no `{ ok: false, reason: "unauthenticated" }` result — that reason is not part of `MutatingServerResult`.
- `/sign-in` is a catch-all route whose `beforeLoad` redirects to `/workspace`; the credential form is gone (a successful auth there would strand a judge in a private sandbox). Better Auth stays wired: `src/server/auth.ts`, `/api/auth/$`, the auth tables, and `src/lib/auth-client.ts`.
- The anonymous id is minted only in `src/server/session.ts` with `crypto.randomUUID()`, read back from the cookie on later requests, and never accepted from a client payload, query string, or WebMCP argument. Do not share one constant id across visitors.
- Never accept `userId` from a command payload, query string, hidden input, WebMCP argument, or any other client-controlled value.
- `authClient.useSession()` must not gate access anywhere; the session cookie is resolved server-side only. Do not add session-gated tool registration.
- Keep `createCsrfMiddleware` enabled and filtered to `serverFn`.

## Product rules that stay

- No RBAC, invitations, or multi-tenant organizations unless explicitly asked. Real authenticated users keep an isolated sandbox; each anonymous judge gets their own cookie-backed sandbox.
- Signing in is not a second mutation path. After the session check, mutations still use load → reduce → save.
- Do not auto-commit, auto-create a scenario, or reset on login.
- An agent may request review but can never commit. Commit remains a human click in the approval dialog.

## Pitfalls

- Trusting a client-supplied `userId`; always use `getSessionUserId()`.
- Minting anonymous ids anywhere but `src/server/session.ts`, pinning all visitors to one constant id, or accepting a cookie value as a command payload — the cookie is only an identity key, never client-controlled data.
- Restoring a signed-out redirect, an `unauthenticated` result variant, or a "Checking session" / "Sign in" CTA; those are locked out by `verify/`.
- Disabling CSRF to make server functions easier. Keep `createCsrfMiddleware` enabled and filtered to `serverFn`.
- Registering another auth cookie plugin after `tanstackStartCookies()`; that plugin must be last.
- Creating a second database for auth or keeping auth tables outside the app's SQLite file and `drizzle/` journal.
- Adding TanStack Devtools as part of auth wiring. Devtools stay out.
- Reintroducing Clerk. Better Auth with local email and password is the only supported auth path.

verify: `npx tsx verify/run-all.ts`, `npx tsc --noEmit`, and `npm run check`. Manually verify that `/` and `/workspace` work signed-out (a fresh visitor gets their own `takt_anon_id` cookie and sandbox, and a refresh keeps it), that two browsers do not share a sandbox, that a real sign-in still yields an isolated sandbox, and that an agent request for review never commits without a human click.
