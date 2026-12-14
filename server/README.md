# SentinelAI Backend

SentinelAI is an AI-powered API observability and incident intelligence platform. It will monitor
APIs, collect telemetry, detect incidents, and use an LLM to analyze errors and suggest possible root
causes.

This repository contains the backend foundation (Structures 01–04): core email/password
authentication powered by Better Auth, organizations, memberships, monitored-service management, and
synchronous telemetry ingestion with service-scoped ingestion credentials. Incidents, queues/workers,
and AI features are intentionally not implemented yet.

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
│   ├── services/
│   │   ├── organization.service.ts # organization/membership data access
│   │   ├── service.service.ts      # organization-scoped service data access
│   │   ├── ingestion-credential.service.ts # credential lifecycle + verification
│   │   └── telemetry-ingestion.service.ts  # validation-aware event persistence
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
│   └── telemetry.ingestion.routes.test.ts   # ingestion + read routes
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
- BullMQ (installed for the agreed stack; no queues or workers exist yet)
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
compatibility. No queues, workers, processors, or jobs are created in this structure. Reconnection
uses bounded retries so a dead Redis instance fails startup instead of retrying forever.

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

## Telemetry ingestion (Structure 04)

Structure 04 adds synchronous telemetry ingestion and a bounded member read endpoint. It does not add
queues, workers, aggregation, incidents, alerts, or AI analysis. Every stored record is scoped by both
`organizationId` and `serviceId`, and both values are derived from the verified ingestion credential,
never from the request body.

### Models

