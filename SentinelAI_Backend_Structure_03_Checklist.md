# SentinelAI — Backend Structure 03 Checklist
## Organizations & Service Management

**Goal:** Implement the organization and monitored-service management foundation on top of the existing authenticated backend. Keep the current architecture and authorization conventions. This structure must not implement telemetry ingestion, queues/workers, monitoring, incidents, alerts, AI, or frontend functionality.

## 0. Before implementation

- [x] Read `server/README.md`, the existing Structure 01/02 implementation, and the current auth/authorization types and middleware.
- [x] Inspect the current MongoDB/Mongoose setup, environment validation, route mounting, error handling, logger, and test conventions.
- [x] Inspect the post-Structure-02 Better Auth Infrastructure integration. Preserve it; do not modify it unless a Structure 03 requirement cannot be met otherwise.
- [x] Confirm the actual current file paths and naming conventions before editing.
- [x] Report any ambiguity or conflict with the existing code before making architecture changes.

## 1. Organization data model

- [x] Add an Organization model using the existing Mongoose conventions.
- [x] Include only fields required for this structure, such as name, normalized slug, timestamps, and any existing standard metadata convention.
- [x] Enforce slug uniqueness at the database level and handle duplicate-key errors safely.
- [x] Add an OrganizationMembership model linking an existing Better Auth user to an organization.
- [x] Enforce one membership per user per organization with a compound unique index.
- [x] Define a small, explicit role set: `owner`, `admin`, and `member`.
- [x] Do not duplicate Better Auth user records or create a second authentication/user system.
- [x] Do not add organization invitations, billing, subscription plans, or team-management extras.

## 2. Organization authorization

- [x] Reuse the existing `requireAuth` middleware and `req.auth` context.
- [x] Add reusable organization-membership authorization middleware/helper.
- [x] Resolve the organization from a validated route parameter or other explicitly defined request input; never trust a user ID supplied by the client.
- [x] Verify membership from the database for every protected organization operation.
- [x] Enforce role checks server-side:
  - `owner`: all organization-management operations.
  - `admin`: manage services and read organization data; cannot transfer ownership or remove/change the owner.
  - `member`: read organization and service data only.
- [x] Return consistent safe errors: `401` unauthenticated, `403` non-member/insufficient role, `404` missing organization/resource where appropriate, and safe `500` for unexpected database failures.
- [x] Avoid leaking whether another user's account exists.
- [x] Ensure all organization-scoped queries include the authorized organization context.

## 3. Organization endpoints

Implement REST endpoints consistent with the existing `/api/v1` route conventions. Adjust exact route naming only to match established project conventions.

- [x] `POST /api/v1/organizations` — create an organization and make the authenticated user its owner.
- [x] `GET /api/v1/organizations` — list only organizations where the authenticated user is a member.
- [x] `GET /api/v1/organizations/:organizationId` — get organization details only for members.
- [x] `PATCH /api/v1/organizations/:organizationId` — update permitted organization fields; owner/admin only.
- [x] `DELETE /api/v1/organizations/:organizationId` — owner only; define and enforce safe deletion behavior for dependent records.
- [x] Prevent clients from setting owner IDs, membership roles, timestamps, or other server-controlled fields through mass assignment.
- [x] Validate request params, body, and query using Zod.

## 4. Membership endpoints

- [x] `GET /api/v1/organizations/:organizationId/members` — list memberships for authorized organization members.
- [x] `PATCH /api/v1/organizations/:organizationId/members/:membershipId` — owner-only role changes, with safeguards against invalid owner changes.
- [x] `DELETE /api/v1/organizations/:organizationId/members/:membershipId` — owner/admin permissions with safeguards; owner cannot be removed through this endpoint.
- [x] Prevent removing or demoting the last owner.
- [x] Prevent privilege escalation and cross-organization membership manipulation.
- [x] Do not implement invitations or email delivery in this structure.

## 5. Service management

