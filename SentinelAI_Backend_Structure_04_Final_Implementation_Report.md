# SentinelAI Backend — Structure 04 Final Implementation Report

**Scope:** Telemetry ingestion (log/metric), service-scoped ingestion credentials, strict validation, idempotent persistence, and a bounded member telemetry read endpoint.

**Status:** Implementation complete for Structure 04 scope, including a post-audit hardening pass on standalone-fallback compensation, session cleanup, and credential-log redaction. Working tree left uncommitted for review.

**Date:** 2026-12-13

---

## 9.1 Implementation summary

### 9.1.1 Files created

| File | Purpose |
| ---- | ------- |
| `server/src/models/telemetry-event.model.ts` | Persisted telemetry event schema, enums (`log`/`metric`, levels), server-controlled fields, idempotency and read indexes. |
| `server/src/models/ingestion-credential.model.ts` | Service-scoped credential schema storing only `keyPrefix` + SHA-256 `keyHash`, lifecycle fields, lookup/listing indexes. |
| `server/src/services/telemetry-ingestion.service.ts` | Service ownership/active checks, in-batch + pre-check idempotency, explicit field mapping, transactional insert with standalone fallback/compensation, scoped read query and DTO mapper. |
| `server/src/services/ingestion-credential.service.ts` | Credential create/list/revoke and credential authentication (hash lookup + constant-time verify + revocation check), safe view mapping. |
| `server/src/middleware/ingestion-auth.middleware.ts` | Reads the credential only from `x-sentinel-ingest-key`, authenticates it, and exposes the derived ingestion context. |
| `server/src/routes/telemetry.routes.ts` | `POST /api/ingest/v1/services/:serviceId/events` ingestion route and `GET /:serviceId/telemetry` member read router. |
| `server/src/routes/ingestion-credential.routes.ts` | Nested credential create/list/revoke routes with session + membership + owner/admin authorization. |
| `server/src/validation/telemetry.validation.ts` | Strict Zod contract, batch/field/attribute limits, timestamp bounds, service/credential param schemas. |
| `server/src/types/telemetry.ts` | Safe public view types (`TelemetryEventView`, `IngestionCredentialView`, `CreatedIngestionCredentialView`). |
| `server/src/utils/ingestion-credential.ts` | CSPRNG credential generation (`sk_sai_<id>_<secret>`), SHA-256 hashing, constant-time verification, plausibility checks. |
| `server/tests/ingestion-credential.service.test.ts` | Credential generation/storage/lifecycle/authentication tests. |
| `server/tests/telemetry-ingestion.service.test.ts` | Ingestion validation, idempotency, persistence, error-propagation, real standalone-fallback/compensation, and session-cleanup failure tests. |
| `server/tests/logger.test.ts` | Regression test proving a raw credential passed as a sensitive structured value is redacted and never written to the log stream. |
| `server/tests/telemetry.routes.test.ts` | Credential-management route authorization and secret-exposure tests. |
| `server/tests/telemetry.ingestion.routes.test.ts` | Ingestion authentication, payload validation, and telemetry read route tests. |

### 9.1.2 Files modified

| File | Change |
| ---- | ------ |
| `server/src/app.ts` | Mounts `ingestionRouter` at `/api/ingest` (JSON body limit remains 1 MB). |
| `server/src/routes/service.routes.ts` | Mounts `/:serviceId/credentials` and `/:serviceId/telemetry` nested routers. |
| `server/tests/models.test.ts` | Adds telemetry-event and ingestion-credential schema/index/required-field/type tests. |
| `server/README.md` | Documents Structure 04 models, endpoints, credential lifecycle, limits, idempotency, and limitations; updates status/scope text. |

No other source files were changed. No dependencies were added.

### 9.1.3 Endpoints

