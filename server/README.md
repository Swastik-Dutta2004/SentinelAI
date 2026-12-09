# SentinelAI Backend

SentinelAI is an AI-powered API observability and incident intelligence platform. It will monitor
APIs, collect telemetry, detect incidents, and use an LLM to analyze errors and suggest possible root
causes.

This repository contains **Structure 01: the backend foundation**, plus core email/password
authentication powered by Better Auth. Telemetry ingestion, incidents, queues/workers, and AI
features are intentionally not implemented yet.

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
│   │   ├── auth.middleware.ts      # requireAuth session guard
│   │   ├── error.middleware.ts     # centralized JSON error responses
│   │   └── not-found.middleware.ts # consistent 404 responses
│   ├── routes/
│   │   ├── auth.routes.ts      # GET /api/v1/auth/me (protected)
│   │   └── health.routes.ts    # GET /api/v1/health
│   ├── types/
│   │   ├── auth.ts             # minimal AuthUser/AuthSession/AuthContext
│   │   └── express.d.ts        # Express Request.auth augmentation
│   ├── utils/
│   │   └── logger.ts           # centralized, secret-redacting logger
│   ├── app.ts                  # builds the Express app (no connections)
│   └── server.ts               # startup, connections, graceful shutdown
├── tests/
│   ├── setup-env.ts            # deterministic test environment
│   ├── auth.test.ts            # sign-up/sign-in/session/sign-out flows
│   ├── auth.middleware.test.ts # mocked session lookup and 401/500 paths
│   ├── cors.test.ts            # allowed/disallowed origins and preflight
│   └── health.test.ts          # health, 404, malformed JSON, error handling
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
[Better Auth](https://www.better-auth.com/) and persisted in MongoDB. No hosted Better Auth
Infrastructure dashboard, plugins, or API keys are used. Authentication is **session-based**:
Better Auth sets an HTTP-only cookie, and there is no custom JWT access/refresh token system.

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
token). Future handlers **must** scope user-owned queries to `req.auth.user.id` (and later, the
authorized organization/service context). Never accept a user ID from a request body, query string,
or arbitrary header as proof of identity or ownership. Roles, memberships, and ownership schemas are
deferred to a later structure.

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

## Logging and shutdown

The logger supports `debug`, `info`, `warn`, and `error`, adds ISO timestamps, uses readable output in
development and JSON lines in production, and suppresses non-error output during tests. It redacts
connection URLs and sensitive object keys such as passwords, tokens, API keys, and authorization
headers. Request logs contain only method, path (without query string), status, and duration.

On `SIGINT` or `SIGTERM` the server stops accepting new connections, closes the HTTP server, then
closes Redis and MongoDB connections. Duplicate signals are ignored, and shutdown errors are logged
without retrying the shutdown. A timeout forces exit if shutdown hangs.

## Scope notes

Structure 01 intentionally excludes social/OAuth providers, email verification and password reset
delivery, frontend work, users/organizations beyond Better Auth's core tables, service registration,
telemetry ingestion, business schemas, queues/workers, incident detection, alerts, and OpenAI
integration.
