# SentinelAI Backend — Structure 06: Analytics and Aggregation

## Objective

Build the first read-only analytics layer on top of the telemetry events already persisted by Structure 04 and processed asynchronously by Structure 05.

Organizations should be able to inspect service-level telemetry over a bounded time range, including event/request volume, error counts and rates, response-time statistics where the existing telemetry schema supports them, and time-bucketed trends.

This structure is an analytics and aggregation foundation. It does not introduce incident detection, alert delivery, AI analysis, or a new telemetry ingestion format.

---

## 1. Mandatory preflight: inspect the current repository

Before editing files, inspect the current implementation and report:

1. Current Git branch, HEAD commit, `git status --short`, and whether Structure 05 is committed.
2. Existing telemetry event model/schema, including the exact persisted fields and their types.
3. Existing telemetry ingestion persistence behavior and Structure 05 worker/persistence call path.
4. Existing telemetry read routes, authentication, organization/service authorization middleware, response DTO conventions, pagination and error handling.
5. Existing MongoDB indexes on telemetry events and any relevant service/organization collections.
6. Existing date/time validation conventions and test utilities.
7. Existing Redis usage. Do not add Redis caching unless this specification is explicitly updated after the audit.

Return a short source-grounded implementation plan before coding. Do not guess field names or event semantics. If the current event schema cannot support a requested metric, report that limitation and do not fabricate the metric from unrelated fields.

**Git preflight:** Structure 05 was reviewed as ready to commit, but its final commit result has not been confirmed in this specification. Do not assume it is committed. Do not amend, reset, stash, or overwrite the user's work. Preserve all existing Structure 05 changes. Do not commit or push any work in Structure 06.

---

## 2. Scope

### 2.1 Required analytics

Implement service-scoped, read-only analytics using persisted telemetry events:

- Total persisted events in the requested time range.
- Counts grouped by the event categories/types that actually exist in the persisted schema.
- Error count and error rate only where the current schema has a reliable, documented way to identify errors.
- Request count only where the existing telemetry contract reliably identifies request events.
- Average response time only where a numeric duration/latency field already exists and its unit is known.
- Time-series buckets for supported counts and rates over the requested range.
- Service-level analytics, scoped to the authenticated user's organization and the selected service.

For every metric, document its precise definition, numerator/denominator, source field(s), unit, and behavior when there is no data.

Do not treat every log as a request. Do not infer an error from arbitrary message text. Do not infer response time from timestamps unless the existing event schema explicitly supports that calculation.

### 2.2 Time-range support

Support a bounded time range with validated `from` and `to` query parameters.

Requirements:

- Require valid ISO-8601 date-time values with timezone information.
- Reject invalid dates and `from >= to` with the project's standard validation response.
- Enforce a maximum query range. Use 30 days unless the repository already has a documented project-wide limit that should be preserved.
- Define and document a supported bucket interval set, such as `5m`, `1h`, and `1d`, based on the maximum range and existing data volume.
- If interval is omitted, choose a deterministic default appropriate to the requested range; document the rule.
- Use UTC for bucket boundaries and output timestamps.
- Do not silently accept unbounded date queries.

### 2.3 Authorization

- Reuse existing authentication and organization/service authorization middleware.
- Analytics must never query across organizations.
- A user must only read analytics for a service they are already authorized to access under the existing Structure 03 policy.
- Do not create a second authorization system.
- Do not accept `organizationId` from an untrusted request body as the source of authorization.
- Return the existing not-found behavior for inaccessible or nonexistent service resources if that is the established anti-enumeration convention.

### 2.4 API design

Add read-only analytics endpoints following the repository's current route and DTO conventions.

The exact route path and nesting must be selected after inspecting the existing route structure. Prefer service-scoped endpoints and avoid introducing redundant route aliases.

At minimum, expose:

1. **Overview analytics** — summary totals and supported derived metrics for one service and one time range.
2. **Time-series analytics** — bucketed values over the same service and time range.

Both endpoints must:

