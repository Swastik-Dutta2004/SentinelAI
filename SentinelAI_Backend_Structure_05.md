# SentinelAI Backend — Structure 05
# Redis and BullMQ Background Processing

**Status:** Planned  
**Prerequisites:** Structures 01–04  
**Implementation rule:** OpenCode implements and tests; ChatGPT reviews the report and diff before approval.  
**Git rule:** Do not commit, amend, push, or open a PR during this structure.

---

## 1. Objective

Introduce reliable asynchronous telemetry processing using Redis and BullMQ.

Structure 04 currently authenticates, validates, and persists telemetry synchronously. Structure 05 moves telemetry persistence into a background worker:

1. The ingestion API authenticates the ingestion credential.
2. It validates the complete telemetry batch.
3. It submits the validated batch to a BullMQ queue.
4. It returns HTTP `202 Accepted` only after successful queue submission.
5. A separate worker consumes the job.
6. The worker persists the batch using the existing telemetry persistence service.
7. Failed jobs receive bounded retries and backoff.
8. Exhausted jobs remain in BullMQ's failed state for inspection.

Preserve the existing MongoDB telemetry schema, service-scoped event uniqueness, credential authentication, tenant isolation, and event validation.

## 2. Strict implementation rules

- No unnecessary features, refactoring, or architectural redesign.
- Do not introduce another authentication system.
- Do not change organization or service authorization rules.
- Do not remove or weaken existing validation.
- Inspect `package.json` before adding dependencies. Reuse the installed BullMQ and ioredis versions where possible.
- Reuse the existing Redis configuration where appropriate.
- Do not introduce another Redis configuration without a technical reason.
- Do not introduce Kafka, RabbitMQ, or another queue.
- Do not implement AI, analytics, incidents, alerts, notifications, or frontend functionality.
- Do not silently change unrelated API contracts.
- Preserve existing tests and add regression tests.
- Do not commit, amend, push, or create a PR.
- Do not begin Structure 06.
- If the existing architecture conflicts with this specification, document the conflict and proposed minimal resolution before making unrelated changes.

## 3. Inspect the existing architecture first

Inspect and document:

- Redis connection and environment configuration.
- Installed BullMQ and ioredis versions.
- Telemetry ingestion route and authentication middleware.
- Telemetry validation schemas.
- Telemetry ingestion/persistence service.
- Telemetry model and indexes.
- Error handling and logging.
- Application startup and shutdown.
- Existing Jest conventions and mocks.
- Current npm scripts.

Identify exactly which persistence operation will move into the worker. Reuse the existing telemetry persistence service; do not duplicate its database logic.

The API must not persist the same batch both synchronously and asynchronously.

## 4. Queue architecture

Create one dedicated telemetry ingestion queue.

Implement only the necessary queue infrastructure:

- Queue configuration.
- Job payload validation.
- Queue producer.
- Queue connection/error handling.
- Queue lifecycle management.

The job payload should contain only:

- `organizationId`
- `serviceId`
- validated telemetry events
- a stable batch/job identifier if required

Never include raw ingestion credentials, credential hashes, authentication tokens, session cookies, or unnecessary user information.

The producer must derive organization and service identifiers from the authenticated credential and validated request context. The worker must validate job data and must not blindly trust arbitrary payload fields.

## 5. Job identity and duplicate submissions

Implement a deterministic BullMQ job identity derived from the service and event IDs.

Requirements:

- Repeated submission of the same batch for the same service must not create unlimited duplicate waiting jobs.
- Do not use colon characters in custom BullMQ job IDs.
- Do not include credentials or secrets in job IDs.
- Preserve the MongoDB unique index `{ serviceId: 1, eventId: 1 }`.
- MongoDB uniqueness remains the final persistence-level duplicate protection.
- Do not claim BullMQ provides exactly-once execution.

Explicitly test and document:

1. Same batch submitted while its first job is waiting.
2. Same batch submitted while its first job is active.
3. Same batch submitted after successful processing.
4. Different batches with overlapping event IDs.
5. A job retried after a worker failure.

Consider BullMQ's completed-job retention when designing deterministic IDs. Do not assume a retained job will always be available to deduplicate a later submission.