| Method | Path | Authentication | Request | Success response |
| ------ | ---- | -------------- | ------- | ---------------- |
| `POST` | `/api/ingest/v1/services/:serviceId/events` | Service ingestion credential in header `x-sentinel-ingest-key` | `{ "events": [LogEvent \| MetricEvent, ...] }` (1–100) | `202` `{ "status": "accepted", "accepted": <n>, "rejected": 0 }` |
| `POST` | `/api/v1/organizations/:organizationId/services/:serviceId/credentials` | Better Auth session + organization membership + `owner`/`admin` | Empty body | `201` `{ "credential": { id, organizationId, serviceId, keyPrefix, createdByUserId, createdAt, revokedAt, secret } }` |
| `GET` | `/api/v1/organizations/:organizationId/services/:serviceId/credentials` | Better Auth session + membership + `owner`/`admin` | None | `200` `{ "credentials": [ { id, organizationId, serviceId, keyPrefix, createdByUserId, createdAt, revokedAt }, ... ] }` |
| `DELETE` | `/api/v1/organizations/:organizationId/services/:serviceId/credentials/:credentialId` | Better Auth session + membership + `owner`/`admin` | None | `200` `{ "credential": { ...metadata, revokedAt } }` |
| `GET` | `/api/v1/organizations/:organizationId/services/:serviceId/telemetry?limit=50&offset=0` | Better Auth session + organization membership (any role) | Query `limit` 1–100 (default 50), `offset` 0–10000 (default 0) | `200` `{ "events": [TelemetryEventView, ...] }` |

`LogEvent`:

```json
{
  "eventId": "evt-1",
  "type": "log",
  "timestamp": "2026-01-01T12:00:00.000Z",
  "name": "checkout",
  "message": "request failed",
  "level": "error",
  "attributes": { "route": "/checkout", "status": 500 }
}
```

`MetricEvent`:

```json
{
  "eventId": "evt-2",
  "type": "metric",
  "timestamp": "2026-01-01T12:00:00.000Z",
  "name": "latency_ms",
  "value": 42.5,
  "unit": "ms",
  "attributes": { "region": "eu" }
}
```

`TelemetryEventView` fields: `id`, `organizationId`, `serviceId`, `eventId`, `type`, `timestamp`, `name`, `message`, `level`, `value`, `unit`, `attributes`, `receivedAt`, `schemaVersion`. No credential or internal fields are exposed.

### 9.1.4 Credential design

- **Generation:** Node `crypto.randomBytes` (CSPRNG). Format `sk_sai_<16-hex-id>_<48-hex-secret>` (72 chars; 8 bytes public id + 24 bytes = 192 bits of secret entropy).
- **Storage:** Only `keyPrefix` (`sk_sai_<16-hex-id>`, non-secret) and `keyHash` (SHA-256 hex of the full raw key) are persisted. The raw key is returned exactly once, in the `201` creation response.
- **Verification:** Lookup by deterministic `keyHash`, then a constant-time `timingSafeEqual` comparison of the presented hash against the stored hash (defense in depth). Plausibility/length checks run before hashing to avoid hashing huge attacker inputs (`MAX_CREDENTIAL_LENGTH = 256`).
- **Revocation:** `DELETE` sets `revokedAt`; revoked credentials are rejected immediately by ingestion with `401`. Revoking an already-revoked credential is idempotent (returns current state).
- **Scope:** Each credential is bound to `organizationId` + `serviceId`. Ingestion derives both from the credential, never from the body, and rejects a path `:serviceId` that differs from the credential's service.
- **Safe views:** `keyHash` is never included in any response or DTO; list/revoke return metadata only.

### 9.1.5 Limits

| Limit | Value |
| ----- | ----- |
| HTTP request body | 1 MB (`express.json` / `express.urlencoded`) |
| Events per batch | 1–100 |
| `eventId` | 1–128 chars, `[A-Za-z0-9._:-]` |
| `name` | 1–128 chars (required for metrics; logs require `message` or `name`) |
| `message` | 1–4000 chars (logs only) |
| `level` | `debug` \| `info` \| `warn` \| `error` |
| `unit` | 1–32 chars (metrics only) |
| Metric `value` | finite number only (`NaN`/`±Infinity` rejected) |
| `attributes` | ≤20 keys; key 1–64 chars; value string ≤512 chars, finite number, or boolean; no nesting |
| `timestamp` | ISO 8601 with timezone; ≤5 minutes future skew; ≤30 days old |
| Read `limit` / `offset` | 1–100 / 0–10000 |