| Model                 | Collection              | Key rules                                                                                                                                                                                            |
| --------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IngestionCredential` | `ingestion_credentials` | `organizationId`, `serviceId`, non-secret `keyPrefix`, SHA-256 `keyHash` (unique), `createdByUserId`, `revokedAt`; timestamps.                                                                       |
| `TelemetryEvent`      | `telemetry_events`      | `organizationId`, `serviceId`, `eventId`, `type` (`log` \| `metric`), `timestamp`, `name`, `message`, `level`, `value`, `unit`, bounded `attributes`, server-assigned `receivedAt`, `schemaVersion`. |

Indexes:

- `telemetry_events` unique `{ serviceId, eventId }` — idempotency scoped to a single service.
- `telemetry_events` `{ organizationId, serviceId, receivedAt: -1, _id: -1 }` — recent-events reads with a
  stable tie-break.
- `ingestion_credentials` unique `{ keyHash }` — deterministic credential lookup.
- `ingestion_credentials` `{ organizationId, serviceId, createdAt: -1 }` — safe metadata listing.

### Ingestion credentials

- Generated with Node's CSPRNG (`crypto.randomBytes`): `sk_sai_<16-hex-id>_<48-hex-secret>` (72 chars,
  192 bits of secret entropy).
- The raw credential is returned **only** in the creation response. Only its SHA-256 hash is persisted;
  the stored `keyPrefix` is non-secret and is used for operator identification.
- `keyHash` is never returned by any endpoint. Credentials are matched by hash lookup and then verified
  with a constant-time comparison.
- Revocation sets `revokedAt`; revoked credentials are rejected by ingestion immediately.
- Only organization `owner`/`admin` members may create, list, or revoke credentials. Every operation
  verifies that the service belongs to the authorized organization.

| Method   | Path                                                                                  | Access       |
| -------- | ------------------------------------------------------------------------------------- | ------------ |
| `POST`   | `/api/v1/organizations/:organizationId/services/:serviceId/credentials`               | Owner, admin |
| `GET`    | `/api/v1/organizations/:organizationId/services/:serviceId/credentials`               | Owner, admin |
| `DELETE` | `/api/v1/organizations/:organizationId/services/:serviceId/credentials/:credentialId` | Owner, admin |

Creation returns `201`:

```json
{
  "credential": {
    "id": "…",
    "organizationId": "…",
    "serviceId": "…",
    "keyPrefix": "sk_sai_1a2b3c4d5e6f7a8b",
    "createdByUserId": "…",
    "createdAt": "2026-01-01T00:00:00.000Z",
    "revokedAt": null,
    "secret": "sk_sai_1a2b3c4d5e6f7a8b_…"
  }
}
```

List/revoke responses return the same metadata **without** `secret` or `keyHash`.

### Event contract

`POST /api/ingest/v1/services/:serviceId/events` with header
`x-sentinel-ingest-key: sk_sai_…`. The credential is read only from that header (never the URL or query
string), and the `:serviceId` in the path must match the credential's service (hex IDs are compared
case-insensitively).

```json
{
  "events": [
    {
      "eventId": "evt-1",
      "type": "log",
      "timestamp": "2026-01-01T12:00:00.000Z",
      "name": "checkout",
      "message": "request failed",
      "level": "error",
      "attributes": { "route": "/checkout", "status": 500 }
    },
    {
      "eventId": "evt-2",
      "type": "metric",
      "timestamp": "2026-01-01T12:00:00.000Z",
      "name": "latency_ms",
      "value": 42.5,
      "unit": "ms"
    }
  ]
}
```

Accepted response (`202`):

```json
{ "status": "accepted", "accepted": 2, "rejected": 0 }
```

Field rules:

- `eventId`: 1–128 chars matching `[A-Za-z0-9._:-]`, unique per service.
- `type`: `log` or `metric` only.
- `timestamp`: ISO 8601 with timezone; rejected if more than 5 minutes in the future or older than 30
  days.
- `name`: 1–128 chars. Required for metrics; for logs, `message` or `name` is required.
- `message`: 1–4000 chars (logs only).
- `level`: `debug`, `info`, `warn`, or `error` (logs only).
- `value`: required finite number for metrics (`NaN`/`Infinity` rejected).
- `unit`: optional 1–32 chars (metrics only).
- `attributes`: optional flat object, at most 20 keys, keys 1–64 chars, values string (≤512 chars),
  finite numbers, or booleans. Nested objects/arrays are rejected.
- Unknown fields — including client-supplied `organizationId`, `serviceId`, `receivedAt`, `id`, or
  `schemaVersion` — are rejected by the strict schema.

Limits: request bodies are capped at **1 MB** (`express.json`), and each batch must contain
**1–100 events**. `organizationId`, `serviceId`, `receivedAt`, and `schemaVersion` are always
server-assigned.

### Duplicate and retry behavior

`eventId` is the idempotency key, unique per service. On deployments with transaction support the
batch contract is **all-or-nothing** (the standalone fallback below is best-effort):

- In-batch duplicate `eventId` values reject the whole batch with `409 CONFLICT` before any write.
- If any submitted `eventId` already exists for the service, the whole batch is rejected with
  `409 CONFLICT` and nothing is written.
- The same `eventId` may be used by a different service without collision.
- Only duplicate-key errors on the `{ serviceId, eventId }` index are mapped to `409`; unrelated
  duplicate-key errors and other database failures propagate (no false success).
- On replica sets the insert runs in a transaction. On standalone MongoDB the events are inserted
  sequentially by a best-effort fallback, and partial inserts from this attempt are compensated by
  deleting the exact inserted IDs. This is not transaction-level atomicity: if compensation fails or
  the process stops mid-batch, partial records may remain, and the API returns a generic `500` rather
  than a duplicate `409`.

### Member telemetry read

`GET /api/v1/organizations/:organizationId/services/:serviceId/telemetry?limit=50&offset=0`

- Requires a Better Auth session and organization membership (any role).
- Verifies the service belongs to the organization; cross-organization service IDs return `404`.
- `limit` 1–100 (default 50), `offset` default 0; queries are scoped by both `organizationId` and
  `serviceId`.
- Ordered by `receivedAt` descending with `_id` as a stable tie-break.
- Returns only public telemetry fields; credential hashes/secrets are never included.

```json
{
  "events": [
    {
      "id": "…",
      "organizationId": "…",
      "serviceId": "…",
      "eventId": "evt-1",
      "type": "log",
      "timestamp": "2026-01-01T12:00:00.000Z",
      "name": "checkout",
      "message": "request failed",
      "level": "error",
      "value": null,
      "unit": null,
      "attributes": { "route": "/checkout" },
      "receivedAt": "2026-01-01T12:00:01.000Z",
      "schemaVersion": 1
    }
  ]
}
```

### Example

```bash
# Create a credential (owner/admin session cookie required)
curl -i -b cookies.txt -X POST \
  http://localhost:5000/api/v1/organizations/<organizationId>/services/<serviceId>/credentials

# Ingest a batch using the returned secret
curl -i -X POST http://localhost:5000/api/ingest/v1/services/<serviceId>/events \
  -H "Content-Type: application/json" \
  -H "x-sentinel-ingest-key: sk_sai_…" \
  -d '{"events":[{"eventId":"evt-1","type":"metric","timestamp":"2026-01-01T12:00:00.000Z","name":"latency_ms","value":42.5,"unit":"ms"}]}'
```

### Structure 04 limitations

- Tests use mocked Mongoose models and Better Auth's in-memory adapter. No live MongoDB/Atlas or
  replica-set verification is claimed, and transaction behavior is exercised via mocks only.
- SHA-256 is used for credential hashing. This is safe for high-entropy CSPRNG secrets; there is no
  per-credential salt because lookup is deliberately deterministic by hash.
- There is no credential rotation, expiration, or automatic cleanup. Revocation is manual.
- There is no telemetry retention, aggregation, filtering, search, or pagination cursor. Reads are a
  simple bounded recent-events list.
- Ingestion is synchronous; queue/worker processing is deferred to a later structure.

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
queue/worker processing, telemetry aggregation or retention jobs, monitoring checks, incident detection,
alerts, billing, and OpenAI integration. Better Auth still owns authentication and its core user tables.