- [x] Add a Service model scoped to an organization.
- [x] Include only necessary fields, such as organization ID, service name, normalized unique-per-organization slug, optional description, environment label, active status, and timestamps.
- [x] Add a compound unique index for service slug within an organization.
- [x] Implement:
  - [x] `POST /api/v1/organizations/:organizationId/services` — create a service; owner/admin only.
  - [x] `GET /api/v1/organizations/:organizationId/services` — list services for organization members.
  - [x] `GET /api/v1/organizations/:organizationId/services/:serviceId` — get one service for organization members.
  - [x] `PATCH /api/v1/organizations/:organizationId/services/:serviceId` — update service metadata; owner/admin only.
  - [x] `DELETE /api/v1/organizations/:organizationId/services/:serviceId` — delete/deactivate according to the existing project's safest minimal convention; owner/admin only.
- [x] Every service lookup and mutation must scope by both `organizationId` and `serviceId`.
- [x] A service ID from another organization must never grant access.
- [x] Validate all inputs with Zod and prevent mass assignment.
- [x] Do not implement telemetry ingestion or service health monitoring yet.

## 6. Service ingestion credentials (only if supported cleanly by current design)

- [x] First inspect the existing architecture and report whether Structure 03 should include service ingestion credentials or whether they belong in a later telemetry-ingestion structure.
- [x] Do not invent a credential format or implement credentials without an explicit, documented design decision.
- [x] If the existing project already has an agreed API-key design, implement only that design: store a cryptographic hash, show the raw secret once, never log it, and support safe revocation.
- [x] Never store raw service secrets in MongoDB or return stored hashes to clients.

## 7. Reliability and database behavior

- [x] Use existing Mongoose connection and model conventions.
- [x] Add indexes required by actual query patterns.
- [x] Handle duplicate-key conflicts explicitly; do not convert every MongoDB error into success.
- [x] Ensure organization creation and owner-membership creation are atomic where supported by the current MongoDB deployment.
- [x] If transactions require a replica set and the current environment cannot support them, do not pretend atomicity; document the limitation and implement a safe, tested alternative or stop and report the blocker.
- [x] Avoid unbounded list responses; use a simple bounded pagination approach consistent with existing project conventions if needed.
- [x] Do not introduce Redis/BullMQ usage in this structure.

## 8. Tests

- [x] Add model/index validation tests where practical.
- [x] Test organization creation and automatic owner membership.
- [x] Test organization list isolation between users.
- [x] Test member/admin/owner permissions for each relevant operation.
- [x] Test unauthenticated access (`401`).
- [x] Test non-member access (`403` or the established safe response).
- [x] Test cross-organization service access is denied.
- [x] Test duplicate organization slug and duplicate service slug handling.
- [x] Test invalid IDs and invalid Zod payloads.
- [x] Test last-owner protection and owner-removal/demotion safeguards.
- [x] Test that client-supplied owner IDs, roles, and protected fields cannot be mass-assigned.
- [x] Use the existing Jest/Supertest conventions; do not claim live Atlas verification unless it is actually performed.

## 9. Documentation and quality gates

- [x] Update `server/README.md` with organization, membership, and service endpoints and authorization rules.
- [x] Update `.env.example` only if a genuinely new environment variable is required; do not add secrets.
- [x] Add/update API examples without real credentials or personal data.
- [x] Run typecheck, lint, format check, build, and the full test suite.
- [x] Report exact commands and results, including any test not run and why.
- [x] Review the final diff for accidental changes, generated files, secrets, and unrelated refactoring.

## 10. Strict exclusions

- [x] No frontend implementation.
- [x] No telemetry/log/metric/trace ingestion.
- [x] No Redis queues, BullMQ workers, retries, or DLQ.
- [x] No monitoring checks, incident detection, or incident lifecycle.
- [x] No AI/OpenAI integration.
- [x] No alerts, notifications, analytics, or reports.
- [x] No Google/GitHub OAuth.
- [x] No billing/subscriptions/invitations.
- [x] No microservices or architectural rewrite.
- [x] No unrequested dependencies or broad refactoring.

## 11. Git and execution rules

- [x] Work only on Backend Structure 03.
- [x] Tick checklist items only after implementation and verification.
- [x] Do not commit, amend, push, or create a pull request.
- [x] Do not start Structure 04.
- [x] Do not modify unrelated files or silently change established architecture.
- [x] If a requirement conflicts with the current implementation or needs a significant design decision, stop and report it rather than guessing.
- [x] Finish with a concise summary: files created/changed, endpoints, authorization rules, tests/checks, known limitations, and unverified items.
- [x] Stop and state exactly: **“Structure 03 is ready for your inspection.”**
