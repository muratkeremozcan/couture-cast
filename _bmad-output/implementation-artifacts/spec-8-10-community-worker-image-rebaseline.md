---
title: 'Story CC-8.10: Community worker image re-baseline'
type: refactor
ticket: '8-10-community-worker-image-rebaseline'
created: '2026-12-02'
status: done
baseline_revision: '2fda6ced4946653912bcb0b8f6b91596f3c4c7c1'
route: full
route_source: auto
risk: medium
review: thorough
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/implementation-artifacts/epic-8-context.md'
  - '_bmad-output/implementation-artifacts/6-2b-community-screening-release-gate.md'
---

<frozen-after-approval reason="human-owned intent: do not modify unless human renegotiates">

## Intent

**Problem:** The community and wardrobe worker images each carry their own copy of the same
dependency prune (deferred-work L1513-1514). The hosted community worker exports no traces
because `@opentelemetry/sdk-node` did not fit its 150 MB pruned tree (L1431-1432, review BH18).
The crash-recovery ceiling in `community-moderation.worker.ts` says 423 s because it counts one
30-second stage per attempt (L1443-1444). Each of these touches the screening input set, so they
waited for one deliberate re-baseline.

**Approach:** One prune library with a config per image replaces both scripts. The community
worker gets a trace-only OpenTelemetry provider (no `sdk-node`, no auto-instrumentation) that
exports one span per job over OTLP/HTTP when the API's Grafana OTLP settings are present. The
ceiling counts every bounded stage and states its database and queue assumptions. The input set
is re-baselined once and its evidence re-measured.

## Boundaries & Constraints

**Always:** The community prune config keeps today's entries, runtime files, model manifest seeding,
unused model families and excluded peers, so the tree changes only by what tracing adds. Both
images stay at or under 150 MB of `node_modules`, enforced by the build. Tracing uses the API's
OTLP env contract (`GRAFANA_OTLP_ENDPOINT` plus `GRAFANA_OTLP_AUTH_HEADER` or
`GRAFANA_INSTANCE_ID`/`GRAFANA_API_KEY`); unset means no exporter and no network attempt. Span
attributes carry job metadata and opaque ids only. Telemetry shutdown is bounded inside the
existing 20-second shutdown deadline.

**Never:** No `@opentelemetry/sdk-node`, `auto-instrumentations-node` or metric exporter in the
community image. No caption, title, alt text, object path, user id, error message or exception
event on a span. No `OTEL_*` or Grafana value baked into either image. No Northflank env change
(post-pause coordinator step). No classifier or corpus change (CC-8.11), no caption holdout
(CC-8.12), no int8 FashionCLIP (CC-8.13). No new CI freshness gate on the readiness evidence.

## Decisions

1. **One file.** `scripts/lib/worker-prune.mjs` is the library and the CLI
   (`--image community|wardrobe`). An unknown or missing image exits 1 before touching disk. The
   wardrobe config lives in the same file, so a wardrobe prune edit restamps the community input
   set: a false stale reading is the safe direction.
2. **Forbidden packages per image.** Wardrobe keeps its list (model runtimes and every
   OpenTelemetry SDK). Community forbids `sdk-node`, `auto-instrumentations-node`,
   `exporter-metrics-otlp-http` and the transformers and ONNX runtimes it never loads.
3. **Same OTLP config as the API.** The config resolvers move from `instrumentation.ts` to
   `apps/api/src/otlp-exporter-config.ts` (no SDK imports); `instrumentation.ts` re-exports them.
   The worker's service name defaults to `couturecast-community-worker`, `OTEL_SERVICE_NAME` wins.
   Like the API, tracing stays off under `NODE_ENV=test` and `OTEL_SDK_DISABLED=true`.
4. **One span per job,** `community.moderation.job`, kind consumer, attributes
   `messaging.system`, `messaging.destination.name`, `messaging.operation.name`,
   `community.job.name`, `community.job.attempt`, `community.job.max_attempts`, and
   `community.post.id` or `community.comment.id`. A failure sets status error and `error.type`
   (the screener reason code, else the error class name).
