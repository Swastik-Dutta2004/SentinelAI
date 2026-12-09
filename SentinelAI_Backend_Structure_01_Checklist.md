# SentinelAI — Backend Structure 01: Project Foundation

> **Execution rule:** OpenCode must follow this checklist in order, mark items only after completing and verifying them, and stop when this document's completion criteria are met. Do not commit anything. The user will inspect the changes and explicitly authorize a commit.

## 1. Project overview

SentinelAI is an AI-powered API Observability and Incident Intelligence Platform. It will monitor APIs, collect telemetry, detect incidents, and use an LLM to analyze errors and suggest possible root causes.

This task establishes the backend foundation only. Do not implement future business features in this task.

## 2. Technology stack

- [x] Node.js
- [x] Express.js
- [x] TypeScript
- [x] MongoDB Atlas
- [x] Mongoose
- [x] Redis
- [x] BullMQ (dependency and connection compatibility only; no queues or workers yet)
- [x] Zod
- [x] Better Auth for session-based email/password authentication (no JWT implementation)
- [x] `tsx` for development
- [x] Jest and Supertest for testing
- [x] ESLint and Prettier
- [x] npm as package manager

Do not replace or add major technologies without explaining why and asking the user first.

## 3. Required backend structure

Create this structure, adding files only when genuinely required:

```text
server/
├── src/
│   ├── config/
│   │   ├── env.ts
│   │   ├── database.ts
│   │   └── redis.ts
│   ├── middleware/
│   │   ├── error.middleware.ts
│   │   └── not-found.middleware.ts
│   ├── routes/
│   │   └── health.routes.ts
│   ├── utils/
│   │   └── logger.ts
│   ├── app.ts
│   └── server.ts
├── tests/
│   └── health.test.ts
├── .env.example
├── .gitignore
├── .prettierrc
├── eslint.config.js
├── jest.config.ts
├── package.json
├── tsconfig.json
└── README.md
```

## 4. Environment configuration

- [x] Create centralized environment validation with Zod.
- [x] Validate configuration at startup.
- [x] Include `PORT`.
- [x] Include `NODE_ENV`.
- [x] Include `MONGODB_URI`.
- [x] Include `MONGODB_DB_NAME`.
- [x] Include `REDIS_URL`.
- [x] Include `BETTER_AUTH_URL`.
- [x] Include `BETTER_AUTH_SECRET`.
- [x] Include `OPENAI_API_KEY`.
- [x] Include `FRONTEND_URL`.
- [x] Fail fast with readable validation errors for missing or invalid required configuration.
- [x] Do not require a real OpenAI key just to start the backend.
- [x] Never hardcode credentials or expose secrets in logs.
- [x] Add safe placeholders to `.env.example`.
- [x] Ensure `.env` and other secret-bearing files are ignored by Git.

Document which variables are required for startup and which are only needed by later features. Do not invent usable secrets.

## 5. MongoDB Atlas connection

- [x] Create a dedicated Mongoose connection module.
- [x] Connect using `MONGODB_URI`.
- [x] Configure suitable connection options for the installed Mongoose version.
- [x] Log successful connection without exposing the URI.
- [x] Handle initial connection failure clearly.
- [x] Handle unexpected disconnection or connection errors appropriately.
- [x] Avoid duplicate connections.
- [x] Ensure the HTTP server does not accept requests until the initial MongoDB connection succeeds.
- [x] Export a safe connection-status check for the health endpoint.
- [x] Do not create business schemas or collections in this task.

MongoDB Atlas is the hosted database. MongoDB Compass is a GUI client the user may use to inspect Atlas data; Compass is not the database server.

## 6. Redis connection

- [x] Create a dedicated Redis connection module.
- [x] Use `REDIS_URL`.
- [x] Use a Redis client compatible with BullMQ.
- [x] Configure connection and retry behaviour deliberately; avoid endless or excessive retry loops.
- [x] Handle connection errors.
- [x] Expose a safe connection-status check for health reporting.
- [x] Support graceful shutdown.
- [x] Do not create queues, workers, processors, or business jobs yet.

