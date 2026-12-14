# SentinelAI Backend Structure 04 — Telemetry Ingestion

**Project:** SentinelAI  
**Stage:** Backend Structure 04  
**Previous completed stage:** Structure 03 — Organization and Service Authorization Foundation  
**Previous commit:** `6eaa33e feat: add organization and service authorization foundation`  
**Branch:** `main`

---

## 1. Objective

Implement the first reliable telemetry-ingestion layer for SentinelAI.

Organizations must be able to submit telemetry associated with one of their registered services. The backend must authenticate ingestion requests, validate payloads, enforce service/organization boundaries, and persist accepted telemetry safely.

This structure establishes the ingestion API and storage foundation only. It does not process telemetry asynchronously or analyze it.

### Expected outcome

A registered service can submit a valid telemetry batch through an authenticated ingestion endpoint. SentinelAI validates the request, verifies that the ingestion credential belongs to the specified service, stores accepted records with the correct organization and service references, and returns a clear response.

---

## 2. Scope

### 2.1 Included

- Define the first supported telemetry event contract.
- Add a persistent telemetry-event model/collection.
- Add service-scoped ingestion credentials.
- Securely generate credentials and store only a cryptographic hash.
- Provide a credential-authenticated ingestion endpoint.
- Validate event payloads and enforce request-size and batch-size limits.
- Associate every stored event with its organization and service.
- Add bounded querying for recent telemetry, restricted to authorized organization members and the selected service.
- Add unit and route tests for success, validation, authentication, authorization, isolation, and failure cases.
- Update the server README with endpoint contracts, configuration, limits, and known limitations.

### 2.2 Explicitly excluded

Do **not** implement any of the following in Structure 04:

- Redis, BullMQ, queues, workers, background processing, or retry workers.
- AI/LLM analysis, summaries, anomaly detection, or recommendations.
- Incident creation, incident lifecycle, alert rules, notifications, email, or webhooks.
- Dashboards, charts, frontend work, or client SDKs.
- Distributed tracing infrastructure or OpenTelemetry SDK integration.
- Metrics aggregation, rollups, retention jobs, or scheduled cleanup.
- Rate-limiting infrastructure unless a minimal existing middleware is already available and required to protect this endpoint.
- New authentication systems or changes to Better Auth.
- Organization invitations, ownership transfer, or unrelated organization/service changes.
- New dependencies unless a required security primitive cannot be implemented with the existing stack. If a dependency appears necessary, stop and report the reason instead of adding it.

**Important:** This is synchronous ingestion and persistence. Queue-based processing belongs to Structure 05.

---

## 3. Existing architecture constraints

Preserve the existing project architecture and conventions:

- Node.js 20+ and TypeScript native ESM.
- Express 5.
- MongoDB using the existing Mongoose / MongoDB setup.
- Existing Zod validation conventions.
- Better Auth remains the only user-authentication system.
- Existing organization and membership authorization middleware remains authoritative for dashboard/user requests.
- Existing `Organization`, `OrganizationMembership`, and `Service` models remain the source of tenant and service identity.
- Existing error middleware, logger, response conventions, and test setup must be reused.
- Keep amounts/IDs/data types consistent with current project conventions.
- Do not refactor unrelated files.

Every telemetry record must be scoped by both `organizationId` and `serviceId`. Never trust an organization ID supplied by an untrusted ingestion payload as proof of ownership.

---

## 4. Functional requirements

### 4.1 Telemetry event contract

Start with a deliberately small, versioned event contract. Support the event categories needed for the first ingestion milestone:

- `log`
- `metric`

Each event should contain only the fields required for safe ingestion and later processing. A reasonable initial shape is:

- `eventId`: client-generated unique identifier for retry-safe ingestion.
- `type`: `log` or `metric`.
- `timestamp`: event occurrence time, validated as a valid date/time and subject to a documented allowed clock-skew policy.
- `name`: event name; required for metrics and optional or appropriately constrained for logs.
- `message`: optional log message.
- `level`: optional log severity, restricted to a documented enum.
- `value`: required numeric value for metrics; not accepted as an arbitrary object.
- `unit`: optional bounded string for metrics.
- `attributes`: optional bounded key/value object with strict size and type limits.

Do not silently accept arbitrary nested objects or unbounded payloads. Use strict Zod schemas and reject unknown fields where appropriate. Keep the schema easy to extend in a later structure without prematurely designing a generic telemetry platform.

If the existing codebase or prior agreed event contract defines different field names, follow the established contract and document the choice.

### 4.2 Ingestion credentials

Implement service-scoped ingestion credentials.

Requirements:

