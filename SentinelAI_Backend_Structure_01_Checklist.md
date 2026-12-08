# SentinelAI — Backend Structure 01: Project Foundation

> **Execution rule:** OpenCode must follow this checklist in order, mark items only after completing and verifying them, and stop when this document's completion criteria are met. Do not commit anything. The user will inspect the changes and explicitly authorize a commit.

## 1. Project overview

SentinelAI is an AI-powered API Observability and Incident Intelligence Platform. It will monitor APIs, collect telemetry, detect incidents, and use an LLM to analyze errors and suggest possible root causes.

This task establishes the backend foundation only. Do not implement future business features in this task.

## 2. Technology stack

- [ ] Node.js
- [ ] Express.js
- [ ] TypeScript
- [ ] MongoDB Atlas
- [ ] Mongoose
- [ ] Redis
- [ ] BullMQ (dependency and connection compatibility only; no queues or workers yet)
- [ ] Zod
- [ ] JWT libraries (dependency setup only; no authentication implementation yet)
- [ ] `tsx` for development
- [ ] Jest and Supertest for testing
- [ ] ESLint and Prettier
- [ ] npm as package manager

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

- [ ] Create centralized environment validation with Zod.
- [ ] Validate configuration at startup.
- [ ] Include `PORT`.
- [ ] Include `NODE_ENV`.
- [ ] Include `MONGODB_URI`.
- [ ] Include `REDIS_URL`.
- [ ] Include `JWT_ACCESS_SECRET`.
- [ ] Include `JWT_REFRESH_SECRET`.
- [ ] Include `OPENAI_API_KEY`.
- [ ] Include `FRONTEND_URL`.
- [ ] Fail fast with readable validation errors for missing or invalid required configuration.
- [ ] Do not require a real OpenAI key just to start the backend.
- [ ] Never hardcode credentials or expose secrets in logs.
- [ ] Add safe placeholders to `.env.example`.
- [ ] Ensure `.env` and other secret-bearing files are ignored by Git.

Document which variables are required for startup and which are only needed by later features. Do not invent usable secrets.

## 5. MongoDB Atlas connection

- [ ] Create a dedicated Mongoose connection module.
- [ ] Connect using `MONGODB_URI`.
- [ ] Configure suitable connection options for the installed Mongoose version.
- [ ] Log successful connection without exposing the URI.
- [ ] Handle initial connection failure clearly.
- [ ] Handle unexpected disconnection or connection errors appropriately.
- [ ] Avoid duplicate connections.
- [ ] Ensure the HTTP server does not accept requests until the initial MongoDB connection succeeds.
- [ ] Export a safe connection-status check for the health endpoint.
- [ ] Do not create business schemas or collections in this task.

MongoDB Atlas is the hosted database. MongoDB Compass is a GUI client the user may use to inspect Atlas data; Compass is not the database server.

## 6. Redis connection

- [ ] Create a dedicated Redis connection module.
- [ ] Use `REDIS_URL`.
- [ ] Use a Redis client compatible with BullMQ.
- [ ] Configure connection and retry behaviour deliberately; avoid endless or excessive retry loops.
- [ ] Handle connection errors.
- [ ] Expose a safe connection-status check for health reporting.
- [ ] Support graceful shutdown.
- [ ] Do not create queues, workers, processors, or business jobs yet.

## 7. Express application setup

Keep application construction separate from process startup.

### `app.ts`

- [ ] Initialize and configure Express.
- [ ] Configure JSON parsing with a sensible request-size limit.
- [ ] Configure URL-encoded parsing.
- [ ] Configure CORS using `FRONTEND_URL`.
- [ ] Add basic request logging without logging secrets or sensitive bodies.
- [ ] Register `/api/v1/health`.
- [ ] Register not-found middleware after routes.
- [ ] Register centralized error middleware last.
- [ ] Export the configured app without opening network or database connections.

### `server.ts`

- [ ] Validate environment configuration.
- [ ] Connect to MongoDB.
- [ ] Connect to Redis.
- [ ] Start the HTTP server only after required initial connections succeed.
- [ ] Handle startup failures and exit with a non-zero status where appropriate.
- [ ] Handle `SIGINT` and `SIGTERM`.
- [ ] Prevent duplicate shutdown execution.
- [ ] During graceful shutdown, stop accepting new HTTP connections and close the HTTP server.
- [ ] Close Redis and MongoDB connections.
- [ ] Ensure shutdown errors are logged safely and do not cause repeated shutdown attempts.

## 8. Health check endpoint

