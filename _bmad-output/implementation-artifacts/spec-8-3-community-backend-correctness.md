---
title: 'Story CC-8.3: Community backend correctness'
type: bugfix
ticket: '8-3-community-backend-correctness'
created: '2026-12-01'
status: done
baseline_revision: '88a95ddaf2e6e80b81cf2b155e0c574cc979be58'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran:
  - 'antigravity-full-review'
  - 'codex-security'
review_loop_iteration: 1
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/implementation-artifacts/deferred-work.md'
---

<frozen-after-approval>

## Intent

**Problem:** Four community backend paths are wrong or blind. The admin retry of a `review_failed`
post reports success and re-screens nothing (Story 6.2b RF14). The feed keyset uses Prisma's OR form,
which sorts a materialised set instead of seeking the band index. Storage objects whose rows were
removed by any path other than the two purge sweeps stay in the bucket forever. `GET
/api/v1/health/queues` returns `metrics: {}` with no job counts.

**Approach:** Re-arm the post and its outbox in one guarded transaction and enqueue under the
deterministic job id right after commit. Hand-write the feed keyset as a row comparison. Add a daily
bucket reconciliation sweep that deletes only unreferenced objects older than a grace window. Read
per-queue `getJobCounts()` under a hard deadline in the health route.

## Boundaries & Constraints

**Always:**

- AC1 retry acts only on a post whose status is `review_failed` with `erasure_requested_at` and
  `anonymized_at` null. Every other status is refused with HTTP 409 and the `JobFailure` row is kept.
- AC1 transaction: member advisory lock, `FOR UPDATE` on the post, guarded update to `pending_review`
  (`moderation_reason` null, `updated_at` now), outbox upsert with `generation + 1`,
  `dispatched_at`, `attempts` and `last_error` reset. After commit: remove a retained completed or
  failed job under the previous and the new deterministic id, add `community-moderation-screening`
  under `buildCommunityModerationJobId(postId, uploadSessionId, newGeneration)`, stamp the outbox
  dispatched for that generation, then delete every `JobFailure` row on the community queue for that
  post. If the add fails the rows stay, the call fails, and the re-armed outbox lets the dispatcher
  recover the job.
- AC2 raw SQL reproduces every predicate of `PUBLICLY_VISIBLE_POST_WHERE` and returns the same
  `LookbookPost` rows and cursor as today.
- AC3 sweep lists only the `community/` prefix of `community-images`, walks every page, deletes only
  objects whose newer of `created_at`/`updated_at` is older than `COMMUNITY_ORPHAN_OBJECT_GRACE_MS`
  (72 h: the 70 h late-write window plus the 2 h signed upload lifetime, both well above the 900 s
  draft upload expiry; an object with neither timestamp is kept) and whose path appears in no `LookbookPost`, `ModerationEvent` or
  `CommunityPostReport` row. Any listing or reference error deletes nothing in that run.
- AC4 keeps `status: 'ok'` and `queues`. Counts come from short-lived queue clients with no offline
  queue and a 2 s total deadline; the response never carries Redis host, URL or error text.

**Never:**

- No enqueue inside the database transaction (`interactiveTransaction` may replay its callback).
- No change to `GET /api/health`. No Vercel, Supabase or Northflank setting change.
- No retry support for community comment jobs: a comment failure on the community queue is refused
  with 409 and kept (today it fails schema parsing in the worker).
- Re-running the feed plan at production row counts waits for deploys after 2026-12-30.

## I/O & Edge-Case Matrix

| Scenario          | Input / State                                                                      | Expected Output / Behavior                                  | Error Handling            |
| ----------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------- |
| Retry failed post | `review_failed` post, JobFailure row, retained failed job                          | Post screened again to its outcome; one job, rows deleted   | None                      |
| Retry not failed  | post published, flagged, withdrawn, consent_suspended, pending, erased, anonymized | 409, nothing changes                                        | Row kept                  |
| Retry add fails   | Redis add rejects after commit                                                     | Call fails, post `pending_review`, outbox armed             | Dispatcher enqueues later |
| Feed page         | band + cursor, ties on `published_at`                                              | Same pages as OR form                                       | None                      |
| Orphan old        | unreferenced object older than 72 h                                                | Deleted                                                     | None                      |
| Orphan young      | unreferenced object younger than 72 h, or with no timestamps                       | Kept                                                        | None                      |
| Referenced        | path on post, draft, event or report                                               | Kept                                                        | None                      |
| Listing fails     | storage list errors                                                                | Zero deletes, error event                                   | Next run retries          |
| Redis up          | queues reachable                                                                   | Per-queue six counts, `countsStatus: 'available'`           | None                      |
| Redis down        | closed port                                                                        | HTTP 200 within the deadline, `countsStatus: 'unavailable'` | No error text             |