### 9.1.6 Duplicate / idempotency behavior

- `eventId` is the idempotency key, unique **per service**.
- Batch contract is **all-or-nothing**.
- In-batch duplicate `eventId` → `409 CONFLICT`, no write.
- Any submitted `eventId` already existing for the service → `409 CONFLICT`, no write.
- The same `eventId` under a different service is independent.
- Only duplicate-key errors on the `{ serviceId, eventId }` index are mapped to `409`; unrelated duplicate-key errors and other DB failures propagate (no false success).
- On replica sets the insert runs in a transaction. On standalone MongoDB a best-effort fallback inserts sequentially and compensates partial inserts from that attempt by deleting the exact inserted `_id`s.
- If that compensation fails, partial records may remain: the failure is logged server-side with the cleanup and original errors, and the API returns a generic `500 INTERNAL_SERVER_ERROR` — never a duplicate `409`.
- Session teardown (`endSession`) failures are logged but cannot change the persistence outcome: a successful write still returns success, and a write/duplicate error keeps its original mapping.

### 9.1.7 Indexes added and rationale

| Collection | Index | Reason |
| ---------- | ----- | ------ |
| `telemetry_events` | `{ serviceId: 1, eventId: 1 }` unique | Service-scoped idempotency; prevents duplicate `eventId` per service and supports the pre-check. |
| `telemetry_events` | `{ organizationId: 1, serviceId: 1, receivedAt: -1, _id: -1 }` | Bounded recent-events reads scoped by org+service, newest first with a stable `_id` tie-break. |
| `ingestion_credentials` | `{ keyHash: 1 }` unique | Deterministic O(1) credential lookup and collision detection. |
| `ingestion_credentials` | `{ organizationId: 1, serviceId: 1, createdAt: -1 }` | Safe per-service credential metadata listing, newest first. |

No speculative indexes were added.

---

## 9.2 Test results

Full suite: **16 suites / 195 tests, all passing** (`npm test -- --runInBand`, exit `0`). Structure 03 baseline was 11 suites / 106 tests; Structure 04 adds 5 suites and 89 net tests.

Legend: **PASS** = verified by an automated test or, where explicitly noted, by an automated test plus code inspection. No case is **FAIL**, **BLOCKED**, or **NOT IMPLEMENTED**.

### A. Credential generation and management

| # | Case | Status | Test file → test name |
| - | ---- | ------ | --------------------- |
| A1 | Creating a credential returns a raw credential exactly once | PASS | `ingestion-credential.service.test.ts` → "creates a credential, returns raw secret once, and stores only hash"; `telemetry.routes.test.ts` → "allows owner to create credential and returns secret once" |
| A2 | Raw credential is not persisted | PASS | `ingestion-credential.service.test.ts` → "creates a credential, returns raw secret once, and stores only hash" (asserts serialized constructor arg does not contain the raw secret) |
| A3 | Stored value is a one-way hash and does not equal raw | PASS | Same test (asserts `keyHash === SHA-256(secret)` and `keyHash !== secret`) |
| A4 | Two generated credentials differ | PASS | `ingestion-credential.service.test.ts` → "generates different credentials" |
| A5 | Creation rejected for unknown service | PASS | `ingestion-credential.service.test.ts` → "rejects credential creation for an unknown service" |
| A6 | Creation rejected outside caller's organization | PASS | `ingestion-credential.service.test.ts` → "rejects credential creation when the service is outside the caller organization" (asserts scoped `{ _id, organizationId }` lookup; the `404` assertion is covered by the separate unknown-service test) |
| A7 | Normal member cannot create credentials | PASS | `telemetry.routes.test.ts` → "rejects member (non-admin) credential creation" (403, service not called) |
| A8 | Owner can create a credential | PASS | `telemetry.routes.test.ts` → "allows owner to create credential and returns secret once" (201) |
| A9 | Admin can create a credential | PASS | `telemetry.routes.test.ts` → "allows admin to create credential" (201) |
| A10 | Revocation restricted to owner/admin | PASS | `telemetry.routes.test.ts` → "rejects member revocation" (403, not called); "revokes credential (owner) and does not expose hash" |
| A11 | Revoked credential rejected by ingestion | PASS | `ingestion-credential.service.test.ts` → "rejects revoked credential"; `telemetry.ingestion.routes.test.ts` → "rejects revoked credential" |
| A12 | Credential hashes never in API responses | PASS | `telemetry.routes.test.ts` → create/list/revoke tests assert no `keyHash`; `telemetry.ingestion.routes.test.ts` → "does not expose credential hashes in read response" |
| A13 | Raw credentials not written to logs | PASS | `logger.test.ts` → "redacts sensitive structured values and never emits the raw credential" (spies on `process.stderr.write`, passes the raw key as `credential`, `apiKey`, and nested `secret`, asserts the raw value is absent and all three fields become `[REDACTED]`). This verifies the logger redaction contract; production call sites were inspected separately and pass no raw key. |