## 6. Ingestion API changes

Existing endpoint:

`POST /api/ingest/v1/services/:serviceId/events`

Required behavior:

1. Authenticate the ingestion credential.
2. Verify that the credential belongs to the requested service.
3. Verify that the service is active.
4. Validate the entire event batch using existing Zod schemas and limits.
5. Enqueue the validated batch.
6. Return HTTP `202 Accepted` only after successful queue submission.

Preserve the existing request validation limits and response shape where possible.

If Redis is unavailable or queue submission fails:

- Do not return a success response.
- Return a safe generic `503 Service Unavailable`.
- Do not expose Redis errors or connection details.
- Do not silently fall back to synchronous persistence.

**Updated meaning of HTTP 202:** the batch has been accepted into the queue; it does not mean MongoDB persistence has completed. The telemetry read endpoint may not show newly accepted events immediately. Document this expected asynchronous delay.

## 7. Background worker

Create a separate telemetry worker entry point.

Requirements:

- Use BullMQ `Worker`.
- Consume telemetry ingestion jobs.
- Validate job payloads before processing.
- Call the existing telemetry persistence service.
- Preserve organization and service scope.
- Preserve MongoDB unique event constraints.
- Handle malformed job payloads safely.
- Log safe metadata such as job ID, service ID, status, and sanitized error information.
- Never log raw credentials or complete telemetry payloads.
- Do not expose internal errors to API clients.
- A failed job must not crash the worker process.
- The worker must be independently startable as a separate process.

Do not automatically start the worker inside the Express API process unless the existing architecture explicitly requires it.

## 8. Retry and failure policy

Configure bounded retries and exponential backoff.

Requirements:

- Finite attempt count.
- Documented initial backoff delay and multiplier/behavior.
- No infinite retries.
- Successful jobs become completed.
- Jobs that exhaust attempts remain in BullMQ's failed state for inspection.
- Configure sensible completed and failed job retention.
- Do not delete failed jobs immediately.
- Do not log secrets or full telemetry payloads.

Classify errors deliberately:

- Temporary database/network failures may be retryable.
- Malformed job payloads must not be retried indefinitely.
- Duplicate conflicts must not create endless retries.
- Unknown internal failures must follow a documented bounded policy.
- Do not convert failures into success merely to avoid retries.

## 9. Idempotency and persistence behavior

The existing telemetry persistence service remains authoritative.

Preserve:

- Unique index `{ serviceId: 1, eventId: 1 }`.
- Existing validation and duplicate semantics.
- Replica-set transaction behavior.
- Standalone best-effort compensation behavior.
- Safe handling of failed compensation.
- Distinction between duplicate conflicts and other database failures.

A worker retry must not corrupt or duplicate persisted telemetry.

Explicitly handle this scenario:

- A batch is persisted successfully.
- The worker fails before BullMQ acknowledges job completion.
- BullMQ retries the job.

Also document and test a batch containing both previously persisted event IDs and new event IDs. Do not silently ignore a mixed batch or claim it is fully persisted. Define a safe, explicit policy consistent with the existing all-or-nothing/duplicate contract and the limitations of standalone compensation.

## 10. Worker process lifecycle

Implement a dedicated worker entry point and npm script.

Requirements:

- Start independently of the Express API.
- Validate required configuration and connect to required infrastructure.
- Handle startup failures safely.
- Handle `SIGINT` and `SIGTERM`.
- Stop accepting new jobs during graceful shutdown using supported BullMQ behavior.
- Close worker and Redis connections safely.
- Avoid accidental duplicate worker startup.
- Avoid unhandled promise rejections.
- Preserve existing API development and production scripts.

## 11. Redis and queue configuration

- Reuse existing environment configuration and Zod validation.
- Do not hardcode credentials or Redis URLs.
- Ensure the ioredis connection is compatible with BullMQ.
- Use BullMQ-compatible connection settings, including `maxRetriesPerRequest: null` where required.
- Avoid opening Redis connections during ordinary unit-test imports.
- Allow queue and worker dependencies to be mocked in tests.
- Do not change Docker configuration unnecessarily.

## 12. Testing requirements