</frozen-after-approval>

## Code Map

- `apps/api/src/admin/admin.service.ts` -- `retryFailedJob`; module-scope prisma; remove the KNOWN
  LIMIT docblock. Community branch when `queue_name === COMMUNITY_MODERATION_QUEUE`.
- `apps/api/src/admin/admin.controller.ts` -- maps the refusal to 409.
- `apps/api/src/modules/community/community-moderation.queue.ts` -- `buildCommunityModerationJobId`
  (:73), job options in `enqueue` (:113), retained-job removal pattern in `enqueueComment` (:132);
  rewrite the stale retry comment (:68-71). Add a shared exported enqueue helper used by both paths.
- `apps/api/src/modules/community/community-ban-holds.ts:35-50` -- re-arm shape to mirror.
- `apps/api/src/modules/community/community-moderation.processor.ts:791-827` (`markFailed`) -- lock
  and `FOR UPDATE` shape to mirror. `community-moderation.outbox.ts:84-100` -- upload session from
  `parseCommunityObjectPath(image_object_path)`, falling back to `postId`; dispatched stamp.
- `apps/api/src/modules/community/community.repository.ts:461-511` -- feed keyset to `$queryRaw`
  with `Prisma.sql` fragments (model: `community-spotlight.repository.ts`), enum casts, `SELECT`
  as the first token; `PUBLICLY_VISIBLE_POST_WHERE` (:164-170).
- `apps/api/src/modules/community/community-storage.adapter.ts` -- add `listObjects` to
  `CommunityStorage` and the Supabase adapter (`listV2`, flat, cursor); `community-storage.fake.ts`.
- `apps/api/src/modules/community/community-maintenance.service.ts` -- add `sweepOrphanedObjects`.
- `community-maintenance.scheduler.ts`, `workers/maintenance.processor.ts`,
  `community-worker-runtime.ts` (`CommunitySweeps`), `workers/community.bootstrap.ts` -- wire the job.
- `apps/api/src/controllers/health.controller.ts`, new `apps/api/src/health/queue-health.service.ts`
  provided in `app.module.ts`, `pact/http/provider/provider-helper.ts`.
- `packages/api-client/src/contracts/http/health.ts` -- contract; regenerate OpenAPI doc and SDK.
- `k6/helpers/api.ts`, `infra/grafana/dashboards/couturecast-queue-cache-metrics.json` -- stale text.

## Tasks & Acceptance

**Execution:**

- [x] `community-moderation.queue.ts` -- export `COMMUNITY_MODERATION_JOB_OPTIONS` and
      `enqueueCommunityPostScreening(queue, data, { replaceRetainedIds })` -- one enqueue path.
- [x] `admin.service.ts`, `admin.controller.ts` -- community retry per Always; 409 refusal.
- [x] `community.repository.ts` -- raw row-comparison keyset.
- [x] storage adapter + fake -- `listObjects({ prefix, cursor, limit })` returning
      `{ objects: { path, createdAt, updatedAt }[], nextCursor }`; error result throws.
- [x] maintenance service, scheduler, processor, runtime, community bootstrap -- orphan sweep.
- [x] health contract, `QueueHealthService`, controller, OpenAPI + SDK regen, k6 type, Grafana text.
- [x] Ledgers, sprint-status, learning path Step 106.

**Acceptance Criteria:**

- Given a `review_failed` post with a retained job, when an admin retries it, then a real worker on
  real Redis and PostgreSQL screens it again and the KNOWN LIMIT docblock is gone.