### B. Ingestion authentication

| # | Case | Status | Test file → test name |
| - | ---- | ------ | --------------------- |
| B1 | Missing credential header returns the documented auth error | PASS | `telemetry.ingestion.routes.test.ts` → "rejects missing credential header" (401); `ingestion-credential.service.test.ts` → "rejects missing credential" |
| B2 | Empty or malformed credential rejected | PASS | `ingestion-credential.service.test.ts` → "rejects empty or whitespace-only credential", "rejects malformed credential"; `telemetry.ingestion.routes.test.ts` → "rejects malformed credential header" |
| B3 | Unknown credential rejected | PASS | `ingestion-credential.service.test.ts` → "rejects unknown credential"; `telemetry.ingestion.routes.test.ts` → "rejects unknown credential" |
| B4 | Revoked credential rejected | PASS | `ingestion-credential.service.test.ts` → "rejects revoked credential"; `telemetry.ingestion.routes.test.ts` → "rejects revoked credential" |
| B5 | Credential for inactive service rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects credential for inactive service"; `telemetry-ingestion.service.test.ts` → "rejects when service is inactive" |
| B6 | Service A credential cannot submit to Service B route | PASS | `telemetry.ingestion.routes.test.ts` → "rejects credential for service A used against service B route" (403) |
| B7 | Credential cannot select/override `organizationId` in body | PASS | `telemetry.ingestion.routes.test.ts` → "rejects client-supplied organizationId/serviceId/receivedAt"; "does not accept organizationId in top-level body" (strict schema, 400) |
| B8 | Errors do not reveal hashes, raw credentials, or cross-tenant info | PASS | `telemetry.ingestion.routes.test.ts` → "does not leak cross-tenant or secret info in errors" (generic 401 body, no raw key); cross-tenant non-disclosure is additionally covered by the `404` tests E4/E5 and the scoped lookups in the service tests |

### C. Payload validation