5. **Self-test proves the export from the pruned tree:** the build-time `--self-test` exports one
   span to an in-process receiver on 127.0.0.1 and fails the build if no `/v1/traces` POST with
   the service name arrives.
6. **Ceiling:** normalization gets its own `MODERATION_NORMALIZATION_TIMEOUT_MS` (30 s). One
   attempt is 20 + 30 + 30 = 80 s; `communityCrashRecoveryMs()` = 3 x 80 + 3 (backoff) + 300
   (redelivery) + 80 (redelivered attempt) = 623 s, under the 900-second sweep. Database writes
   are bounded by Prisma's interactive transaction defaults (5 s, 2 s wait) and are not counted;
   the queue bound assumes the stalled interval is at least the lock duration and
   `maxStalledCount` is 1.

## I/O & Edge-Case Matrix

| Scenario                  | Input / State                     | Expected Output / Behavior                              | Error Handling                                        |
| ------------------------- | --------------------------------- | ------------------------------------------------------- | ----------------------------------------------------- |
| Prune community           | `--image community --out /worker` | Same tree as today plus the tracing packages, <= 150 MB | Over budget or forbidden package: exit 1              |
| Prune unknown image       | `--image nope` or no flag         | Message, exit 1                                         | Nothing written                                       |
| OTLP set                  | Grafana endpoint and auth present | One span per job POSTed to `<endpoint>/v1/traces`       | Export failure is logged by OTel diag, job unaffected |
| OTLP unset                | No endpoint                       | No provider, no exporter, no socket                     | None                                                  |
| Hung collector at SIGTERM | Exporter never answers            | Tracing shutdown abandons after 5 s                     | Shutdown finishes inside 20 s                         |
| Failed job                | Processor throws                  | Span status error, `error.type` only                    | No message, no exception event                        |

</frozen-after-approval>

## Code Map

- `scripts/prune-community-worker-deps.mjs` (538 lines), `scripts/prune-wardrobe-worker-deps.mjs`
  (476 lines) -- near-identical trace, closure, copy and budget code; differ in entries, runtime
  files, manifest seeding, unused nsfwjs families, excluded peers, tree marker, forbidden guard.
  Deleted.
- `apps/api/Dockerfile.community-worker:65`, `apps/api/Dockerfile.wardrobe-worker:73` -- prune
  calls; self-test at community 105.
- `scripts/lib/community-screening-input-set.mjs:17,53,67` -- names the community prune script.
- `apps/api/src/instrumentation.ts:86-195` -- Grafana OTLP config resolvers and
  `createTelemetryResource` to move.
- `apps/api/src/workers/community.bootstrap.ts` -- `startCommunityWorkers`, `performShutdown`
  (queues phase), crash-recovery prose at 377-398 (423 s).
- `apps/api/src/modules/community/community-moderation.worker.ts:95-139` -- ceiling comment and
  `communityCrashRecoveryMs`; job handler at 238-286.
- `apps/api/src/modules/community/community-moderation.processor.ts:64-72,237-241` -- stage
  timeouts; normalization reuses the screening constant.
- `scripts/start-community-worker-production.mjs:197` -- `selfTest`.
- Docs that say the worker has no SDK: `deployment-guide.md:1066-1072,1482`,
  `observability.md:106-107`.
- Evidence: `scripts/generate-community-screening-readiness.mjs`,
  `_bmad-output/test-artifacts/community-content-screening-model-readiness.{json,md}`.

## Tasks & Acceptance

**Execution:**

- [ ] `scripts/lib/worker-prune.mjs` -- merge both prune scripts behind `WORKER_IMAGES`; delete the
      old scripts -- AC1.
- [ ] `apps/api/Dockerfile.{community,wardrobe}-worker`, `scripts/lib/community-screening-input-set.mjs`
      -- call the library -- AC1.
- [ ] `apps/api/package.json` -- declare `@opentelemetry/sdk-trace-node`, `sdk-trace-base`,
      `resources`, `semantic-conventions` -- AC2.