## 7. Express application setup

Keep application construction separate from process startup.

### `app.ts`

- [x] Initialize and configure Express.
- [x] Configure JSON parsing with a sensible request-size limit.
- [x] Configure URL-encoded parsing.
- [x] Configure CORS using `FRONTEND_URL`.
- [x] Add basic request logging without logging secrets or sensitive bodies.
- [x] Register `/api/v1/health`.
- [x] Register not-found middleware after routes.
- [x] Register centralized error middleware last.
- [x] Export the configured app without opening network or database connections.

### `server.ts`

- [x] Validate environment configuration.
- [x] Connect to MongoDB.
- [x] Connect to Redis.
- [x] Start the HTTP server only after required initial connections succeed.
- [x] Handle startup failures and exit with a non-zero status where appropriate.
- [x] Handle `SIGINT` and `SIGTERM`.
- [x] Prevent duplicate shutdown execution.
- [x] During graceful shutdown, stop accepting new HTTP connections and close the HTTP server.
- [x] Close Redis and MongoDB connections.
- [x] Ensure shutdown errors are logged safely and do not cause repeated shutdown attempts.

## 8. Health check endpoint

Implement:

`GET /api/v1/health`

- [x] Return application status.
- [x] Return current timestamp.
- [x] Return application environment.
- [x] Return MongoDB connection status.
- [x] Return Redis connection status.
- [x] Return HTTP 200 only when all required dependencies are healthy.
- [x] Return an appropriate non-200 status when a required dependency is unavailable.
- [x] Do not expose connection strings, credentials, stack traces, or other sensitive internal details.

Use a consistent, documented JSON response shape.

## 9. Error handling

- [x] Implement centralized error middleware.
- [x] Implement not-found middleware.
- [x] Handle malformed JSON with an appropriate client error response.
- [x] Use appropriate HTTP status codes.
- [x] Return a consistent JSON error format.
- [x] Avoid exposing internal stack traces in production.
- [x] Keep the error-handling approach reusable by future modules.

## 10. Logger

- [x] Create a centralized logger.
- [x] Support `info`, `warn`, `error`, and `debug` levels.
- [x] Include timestamps.
- [x] Respect `NODE_ENV`.
- [x] Avoid logging passwords, tokens, API keys, database URLs, authorization headers, or sensitive request bodies.
- [x] Keep the implementation simple; do not add a complex logging platform.

## 11. Scripts and tooling

- [x] Add a development script.
- [x] Add a production build script.
- [x] Add a production start script.
- [x] Add a TypeScript type-check script.
- [x] Add a lint script.
- [x] Add a format script and, if useful, a format-check script.
- [x] Add a test script.
- [x] Configure TypeScript correctly for the chosen Node.js module system.
- [x] Ensure the build output and runtime start command agree.

## 12. Tests

Tests must not require a live MongoDB Atlas or Redis connection.

- [x] Configure Jest and Supertest for the TypeScript project.
- [x] Ensure importing `app.ts` does not start the server or open external connections.
- [x] Test that the health endpoint returns the expected response structure using mocked dependency status.
- [x] Test that an unknown route returns the expected 404 response.
- [x] Test malformed JSON handling.
- [x] Test that centralized error handling returns the consistent error format.
- [x] Ensure tests clean up resources and do not hang.

If a test requires a different design decision, make the smallest appropriate change and document it.

## 13. README documentation

- [x] Describe SentinelAI briefly.
- [x] List the backend technology stack.
- [x] Document prerequisites.
- [x] Document installation commands.
- [x] Explain how to create/configure a MongoDB Atlas database and obtain its connection string.
- [x] Explain how to configure Redis.
- [x] Explain environment variable setup using `.env.example`.
- [x] Document local development startup.
- [x] Document build and production startup commands.
- [x] Document the health endpoint and response fields.
- [x] Explain that MongoDB Compass can connect to the Atlas cluster for database inspection.
- [x] Do not include real credentials.