| # | Case | Status | Test file → test name |
| - | ---- | ------ | --------------------- |
| C1 | Valid single log event accepted | PASS | `telemetry.ingestion.routes.test.ts` → "accepts a valid log event" |
| C2 | Valid single metric event accepted | PASS | `telemetry.ingestion.routes.test.ts` → "accepts a valid metric event" |
| C3 | Valid mixed batch accepted | PASS | `telemetry.ingestion.routes.test.ts` → "accepts a mixed batch" |
| C4 | Empty batches rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects empty batch" |
| C5 | Batches above maximum count rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects batch above max size" |
| C6 | Oversized request bodies rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects oversized request bodies below the schema limit" (413 `PAYLOAD_TOO_LARGE`, service not called) |
| C7 | Unknown event types rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects unknown event type" |
| C8 | Missing required fields rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects missing required fields" |
| C9 | Unknown fields rejected (strict schema) | PASS | `telemetry.ingestion.routes.test.ts` → "rejects unknown fields (strict)" |
| C10 | Invalid timestamps rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects invalid timestamp", "rejects timestamps too far in the future", "rejects timestamps older than the maximum age" |
| C11 | Non-finite metric values rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects non-finite metric values" (raw JSON `1e999`, which parses to `Infinity` and is rejected by `.finite()`), "rejects null metric value (NaN cannot be represented in JSON)" |
| C12 | Invalid log levels rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects invalid log level" |
| C13 | Excessively long names/messages/units rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects oversized name", "rejects oversized message", "rejects oversized unit" |
| C14 | Excessive attributes or oversized attribute values rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects excessive attributes", "rejects oversized attribute value" |
| C15 | Client-supplied `organizationId`/`serviceId`/`receivedAt`/internal fields cannot override server values | PASS | `telemetry.ingestion.routes.test.ts` → "rejects client-supplied organizationId/serviceId/receivedAt"; "does not accept organizationId in top-level body"; strict schemas reject all unknown keys |
| C16 | One invalid event follows the documented all-or-nothing contract | PASS | `telemetry.ingestion.routes.test.ts` → "all-or-nothing: one invalid event rejects the whole batch (no write call)" |

### D. Persistence and tenant isolation

| # | Case | Status | Test file → test name |
| - | ---- | ------ | --------------------- |
| D1 | Accepted events persist with correct `organizationId`/`serviceId` | PASS | `telemetry-ingestion.service.test.ts` → "persists events with server-controlled scope and fields" |
| D2 | `receivedAt` assigned by server | PASS | Same test (asserts `receivedAt` is a `Date`); strict schema rejects client-supplied `receivedAt`, and the service assigns it as `new Date()` |
| D3 | Explicit field mapping; arbitrary client fields not persisted | PASS | Same test (explicit mapped doc) + strict schema unknown-field rejection |
| D4 | Intended compound unique index exists for service-scoped `eventId` | PASS | `models.test.ts` → "enforces service-scoped eventId uniqueness with a compound unique index" |
| D5 | Same `eventId` twice for one service does not duplicate | PASS | `telemetry-ingestion.service.test.ts` → "rejects when an eventId already exists for the service"; "rejects in-batch duplicate eventIds before writing" |
| D6 | Duplicate for Service A does not block same ID for Service B | PASS | `telemetry-ingestion.service.test.ts` → "scopes the duplicate pre-check to the target service only" (asserts scoped query + insert for Service B). Note: DB is mocked; this verifies scope, not two live inserts. |
| D7 | Duplicate-key errors handled only for intended index | PASS | `telemetry-ingestion.service.test.ts` → "maps duplicate-key race on the event id index to 409"; "does not convert unrelated duplicate-key errors into success" |
| D8 | Database failure does not produce false success | PASS | `telemetry-ingestion.service.test.ts` → "propagates a database failure instead of reporting success" |
| D9 | No telemetry query returns another org/service | PASS | `telemetry-ingestion.service.test.ts` → "lists events scoped by organization and service"; "returns 404 when service is outside organization"; `telemetry.ingestion.routes.test.ts` → "returns 404 (no leak) when service belongs to another org" |
| D10 | Standalone fallback really runs when transactions are unsupported | PASS | `telemetry-ingestion.service.test.ts` → "inserts sequentially when transactions are unsupported" (forces `withTransaction` rejection with code `20`; asserts `insertMany` not called, `save` called per event, no compensation) |
| D11 | Partial standalone inserts are compensated by exact `_id`s only | PASS | `telemetry-ingestion.service.test.ts` → "compensates only the ids inserted by this attempt when a later insert fails" (asserts `deleteMany({ _id: { $in: [firstId] } })` with no other keys, and the original insert error is rethrown) |
| D12 | Compensation failure is not reported as success or duplicate `409` | PASS | `telemetry-ingestion.service.test.ts` → "returns a generic server error when compensation itself fails" (asserts `500 INTERNAL_SERVER_ERROR` and server-side log context); "does not map a duplicate-key race to 409 when compensation fails" |
| D13 | `endSession()` failure cannot mask the persistence outcome | PASS | `telemetry-ingestion.service.test.ts` → "keeps success when only session cleanup fails after a write"; "preserves the original write failure when session cleanup also fails"; "preserves duplicate conflict mapping when session cleanup fails"; "keeps the generic error when compensation and session teardown both fail" |