- A credential belongs to exactly one service and therefore one organization.
- Generate credentials using a cryptographically secure random source already available in Node.js.
- Return the raw credential only at creation time.
- Persist only a secure one-way hash; never store the raw credential.
- Do not log raw credentials or include them in error messages.
- Support credential revocation.
- Credential lookup must use a hash-based lookup or another safe deterministic verification approach. Do not store plaintext secrets to make lookup easier.
- Use a clear credential prefix or identifier if needed for safe lookup, but the secret portion must have sufficient entropy.
- Do not expose credential hashes through API responses.
- Only organization owners/admins may create or revoke ingestion credentials for a service. Organization members may view telemetry but must not manage credentials.
- All credential-management operations must verify that the service belongs to the authorized organization.
- Do not add a credential-list endpoint that returns secret material. If listing metadata is implemented, return only safe metadata such as ID, prefix, created time, and revoked status.

If the current project cannot safely support credential generation, hashing, lookup, or revocation without a new dependency or major design change, stop and report the blocker rather than weakening security.

### 4.3 Ingestion endpoint

Implement a versioned endpoint following existing route conventions, for example:

`POST /api/ingest/v1/services/:serviceId/events`

The exact route may follow existing naming conventions, but document it consistently.

The endpoint must:

1. Read the ingestion credential from a dedicated request header (never from the URL or query string).
2. Hash/verify the supplied credential and find the matching active credential.
3. Reject missing, malformed, unknown, or revoked credentials.
4. Derive `organizationId` and `serviceId` from the credential record and its service relationship.
5. Verify that the service exists and is active.
6. If the route includes `serviceId`, ensure it exactly matches the credential's service. A credential for Service A must never ingest into Service B.
7. Validate the complete batch before writing any records.
8. Enforce a documented maximum batch size and request-body size.
9. Persist accepted events with server-controlled `organizationId`, `serviceId`, `receivedAt`, and schema/version metadata.
10. Return a stable response with accepted/rejected counts or a clear all-or-nothing validation error, according to the chosen batch contract.

Do not use Better Auth user sessions as a substitute for ingestion credentials. This endpoint is intended for service-to-platform ingestion.

### 4.4 Duplicate and retry behavior

Use `eventId` as an idempotency key scoped to a service.

- Re-sending the same event ID for the same service must not create a duplicate telemetry record.
- The same event ID used by a different service must not collide across tenants.
- Add a unique compound index that enforces the intended scope, such as `{ serviceId, eventId }` (include `organizationId` too if required by the final schema design).
- Handle MongoDB duplicate-key errors deliberately; do not convert every duplicate-key error into success.
- Define and document whether a mixed batch containing duplicates and new events is partially accepted or rejected. Keep the behavior deterministic.
- Never let a duplicate from one tenant reveal another tenant's event data.

### 4.5 User-facing telemetry read endpoint

Add a minimal read endpoint for authenticated organization members to retrieve recent telemetry for a service.

Requirements:

- Use existing Better Auth session authentication.
- Use existing organization membership authorization.
- Members may read telemetry; owner/admin write permissions are not required for reading.
- Verify the service belongs to the organization in the route context.
- Every database query must be scoped by both `organizationId` and `serviceId`.
- Use bounded pagination (for example, limit 1–100) and stable ordering.
- Return only public telemetry fields; never return ingestion credential hashes or internal secret material.
- Do not add filtering, aggregation, analytics, or dashboard-specific query complexity beyond what is needed for a basic recent-events list.

If the existing route architecture makes a nested service telemetry route more consistent, use that and document it.

---

## 5. Data integrity and security requirements

- All organization and service references must be server-derived or verified against the authenticated organization context.
- Never trust client-supplied `organizationId`, `receivedAt`, credential owner, or internal status fields.
- Strictly validate ObjectIds before querying.
- Validate timestamps and reject invalid dates.
- Bound batch count, body size, string lengths, attribute count, and attribute value sizes.
- Reject non-finite metric values (`NaN`, `Infinity`, `-Infinity`).
- Prevent mass assignment by using explicit field mapping rather than spreading request objects into Mongoose documents.
- Use safe projections/DTO mappers for every response.
- Ensure revoked credentials cannot be used, including immediately after revocation.
- Ensure inactive services cannot accept new telemetry.
- Do not leak whether a credential belongs to another organization through detailed error messages.
- Do not log request headers containing credentials or raw event payloads that may contain sensitive data.
- Keep error responses generic where revealing internal details would be unsafe.
- Add indexes for actual access patterns; avoid speculative indexes.
- Use the existing logger and error middleware.
- Do not introduce unbounded in-memory buffering.

---

## 6. Required test plan