- Validate all query parameters with the project's existing Zod conventions.
- Return stable, documented response DTOs.
- Use consistent error handling and safe error messages.
- Avoid exposing raw telemetry payloads, ingestion credentials, credential hashes, or internal MongoDB details.
- Return empty/zero results consistently when the range contains no events.
- Use the same authorization boundary as existing telemetry read APIs.

Do not add write endpoints.

---

## 3. MongoDB aggregation and performance

Use MongoDB aggregation pipelines for server-side grouping rather than loading all matching events into application memory.

Requirements:

- Match on the authorized `serviceId` and bounded timestamp range as early as possible in the pipeline.
- Use only fields that exist in the current telemetry schema.
- Use UTC-aware time bucketing.
- Keep aggregation output bounded by the maximum range and supported interval.
- Avoid unbounded `$push`/`$addToSet` arrays and returning raw event documents.
- Handle empty aggregation results explicitly.
- Use safe numeric handling for averages and rates; avoid division by zero.
- Preserve integer counts as integers where practical.
- Do not introduce `$lookup` or cross-organization joins unless the existing schema requires them and the need is demonstrated.
- Review existing indexes before adding any. Add only the smallest justified index needed for the actual match/group access pattern.
- If an index is added, document its field order and the query it supports.
- Do not create duplicate or redundant indexes.
- Do not change existing Structure 04 or 05 persistence semantics.

If the current indexes cannot efficiently support the required service/time-range match, propose the index in the pre-implementation plan and justify it before implementation.

---

## 4. Suggested response semantics

Use the project's existing response envelope. The following is a conceptual shape, not permission to copy field names blindly:

### Overview

- Service identifier.
- Requested `from` and `to`.
- Total event count.
- Counts by supported event type.
- Error count/rate if reliably supported.
- Request count if the schema supports reliable request identification.
- Average response time and unit if reliably supported.
- Explicit metric availability/limitations where a metric cannot be derived from the current schema.

### Time series

- Service identifier.
- Requested range and interval.
- Ordered bucket timestamps in UTC.
- Per-bucket supported counts and derived values.
- Empty buckets represented consistently (prefer zero values for count metrics).
- No raw telemetry payloads.

Keep the actual DTO minimal. Do not include speculative fields or redundant metadata.

---

## 5. Reliability and correctness

- Analytics must read persisted telemetry only. A queued event that has not yet been processed must not appear in analytics.
- Document that analytics are eventually consistent with ingestion because Structure 05 processes events asynchronously.
- Duplicate worker deliveries must not inflate analytics; rely on the existing persistence idempotency and unique event identity.
- Do not add a second event store or analytics database.
- Do not mutate telemetry events while aggregating.
- A malformed or unsupported query must fail safely without a broad collection scan.
- Database aggregation failures must flow through the existing centralized error handling and must not leak raw database errors.
- Do not log credentials, hashes, cookies, raw payloads, or sensitive event attributes.

---

## 6. Tests required

Add focused tests for all new behavior. Use the existing Jest/Supertest conventions and current test database/model-mocking strategy. Tests must not require a live external service unless the repository already has a standard integration-test setup.

### A. Authorization and route tests

1. Unauthenticated requests are rejected.
2. A user without access to the organization/service cannot read analytics.
3. Cross-organization service access is rejected using the established not-found/authorization behavior.
4. An authorized organization member can read analytics, consistent with existing telemetry read permissions.
5. Unknown service IDs are handled consistently.
6. Overview and time-series routes return the documented DTO shape.
7. Invalid service IDs are rejected using existing validation conventions.

### B. Time-range validation tests

8. Missing required `from`/`to` parameters are rejected if both are required by the chosen API contract.
9. Invalid date strings are rejected.
10. Date-time strings without timezone information are rejected.
11. `from >= to` is rejected.
12. A range exceeding the maximum is rejected.
13. Unsupported interval values are rejected.
14. A valid range and interval are accepted.
15. UTC bucket boundaries are stable regardless of server local timezone.

### C. Metric correctness tests