Implement:

`GET /api/v1/health`

- [ ] Return application status.
- [ ] Return current timestamp.
- [ ] Return application environment.
- [ ] Return MongoDB connection status.
- [ ] Return Redis connection status.
- [ ] Return HTTP 200 only when all required dependencies are healthy.
- [ ] Return an appropriate non-200 status when a required dependency is unavailable.
- [ ] Do not expose connection strings, credentials, stack traces, or other sensitive internal details.

Use a consistent, documented JSON response shape.

## 9. Error handling

- [ ] Implement centralized error middleware.
- [ ] Implement not-found middleware.
- [ ] Handle malformed JSON with an appropriate client error response.
- [ ] Use appropriate HTTP status codes.
- [ ] Return a consistent JSON error format.
- [ ] Avoid exposing internal stack traces in production.
- [ ] Keep the error-handling approach reusable by future modules.

## 10. Logger

- [ ] Create a centralized logger.
- [ ] Support `info`, `warn`, `error`, and `debug` levels.
- [ ] Include timestamps.
- [ ] Respect `NODE_ENV`.
- [ ] Avoid logging passwords, tokens, API keys, database URLs, authorization headers, or sensitive request bodies.
- [ ] Keep the implementation simple; do not add a complex logging platform.

## 11. Scripts and tooling

- [ ] Add a development script.
- [ ] Add a production build script.
- [ ] Add a production start script.
- [ ] Add a TypeScript type-check script.
- [ ] Add a lint script.
- [ ] Add a format script and, if useful, a format-check script.
- [ ] Add a test script.
- [ ] Configure TypeScript correctly for the chosen Node.js module system.
- [ ] Ensure the build output and runtime start command agree.

## 12. Tests

Tests must not require a live MongoDB Atlas or Redis connection.

- [ ] Configure Jest and Supertest for the TypeScript project.
- [ ] Ensure importing `app.ts` does not start the server or open external connections.
- [ ] Test that the health endpoint returns the expected response structure using mocked dependency status.
- [ ] Test that an unknown route returns the expected 404 response.
- [ ] Test malformed JSON handling.
- [ ] Test that centralized error handling returns the consistent error format.
- [ ] Ensure tests clean up resources and do not hang.

If a test requires a different design decision, make the smallest appropriate change and document it.

## 13. README documentation

- [ ] Describe SentinelAI briefly.
- [ ] List the backend technology stack.
- [ ] Document prerequisites.
- [ ] Document installation commands.
- [ ] Explain how to create/configure a MongoDB Atlas database and obtain its connection string.
- [ ] Explain how to configure Redis.
- [ ] Explain environment variable setup using `.env.example`.
- [ ] Document local development startup.
- [ ] Document build and production startup commands.
- [ ] Document the health endpoint and response fields.
- [ ] Explain that MongoDB Compass can connect to the Atlas cluster for database inspection.
- [ ] Do not include real credentials.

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

## 15. Quality and execution rules

- [ ] Inspect the existing repository before changing files. Preserve existing user work.
- [ ] If the target backend folder already contains files, inspect them and avoid overwriting unrelated work.
- [ ] Implement only this document's scope.
- [ ] Prefer simple, maintainable solutions over unnecessary abstractions.
- [ ] Do not silently change the agreed stack or architecture.
- [ ] Do not silently skip a requirement.
- [ ] If a requirement is blocked, explain the blocker and stop that part rather than pretending it is complete.
- [ ] After implementation, run the relevant build, type-check, lint, formatting, and test commands.
- [ ] Fix issues introduced by this task and rerun the relevant checks.
- [ ] Review the final diff for accidental changes, secrets, generated files, and out-of-scope work.
- [ ] Keep this checklist accurate as work progresses.

## 16. Completion criteria

This structure is complete only when:

- [ ] The required backend structure exists.
- [ ] Environment validation works.
- [ ] MongoDB connection handling is implemented.
- [ ] Redis connection handling is implemented.
- [ ] The Express app is independently importable for tests.
- [ ] The server starts only after required connections succeed.
- [ ] Health endpoint reports dependency status safely.
- [ ] Error and not-found middleware work.
- [ ] Logger is configured safely.
- [ ] Graceful shutdown is implemented.
- [ ] README and `.env.example` are complete.
- [ ] TypeScript build passes.
- [ ] Type checking passes.
- [ ] Lint passes.
- [ ] Formatting check passes.
- [ ] Tests pass.
- [ ] Final diff has been reviewed.
- [ ] Final report has been provided to the user.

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
