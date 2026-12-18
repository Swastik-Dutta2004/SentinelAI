# SentinelAI Backend Structure 06 Checklist

## Scope / constraints

- [x] Read-only analytics only (no write endpoints). Evidence: `server/src/routes/telemetry-analytics.routes.ts` exposes GET overview/timeseries only.
- [x] No new telemetry ingestion event types/schema changes to manufacture metrics. Evidence: `telemetry-event.model.ts` unchanged except analytics index; event types remain `log|metric`.
- [x] No incident detection/alerts/AI/dashboard/frontend/notifications. Evidence: no such modules/routes added.
- [x] No auth/membership/service-authorization/Structure 05 worker lifecycle changes. Evidence: diff limited to analytics files + service router mount + telemetry-event index + README/tests.
- [x] No Redis caching / no new DB/analytics platform. Evidence: MongoDB aggregation only.
- [x] No commit/amend/push/PR/Structure 07 started. Evidence: git status shows modified/untracked work only.

## Preflight (reported)

- [x] Git state inspected: branch `main`, HEAD `2f747a79fddb05f143bf5f87ea2b982e77fe37d4` (`2f747a7`), Structure 05 committed; working tree had only `?? SentinelAI_Backend_Structure_06.md` before implementation.
- [x] Telemetry schema inspected (source of truth): `TelemetryEventRecord` fields `organizationId, serviceId, eventId, type(log|metric), timestamp, name, message, level(debug|info|warn|error), value, unit, attributes, receivedAt, schemaVersion`; unique `{serviceId,eventId}`; existing read index `{organizationId,serviceId,receivedAt,-1,_id,-1}`.
- [x] Structure 05 path inspected: ingestion route -> queue service/producer -> worker runtime/processor -> `ingestTelemetryEvents()` persistence (Mongo unique index final guard). Analytics reads persisted Mongo docs only.

## Metrics (source-schema-backed)

- [x] Total event count. Source: persisted `TelemetryEvent` docs in range. Definition: count of docs matching authorized org+service and `timestamp >= from && timestamp < to`.
- [x] Counts by supported event type. Source: `type` (`log|metric`).
- [x] Error count/rate (supported). Source: `type === 'log' && level === 'error'`. Numerator = error logs; denominator = totalEvents; rate = 0 when totalEvents=0. Message text not inspected.
- [x] Request count = NOT SUPPORTED (explicit). Reason: schema has no request identifier/HTTP request event field; logs not treated as requests.
- [x] Average response time = NOT SUPPORTED (explicit). Reason: schema has no duration/latency/response-time field or unit; timestamps not used to infer.
- [x] No metrics fabricated for missing fields.

## Time range / bucketing

- [x] `from` and `to` required ISO-8601 date-times with timezone (`Z` or `±HH:MM`); invalid/tz-less rejected (400).
- [x] `from >= to` rejected (400).
- [x] Max range 30 days enforced (400).
- [x] Supported intervals: `5m`, `1h`, `1d`; unsupported rejected (400).
- [x] Deterministic default interval when omitted: `5m` for ranges <=6h, `1h` for <=7d, else `1d`.
- [x] Max-bucket guard: intervals producing >2000 buckets rejected (400).
- [x] UTC bucket boundaries; deterministic epoch/from-aligned bucketing; chronological buckets; empty buckets zero-filled.
- [x] Bounded range only (required params); no unbounded query.

## Authorization / API

- [x] Reused existing `requireAuth` + `requireOrganizationMembership`; service lookup scoped by org+service.
- [x] No cross-organization analytics; inaccessible/nonexistent service returns existing 404 anti-enumeration behavior.
- [x] No organizationId accepted from untrusted body (GET query only).
- [x] Routes (service-scoped, consistent with telemetry read):
  - [x] `GET /api/v1/organizations/:organizationId/services/:serviceId/analytics/overview`
  - [x] `GET /api/v1/organizations/:organizationId/services/:serviceId/analytics/timeseries`
- [x] Stable DTOs; no raw telemetry payloads/credentials/hashes/cookies/internal Mongo details.

## MongoDB aggregation / performance

- [x] Aggregation pipelines used (`$match` first, `$facet/$group/$sort`); no loading all events into app memory.
- [x] `$match` includes authorized `organizationId`, `serviceId`, bounded `timestamp` range.
- [x] UTC-safe bucketing via epoch-ms math (`$toLong`/`$mod`/`$toDate`) anchored to `from`.
- [x] No unbounded `$push`/`$addToSet`; no raw event documents returned.
- [x] Empty aggregation handled explicitly (zero/empty DTO).
- [x] Safe numeric handling: error rate 0 when totalEvents=0.
- [x] No `$lookup` / cross-org joins.
- [x] Index review: existing unique/read indexes retained. Added smallest justified index: `{ organizationId: 1, serviceId: 1, timestamp: -1 }` for authorized service + bounded timestamp match/sort. No duplicate/redundant index.

## Reliability / correctness

- [x] Reads persisted telemetry only; queued-but-not-persisted events not visible (eventual consistency documented).
- [x] Duplicates cannot inflate analytics because persistence enforces unique `{serviceId,eventId}`.
- [x] No second event store; no telemetry mutation.
- [x] Validation/DB failures use existing safe error handling; no raw DB internals leaked.

## Tests (Jest/Supertest, mocked; no live external services)

### A. Authorization and route tests