### E. Telemetry read endpoint

| # | Case | Status | Test file → test name |
| - | ---- | ------ | --------------------- |
| E1 | Unauthenticated requests rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects unauthenticated requests" (401) |
| E2 | Non-member rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects non-member" (403, service not called) |
| E3 | Member can read telemetry for own organization's service | PASS | `telemetry.ingestion.routes.test.ts` → "allows member to read telemetry for own org service" |
| E4 | Member cannot read a service in another organization | PASS | `telemetry-ingestion.service.test.ts` → "returns 404 when service is outside organization"; `telemetry.ingestion.routes.test.ts` → "returns 404 (no leak) when service belongs to another org" |
| E5 | Other-organization service ID returns documented not-found without leaking data | PASS | Same two tests (404 `NOT_FOUND`) |
| E6 | Pagination default correct and bounded to documented maximum | PASS | `telemetry.ingestion.routes.test.ts` → "uses default pagination bounds" (50/0); "rejects invalid pagination" (`limit=999` → 400) |
| E7 | Invalid pagination values rejected | PASS | `telemetry.ingestion.routes.test.ts` → "rejects invalid pagination" (400, service not called) |
| E8 | Ordering stable for equal timestamps | PASS | `telemetry-ingestion.service.test.ts` → "lists events scoped by organization and service" asserts sort `{ receivedAt: -1, _id: -1 }`. Note: asserts the query specification, not a live result set. |
| E9 | Responses omit internal fields and credential hashes | PASS | `telemetry-ingestion.service.test.ts` / `ingestion-credential.service.test.ts` assert the DTO mappers emit only public fields; `telemetry.ingestion.routes.test.ts` → "does not expose credential hashes in read response" is a structural route-level check (the read route never queries credentials) |

### F. Regression and quality

| # | Case | Status | Evidence |
| - | ---- | ------ | -------- |
| F1 | Structure 01 authentication tests still pass | PASS | Full suite green; `auth.test.ts`, `auth.middleware.test.ts` unchanged and passing. |
| F2 | Structure 02 authorization tests still pass | PASS | Full suite green; existing organization/membership route and service tests passing. |
| F3 | Structure 03 organization, membership, service tests still pass | PASS | Full suite green; `models.test.ts` (extended), `organization*.test.ts`, `service*.test.ts` passing. |
| F4 | No existing API response contracts unintentionally changed | PASS | Additive changes only (new mounts/routes/models/tests); all pre-existing suites pass unchanged. No snapshot contract tests exist, so this is behavioral regression coverage. |
| F5 | No tests weakened, skipped, or deleted | PASS | Test count increased from 106 (Structure 03) to 195; no `.skip`/`.only`/deletions. |

---

## 9.3 Quality gates

All commands run from `server/` unless noted. Final run after the post-audit hardening pass and its test additions.

| Command | Exit | Output summary |
| ------- | ---- | -------------- |
| `npm run typecheck` | `0` | `tsc --noEmit` completed with no errors. |
| `npm run lint` | `0` | `eslint . --max-warnings 0` completed with no warnings/errors. |
| `npm run format:check` | `0` | `prettier --check .` → "All matched files use Prettier code style!" |
| `npm run build` | `0` | `tsc -p tsconfig.json` completed; emitted build output with no errors. |
| `npm test -- --runInBand` | `0` | `Test Suites: 16 passed, 16 total` / `Tests: 195 passed, 195 total`. |
| `git diff --check` (repo root) | `0` | No whitespace/conflict-marker errors. Git emitted only informational `LF will be replaced by CRLF` warnings for modified text files. Because Structure 04 files are untracked, Prettier formatting is the coverage for their whitespace. |