Use existing Jest infrastructure. Ordinary unit tests must not require live Redis or MongoDB.

Use mocks and controlled failure simulation. Do not merely mock away the behavior that the test claims to verify.

### A. Queue producer tests

- Valid batch is enqueued.
- Correct organization and service IDs are included.
- Raw credential and credential hash are absent from job data.
- Deterministic job ID is generated.
- Same batch produces the same job ID.
- Different services produce different job IDs.
- Queue submission failure produces a safe error.
- Redis unavailable does not produce success.
- Invalid events are never enqueued.
- Inactive service is never enqueued.
- Cross-service credential reuse is rejected.
- Existing batch and payload limits remain enforced.

### B. Worker tests

- Valid job calls the existing persistence service.
- Organization and service scope are preserved.
- Malformed job payload is rejected.
- Missing event data is rejected.
- Persistence failure is propagated to BullMQ.
- Duplicate batch behavior follows the documented policy.
- Worker does not log raw credentials.
- Worker does not log complete telemetry payloads.
- A failed job does not crash the worker process.
- Successful processing completes the job.

### C. Retry tests

- Retryable failure is retried.
- Retry count is bounded.
- Exponential backoff configuration is correct.
- Permanent validation failure is not retried indefinitely.
- Duplicate conflict does not create endless retries.
- Exhausted jobs remain failed and inspectable.
- Retry after successful persistence does not create duplicate records.
- Mixed old/new event IDs follow the documented policy.

### D. API behavior tests

- Valid ingestion returns HTTP 202 after enqueue.
- Queue failure returns HTTP 503.
- Queue failure never returns accepted.
- Response does not claim MongoDB persistence is complete.
- Existing authentication and validation protections remain intact.
- Telemetry read endpoint continues to read persisted records only.

### E. Lifecycle tests

- Worker startup succeeds with valid configuration.
- Startup failure is handled safely.
- `SIGTERM` initiates graceful shutdown.
- `SIGINT` initiates graceful shutdown.
- Worker closes queue/Redis connections.
- Worker is not started by ordinary API unit-test imports.

### F. Regression tests

All existing Structure 01–04 tests must continue passing.

Do not delete, weaken, skip, or rewrite existing tests merely to obtain passing results.

## 13. Documentation

Update `server/README.md` with:

- Queue architecture.
- Updated ingestion API behavior.
- Meaning of HTTP 202.
- Worker startup command.
- Required environment configuration.
- Retry and backoff policy.
- Failed-job behavior and retention.
- Duplicate batch behavior.
- Redis-unavailable behavior.
- Worker shutdown behavior.
- Known limitations.

Documentation must describe actual implementation, not intended behavior that is not implemented.

## 14. Required quality gates

Run from `server/`:

- `npm test -- --runInBand`
- `npm run typecheck`
- `npm run lint`
- `npm run format:check`
- `npm run build`

Also run `git diff --check` from the repository root.

Report exact suite/test counts and exit codes. Include any test that was not run and explain why.

## 15. Required deliverables

Create:

- `SentinelAI_Backend_Structure_05_Checklist.md`
- `SentinelAI_Backend_Structure_05_Final_Implementation_Report.md`

The checklist must contain implementation tasks and explicit pass/fail verification cases.

The final report must include:

1. Architecture implemented.
2. Files created and modified.
3. Queue configuration.
4. Job payload structure.
5. Deterministic job ID strategy.
6. Worker implementation and startup command.
7. Retry and backoff behavior.
8. Duplicate and idempotency behavior.
9. Redis-unavailable behavior.
10. Graceful shutdown behavior.
11. All new tests and results.
12. Full regression test results.
13. All quality gate results and exit codes.
14. Remaining risks and limitations.
15. Deviations from this specification.
16. Git status and current HEAD.

Do not claim live Redis or MongoDB verification unless actually performed.

If any test fails, report the exact failure and relevant file/line. Do not hide, skip, weaken, or delete a failing test to obtain a passing suite.

## 16. Stop condition

Stop after implementation, verification, and report generation.

Do not commit, amend, push, open a PR, or start Structure 06. Leave all changes available for review.

Return the complete checklist and final report contents in the conversation. Wait for review before making further changes.
