# SentinelAI — Backend Structure 02: Authentication Hardening & Authorization Foundation

> **Execution rule:** Read the master plan (if present) and this checklist before making changes. This document is the single source of truth for Structure 02. Implement only this structure, verify every applicable item, update the checkboxes accurately, report the results, and stop. Do not commit, amend, push, or start Structure 03 without the user's explicit approval.

## 1. Project context

SentinelAI is an AI-powered API Observability and Incident Intelligence Platform.

The backend foundation already exists in `server/` and has been reported as implemented and verified:

- Node.js 20+ (verified on Node.js v22)
- TypeScript with native ES modules
- Express 5
- MongoDB Atlas using Mongoose and the official MongoDB driver
- Redis using ioredis (BullMQ-compatible connection configuration)
- Zod environment validation
- Better Auth core with email/password authentication, MongoDB adapter, and session cookies
- Jest and Supertest
- ESLint, Prettier, and TypeScript build tooling

The existing Better Auth routes are mounted at `/api/auth`. The protected endpoint `GET /api/v1/auth/me` already exists.

**This structure hardens and verifies the existing authentication implementation and establishes a small, reusable authorization foundation. It must extend the existing implementation, not replace it.**

## 2. Non-negotiable architecture decisions

- [x] Preserve Node.js, TypeScript, native ESM, Express 5, MongoDB Atlas, Mongoose, ioredis, Zod, and Better Auth.
- [x] Keep Better Auth as the only authentication/session system.
- [x] Continue using Better Auth session cookies. Do not add custom access-token or refresh-token JWT authentication.
- [x] Use the existing MongoDB database and Better Auth adapter. Do not introduce another database or authentication provider.
- [x] Do not add `@better-auth/infra`, the Better Auth dashboard plugin, or its API/KV credentials.
- [x] Do not migrate back to CommonJS.
- [x] Inspect the current implementation before editing. Reuse working code and avoid broad refactoring.
- [x] If the current code already satisfies a checklist item, verify it and document that no change was needed.

## 3. Scope and boundaries

### In scope

- Verify and harden Better Auth configuration.
- Verify secure cookie, trusted-origin, CORS, and credentialed-request behaviour.
- Ensure protected Express routes validate the Better Auth session correctly.
- Standardize authenticated-user context for downstream handlers.
- Improve authentication error handling without leaking sensitive details.
- Add focused automated tests for authentication and authorization behaviour.
- Document local authentication configuration and verification.

### Explicitly out of scope

- Google OAuth, GitHub OAuth, or any other social login provider.
- Organizations, teams, memberships, invitations, and organization roles.
- Service registration, API keys for monitored services, and project ownership.
- Telemetry ingestion, queues, workers, monitoring, incidents, alerts, or AI.
- Frontend implementation.
- A custom JWT authentication system.
- Better Auth Infrastructure dashboard or `@better-auth/infra`.
- Unrequested features or unrelated refactoring.

Do not add Google or GitHub login unless the user explicitly requests it in a separate instruction.

## 4. Audit the existing authentication implementation

- [x] Inspect `src/config/auth.ts`, `src/middleware/auth.middleware.ts`, `src/routes/auth.routes.ts`, `src/app.ts`, `src/config/env.ts`, and relevant tests.
- [x] Confirm the installed Better Auth version and use APIs supported by that installed version.
- [x] Confirm Better Auth uses the intended MongoDB database and does not accidentally create a second, unintended database.
- [x] Confirm the Better Auth handler is mounted at `/api/auth` and supports the required HTTP methods and request bodies.
- [x] Confirm `GET /api/v1/auth/me` returns only the authenticated user's safe public fields and does not expose session tokens, secrets, or internal credential data.
- [x] Identify existing gaps before changing code; record any important findings in the final report.

## 5. Better Auth configuration hardening