No command was skipped or unavailable.

---

## 9.4 Security and tenant-isolation review

**Credential disclosure**
- Raw credentials are generated with CSPRNG and returned only in the `201` creation response. Only `keyPrefix` + SHA-256 `keyHash` are stored.
- DTO mappers (`toCredentialView`, `toTelemetryEventView`) never include `keyHash` or `secret`; tests assert their absence in create/list/revoke/read responses.
- Credentials are read only from `x-sentinel-ingest-key`; the route/query string is never consulted. The request logger logs method/path/status/duration only — no headers or bodies. The central logger redacts sensitive object keys and connection URLs, and `logger.test.ts` now asserts that a raw credential supplied as `credential`/`apiKey`/nested `secret` never appears in captured output. Free-form message text is not scanned for arbitrary secret substrings; callers must pass secret material as structured data under a sensitive key.
- Authentication failures return generic messages (`Invalid ingestion credential`, `Ingestion credential has been revoked`), which do not reveal the owning service/org.

**Cross-service credential reuse**
- Each credential is bound to `organizationId` + `serviceId`.
- The ingestion handler compares the path `:serviceId` to the credential-derived service (case-insensitive for hex ObjectIds) and returns `403 FORBIDDEN` on mismatch without revealing the credential's service.
- Ingestion always uses the credential-derived `organizationId`/`serviceId`, never the path/body for scope.

**Cross-organization reads/writes**
- Credential management and telemetry reads require Better Auth session + organization membership.
- Every service lookup is scoped by `{ _id: serviceId, organizationId }`; a service from another organization resolves to `404 NOT_FOUND` (no leak).
- Telemetry reads query `{ organizationId, serviceId }`; credential lookups/listing/revocation are scoped to both.
- Duplicate pre-check is scoped by `{ organizationId, serviceId, eventId }`.

**Mass assignment**
- Zod schemas are `.strict()`; unknown keys — including `organizationId`, `serviceId`, `receivedAt`, `id`, `schemaVersion` — are rejected.
- Ingestion builds an explicit `Doc` per event field-by-field rather than spreading request objects. `receivedAt` and `schemaVersion` are server-assigned. Attributes are copied with an explicit type filter.

**Oversized or malformed payloads**
- Body size capped at 1 MB by `express.json`/`express.urlencoded`; malformed JSON maps to `400 INVALID_JSON`; `entity.too.large` maps to `413 PAYLOAD_TOO_LARGE`.
- Batch 1–100; bounded string lengths, attribute counts/keys/values; strict ISO-8601 timestamps with future-skew and max-age bounds; finite-only metric values; invalid ObjectIds rejected before queries.

**Duplicate event insertion**
- Unique compound index `{ serviceId, eventId }` enforces idempotency at the database level.
- In-batch duplicates and known existing IDs are rejected with `409` before any write (all-or-nothing).
- Duplicate-key races on that exact index are mapped to `409`; unrelated duplicate-key errors and other DB errors propagate.

**Access after revocation**
- `authenticateIngestionCredential` rejects credentials whose `revokedAt` is set, immediately. Revocation is scoped to `{ _id, organizationId, serviceId }`.
- Inactive services are rejected during ingestion with `409 CONFLICT`.

---

## 9.5 Limitations