- [ ] `apps/api/src/otlp-exporter-config.ts`, `apps/api/src/instrumentation.ts` -- move the config
      resolvers -- AC2.
- [ ] `apps/api/src/workers/community-tracing.ts`, `community.bootstrap.ts` -- start and bound
      tracing -- AC2.
- [ ] `community-moderation.worker.ts` -- span per job; ceiling comment and function -- AC2, AC3.
- [ ] `community-moderation.processor.ts` -- `MODERATION_NORMALIZATION_TIMEOUT_MS` -- AC3.
- [ ] `scripts/start-community-worker-production.mjs` -- OTLP self-test -- AC2.
- [ ] Docs (deployment guide, observability, 6.2b spec mentions) -- state the export and 623 s.
- [ ] Re-measure and regenerate the readiness evidence -- AC4. Dropped by the owner on 2026-12-26
      (see Plan Change Log).
- [ ] Close L1431, L1443, L1513 in `deferred-work.md`; sprint-status done; learning path Step 116.

**Acceptance Criteria:**

- Given both Dockerfiles, when they build, then each calls `scripts/lib/worker-prune.mjs` with its
  image and stays at or under 150 MB, and neither old prune script exists or is referenced.
- Given a reachable OTLP endpoint, when the community worker screens a post, then the collector
  receives a `community.moderation.job` span from `couturecast-community-worker` with no member
  content (U-W-OTEL).
- Given `communityCrashRecoveryMs()`, when called with defaults, then it returns 623 000 and the
  comment states 623 seconds with every stage.
- Given the re-baselined input set, when the readiness evidence is regenerated, then the release
  gate specs pass.

## Implementation Notes

- **Prune parity (2026-12-02, before tracing was added).** Both old scripts were restored from
  `HEAD` (2fda6ced4) to a temporary path, each image was assembled by the old script and by
  `scripts/lib/worker-prune.mjs --image <image>` into `apps/api/.cache/old-<image>` and
  `apps/api/.cache/prune-<image>`, and `diff -rq` compared the trees. The only difference in
  either image was the marker file's text (`.community-worker-tree`, `.wardrobe-worker-tree`).
  Community: 100 compiled files, 144 packages, 121.4 MB (macOS arm64). Wardrobe: 79 files,
  107 packages, 68.9 MB.
- **Tracing cost.** With tracing the community tree is 103 compiled files, 161 packages,
  124.0 MB (macOS arm64): 2.6 MB for the trace-only provider and the OTLP/HTTP exporter.
- **Pruned-tree drill.** The pruned community tree, copied outside the checkout so nothing
  resolves through the workspace `node_modules`, ran `drillTraceExport()`: one
  `POST /otlp/v1/traces` of 706 bytes in 189 ms.
- **Image builds (2026-12-02, linux/arm64, Docker).** `npm run community:screening:image:build`:
  prune reported 103 compiled files, 161 packages, 120.6 MB of `node_modules` against the 150 MB
  budget; the build-time self-test passed, `community_worker_trace_drill_passed` logged
  `POST /otlp/v1/traces`, and the start and shutdown drill exited 0.
  `npm run wardrobe:worker:image:build`: 79 files, 107 packages, 65.3 MB; self-test and drill
  passed.
- **Lockfile.** Declaring the four OTel packages in `apps/api/package.json` let npm dedupe
  `@opentelemetry/api` from 1.9.0 to 1.9.1 and drop two nested dev copies; nothing else moved.
- **Span helper.** The span lives in `community-job-span.ts`, which imports only
  `@opentelemetry/api`, so the general worker and the API run the same job code with a no-op
  tracer; only `community.bootstrap.ts` registers a provider.