- [x] Validate `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `FRONTEND_URL`, and any other required auth configuration through the existing Zod environment module.
- [x] Ensure `BETTER_AUTH_SECRET` is not hardcoded, logged, or exposed to the frontend.
- [x] Ensure production configuration cannot silently fall back to a development URL or weak secret.
- [x] Configure trusted origins narrowly using the actual frontend origin(s); do not use a wildcard.
- [x] Configure secure cookie behaviour appropriately for the environment and deployment topology.
- [x] Ensure cookie settings are compatible with the frontend/backend origin arrangement and credentialed browser requests.
- [x] Do not set `SameSite=None` or cross-site cookie settings unless the actual deployment topology requires them; if required, also configure `Secure`.
- [x] Confirm session expiry and cookie expiry behaviour are intentional and documented.
- [x] Keep email/password authentication enabled as the existing baseline.
- [x] Do not enable email verification, password reset, email sending, social providers, or other flows unless already configured and genuinely required by the existing implementation. If a flow is incomplete, document it rather than pretending it works.
- [x] Remove any unused `BETTER_AUTH_API_KEY` environment variable from code/docs/examples if it is not used by core Better Auth. Do not remove a variable if repository inspection finds a real dependency on it.

## 6. CORS and browser credential behaviour

- [x] Inspect the current Express CORS configuration.
- [x] Allow only the configured frontend origin(s), not `*`, when credentials are enabled.
- [x] Ensure `Access-Control-Allow-Credentials` is configured correctly for Better Auth cookie requests.
- [x] Ensure preflight `OPTIONS` requests work for the Better Auth endpoints.
- [x] Confirm the frontend must send credentials for cross-origin session-cookie requests, and document the required client behaviour without implementing the frontend.
- [x] Ensure CORS configuration does not accidentally expose authentication responses to arbitrary origins.
- [x] Add tests for allowed origin, disallowed origin, and credential-related headers where practical.

## 7. Authentication middleware

- [x] Verify the middleware uses Better Auth's supported server-side session API for the installed version.
- [x] Validate the session from the incoming request headers/cookies; do not trust a user ID supplied in request body, query string, or arbitrary headers.
- [x] Reject missing, invalid, and expired sessions with a consistent `401` JSON response.
- [x] Ensure a valid session attaches a minimal, typed authenticated-user context to the request for downstream handlers.
- [x] Do not attach or expose raw session tokens.
- [x] Handle Better Auth/session lookup failures safely; distinguish unauthenticated requests from unexpected server/dependency errors.
- [x] Avoid leaking internal exception messages or stack traces in client responses.
- [x] Ensure public routes remain public and protected routes explicitly use the middleware.
- [x] Keep the middleware small and reusable; do not introduce a generic policy framework.

## 8. Authorization foundation

- [x] Define a small typed authenticated-user context based on the actual Better Auth user fields.
- [x] Provide a reusable helper or middleware pattern for requiring an authenticated user on protected routes.
- [x] Ensure handlers use the authenticated session identity as the source of the current user ID.
- [x] Ensure no route accepts a client-supplied user ID as proof of ownership or identity.
- [x] Keep authorization separate from authentication: a valid session proves identity, not permission to access every resource.
- [x] Do not create organization roles, membership models, permissions tables, or resource ownership schemas in this structure; those belong to the organization/service-management structure.
- [x] Add a brief documented rule for future handlers: every user-owned resource lookup must be scoped to the authenticated user's identity (and later, the authorized organization/service context).

## 9. Authentication endpoint behaviour

Verify the existing core flows without adding unrelated endpoints:

- [x] Email/password sign-up succeeds with valid input.
- [x] Invalid sign-up input is rejected with an appropriate client error.
- [x] Duplicate email registration is rejected safely.
- [x] Email/password sign-in succeeds with valid credentials.
- [x] Incorrect credentials are rejected without revealing whether an email account exists, where supported by Better Auth.
- [x] Successful sign-in establishes a session cookie with the intended attributes.
- [x] `GET /api/auth/get-session` returns the current session for a valid cookie.
- [x] `GET /api/auth/get-session` returns `null` or the documented unauthenticated response when no valid session exists, according to the installed Better Auth version.
- [x] `GET /api/v1/auth/me` returns the safe authenticated-user response with a valid session.
- [x] `GET /api/v1/auth/me` returns `401` without a valid session.
- [x] Sign-out invalidates the session.
- [x] A previously issued session cookie no longer authenticates after sign-out.
- [x] Do not log passwords, cookies, authorization headers, session tokens, or complete authentication request bodies.

If an existing flow behaves differently because of the installed Better Auth version, follow its official supported behaviour and document the exact result.

## 10. Tests

Use Jest and Supertest already configured in the project. Tests must not require live MongoDB Atlas or Redis unless a specific integration test is clearly isolated and explicitly justified.

- [x] Add or update tests for the authentication middleware with mocked session lookup.
- [x] Test missing session → `401`.
- [x] Test invalid/expired session → `401`.
- [x] Test valid session → request receives the correct authenticated-user context.
- [x] Test session lookup failure → safe server error; do not misreport it as a successful authentication.
- [x] Test `/api/v1/auth/me` does not expose tokens or secrets.
- [x] Test protected routes cannot be accessed by supplying a fake user ID in the request.
- [x] Test CORS allowed/disallowed origin behaviour.
- [x] Test that sign-out/session invalidation behaviour is covered at the appropriate test level.
- [x] Ensure tests clean up resources and do not hang.
- [x] Run the full existing test suite, not only newly added tests.

Do not claim live signup/login verification unless it was actually performed against the running application and a real configured database.

## 11. Documentation and environment examples

- [x] Update `server/README.md` with the authentication architecture: Better Auth sessions and cookies, not custom JWTs.
- [x] Document local `BETTER_AUTH_URL` and `FRONTEND_URL` expectations.
- [x] Document the trusted-origin and cookie considerations for production deployment.
- [x] Document how to test signup, sign-in, get-session, `/api/v1/auth/me`, and sign-out locally.
- [x] Ensure `.env.example` contains placeholders only.
- [x] Ensure no real MongoDB URI, password, Better Auth secret, cookie, or API key appears in documentation, tests, fixtures, or committed files.
- [x] Ensure `.env` remains gitignored.
- [x] Do not add Infrastructure dashboard variables that core Better Auth does not use.

## 12. Quality checks and final review

- [x] Run `npm run typecheck`.
- [x] Run `npm run lint`.
- [x] Run `npm run format:check`.
- [x] Run `npm run build`.
- [x] Run `npm test`.
- [x] Fix issues introduced by this structure and rerun the relevant checks.
- [x] Review the complete Git diff for accidental changes, secrets, generated files, unrelated refactoring, and out-of-scope features.
- [x] Confirm no commit, amend, or push was performed.

## 13. Completion criteria

Structure 02 is complete only when:

- [x] Existing Better Auth configuration has been audited and hardened where needed.
- [x] Cookie, trusted-origin, and CORS behaviour is correct for the documented local setup.
- [x] Protected routes validate Better Auth sessions server-side.
- [x] Authenticated-user context is typed and reusable.
- [x] Authentication and authorization boundaries are documented.
- [x] Required tests pass.
- [x] Typecheck, lint, formatting, and build pass.
- [x] README and `.env.example` are accurate and contain no real secrets.
- [x] Final Git diff has been reviewed.
- [x] Final report has been provided.

## 14. Final report to the user

When all applicable tasks are complete, report:

1. Summary of the audit and changes.
2. Files created and modified.
3. Any dependencies installed, removed, or updated, with reasons.
4. Better Auth configuration and security decisions.
5. Exact commands run and their results.
6. Tests passed and tests not run.
7. Whether any live authentication flow was actually verified.
8. Environment variables the user must configure.
9. Any unresolved issues or deviations.
10. Confirmation that no commit or push was performed.

End with the exact statement:

**“Structure 02 is ready for your inspection.”**

## 15. User-controlled inspection and commit

- [x] Do not run `git commit`.
- [x] Do not amend any commit.
- [x] Do not push to a remote repository.
- [x] Do not begin Structure 03.
- [x] Stop after the final report and wait for the user's inspection and explicit next instruction.

The user will inspect the implementation. Only after the user explicitly instructs you to commit may you prepare and execute a commit. Until then, leave all changes uncommitted.
