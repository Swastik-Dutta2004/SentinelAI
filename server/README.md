# SentinelAI Backend

SentinelAI is an AI-powered API observability and incident intelligence platform. It will monitor
APIs, collect telemetry, detect incidents, and use an LLM to analyze errors and suggest possible root
causes.

This repository contains the backend foundation (Structures 01-06): core email/password
authentication powered by Better Auth, organizations, memberships, monitored-service management,
asynchronous telemetry ingestion with service-scoped ingestion credentials, and a read-only
service-scoped telemetry analytics layer. Structure 05 adds a BullMQ queue and worker for background
persistence; Structure 06 adds bounded MongoDB aggregation endpoints for overview and time-series
metrics. Incidents and AI features are intentionally not implemented yet.

## Backend structure

```text
server/
├── src/
│   ├── config/
│   │   ├── env.ts              # Zod-validated environment configuration
│   │   ├── database.ts         # Mongoose connection, status, disconnect
│   │   ├── auth.ts             # Better Auth (email/password + MongoDB adapter)
│   │   └── redis.ts            # ioredis connection, status, disconnect
│   ├── middleware/
│   │   ├── auth.middleware.ts          # requireAuth session guard
│   │   ├── ingestion-auth.middleware.ts # service ingestion credential guard
│   │   ├── organization.middleware.ts  # membership + role authorization
│   │   ├── error.middleware.ts         # centralized JSON error responses
│   │   └── not-found.middleware.ts     # consistent 404 responses
│   ├── models/
│   │   ├── organization.model.ts           # Organization + unique slug index
│   │   ├── organization-membership.model.ts # user ↔ organization roles
│   │   ├── service.model.ts                # Service + per-org unique slug index
│   │   ├── ingestion-credential.model.ts   # hashed service ingestion credentials
│   │   └── telemetry-event.model.ts        # telemetry events + idempotency index
│   ├── routes/
│   │   ├── auth.routes.ts      # GET /api/v1/auth/me (protected)
│   │   ├── health.routes.ts    # GET /api/v1/health
│   │   ├── organization.routes.ts # organization + membership endpoints
│   │   ├── service.routes.ts      # nested service endpoints
│   │   ├── ingestion-credential.routes.ts # service credential management
│   │   └── telemetry.routes.ts    # ingestion + member telemetry read
│   ├── queues/
│   │   ├── telemetry-ingestion.queue.ts    # queue constants and deterministic job ID
│   │   ├── telemetry-ingestion.types.ts    # strict job schema and safe error mapping
│   │   └── telemetry-ingestion.producer.ts # queue client, enqueue, duplicate handling
│   ├── services/
│   │   ├── organization.service.ts # organization/membership data access
│   │   ├── service.service.ts      # organization-scoped service data access
│   │   ├── ingestion-credential.service.ts # credential lifecycle + verification
│   │   ├── telemetry-ingestion.service.ts  # validation-aware event persistence
│   │   └── telemetry-ingestion-queue.service.ts # API-to-queue service and error mapping
│   ├── validation/
│   │   ├── organization.validation.ts # Zod schemas for organization input
│   │   ├── service.validation.ts      # Zod schemas for service input
│   │   └── telemetry.validation.ts    # strict telemetry-event contract
│   ├── types/
│   │   ├── auth.ts             # minimal AuthUser/AuthSession/AuthContext
│   │   ├── organization.ts     # organization/membership/service view types
│   │   ├── telemetry.ts        # telemetry + credential safe view types
│   │   └── express.d.ts        # Express Request.auth/.organization augmentation
│   ├── utils/
│   │   ├── http-error.ts       # safe client-facing error type
│   │   ├── ingestion-credential.ts # CSPRNG credential generation + hashing
│   │   ├── logger.ts           # centralized, secret-redacting logger
│   │   ├── mongo-error.ts      # duplicate-key/transaction detection
│   │   ├── slug.ts             # server-side slug normalization
│   │   └── validation.ts       # Zod request parsing helper
│   ├── workers/
│   │   ├── telemetry-ingestion.worker.ts         # BullMQ processor
│   │   └── telemetry-ingestion.worker.runtime.ts # standalone worker process
│   ├── app.ts                  # builds the Express app (no connections)
│   └── server.ts               # startup, connections, graceful shutdown
├── tests/
│   ├── setup-env.ts            # deterministic test environment
│   ├── auth.test.ts            # sign-up/sign-in/session/sign-out flows
│   ├── auth.middleware.test.ts # mocked session lookup and 401/500 paths
│   ├── cors.test.ts            # allowed/disallowed origins and preflight
│   ├── health.test.ts          # health, 404, malformed JSON, error handling
│   ├── models.test.ts          # schema indexes, required fields, defaults
│   ├── organization.service.test.ts # scoping, role safeguards, duplicate keys
│   ├── organizations.routes.test.ts # organization/membership authorization
│   ├── service.service.test.ts      # service scoping and conflict handling
│   ├── services.routes.test.ts      # service authorization and validation
│   ├── ingestion-credential.service.test.ts # credential lifecycle + auth
│   ├── telemetry-ingestion.service.test.ts  # idempotency + persistence
│   ├── telemetry.routes.test.ts             # credential-management routes
│   ├── telemetry.ingestion.routes.test.ts   # ingestion + read routes
│   ├── telemetry-ingestion.queue.test.ts    # queue producer, identity, payload safety, logging
│   └── telemetry.worker.runtime.test.ts     # worker startup/shutdown lifecycle
├── .env.example
├── .gitignore
├── .prettierrc
├── eslint.config.js
├── jest.config.ts
├── package.json
├── tsconfig.json
└── README.md
```