- **AC4 re-measurement (2026-12-02, PR 347 at 0cdd805ed, input-set hash
  `5a7f5de9702c2765b926d9c944e554f15699b800e2f32f8df696d3cfc6b5fcf0`).** The readiness evidence
  cannot be regenerated yet. `scripts/generate-community-screening-readiness.mjs` and
  `npm run community:screening:text` refuse at their first step: `active-holdout.json` points
  de, en, es, fr, it and tr at holdout-v6 and pt at holdout-v8, and `holdout-retirements.json`
  retires both (be06d3d27, 2026-11-19). The fresh holdout is CC-8.12, which this story excludes.
  Coordinator decision A: no generator change; this story stays in progress, and CC-8.12 AC4
  re-runs the measurement once its holdout is active, commits the regenerated readiness files and
  moves this story to done. Every run product is bound to the input-set hash, which the new
  holdout changes, so the rest was not run. Measured on that head:
  - `npm run community:screening:image:build`: prune 103 compiled files, 161 packages, 120.7 MB
    of `node_modules` against the 150 MB budget; build-time self-test passed;
    `community_worker_trace_drill_passed` (`POST /otlp/v1/traces`, 706 bytes); start and shutdown
    drill exited 0.
  - `npm run verify:community-screening-lists`: passed against LDNOOBW 5faf2ba4.
  - `npm run community:screening:corpus:verify`: 640 photographs, bytes checked.
  - `npm run community:screening:sweep`: 11 of 11 passed.
  - `apps/api/integration/community-worker-release-gate.spec.ts`: 164 of 164 passed.
  - Not run (bound to the hash CC-8.12 changes): canary local and restart drill, container
    runtime and memory, Redis, corpus evaluation, model calibration. Hosted canary and the
    `--remote` list check need hosted access.

## Plan Change Log

- 2026-12-26: the owner dropped AC4 together with the CC-8.12 caption holdout it waited for. The
  readiness report of 2026-10-17 stays as the last one generated, and the story is done.

## Review Triage Log

**Pass 1 (2026-12-02), commit abb1d875f.** The BRIEF's Codex reviewer pane did not exist and the
Codex CLI hung on start, so the coordinator ordered the RULES fallback: an independent Claude
subagent given the diff and the story, with the Codex Security diff-scan lens applied by hand
(findings: `backlog-coord/8.10-review.md`). Verdicts: 0 blocker, 0 major, 4 minor, 2 nit; all six
patched in this branch.

| Id  | Severity | Verdict | Action                                                                                                                                                                                                                                         |
| --- | -------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | minor    | real    | A per-start global error handler logs `community_tracing_export_failed` with the error name and HTTP status only, once a minute; `OTEL_LOG_LEVEL` is honoured through `configureOpenTelemetryDiagnostics`, moved to `otlp-exporter-config.ts`. |
| R2  | minor    | real    | An exporter configuration the SDK refuses (schemeless endpoint) logs `community_tracing_config_refused` and returns null; the worker runs without export.                                                                                      |
| R3  | minor    | real    | `performShutdown` bounds the tracing shutdown by `min(5 s, time left - 2 s)` (`communityTracingShutdownBudgetMs`), so a hung collector after a long drain cannot push past the 20-second deadline.                                             |
| R4  | minor    | real    | The ceiling comment now names the unbounded reads, the pldbgapi2 retry (up to three runs), the flag read and the 277-second margin.                                                                                                            |
| R5  | nit      | real    | The SLA runbook and the 6.12 test design no longer say the worker has no OpenTelemetry or name the deleted script.                                                                                                                             |
| R6  | nit      | real    | TEA: the drain test title states what it asserts; the never-settling shutdown asserts exit 1.                                                                                                                                                  |

## Verification

**Commands:**

- `node --test` and vitest for TEA's specs: `community-worker-release-gate.spec.ts`,
  `wardrobe-worker-image.spec.ts`, `community.bootstrap.spec.ts`, `bootstrap.spec.ts`,
  `community-moderation.worker.spec.ts`, the new tracing specs -- expected: pass.
- `npm run wardrobe:worker:image:build` and `npm run community:screening:image:build` -- expected:
  both build, prune report <= 150 MB, self-tests pass.
- `npm exec tsc -- -p apps/api/tsconfig.json --noEmit` -- expected: no new errors.