OpenCode must implement tests for the cases below. Tests must assert observable behavior, not merely that a function was called.

### A. Credential generation and management

- [ ] Creating a credential for a service returns a raw credential exactly once.
- [ ] The raw credential is not persisted in the database.
- [ ] The stored value is a one-way hash and does not equal the raw credential.
- [ ] Two generated credentials are different.
- [ ] Credential creation is rejected for an unknown service.
- [ ] Credential creation is rejected when the service is outside the caller's organization.
- [ ] A normal organization member cannot create credentials.
- [ ] An owner can create a credential.
- [ ] An admin can create a credential if the permission policy allows owner/admin management.
- [ ] Revocation is restricted to owner/admin.
- [ ] A revoked credential is rejected by ingestion.
- [ ] Credential hashes are never included in API responses.
- [ ] Raw credentials are not written to logs.

### B. Ingestion authentication

- [ ] Missing credential header returns the documented authentication error.
- [ ] Empty or malformed credential returns the documented authentication error.
- [ ] Unknown credential is rejected.
- [ ] Revoked credential is rejected.
- [ ] A credential for an inactive service is rejected.
- [ ] A credential for Service A cannot submit to Service B's route.
- [ ] A credential cannot select or override `organizationId` in the request body.
- [ ] Error responses do not reveal credential hashes, raw credentials, or cross-tenant information.

### C. Payload validation

- [ ] A valid single log event is accepted.
- [ ] A valid single metric event is accepted.
- [ ] A valid batch containing both supported event types is accepted.
- [ ] Empty batches are rejected.
- [ ] Batches above the maximum count are rejected.
- [ ] Oversized request bodies are rejected.
- [ ] Unknown event types are rejected.
- [ ] Missing required fields are rejected.
- [ ] Unknown fields are rejected according to the strict schema.
- [ ] Invalid timestamps are rejected.
- [ ] Non-finite metric values are rejected.
- [ ] Invalid log levels are rejected.
- [ ] Excessively long names/messages/units are rejected.
- [ ] Excessive attributes or oversized attribute values are rejected.
- [ ] Client-supplied `organizationId`, `serviceId`, `receivedAt`, or internal fields cannot override server-derived values.
- [ ] A batch with one invalid event follows the documented all-or-nothing or partial-acceptance contract; no undocumented partial writes occur.

### D. Persistence and tenant isolation

- [ ] Accepted events persist with the correct `organizationId` and `serviceId`.
- [ ] `receivedAt` is assigned by the server.
- [ ] Event payload fields are explicitly mapped; arbitrary client fields are not persisted.
- [ ] The intended compound unique index exists for service-scoped `eventId`.
- [ ] The same `eventId` submitted twice for one service does not create duplicate records.
- [ ] A duplicate event ID for Service A does not block the same event ID for Service B.
- [ ] Duplicate-key errors are handled only for the intended unique index.
- [ ] A database failure does not produce a false success response.
- [ ] No telemetry query can return records belonging to another organization or service.

### E. Telemetry read endpoint

- [ ] Unauthenticated requests are rejected.
- [ ] A user who is not a member of the organization is rejected.
- [ ] An organization member can read telemetry for a service in that organization.
- [ ] A member cannot read telemetry for a service in another organization.
- [ ] A service ID from another organization returns the documented not-found/authorization response without leaking data.
- [ ] Pagination limit defaults correctly and is bounded to the documented maximum.
- [ ] Invalid pagination values are rejected.
- [ ] Ordering is stable for records with equal timestamps.
- [ ] Responses omit internal fields and credential hashes.

### F. Regression and quality

- [ ] Existing Structure 01 authentication tests still pass.
- [ ] Existing Structure 02 authorization tests still pass.
- [ ] Existing Structure 03 organization, membership, and service tests still pass.
- [ ] No existing API response contracts are unintentionally changed.
- [ ] No tests are weakened, skipped, or deleted to obtain a green run.

---

## 7. Quality gates

Run these commands from `server/` after implementation:

```bash
npm run typecheck
npm run lint
npm run format:check
npm run build
npm test -- --runInBand
```

Also run:

```bash
git diff --check
```

All commands must be reported with their actual exit status and output summary.

If a command fails:

1. Do not hide or relabel the failure as a pass.
2. Do not skip, delete, weaken, or loosen the failing test.
3. Identify the exact failing test/command and the relevant error.
4. Fix only a clearly identified implementation defect within Structure 04 scope.
5. Rerun the failed test and the complete quality-gate suite.
6. If the failure requires a scope change, new dependency, infrastructure, or architectural decision, stop and report it for review instead of making that decision independently.

---

## 8. Implementation rules for OpenCode