- Given the plan fixture, when `EXPLAIN ANALYZE` runs a band cursor page, then it is an Index Scan
  on `LookbookPost_climate_band_status_published_at_id_idx` with `ROW(published_at, id) < ROW(...)`
  in Index Cond and no Sort node, and 6.1-PLAN-04 pins that.
- Given the orphan fixture, when the sweep runs, then only old unreferenced objects are deleted, and
  the worker scheduler runs it daily with its own log event.
- Given Redis up or down, when `GET /api/v1/health/queues` runs, then it returns per-queue counts or
  `countsStatus: 'unavailable'` and both are tested.

## Implementation Notes

- AC1: `FailedJobRetryRefusedError` (`not_a_post_job`, `post_not_retryable`) maps to 409. Upload session
  comes from `parseCommunityObjectPath(image_object_path)`, falling back to the post id, as the dispatcher
  derives it. `enqueueCommunityPostScreening` is now the producer's only enqueue path too.
- AC2: `IS NOT NULL` is written only on the first page; on a cursor page it double-counted the non-null
  fraction and flipped the band page to Bitmap Heap Scan plus Sort (TEA, pg17). Columns come from
  `Prisma.LookbookPostScalarFieldEnum`.
- AC3: listV2 on storage-api v1.32.0 returns the full path in `name` with cursor paging (probed locally).
  The adapter passes keys through unchanged; the sweep skips any path outside `community/`.
- AC4: queue clients close only after their connection settles; closing one still connecting left
  unhandled ECONNREFUSED rejections that would end the process (TEA). Reads use `Promise.allSettled`.
- `maintenance.processor.ts` switch became a route table to clear a complexity lint warning.

## Plan Change Log

- 2026-12-01, review round 1 (fallback reviewers: independent Claude subagent plus Codex Security, agy out
  of quota). Amended Design Notes: the orphan sweep is env-gated (`COMMUNITY_ORPHAN_OBJECT_SWEEP_ENABLED`,
  off under a local or preview `TEST_ENV` and `VERCEL_ENV=preview`), because laptop and E2E workers pair
  the local storage with an isolated database; queue health is single-flight with a 10 s cache; both
  short-lived queue clients share `config/fail-fast-queue.ts`. Known-bad states avoided: a laptop worker
  deleting another database's photos; eight Redis connections per anonymous health hit; an admin retry
  hanging on a Redis outage. KEEP: the guarded transaction, the post-commit enqueue, the row-comparison
  keyset, the fail-closed sweep and the bounded settle-then-close.

## Review Triage Log

Round 1: high 2, medium 4, low 3, false 0. All routed to patch and fixed in this branch.

| Finding                                                   | Verdict | Route | Evidence / action                                                                                                                |
| --------------------------------------------------------- | ------- | ----- | -------------------------------------------------------------------------------------------------------------------------------- |
| Orphan sweep ungated on isolated-DB workers               | high    | patch | `start-api-e2e-with-workers.mjs` pairs local storage with an isolated DB; env gate plus register/remove scheduler pair           |
| Health clients left open on a silent Redis                | high    | patch | `waitUntilReady` unbounded; settle wait bounded (TEA 8.3-INT-034)                                                                |
| Health opens 8 clients and writes meta per hit (security) | medium  | patch | Public route, no cache; single-flight, 10 s cache, `skipMetasUpdate`                                                             |
| Orphan reference read unindexed, listing unbounded        | medium  | patch | No index on `image_object_path`; migration `20261201120000_community_image_object_path_indexes`, page cap, repeated-cursor abort |
| Admin retry hangs on Redis outage                         | medium  | patch | Shared connection has offline queue and endless retry; fail-fast helper (TEA 8.3-INT-008)                                        |
| Retry deletes fresh failure rows                          | low     | patch | `deleteMany` by postId; limited to `failed_at <= retryStartedAt` (TEA 8.3-INT-009)                                               |
| Stale comments say retry re-screens nothing               | low     | patch | Two comments and a deployment guide sentence corrected                                                                           |
| Learning path Step 106 misses contract                    | low     | patch | Task owner map, table row, grouped tests, owner anchors twice                                                                    |
| Retry of banned or consent-lost author untested           | low     | patch | TEA 8.3-INT-007                                                                                                                  |