## 14. Strict scope boundaries

The following are explicitly out of scope for Structure 01:

- [ ] Do not implement authentication or authorization.
- [ ] Do not implement users or organizations.
- [ ] Do not implement service registration.
- [ ] Do not implement telemetry ingestion.
- [ ] Do not implement business database schemas.
- [ ] Do not create BullMQ queues or workers.
- [ ] Do not implement monitoring or incident detection.
- [ ] Do not implement alerts or notifications.
- [ ] Do not integrate the OpenAI API.
- [ ] Do not implement frontend functionality.
- [ ] Do not introduce microservices.
- [ ] Do not add unrelated features or perform broad refactoring.

These unchecked boxes are scope exclusions, not tasks to complete.

> **Update:** the user later explicitly requested core authentication and Structure 02 work, so the
> authentication exclusion is superseded. Core Better Auth email/password authentication is now
> implemented; telemetry, incidents, queues/workers, and AI features remain out of scope.

## 15. Quality and execution rules

- [x] Inspect the existing repository before changing files. Preserve existing user work.
- [x] If the target backend folder already contains files, inspect them and avoid overwriting unrelated work.
- [x] Implement only this document's scope.
- [x] Prefer simple, maintainable solutions over unnecessary abstractions.
- [x] Do not silently change the agreed stack or architecture.
- [x] Do not silently skip a requirement.
- [x] If a requirement is blocked, explain the blocker and stop that part rather than pretending it is complete.
- [x] After implementation, run the relevant build, type-check, lint, formatting, and test commands.
- [x] Fix issues introduced by this task and rerun the relevant checks.
- [x] Review the final diff for accidental changes, secrets, generated files, and out-of-scope work.
- [x] Keep this checklist accurate as work progresses.

## 16. Completion criteria

This structure is complete only when:

- [x] The required backend structure exists.
- [x] Environment validation works.
- [x] MongoDB connection handling is implemented.
- [x] Redis connection handling is implemented.
- [x] The Express app is independently importable for tests.
- [x] The server starts only after required connections succeed.
- [x] Health endpoint reports dependency status safely.
- [x] Error and not-found middleware work.
- [x] Logger is configured safely.
- [x] Graceful shutdown is implemented.
- [x] README and `.env.example` are complete.
- [x] TypeScript build passes.
- [x] Type checking passes.
- [x] Lint passes.
- [x] Formatting check passes.
- [x] Tests pass.
- [x] Final diff has been reviewed.
- [x] Final report has been provided to the user.

Do not mark a checkbox complete until the corresponding work has actually been implemented and verified. If external credentials are unavailable, distinguish code-level verification from a live connectivity test. Never claim a live Atlas or Redis connection was tested unless it was.

## 17. Final report to the user

When all applicable completion criteria are satisfied, stop and report:

1. Summary of what was implemented.
2. Files created and modified.
3. Dependencies installed.
4. Important implementation decisions.
5. Exact commands run and their results.
6. Tests passed and any tests not run.
7. Whether MongoDB Atlas and Redis live connectivity were actually verified.
8. Environment variables the user must configure.
9. How to start the backend locally.
10. Any unresolved issues or deviations from this document.

Clearly state: **“Structure 01 is ready for your inspection.”**

## 18. User-controlled inspection and commit

- [ ] Do not run `git commit`.
- [ ] Do not push to any remote repository.
- [ ] Do not create or amend commits.
- [ ] Do not proceed to Structure 02.
- [ ] Stop after the final report and wait for the user's inspection and explicit next instruction.

The user will inspect the implementation. Only after the user explicitly instructs you to commit may you prepare and execute a commit. Until then, leave all changes uncommitted.