- Read the existing project structure and the Structure 01–03 implementation before editing.
- Follow existing naming, route, validation, service, model, error, logger, and test conventions.
- Implement only the scope in this document.
- No unnecessary refactoring.
- No speculative abstractions or generic frameworks.
- No new dependencies without stopping for approval.
- No Redis/BullMQ or background workers in this structure.
- No AI, incidents, alerts, or frontend work.
- Do not modify Better Auth behavior.
- Do not weaken tenant isolation or authorization.
- Do not claim live MongoDB/replica-set verification unless it was actually run.
- Do not commit, amend, push, or create a pull request.
- Keep the working tree uncommitted for ChatGPT review.

### Required implementation sequence

1. Inspect existing models, middleware, routes, services, validation, error handling, logger, and tests.
2. Write down any ambiguity or blocker before implementing it.
3. Implement the minimum schema and indexes.
4. Implement credential creation/revocation and safe credential verification.
5. Implement the ingestion endpoint and strict validation.
6. Implement the minimal authenticated telemetry read endpoint.
7. Add the tests in Section 6.
8. Run all quality gates in Section 7.
9. Review the complete diff, including untracked files.
10. Produce the final report in Section 9.

---

## 9. Required final report from OpenCode

Create:

`SentinelAI_Backend_Structure_04_Final_Implementation_Report.md`

Return the **complete report contents directly in the final response**. Do not return only a file path or a short summary.

The report must contain:

### 9.1 Implementation summary
- Every file created or modified.
- What each change does.
- Exact endpoint paths, methods, authentication mechanism, request shape, and response shape.
- Credential generation, storage, verification, and revocation design.
- Batch-size and payload-size limits.
- Duplicate/idempotency behavior.
- Indexes added and why.

### 9.2 Test results
For every test case in Section 6, report:
- PASS, FAIL, BLOCKED, or NOT IMPLEMENTED.
- The test file and test name.
- For failures, include the exact assertion/error and relevant output.
- Do not mark a case PASS unless an automated test actually verifies it. If a case is covered only by code inspection, label it separately as inspection-only.

### 9.3 Quality gates
Include the exact command, exit status, and concise output for every quality gate. Report skipped or unavailable commands honestly.

### 9.4 Security and tenant-isolation review
Explain how the implementation prevents:
- credential disclosure;
- cross-service credential reuse;
- cross-organization reads/writes;
- mass assignment;
- oversized or malformed payloads;
- duplicate event insertion;
- access after credential revocation.

### 9.5 Limitations
Explicitly state:
- whether MongoDB was mocked or live;
- whether a replica set was used;
- whether transaction behavior was tested;
- any untested edge cases;
- any decisions deferred to later structures.

### 9.6 Git status
Include:
- current HEAD and commit message;
- changed tracked files;
- untracked files;
- confirmation that no commit/push/amend/PR occurred;
- confirmation that no dependencies were added.

### 9.7 Failures and blockers
List all failing, blocked, and not-implemented test cases. Do not silently omit them.

**Stop after the report. Do not commit or push.**

---

## 10. OpenCode execution prompt

Use the following prompt with OpenCode:

> Read and follow `SentinelAI_Backend_Structure_04_Checklist.md` completely.
>
> Implement only SentinelAI Backend Structure 04 — Telemetry Ingestion. Preserve the existing Structure 01–03 architecture and all security/tenant-isolation rules. Do not implement Redis/BullMQ, workers, AI, incidents, alerts, dashboards, or frontend work. Do not add dependencies without stopping for approval.
>
> Implement the scoped functionality and every applicable automated test in Section 6. Run every quality gate in Section 7. If a test fails, report the exact failure; fix only clear in-scope implementation defects and rerun the relevant test plus the full suite. Never hide, skip, delete, or weaken a failing test. If a blocker requires an architectural decision, new dependency, or infrastructure, stop and report it.
>
> Review the complete working-tree diff, including untracked files. Create `SentinelAI_Backend_Structure_04_Final_Implementation_Report.md` using every requirement in Section 9.
>
> Return the complete report contents directly in your final response. Do not commit, amend, push, create a PR, or start Structure 05. Leave all changes uncommitted for review.

---

## 11. Completion criteria

Structure 04 is ready for review only when:

- The scoped ingestion and credential-management functionality is implemented.
- Tenant and service isolation are enforced on every relevant path.
- The required automated tests are implemented and their results are honestly reported.
- All quality gates pass, or every failure/blocker is explicitly documented.
- The full final implementation report is returned.
- No commit or push has occurred.

**Structure 04 is not considered complete merely because the endpoint returns success. Security, isolation, validation, idempotency, and regression tests are mandatory.**