- [x] 1. Unauthenticated requests rejected. (`telemetry.analytics.routes.test.ts`)
- [x] 2. User without org membership cannot read analytics (403). (`telemetry.analytics.routes.test.ts`)
- [x] 3. Cross-organization/inaccessible service rejected with established 404 no-leak. (`telemetry.analytics.routes.test.ts`)
- [x] 4. Authorized org member can read analytics. (`telemetry.analytics.routes.test.ts`)
- [x] 5. Unknown service IDs handled consistently (404). (`telemetry.analytics.routes.test.ts` + service tests)
- [x] 6. Overview and time-series routes return documented DTO shape. (`telemetry.analytics.routes.test.ts`, `telemetry-analytics.service.test.ts`)
- [x] 7. Invalid service IDs rejected (400). (`telemetry.analytics.routes.test.ts`)

### B. Time-range validation tests

- [x] 8. Missing required `from`/`to` rejected. (`telemetry.analytics.routes.test.ts`)
- [x] 9. Invalid date strings rejected. (`telemetry.analytics.routes.test.ts`)
- [x] 10. Date-time without timezone rejected. (`telemetry.analytics.routes.test.ts`)
- [x] 11. `from >= to` rejected. (`telemetry.analytics.routes.test.ts`)
- [x] 12. Range exceeding max rejected. (`telemetry.analytics.routes.test.ts`)
- [x] 13. Unsupported interval rejected. (`telemetry.analytics.routes.test.ts`)
- [x] 14. Valid range/interval accepted. (`telemetry.analytics.routes.test.ts`)
- [x] 15. UTC bucket boundaries stable/deterministic. (`telemetry-analytics.service.test.ts` deterministic UTC bucket assertions)

### C. Metric correctness tests

- [x] 16. Total count correct for selected service/range. (`telemetry-analytics.service.test.ts` aggregation result mapping)
- [x] 17. Events outside range excluded (by `$match timestamp $gte/$lt`). (`telemetry-analytics.service.test.ts` asserts pipeline)
- [x] 18. Events belonging to another service excluded (by `$match org/service`). (`telemetry-analytics.service.test.ts` asserts pipeline; route/service 404 for out-of-org)
- [x] 19. Counts by supported event type correct. (`telemetry-analytics.service.test.ts`)
- [x] 20. Error count/rate correct for supported definition. (`telemetry-analytics.service.test.ts`)
- [x] 21. Request count correct if supported — N/A (schema has no request identifier/HTTP request field; endpoint returns `supported:false` with reason; no fabricated count).
- [x] 22. Average response time correct if supported — N/A (schema has no duration/latency/response-time field/unit; endpoint returns `supported:false`; no fabricated value).
- [x] 23. Division-by-zero/empty-range behavior correct. (`telemetry-analytics.service.test.ts`)
- [x] 24. Missing optional metric fields do not produce fabricated values. (`telemetry-analytics.service.test.ts`)
- [x] 25. Duplicate persisted event identities do not inflate analytics. Covered by design + existing persistence uniqueness (`telemetry-event.model.ts` unique `{serviceId,eventId}`) and analytics reading persisted docs only; no duplicate-persistence path exists. (No live Mongo duplicate-insert test.)

### D. Time-series tests

- [x] 26. Events assigned to correct UTC buckets. (`telemetry-analytics.service.test.ts`)
- [x] 27. Bucket ordering chronological. (`telemetry-analytics.service.test.ts`)
- [x] 28. Empty buckets represented consistently (zero values). (`telemetry-analytics.service.test.ts`)
- [x] 29. Events on bucket boundaries assigned consistently (bucket start = timestamp). (`telemetry-analytics.service.test.ts`)
- [x] 30. Max allowed range produces bounded number of buckets (max-range + interval guard; max-buckets rejection test). (`telemetry.analytics.routes.test.ts`)
- [x] 31. No raw event payloads returned. (`telemetry-analytics.service.test.ts`)

### E. MongoDB and failure-path tests

- [x] 32. Aggregation matches authorized service and timestamp range. (`telemetry-analytics.service.test.ts`)
- [x] 33. Aggregation performed in MongoDB (pipeline asserted; no find-all path). (`telemetry-analytics.service.test.ts`)
- [x] 34. Empty aggregation output returns documented zero/empty DTO. (`telemetry-analytics.service.test.ts`)
- [x] 35. Database/service failures return project generic safe error response. (`telemetry.analytics.routes.test.ts`)
- [x] 36. Error responses do not expose MongoDB internals. (`telemetry.analytics.routes.test.ts`)
- [x] 37. Existing telemetry ingestion/worker/read-route tests remain passing. (full suite pass)

## Docs / deliverables

- [x] `server/README.md` updated (Structure 06 routes, auth, metrics, range/interval/UTC, empty behavior, eventual consistency, limitations, index).
- [x] `SentinelAI_Backend_Structure_06_Checklist.md` created.
- [x] `SentinelAI_Backend_Structure_06_Final_Implementation_Report.md` created.

## Quality gates

- [x] `npm test -- --runInBand` (server) — PASS (20 suites, 249 tests).
- [x] `npm run typecheck` (server) — PASS.
- [x] `npm run lint` (server) — PASS.
- [x] `npm run format:check` (server) — PASS (after formatting).
- [x] `npm run build` (server) — PASS.
- [x] `git diff --check` (repo root) — PASS (LF/CRLF warnings only; no whitespace-error output).
- [x] Untracked files inspected separately (spec + new source/tests/docs).