CodeRabbit round (PR 337, one round, review at `0a0b64b94`): 7 threads plus 1 review-body nitpick,
all valid, all fixed in this PR.

| Finding                                                        | Verdict | Route | Evidence / action                                                                                       |
| -------------------------------------------------------------- | ------- | ----- | ------------------------------------------------------------------------------------------------------- |
| Fail-fast client has no readiness or command deadline          | major   | patch | Silent TCP server probe: `getJob` pending past 6 s even with `commandTimeout`; `withinFailFastDeadline` |
| `close()` can wait forever on `QUIT`                           | major   | patch | `close()` bounded by `FAIL_FAST_CLOSE_BOUND_MS`, then `disconnect()`                                    |
| Retry cleanup cutoff uses the API clock                        | minor   | patch | `failed_at` defaults to the DB clock; cutoff is `now()` read in the arm transaction                     |
| Health contract admits contradictory states                    | minor   | patch | Discriminated union on `countsStatus`; OpenAPI and SDK regenerated                                      |
| Retry spec setup errors become skips                           | minor   | patch | TEA: errors fail setup; one explicit `INTEGRATION_SKIP_REDIS=1` opt-out with its reason                 |
| Orphan sweep schema probe error becomes skips                  | minor   | patch | TEA: probe error propagates                                                                             |
| Outage factories inherit a remote host and TLS                 | minor   | patch | TEA: loopback without TLS; silent test asserts the accepted connection                                  |
| Queue fake lacks `waitUntilReady`, so cleanup hits a TypeError | nit     | patch | TEA: controllable `waitUntilReady` and `disconnect`, pending-close case                                 |

Decision (owner absent, safest choice): the orphan sweep ships off by default and runs only where
`COMMUNITY_ORPHAN_OBJECT_SWEEP_ENABLED=true` is set on the hosted worker. Setting it on Northflank is
outside this run's rules and is left to the coordinator's pending list.

## Design Notes

Final names (shared with TEA):

- Storage: `CommunityStorage.listObjects({ prefix, cursor?, limit? }): Promise<{ objects: Array<{
path: string; createdAt: Date | null; updatedAt: Date | null }>; nextCursor: string | null }>`.
- Sweep: `CommunityMaintenanceService.sweepOrphanedObjects(now?)` returning
  `{ scanned, referenced, young, deleted, failed }`; constant `COMMUNITY_ORPHAN_OBJECT_GRACE_MS`.
- Job `community-orphan-object-sweep`, cron `'45 3 * * *'`; processor events
  `community_orphan_object_sweep_completed` / `_failed`; service events `community_orphan_objects_swept`
  (info) and `community_orphan_object_sweep_aborted` (error, nothing deleted). Hosted worker: daily
  `schedule(..., { runAtStart: true })`. Deletes at most 1000 objects per run in batches of 200.
- Health contract: a union on `countsStatus`. `available` requires `queueCounts` (queue name to
  the six required counts) and `metrics` holds the sum across queues; `unavailable` is strict, with
  `metrics: {}` and no `queueCounts` (CodeRabbit round).
- Fail-fast helpers: `withinFailFastDeadline(work, deadlineMs?)` rejects `FailFastDeadlineError`
  after `FAIL_FAST_OPERATION_DEADLINE_MS` (2000); `closeQueueWhenSettled` bounds `close()` by
  `FAIL_FAST_CLOSE_BOUND_MS` (1000) and then calls `disconnect()`. The admin retry answers 503
  `queue_unavailable` on the deadline.

Decision (owner absent, safest choice): the AC's "one transaction ... queues the job" is met by the
transactional outbox re-arm plus an immediate post-commit enqueue; BullMQ cannot join a PostgreSQL
transaction, and the re-armed outbox makes the enqueue durable.

## Verification

**Commands:**

- `cd apps/api && npx vitest run src/admin src/controllers src/modules/community src/workers` --
  expected: pass.
- Isolated pg17 + private Redis, in apps/api: `NODE_OPTIONS=--conditions=development npx vitest run
integration/<file>` for each new and edited integration spec -- expected: pass.
- `npx tsc --noEmit -p apps/api` and `-p packages/api-client` -- expected: no new errors.