16. Total count is correct for the selected service and range.
17. Events outside the range are excluded.
18. Events belonging to another service are excluded.
19. Counts by supported event type are correct.
20. Error count/rate is correct if the schema supports reliable error identification.
21. Request count is correct if the schema supports reliable request identification.
22. Average response time is correct, including its documented unit, if the schema supports it.
23. Division-by-zero and empty-range behavior are correct.
24. Missing optional metric fields do not produce fabricated values.
25. Duplicate persisted event identities do not inflate analytics.

### D. Time-series tests

26. Events are assigned to the correct UTC buckets.
27. Bucket ordering is chronological.
28. Empty buckets are represented according to the documented contract.
29. Events on bucket boundaries are assigned consistently.
30. The maximum allowed range produces a bounded number of buckets.
31. No raw event payloads are returned.

### E. MongoDB and failure-path tests

32. Aggregation matches the authorized service and timestamp range.
33. Aggregation is performed in MongoDB rather than by fetching all events into memory.
34. Empty aggregation output returns the documented zero/empty DTO.
35. Database failures return the project's generic safe error response.
36. Error responses do not expose MongoDB internals.
37. Existing telemetry ingestion, worker, and read-route tests remain passing.

If a metric cannot be implemented because the current schema does not contain the necessary data, mark its corresponding tests as **not applicable with an explanation**. Do not invent fields or alter the ingestion contract to make the tests pass.

---

## 7. Documentation

Update `server/README.md` with:

- Structure 06 analytics capability.
- New route paths and example query parameters.
- Authorization behavior.
- Metric definitions and source fields.
- Time-range maximum and supported bucket intervals.
- UTC bucket semantics.
- Empty-range behavior.
- Eventual-consistency note: queued events may not appear until persisted by the worker.
- Any metric limitations caused by the existing telemetry schema.
- Any new index and its purpose, if one is added.

Create:

- `SentinelAI_Backend_Structure_06_Checklist.md`
- `SentinelAI_Backend_Structure_06_Final_Implementation_Report.md`

The checklist must contain every requirement and test above, with pass/fail/not-applicable evidence.

The final report must include:

- Exact files changed.
- Actual route paths and response DTOs.
- Metric definitions and source fields.
- Aggregation pipeline/index decisions.
- Test results with suite and test counts.
- Typecheck, lint, format, build, and diff-check results.
- Git status and HEAD.
- Known limitations and any tests not run.
- Clear distinction between mocked tests and live integration verification.

---

## 8. Quality gates

Run from `server/`:

```bash
npm test -- --runInBand
npm run typecheck
npm run lint
npm run format:check
npm run build
```

Run from repository root:

```bash
git diff --check
```

Inspect untracked files separately because `git diff --check` does not include them.

All existing Structure 01–05 tests must remain passing. Do not delete, skip, weaken, or silently rewrite existing tests to obtain a passing result.

---

## 9. Strict implementation rules

- No unnecessary refactoring.
- No unrelated features.
- No AI analysis in this structure.
- No incident detection or alerting in this structure.
- No notification/email/webhook delivery.
- No dashboard/frontend work.
- No new telemetry ingestion event types or schema changes merely to manufacture analytics metrics.
- No new database or analytics platform.
- No Redis caching unless separately justified and explicitly approved.
- No changes to authentication, organization membership, service authorization, or Structure 05 worker lifecycle.
- Preserve all existing uncommitted user work.
- Do not commit, amend, push, create a PR, or start Structure 07.

If a requirement cannot be met safely with the current schema, stop and report the exact blocker instead of expanding scope.

---

## 10. Completion report format

At completion, return:

1. **Status:** implemented / partially implemented / blocked.
2. **Preflight findings:** current Git state and source-schema facts.
3. **Metric support matrix:** supported / unsupported / not applicable, with exact schema evidence.
4. **API routes:** method, path, authorization, query parameters and response summary.
5. **Aggregation/index design:** exact pipeline strategy and index changes.
6. **Files changed:** complete modified and untracked inventory.
7. **Tests:** test cases, suites, counts and results.
8. **Quality gates:** exact commands and exit codes.
9. **Limitations:** mocked vs live verification, consistency and performance caveats.
10. **Git state:** HEAD, branch, status; explicitly confirm no commit or push.

**Do not claim completion until the tests and quality gates have actually run.**