## Technology stack

- Node.js (20+) with TypeScript, compiled as native ES modules
- Express.js 5
- MongoDB Atlas with Mongoose and the official `mongodb` driver
- Better Auth for email/password authentication (MongoDB adapter)
- Redis with ioredis (BullMQ-compatible connection settings)
- BullMQ for the Structure 05 telemetry ingestion queue and worker (see below)
- Zod for environment validation
- `tsx` for development, `tsc` for production builds
- Jest and Supertest for tests
- ESLint (flat config) and Prettier
- npm as the package manager

## Prerequisites

- Node.js 20 or newer
- npm 10 or newer
- A MongoDB Atlas account (or another MongoDB-compatible deployment)
- A Redis server (local, Docker, or a hosted Redis provider)

## Installation

From the repository root:

```bash
cd server
npm install
```

## Environment variables

Copy the example file and replace every placeholder:

```bash
# Windows PowerShell
Copy-Item .env.example .env

# macOS / Linux
cp .env.example .env
```

`.env` is ignored by Git. Never commit real credentials.

| Variable             | Required at startup            | Used now                | Purpose                                                               |
| -------------------- | ------------------------------ | ----------------------- | --------------------------------------------------------------------- |
| `NODE_ENV`           | No (defaults to `development`) | Yes                     | `development`, `test`, or `production`; controls logging mode         |
| `PORT`               | No (defaults to `5000`)        | Yes                     | HTTP port                                                             |
| `MONGODB_URI`        | Yes                            | Yes                     | MongoDB Atlas connection string                                       |
| `MONGODB_DB_NAME`    | No (defaults to `sentinelai`)  | Yes                     | Database used by Mongoose and Better Auth                             |
| `REDIS_URL`          | Yes                            | Yes                     | Redis connection string                                               |
| `BETTER_AUTH_URL`    | Yes                            | Yes                     | Public origin of this backend, e.g. `http://localhost:5000`           |
| `BETTER_AUTH_SECRET` | Yes                            | Yes                     | Better Auth signing secret, at least 32 characters                    |
| `OPENAI_API_KEY`     | No                             | No (future AI features) | OpenAI API key; the backend starts without it                         |
| `FRONTEND_URL`       | Yes                            | Yes                     | Allowed CORS origin, e.g. `http://localhost:3000` (no trailing slash) |

Validation happens when the application starts. If a required variable is missing or invalid, the
process exits with a readable list of variable names and reasons. Secret values are never printed.

Authentication is session-based and handled entirely by Better Auth; no JWT signing or verification
is implemented. `OPENAI_API_KEY` is optional and the OpenAI API is not called.

## MongoDB Atlas setup

1. Create a free cluster at <https://www.mongodb.com/atlas>.
2. Create a database user with a strong password (Atlas → **Database Access**).
3. Allow your IP address (Atlas → **Network Access**). For local development, add your current IP;
   avoid leaving `0.0.0.0/0` enabled in production.
4. Get the connection string (Atlas → **Connect** → **Drivers**), for example:
   `mongodb+srv://<username>:<password>@<cluster-host>/?retryWrites=true&w=majority`
5. Put that value in `MONGODB_URI` in `.env`, and set `MONGODB_DB_NAME` (defaults to `sentinelai`).