- **MongoDB was mocked, not live.** All new service/model tests use mocked Mongoose models. No live MongoDB or Atlas verification was performed.
- **No replica set was used.** Transaction behavior was exercised only through a mocked `session.withTransaction`.
- **Transaction/atomicity behavior was not tested against a real deployment.** The standalone fallback is now exercised as a real code path (transaction rejection → `new TelemetryEvent(doc).save()` → compensating `deleteMany`), but this is still a mocked MongoDB. True transaction-level atomicity on standalone MongoDB is not claimed: compensation is best-effort, and a failed compensation or process crash can leave partial records behind (the API returns a generic `500` in that case).
- **SHA-256 hashing has no per-credential salt.** This is intentional for deterministic lookup and is acceptable for high-entropy CSPRNG secrets (192-bit), but it means identical secrets would hash identically (astronomically unlikely).
- **Untested edge cases:** true concurrent duplicate races; behavior with an actual oversized body near 1 MB (tested with a small-limit mirror app); live index creation/validation by MongoDB; clock skew at deployment boundaries. Logger redaction is tested for sensitive object keys, not for arbitrary secret substrings embedded in free-form messages.
- **Deferred by scope:** queues/BullMQ/workers, AI/LLM analysis, incidents/alerts/notifications, dashboards/frontend/SDKs, tracing/OTel, aggregation/retention jobs, credential rotation/expiry/automatic cleanup, telemetry search/filtering/cursor pagination, rate limiting, and Structure 05.
- **Read API:** bounded recent-events list only; no total count, cursor, or filtering. Credential listing is capped at 100 with no pagination.
- **Ingestion is synchronous**; no buffering/queueing.

---

## 9.6 Git status

- **HEAD before this commit:** `6eaa33e6dd4c59903105a7c3fd8fedb7237ea173`
- **HEAD subject before this commit:** `feat: add organization and service authorization foundation`
- **Structure 04 commit subject:** `feat: add telemetry ingestion foundation` (run `git log -1` for the full hash).
- **Branch:** `main`, ahead of `origin/main`; the Structure 03 and Structure 04 commits are not pushed.

**Files included in the commit:**

Status markers below are from `git status` before staging.

Tracked modifications:

```
 M server/README.md
 M server/src/app.ts
 M server/src/routes/service.routes.ts
 M server/tests/models.test.ts
```

**Added files:**

```
?? SentinelAI_Backend_Structure_04_Checklist.md
?? SentinelAI_Backend_Structure_04_Final_Implementation_Report.md
?? server/src/middleware/ingestion-auth.middleware.ts
?? server/src/models/ingestion-credential.model.ts
?? server/src/models/telemetry-event.model.ts
?? server/src/routes/ingestion-credential.routes.ts
?? server/src/routes/telemetry.routes.ts
?? server/src/services/ingestion-credential.service.ts
?? server/src/services/telemetry-ingestion.service.ts
?? server/src/types/telemetry.ts
?? server/src/utils/ingestion-credential.ts
?? server/src/validation/telemetry.validation.ts
?? server/tests/ingestion-credential.service.test.ts
?? server/tests/logger.test.ts
?? server/tests/telemetry-ingestion.service.test.ts
?? server/tests/telemetry.ingestion.routes.test.ts
?? server/tests/telemetry.routes.test.ts
```

- **Commit scope:** the files above only, committed locally as `feat: add telemetry ingestion foundation`. Nothing was pushed and no pull request was opened.
- **No dependencies were added or changed.** `git diff` for `server/package.json` and `server/package-lock.json` is empty.
- A UTF-8 BOM introduced by tooling on new/edited TypeScript files was removed to match the existing repository encoding; only intended content differences remain.

---

## 9.7 Failures and blockers

- **Failing tests:** none.
- **Blocked tests:** none.
- **Not implemented tests:** none. The previously inspection-only credential-log case (**A13**) now has an automated logger regression test plus call-site inspection, as noted in the row.
- **Nuance to note:** D6 (cross-service idempotency independence), D10–D13 (standalone fallback/compensation/session cleanup), and E8 (stable ordering) are verified against mocked Mongoose behavior, not a live MongoDB deployment. They are marked PASS for the implemented contract but are subject to the mocking limitation in Section 9.5.
- **Post-review hardening:** the bulk `insertMany` duplicate-key path now also matches the driver's rebuilt `WriteError.errmsg` (the driver drops `keyPattern` from bulk write errors), so the transactional race is mapped to `409` rather than `500`; the regression test now uses the real bulk error shape. The ingestion `:serviceId` comparison is case-insensitive for hex ObjectIds.
- **Blockers requiring a decision:** none. No scope change or new dependency was needed.

**Stop condition:** Implementation, reporting, and the local Structure 04 commit are complete. Nothing was pushed, no pull request was opened, and Structure 05 was not started.