The backend connects with Mongoose using a bounded server-selection timeout, a connection pool, and
connection event logging. Better Auth uses a separate MongoDB client and creates its own `user`,
`session`, `account`, and `verification` collections plus indexes on first use. The connection string
is never logged.

**MongoDB Compass** is a GUI client for inspecting data; it is not the database server. You can
connect Compass to the same Atlas cluster with the same connection string to browse databases and
collections.

## Redis setup

Provide a Redis URL in `REDIS_URL`:

- Local Redis: `redis://localhost:6379`
- Windows (no Docker/WSL): Memurai Developer is a Redis 7-compatible native Windows server. This
  workspace uses the portable build extracted to `%LOCALAPPDATA%\Memurai`; start it with:
  `%LOCALAPPDATA%\Memurai\memurai.exe %LOCALAPPDATA%\Memurai\memurai.conf`
- Docker: `docker run --name sentinelai-redis -p 6379:6379 -d redis:7`
- Hosted Redis: use the provider's TLS URL, e.g. `rediss://...`

The shared client uses `ioredis` with `maxRetriesPerRequest: null`, which is required for BullMQ
compatibility. Structure 05 creates the telemetry ingestion queue and worker described in
[Telemetry ingestion (Structure 05)](#telemetry-ingestion-structure-05). Reconnection uses bounded
retries so a dead Redis instance fails startup instead of retrying forever.

## Local development

```bash
cd server
npm run dev
```

`tsx watch` restarts the process on source changes. The HTTP server starts only after the initial
MongoDB and Redis connections succeed.

## Build and production startup

```bash
cd server
npm run build
npm start
```

`npm run build` compiles TypeScript to `dist/`, and `npm start` runs `node dist/server.js`. The
project is an ES module package (`"type": "module"` in `package.json`), and `module` /
`moduleResolution` are set to `NodeNext`, so source imports use explicit `.js` extensions and the
emitted files run natively on Node.js.

## Authentication (Better Auth)

Core email/password authentication is implemented with
[Better Auth](https://www.better-auth.com/) and persisted in MongoDB. The Better Auth
Infrastructure `dash()` plugin is also registered (disabled in tests) for dashboard integration; it
does not replace the app's session-based authentication and is unrelated to OAuth. Authentication is
**session-based**: Better Auth sets an HTTP-only cookie, and there is no custom JWT access/refresh
token system.

The handler is mounted at `/api/auth/*` **before** `express.json()`, because Better Auth reads the raw
request stream. `BETTER_AUTH_URL` must be this backend's public origin, and `BETTER_AUTH_SECRET` must
be at least 32 characters.

| Method | Path                      | Purpose                                    |
| ------ | ------------------------- | ------------------------------------------ |
| `POST` | `/api/auth/sign-up/email` | Create an account with email + password    |
| `POST` | `/api/auth/sign-in/email` | Sign in and receive a session cookie       |
| `POST` | `/api/auth/sign-out`      | End the current session                    |
| `GET`  | `/api/auth/get-session`   | Return the current session, or `null`      |
| `GET`  | `/api/v1/auth/me`         | Protected: return the current user/session |

`/api/v1/auth/me` is guarded by `requireAuth`, which reads the session from the request cookie via
`auth.api.getSession()`. It returns `401` with the standard error shape when no valid session exists,
and it never returns the session token.

### Sessions and cookies

- Sessions expire after **7 days** and are refreshed at most **once per day**.
- Cookies are `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` whenever `BETTER_AUTH_URL` uses
  HTTPS. Local HTTP development therefore works without `Secure`.
- `FRONTEND_URL` is the only trusted CORS/Better Auth origin. Wildcards are not used.
- In production, environment validation rejects non-HTTPS or localhost values for
  `BETTER_AUTH_URL` and `FRONTEND_URL`, and rejects placeholder `BETTER_AUTH_SECRET` values.

This configuration assumes the frontend and backend are **same-site** (for example,
`http://localhost:3000` → `http://localhost:5000`, or two subdomains of one site). If they are
deployed on genuinely different sites, `SameSite=Lax` will not send the session cookie; that topology
requires `SameSite=None; Secure` plus a deliberate change to the cookie configuration.

### Browser client requirements

Cross-origin browser requests must opt in to credentials, or the session cookie will not be sent:

```js
fetch('http://localhost:5000/api/auth/get-session', { credentials: 'include' });
// Axios equivalent: { withCredentials: true }
```

CORS allows only `FRONTEND_URL` and sets `Access-Control-Allow-Credentials: true`. Preflight
`OPTIONS` requests for Better Auth routes are answered by the CORS middleware before authentication.

### Local verification

```bash
# Sign up (saves the session cookie)
curl -i -c cookies.txt -X POST http://localhost:5000/api/auth/sign-up/email \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -d '{"name":"Ada Lovelace","email":"ada@example.com","password":"correct-horse-battery-staple"}'

# Read the session and the protected user endpoint
curl -i -b cookies.txt http://localhost:5000/api/auth/get-session
curl -i -b cookies.txt http://localhost:5000/api/v1/auth/me

# Sign out and confirm the old cookie no longer authenticates
curl -i -b cookies.txt -c cookies.txt -X POST http://localhost:5000/api/auth/sign-out \
  -H "Origin: http://localhost:3000"
curl -i -b cookies.txt http://localhost:5000/api/auth/get-session
```

Better Auth owns the response shapes for its routes; the application's centralized error format
applies to non-auth routes.

### Authorization rule for future handlers

Authentication proves identity; it does not grant access to every resource. `requireAuth` attaches a
minimal typed context to `req.auth` (`user.id`, safe profile fields, session id/expiry — never the raw
token). Handlers **must** scope user-owned queries to `req.auth.user.id`, and organization-scoped
queries to the context verified by `requireOrganizationMembership`. Never accept a user ID, owner
ID, role, or organization ID from a request body, query string, or arbitrary header as proof of
identity, ownership, or permission.

## Organizations and services

Structure 03 adds organizations, memberships, and monitored services. Better Auth remains the only
authentication and user system: `OrganizationMembership` stores the Better Auth user ID as a plain
string and never duplicates user records.

### Data models

| Model                    | Collection                 | Key rules                                                                                                                                                                                                     |
| ------------------------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Organization`           | `organizations`            | `name` (2–100 chars) and a server-derived normalized `slug`; unique index on `slug`; timestamps.                                                                                                              |
| `OrganizationMembership` | `organization_memberships` | `organizationId`, Better Auth `userId`, and role (`owner` \| `admin` \| `member`); compound unique index on `{ organizationId, userId }`.                                                                     |
| `Service`                | `services`                 | `organizationId`, `name`, per-organization normalized `slug`, optional `description`, `environment` (default `production`), `isActive` (default `true`); compound unique index on `{ organizationId, slug }`. |

Clients never submit slugs. They are derived from the name on the server, normalized to lowercase
hyphenated text, and uniqueness is enforced by MongoDB. Duplicate organization or service slugs
return `409 CONFLICT`.

### Roles

| Role     | Permissions                                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `owner`  | Full organization management: update/delete the organization, manage services, list members, change roles, remove members.                                   |
| `admin`  | Update the organization and manage services; list members; remove plain members only. Cannot delete the organization, change roles, or remove owners/admins. |
| `member` | Read organization and service data; list members.                                                                                                            |

Roles are loaded from the database on every request; the client cannot supply or change them during
authorization. Ownership transfer is not implemented, so the role-change endpoint accepts only
`admin` or `member`.

### Endpoints

All routes require a valid Better Auth session cookie and return the standard error shape.

| Method   | Path                                                          | Access                                                 |
| -------- | ------------------------------------------------------------- | ------------------------------------------------------ |
| `POST`   | `/api/v1/organizations`                                       | Any authenticated user (creator becomes owner)         |
| `GET`    | `/api/v1/organizations`                                       | Authenticated (only organizations the user belongs to) |
| `GET`    | `/api/v1/organizations/:organizationId`                       | Organization members                                   |
| `PATCH`  | `/api/v1/organizations/:organizationId`                       | Owner, admin                                           |
| `DELETE` | `/api/v1/organizations/:organizationId`                       | Owner                                                  |
| `GET`    | `/api/v1/organizations/:organizationId/members`               | Organization members                                   |
| `PATCH`  | `/api/v1/organizations/:organizationId/members/:membershipId` | Owner                                                  |
| `DELETE` | `/api/v1/organizations/:organizationId/members/:membershipId` | Owner, admin                                           |
| `POST`   | `/api/v1/organizations/:organizationId/services`              | Owner, admin                                           |
| `GET`    | `/api/v1/organizations/:organizationId/services`              | Organization members                                   |
| `GET`    | `/api/v1/organizations/:organizationId/services/:serviceId`   | Organization members                                   |
| `PATCH`  | `/api/v1/organizations/:organizationId/services/:serviceId`   | Owner, admin                                           |
| `DELETE` | `/api/v1/organizations/:organizationId/services/:serviceId`   | Owner, admin (deactivates the service)                 |

List endpoints accept `limit` (1–100, default 50) and `offset` (default 0) and cap responses.

### Authorization and safety rules

- `requireAuth` runs first, then `requireOrganizationMembership` validates the 24-character
  `:organizationId`, loads the organization, and verifies membership for `req.auth.user.id`.
  `requireOrganizationRole` then enforces the allowed roles.
- Every organization-scoped query includes the authorized `organizationId`. Service and membership
  lookups also include the parent `organizationId`, so an ID from another organization cannot grant
  access; cross-organization requests return `404` instead of exposing the resource.
- Requests for an existing organization by a non-member return `403`; a missing organization returns
  `404`. Unauthenticated requests return `401`.
- Zod schemas are strict: unexpected fields such as `ownerId`, `role`, `slug`, `organizationId`, or
  timestamps are rejected with `400` rather than silently ignored.
- The service rejects demoting or removing the last owner. Owners cannot be removed through the
  membership endpoint at all, and admins can remove only plain members. Concurrent owner demotions
  are serialized only when MongoDB transactions are supported (see limitations).
- Deleting a service **deactivates** it (`isActive: false`) as the least destructive convention that
  preserves references for future telemetry. Deleting an organization removes its memberships and
  services; with a transaction the deletes are atomic, and on a standalone deployment (no
  transactions) the organization is deleted first so dependents are never reachable.

### Example

```bash
# Create an organization; the caller becomes its owner
curl -i -b cookies.txt -X POST http://localhost:5000/api/v1/organizations \
  -H "Content-Type: application/json" \
  -d '{"name":"Acme Observability"}'

# Add a service (slug is generated server-side)
curl -i -b cookies.txt -X POST http://localhost:5000/api/v1/organizations/<organizationId>/services \
  -H "Content-Type: application/json" \
  -d '{"name":"Checkout API","environment":"production"}'
```

### Known limitations and deferred work

- There is no add-member, invitation, or ownership-transfer endpoint in this structure, so
  `admin`/`member` memberships are created only by direct database data or a later structure.
- Ingestion credentials, telemetry ingestion, and telemetry reads are implemented in Structure 04 and
  documented below. No live MongoDB/Atlas verification is claimed for them; see the Structure 04
  limitations.
- Last-owner demotion protection is transactional only when the MongoDB deployment supports
  transactions (for example an Atlas replica set). On a standalone deployment there are no
  transactions or transaction retries, so concurrent owner demotions are **not** guaranteed to be
  prevented. The service still performs an atomic organization-level revision increment, but the
  owner check and the membership change cannot be made one atomic operation there.
- Organization creation with its owner membership uses a MongoDB transaction when the deployment
  supports one (Atlas replica sets do). On a standalone deployment it attempts a compensating
  delete instead; that cleanup is best-effort and may itself fail, in which case the original error
  is preserved, the cleanup failure is reported, and an ownerless organization could remain.
  Atomicity is not claimed there.
- Tests use mocked Mongoose models and Better Auth's in-memory adapter. No live Atlas verification is
  claimed. The concurrency regression test models MongoDB's documented write-conflict and
  `TransientTransactionError` retry contract; it does not prove real server-side concurrency safety.

## Telemetry analytics (Structure 06)

Read-only, service-scoped analytics over **persisted** telemetry events (MongoDB `telemetry_events`). Routes reuse existing auth + organization membership authorization and the same anti-enumeration behavior as telemetry reads (unknown/inaccessible service => `404 NOT_FOUND`).

### Routes

- `GET /api/v1/organizations/:organizationId/services/:serviceId/analytics/overview?from=<ISO>&to=<ISO>`
- `GET /api/v1/organizations/:organizationId/services/:serviceId/analytics/timeseries?from=<ISO>&to=<ISO>&interval=5m|1h|1d`

Auth: valid Better Auth session cookie; caller must be a member of the organization. No request body, no org id from body.

### Query parameters / validation

- `from`, `to` (required): ISO-8601 date-time **with timezone** (`Z` or `±HH:MM`). Invalid/missing/tz-less values => `400 VALIDATION_ERROR`.
- `from < to` required. Max range: **30 days** (inclusive bound by difference) => `400`.
- `interval` (timeseries only): `5m`, `1h`, or `1d`. Default when omitted: `5m` for ranges <= 6h, `1h` for ranges <= 7d, else `1d`. Intervals that would produce > 2000 buckets are rejected (`400`).

### Semantics

- Timezone/bucketing: UTC. Buckets are deterministic and from-anchored (not wall-clock calendar-aligned): the first bucket starts at requested `from` (UTC) and each next bucket starts `+interval` from that anchor. For a non-aligned start like `10:07:00Z` with `interval=5m`, bucket starts are `10:07:00Z, 10:12:00Z, ...` (not `10:05:00Z`). Buckets are chronological, `[bucketStart, bucketEnd)` (end clamped to requested `to`). Empty buckets are returned with zero counts.
- Event time field: analytics filter/bucket on persisted `timestamp` (client event time, validated at ingestion). `receivedAt` is not used for bucketing.
- Overview metrics (schema-backed): `totalEvents`; `countsByType` for `log`/`metric`; `error.errorLogCount`, `error.logEventCount`, and `error.errorLogRate`. Error-log rate is defined over persisted log events only: `errorLogRate = errorLogCount / logEventCount`, where `logEventCount` counts persisted events with `type=="log"` and `errorLogCount` counts persisted events with `type=="log" && level=="error"` (message text not inspected). `errorLogRate` is `0` when `logEventCount==0`. This is not a request error rate (the schema has no request identity).
- Unsupported (explicit, not fabricated): `requestCount` and `averageResponseTime` are returned as `supported:false` with reasons because the schema has no request identifier/HTTP request semantics and no duration/latency/response-time field or unit.
- Empty range: returns zero totals/counts and zero-filled buckets (no 404).
- Eventual consistency: ingestion returns `202` after queue acceptance (Structure 05). Events appear in analytics only after worker persistence succeeds; queued-but-not-persisted events are not counted.
- Duplicates: Mongo unique index `{serviceId:1,eventId:1}` prevents duplicate persisted identities; analytics aggregate persisted docs only.

### Aggregation / index

- MongoDB aggregation pipelines (`$match` first, then `$facet`/group). No raw event loading into app memory, no `$lookup`, no raw payloads returned.
- Added index: `telemetry_events { organizationId: 1, serviceId: 1, timestamp: -1 }` for the authorized service + bounded time-range match. Existing indexes retained.

## Telemetry ingestion (Structure 05)

Structure 05 keeps the Structure 04 ingestion contract (credential auth, strict validation, service
scoping, MongoDB uniqueness) but moves persistence to a **BullMQ background worker**.

### Queue architecture

- Queue: `telemetry-ingestion` (BullMQ, Redis/ioredis connection from `REDIS_URL`).
- Producer: the ingestion HTTP route validates/authenticates the request, then enqueues a
  validated batch payload. The API does **not** write telemetry to MongoDB.
- Worker: a separate process (`npm run worker:telemetry`) consumes jobs and calls the existing
  telemetry persistence service (`ingestTelemetryEvents`), which remains authoritative for scoping,
  idempotency, duplicate handling, and standalone compensation.
- Job payload contains only non-secret fields: `organizationId`, `serviceId`, and validated `events`.
  It never contains raw ingestion credentials, credential hashes, auth tokens, session cookies, or
  unnecessary user data.

### Ingestion endpoint

`POST /api/ingest/v1/services/:serviceId/events`

Request:

- Header: `x-sentinel-ingest-key: sk_sai_.` (service-scoped credential; raw secret shown once at
  creation). The credential is read only from this header.
- Body: strict JSON object `{ "events": [ ... ] }` (unknown fields rejected).

Flow:

1. Authenticate ingestion credential.
2. Verify the credential belongs to the requested `:serviceId` (generic `403` on mismatch).
3. Verify the target service is active.
4. Validate the entire batch with existing Zod schemas/limits (all-or-nothing).
5. Enqueue the validated batch.
6. Return HTTP `202 Accepted` only after successful queue submission.

**Meaning of HTTP 202:** the batch was accepted into the queue; it does **not** mean MongoDB
persistence has completed. The telemetry read endpoint may not show newly accepted events
immediately (expected asynchronous delay).

The HTTP body keeps the existing `{ "status": "accepted", "accepted": N, "rejected": 0 }` contract.
For duplicate/no-op submissions, `accepted` remains the submitted event count; the producer's
internal `enqueued`/`duplicate` flags are not exposed as new response fields.

If Redis is unavailable or queue submission fails, the API returns a safe generic
`503 SERVICE_UNAVAILABLE` with code `SERVICE_UNAVAILABLE` and message `Internal server error`.
Internal failure details (including Redis/connection information) are logged but are **not** returned
to clients, and the API does **not** fall back to synchronous persistence.

### Worker startup

```bash
# development (separate process)
npm run worker:telemetry

# production (after build)
npm run worker:telemetry:prod
```

The worker validates config, connects MongoDB and Redis, then starts a BullMQ `Worker`. It is not
started by the API server import/process.

### Retry / backoff / failure policy

- Attempts: **5** (finite, bounded).
- Backoff: **exponential**, initial delay **1000ms** (BullMQ exponential: 1s, 2s, 4s, 8s, ...).
- Completed jobs retained: last **1000** and up to **24 hours** (`removeOnComplete` count+age).
- Failed jobs retained: last **5000** and up to **7 days** (`removeOnFail` count+age) for inspection.
- Failed jobs are **not** deleted immediately; exhausted jobs remain in BullMQ failed state.
- No infinite retries.

Error classification:

- Transient DB/network/unknown internal failures: retryable (bounded by attempts).
- Malformed job payload / validation errors: non-retryable (`UnrecoverableError`).
- 4xx business conflicts (including duplicate event-id conflicts, inactive/missing service): non-retryable.
- Raw Mongo duplicate-key errors are also treated as non-retryable defensively.
- Failures are never converted into success.

A failed job does not crash the worker process. Logs include safe metadata (job id/name/queue,
org/service IDs, event count, attempt counts, sanitized error) and never raw credentials or full
telemetry payloads.

### Duplicate / idempotency behavior

- Deterministic BullMQ job id:
  `telemetry_<serviceId>_<first 32 hex chars (128 bits) of sha256(hex-of-ordered-eventIds)>`
  (no colon, no secrets/credentials).
- Repeated submission of the same batch for the same service is deduped at enqueue time when an
  existing BullMQ job is found in a non-failed state (waiting/active/delayed/completed etc.).
- If a same-id job is already in **failed** (retained for inspection), enqueue returns `503` and does
  not silently replace it.
- BullMQ is **not** exactly-once. MongoDB unique index `{ serviceId: 1, eventId: 1 }` remains the
  final persistence-level protection.
- Completed-job retention means a later duplicate submission may not find the old BullMQ job; in that
  case the worker/persistence layer is the final guard.

Scenarios (explicit):

1. Same batch submitted while first job is waiting/active: producer detects existing job and skips
   duplicate enqueue (returns accepted response without creating another waiting job).
2. Same batch submitted after successful processing: producer skips if retained completed job exists;
   if retention window passed, MongoDB/persistence detects the already-persisted full batch and treats
   it as an idempotent no-op (`accepted: 0, rejected: 0` internally) so retries do not duplicate/corrupt data.
3. Different batches with overlapping event IDs: different job IDs may be enqueued; persistence rejects
   mixed overlap as `409` conflict (all-or-nothing contract) and does not partially persist.
4. Job retried after worker failure / success-before-ack: persistence pre-check treats a fully
   already-persisted batch as an idempotent no-op; partial/overlap is rejected as conflict. No
   duplicate telemetry rows are inserted.

### Redis / lifecycle / limits

- Redis URL is required (`REDIS_URL`) and validated by env config; no hardcoded credentials/URLs.
- ioredis uses `maxRetriesPerRequest: null` (BullMQ-compatible), lazy connect.
- Queue/Redis connections are not opened during ordinary route/module imports for tests; queue client
  is created lazily on enqueue.
- Worker handles `SIGINT`/`SIGTERM`, stops accepting new jobs (`worker.close()`), closes queue/Redis
  connections, and exits cleanly. Unhandled rejections/exceptions trigger logged shutdown.
- Existing API dev/prod scripts unchanged; worker has separate scripts.

### Known limitations (Structure 05)

- No local/dev-process fallback mode: Redis/queue unavailability returns `503` (by design).
- No queue admin UI, metrics dashboard, alert routing, or incident workflows.
- BullMQ dedupe is best-effort within retention/state windows; MongoDB uniqueness is the final guard.
- Standalone MongoDB (no transactions) keeps the Structure 04 best-effort compensation behavior.
- No end-to-end test against a real Redis + real MongoDB replica set in this environment; behavior is
  verified by automated unit/route/worker tests with mocks.

## Health endpoint

```http
GET /api/v1/health
```

The endpoint reports application status, the current timestamp, the environment, and the status of
MongoDB and Redis. It returns **200** only when both dependencies report `up`; otherwise it returns
**503**.

Healthy response (`200`):

```json
{
  "status": "ok",
  "timestamp": "2026-01-01T12:00:00.000Z",
  "environment": "development",
  "uptime": 42.123,
  "dependencies": {
    "mongodb": "up",
    "redis": "up"
  }
}
```

Unhealthy response (`503`):

```json
{
  "status": "unhealthy",
  "timestamp": "2026-01-01T12:00:00.000Z",
  "environment": "development",
  "uptime": 42.123,
  "dependencies": {
    "mongodb": "up",
    "redis": "down"
  }
}
```

Dependency values are either `up` or `down`. The response never includes connection strings,
credentials, or stack traces.

## Error format

All errors use one JSON shape:

```json
{
  "error": {
    "code": "NOT_FOUND",
    "message": "Route GET /api/v1/unknown not found",
    "statusCode": 404
  }
}
```

- Unknown routes return `404` with `NOT_FOUND`.
- Malformed JSON returns `400` with `INVALID_JSON`.
- Oversized payloads return `413` with `PAYLOAD_TOO_LARGE`.
- Unexpected errors return `500` with `INTERNAL_SERVER_ERROR`; internal details and stack traces are
  logged (with secret redaction) but never sent to the client.

## Scripts

| Command                | Description                                   |
| ---------------------- | --------------------------------------------- |
| `npm run dev`          | Start the development server with `tsx watch` |
| `npm run build`        | Compile TypeScript to `dist/`                 |
| `npm start`            | Run the compiled server                       |
| `npm run typecheck`    | Type-check without emitting files             |
| `npm run lint`         | Lint the project with ESLint                  |
| `npm run format`       | Format files with Prettier                    |
| `npm run format:check` | Verify formatting without changing files      |
| `npm test`             | Run the Jest/Supertest suite                  |

## Tests

```bash
cd server
npm test
```

Tests use Better Auth's in-memory adapter and mock MongoDB/Redis status, so they do not require live
Atlas or Redis connections and do not open external connections. Importing `src/app.ts` only builds
the Express application; startup and connection logic live in `src/server.ts`.

Authentication coverage includes sign-up, invalid/duplicate sign-up, sign-in success/failure,
email-enumeration resistance, cookie attributes, session retrieval, the protected `/api/v1/auth/me`
route, sign-out invalidation, mocked session-lookup failures, and CORS allowed/disallowed origins.

Organization and service coverage includes schema indexes/required fields/defaults, organization
creation with automatic owner membership, list isolation, owner/admin/member permissions, `401`/`403`
access, cross-organization service denial, duplicate slugs, invalid IDs and payloads, last-owner and
owner-removal safeguards, and rejection of mass-assigned protected fields.

Telemetry coverage includes credential generation/hashing/revocation and safe metadata, credential
authentication rejection paths, allowed owner/admin management versus member denial, strict event
validation (types, timestamps, finite metrics, bounds, unknown/client-controlled fields), server-derived
scope and `receivedAt`, service-scoped idempotency and duplicate-key handling, database-failure
propagation, oversized-body rejection, and member-only scoped telemetry reads.

## Logging and shutdown

The logger supports `debug`, `info`, `warn`, and `error`, adds ISO timestamps, uses readable output in
development and JSON lines in production, and suppresses non-error output during tests. It redacts
connection URLs and sensitive object keys such as passwords, tokens, API keys, and authorization
headers. Request logs contain only method, path (without query string), status, and duration.

On `SIGINT` or `SIGTERM` the server stops accepting new connections, closes the HTTP server, then
closes Redis and MongoDB connections. Duplicate signals are ignored, and shutdown errors are logged
without retrying the shutdown. A timeout forces exit if shutdown hangs.

## Scope notes

Structures 01–04 intentionally exclude social/OAuth providers, email verification and password reset
delivery, frontend work, organization invitations or ownership transfer, service credential rotation,
telemetry aggregation or retention jobs, monitoring checks, incident detection,
alerts, billing, and OpenAI integration. Better Auth still owns authentication and its core user tables.
Structure 05 adds the telemetry ingestion queue and worker described in
[Telemetry ingestion (Structure 05)](#telemetry-ingestion-structure-05).
