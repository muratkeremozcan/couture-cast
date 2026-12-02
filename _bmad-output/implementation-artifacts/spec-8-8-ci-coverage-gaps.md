---
title: 'Story CC-8.8: CI coverage gaps'
type: chore
ticket: '8-8-ci-coverage-gaps'
created: '2026-12-01'
status: done
baseline_revision: 'ab1fcc8c6e2d67bc2ba2f9e7f36573000ca04919'
route: full
route_source: auto
risk: medium
review: thorough
review_source: pinned
lenses_ran:
  - 'codex-full-review'
  - 'codex-security'
review_loop_iteration: 1
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/implementation-artifacts/deferred-work.md'
  - '/Users/murat/opensource/cc/backlog-coord/8.8-test-plan.md'
---

<frozen-after-approval>

## Intent

**Problem:** Four checks the ledger names never run in CI. The Story 6.5 acceptance suites and native
notification journeys have no workflow. No dependency scan guards the API or the community worker
tree (BH22). `prisma migrate diff` from the migrations cannot run (P3006, no shadow database), so
schema drift is invisible. The Maestro harness cannot run a flow as an entitled member, so the
premium theme section and its locked state have no device flow.

**Approach:** Add one workflow for the Story 6.5 lanes on main, nightly and dispatch, plus an iOS
job in the nightly native workflow. Add a fail-closed audit gate with a recorded exceptions file and
clear every advisory a compatible bump fixes. Add the shadow database recipe and a drift job that
fails on any difference. Seed a premium entitlement for the run's member per flow, and add the two
premium theme flows.

## Boundaries & Constraints

**Always:**

- AC1: `RUN_STORY65_ACCEPTANCE=true` on every acceptance job; each job names its one file and fails
  unless the JSON report shows that file ran with every test passed and none skipped. pg17 and
  Redis services; `STORY65_OWNED_REDIS_URL` set. The native runner resolves adb from
  `ANDROID_HOME`/`ANDROID_SDK_ROOT` then PATH and Maestro from `MAESTRO_BIN`
  (`scripts/maestro-version.mjs`); no `/Users/` or `/opt/homebrew` literal stays.
- AC2: the gate reads severities from JSON, never the exit code, and fails closed on a network,
  parse or tool error. Exceptions key on advisory id plus package, carry a reason and an upstream
  fix (version, issue or PR), and a listed advisory the scan no longer reports fails as stale. No
  expiry dates. Worker input is the package set the Dockerfile's prune step produces.
- AC3: `db:shadow:prepare` refuses a target equal to `DATABASE_URL`, on port 54322, or whose
  database name lacks `shadow`; it is idempotent and creates `anon`, `authenticated` and
  `service_role` only when missing. The diff uses `--from-migrations`, `--to-schema-datamodel` and
  `--exit-code`; exit 1 and exit 2 both fail the job.
- AC4: the entitlement is seeded for the run's own member only in the premium flow's `before`
  hook, removed in its `after` hook, and also removed by the shared per-flow reset so a crashed
  flow cannot leak it into the next one.

**Never:**

- No PR job over 20 minutes; no macOS job on a pull request or a push to main (iOS stays nightly and
  dispatch). No change to Vercel, Supabase, Northflank or billing settings.
- No reuse of the global `premium-active-user` in Maestro (shards and parallel runs would mutate it).
- No Prisma 7, socket.io major or Expo move in this story; an advisory only a major fixes is recorded.
- CC-8.9 owns the nightly native reds; CC-8.10 owns the prune library merge.

## I/O & Edge-Case Matrix

| Scenario                | Input / State                                 | Expected Output / Behavior             | Error Handling |
| ----------------------- | --------------------------------------------- | -------------------------------------- | -------------- |
| Audit clean or excepted | only moderate, or high listed with fix        | gate passes                            | None           |
| Audit unlisted high     | high or critical not in exceptions            | gate fails naming advisory and package | None           |
| Audit stale exception   | listed advisory absent from scan              | gate fails naming the stale entry      | None           |
| Audit tool error        | registry error, non-JSON, `error` key         | gate fails                             | fail closed    |
| Drift                   | schema differs from migrations                | job fails with the diff                | exit 2         |
| Shadow guard            | target is DATABASE_URL, 54322, or no `shadow` | refuses, nothing created               | non-zero exit  |
| Acceptance flag missing | env unset                                     | zero files ran, job fails              | count check    |
| Premium flow crashes    | entitlement seeded, flow fails                | next flow's reset deletes it           | None           |

</frozen-after-approval>

## Code Map

- `apps/api/vitest.config.ts:155-161` -- acceptance gate. Template job: `pr-checks.yml`
  `community-realtime-budget` (:710-794: services, role SQL, JSON count check).
- `apps/api/integration/community-*.acceptance.spec.ts` -- need built api dist and api-client dist,
  `STORY65_OWNED_REDIS_URL`, `REDIS_URL`, `INTEGRATION_TEST_DATABASE_URL`.
- `scripts/run-story65-native.mjs:45-46` -- hardcoded adb and Maestro paths; commands `prepare`,
  `signin`, `permission --case denied|granted|revoked`, `tap --case warm|background|cold|expired|unavailable`.
  Harness files come from `scripts/e2e-share-card/prepare.mjs` (`CC68_HARNESS_DIR`).
- `.github/workflows/pr-share-card-native.yml` `original-resource` -- Android runtime to copy:
  Supabase start, `prepare.mjs`, `auth.mjs`, `run-story68-native.mjs serve|metro|prebuild|build`,
  native cache, emulator runner. `ios-native-jobs.yml` `ios-shard` -- iOS runtime to copy.
- Policy suites: `scripts/ci/pr-job-ceilings.test.mjs`, `android-native-workflow.mjs` (exact jobs
  and triggers, so Android story65 goes in a new workflow), `ios-native-workflow.mjs` (`TEST_JOBS`),
  `apps/api/integration/deployment-workflows.spec.ts:403-439` (Supabase-starting workflows and job
  count), `lanes-wiring.test.mjs`, `scripts/ci/node-test-suites.json`.
- `scripts/prune-community-worker-deps.mjs --out <dir> --json` -- worker tree; needs built api dist.
- `package.json` `overrides` -- ws 8.21.3, tar 7.5.23, cross-spawn 7.0.6, deepmerge-ts 7.1.5 locked.
- `pr-checks.yml` -- `tests` aggregator `needs` (:573); lane gating via `scripts/ci/lanes.mjs`.
- `packages/db/prisma/schema.prisma:23-29` -- datasource. `packages/db/package.json` -- scripts.
- `scripts/run-maestro.mjs` per-flow hooks (:1754-1760); `scripts/lib/mobile-e2e-flow-state.mjs`
  (`mobileE2EFlowStateHooks` :396, shared reset :21); `packages/testing/src/factories/premium.factory.ts`
  `buildPremiumEntitlementCreateInput`; `scripts/maestro-flow-durations.json`.
- `apps/mobile/src/features/settings/settings-destination-screens.tsx:1421-1574` -- section,
  gallery and locked testIDs; reach via `maestro/subflows/open-profile-topic.yaml` (`premium`).

## Tasks & Acceptance

**Execution:**

- [ ] `.github/workflows/story65-acceptance.yml` -- push main (paths filter), cron, dispatch; matrix
      of four acceptance jobs; `android-notifications` job reusing the share-card runtime steps and
      `scripts/ci/story65-android.sh` -- AC1.
- [ ] `scripts/ci/story65-native-journeys.sh` (or `.mjs`) -- prepare, signin recipient, permission
      cases, tap cases, through `run-story65-native.mjs` -- AC1.
- [ ] `scripts/run-story65-native.mjs` -- tool resolution from env/PATH with named errors -- AC1.
- [ ] `.github/workflows/ios-native-jobs.yml`, `scripts/ci/ios-native-workflow.mjs` -- `ios-story65`
      job, nightly and dispatch -- AC1.
- [ ] `scripts/ci/dependency-audit.mjs`, `scripts/ci/dependency-audit-exceptions.json` -- gate;
      `package.json` overrides and lockfile for ws, tar, cross-spawn, deepmerge-ts where compatible --
      AC2.
- [ ] `pr-checks.yml` -- `dependency-audit` job (every PR, timeout ≤ 20) and `db-drift` job (lane
      gated on `packages/db/**` and its own files), both in the `tests` aggregator -- AC2, AC3.
- [ ] `schema.prisma` -- `shadowDatabaseUrl = env("SHADOW_DATABASE_URL")`;
      `packages/db/scripts/prepare-shadow-database.mjs`, `db:shadow:prepare` -- AC3.
- [ ] `scripts/lib/mobile-e2e-flow-state.mjs`, `maestro/premium-theme-gallery.yaml`,
      `maestro/premium-theme-locked.yaml`, durations file -- AC4.
- [ ] Ledger closures (L160, L249, L1184, L1399, L1482 and the spec lines that repeat them),
      sprint-status done, learning path Step 115.

**Acceptance Criteria:**

- Given the story head, when `story65-acceptance.yml` runs by dispatch, then four acceptance jobs
  and the Android journeys pass, and `ios-native.yml` dispatch runs the iOS journeys.
- Given the API and worker trees, when the PR runs, then `dependency-audit` passes with every
  remaining high or critical listed with its upstream fix.
- Given the migrations, when `db-drift` runs, then it reports no difference.
- Given a Maestro run, when the two premium flows run, then the entitled member sees
  `premium-theme-gallery` and the ordinary member sees `premium-theme-locked`.

## Implementation Notes

- AC1 runtime: CI reuses the Story 6.8 owned runtime (`prepare.mjs`, `auth.mjs`,
  `run-story68-native.mjs serve | metro | prebuild | build`). `story65-native-journeys.mjs
build-env` rewrites the prepared `public-build-env.json` to `STORY65_NATIVE_TEST_BUILD=1`
  before Metro starts, so Metro and the client are `com.couturecast.story65`; its `worker`
  command runs the community worker that publishes the comments `prepare` creates. The runner
  now reads the API origin from the build environment, Metro from `--metro`, the Auth proxy
  port from `auth-harness.json` and the Auth Admin key from `owned-env.json` (falling back to
  `.env.local`), and gains an `open` command for a freshly installed client.
- AC1 iOS: `ios-story65` is one `macos-26` job (Xcode 26.4+) that builds the Story 6.5 client
  and runs the journeys on its own simulator. iOS asks for permission once per install, so the
  denied and granted cases each reinstall (with a keychain reset); iOS cannot script revocation.
  `nativeBuildCommand` picks the Xcode scheme from the build environment.
- AC2: overrides `ws@8` ^8.23.1, `cross-spawn@7` ^7.1.2, `tar@7` ^7.5.24 (lockfile: ws 8.23.1,
  cross-spawn 7.1.2, tar 7.5.24). Recorded: 16 `tar` highs (every 7.x is affected; tar 8 or
  `@huggingface/transformers` 4 fixes) and `deepmerge-ts` GHSA-ggr8-5vv4-36mx (Prisma 7.10.1).
- AC3: verified on an isolated pg17: prepare twice, then `migrate diff` printed "No difference
  detected" (exit 0); a one-column schema mutant in a scratch copy exited 2.
- AC4: the gallery entitlement uses store `promotional`, honored by every API; a `test_store`
  row counts only under TEST_ENV local or preview, and a run can reuse an API started without
  it. The before hook upserts, so a retried attempt seeds again.

- Red proofs (TEA, 2026-12-01, isolated pg17, nothing in the shared tree):
  - Drift, schema mutant: `migrate diff --exit-code` against a scratch copy of schema.prisma with one
    added column on PremiumThemePreference exits 2 ("Added column tea_mutant"). Real schema: exit 0,
    "No difference detected".
  - Drift, unprepared shadow: a fresh database without `db:shadow:prepare` exits 1 with P3006,
    `schema "auth" does not exist`. The prepared shadow keeps `auth` after the diff.
  - Audit, API scope: exceptions copy without the deepmerge-ts entry exits 1 naming
    GHSA-ggr8-5vv4-36mx; a fake listed advisory exits 1 as stale. Real file: exit 0 (api 22
    advisories, worker 0 across 140 packages).
  - Audit, worker scope: a tree holding cross-spawn 7.0.3 exits 1 naming GHSA-3xgq-45jj-v275 (high)
    and GHSA-ghv9-86vm-4v8m (critical) under [community-worker].
  - Acceptance leg without RUN_STORY65_ACCEPTANCE: vitest exits 1 and the workflow's report check
    fails with "ran []; no test ran".
  - Maestro premium flows: not run locally (no emulator, disk floor). Each flow asserts the other
    branch's testID is absent, so the gallery flow run as the ordinary member fails on
    `premium-theme-gallery`; pr-mobile-e2e runs both on the PR.

- AC1 CI findings on the first device runs: the expired and unavailable notification fallback
  notice sits below the first Community card by the CC-7.11 D4 decision (nothing comes before
  Community's own first content), so `maestro/story65/community-notification-tap.yaml` scrolls to
  `deep-link-info-banner` before asserting it. The emulator clock offset was measured at about
  -150 ms, so clock drift was ruled out; the fixtures keep day offsets for clock independence.
  The flag-cache timeline lane measures the first unavailable answer at completion with the
  measured clock bound, and the retention lane waits for the outbox append (its own loop).

- Proof runs (2026-12-02):
  - Story 6.5 acceptance lanes green on the proof branch `diag/8-8-story65-proof` (a38f3b8a1):
    https://github.com/muratkeremozcan/couture-cast/actions/runs/46840027264. The branch was
    deleted after the merge; its CC-8.8 commits are in the merged head 910232ba3.
  - iOS native on 910232ba3:
    https://github.com/muratkeremozcan/couture-cast/actions/runs/46848384939. `ios-story65`
    failed: the denied-permission case passed, then the second sign-in (the reinstall for the
    granted case) failed at `signin-verify.yaml`. That flow carries the OTP, so its Maestro
    output stays private and the run published no cause. PR 347 reruns it in ios-native 46865093727.

## Plan Change Log

- Existing suites updated for the new jobs: `lanes.test.mjs` (db-drift lane),
  `coverage-shards.test.mjs` (aggregator needs), `share-card-native-services.test.mjs`
  (`ios-story65` launches four services) and `deployment-workflows.spec.ts` (17 Supabase jobs).

## Review Triage Log

Codex review of `93fb3d4a6` (`backlog-coord/8.8-review.md`), 2026-12-02.

| Finding                                     | Verdict   | Action                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| H1 shadow setup dials an unchecked address  | fix       | `resolveShadowConnection` builds one pg config from pg's own parser and the PG\* defaults, refuses a target that differs from the URL's host, port or database or is a socket; both connections use it. The setup SQL raises instead of replacing an `auth.jwt()` without `SHADOW_STUB_MARKER`. Proven on isolated pg17. |
| M1 credentials in messages                  | fix       | Messages print `shadowDestinationLabel` (host:port/database) only.                                                                                                                                                                                                                                                       |
| M2 exceptions cross scans                   | fix       | Every exception carries `scope` (`api` or `community-worker`); verdict and staleness key on scope, package and advisory.                                                                                                                                                                                                 |
| M3 incomplete API scan accepted             | fix       | `assertAuditRunCompleted` rejects a signal, an exit other than 0 or 1, and offline npm; `npmAuditFindings` throws on a `via` with no entry. `--api-audit-json` and `--worker-advisories-json` drive each scan offline.                                                                                                   |
| M4 multi-device runs skip the gallery hooks | fix       | `canonicalFlowPath` names every CLI flow and every hook lookup; `FLOW_STATE_HOOKED_FLOWS` (premium pair included) run serially on the first device through `partitionParallelSuiteFlows`.                                                                                                                                |
| M5 locked flow accepts signed-out           | fix (TEA) | Signed-in body testID and flow assertion.                                                                                                                                                                                                                                                                                |
| M6 background case can run foreground       | fix       | The runner backgrounds the app after scheduling and `androidLifecycleHolds` (from `resumedActivityPackage`) must hold before every Android tap.                                                                                                                                                                          |
| M7 iOS binding needs hosted registration    | fix       | The isolated Story 6.5 iOS debug build binds `story65LocalPushTokenValue(installationId)` (`apps/mobile/src/lib/native-notification-local-token.ts`); the OS prompt and `simctl push` stay real.                                                                                                                         |
| L1 raw native uploads                       | fix       | `story65-native-journeys.mjs evidence` selects the case JSON only, `native-ios-app-secret-scan.mjs` runs on it before the upload, and the Supabase start log is shown without credential lines, never uploaded.                                                                                                          |
| L2 path filter misses inputs                | fix       | `scripts/**` and `.github/supabase-ci-ports.env` wake the workflow.                                                                                                                                                                                                                                                      |
| L3 gate tests                               | TEA       | Wrapper, report check and aggregator cases.                                                                                                                                                                                                                                                                              |
| L4 API scan includes dev-only packages      | fix       | `apiProductionInventory(lockfile)` walks production edges from `apps/api`; `withinInventory` holds npm's findings to it.                                                                                                                                                                                                 |
| L5 final teardown strands premium rows      | fix       | `removeMobileE2EPremiumRows` runs before the replication role change.                                                                                                                                                                                                                                                    |

## Design Notes

Decisions (owner delegated: safest product-and-privacy choice, recorded here):

1. Main, nightly, dispatch: the Android journeys and acceptance suites run on main through a path
   filter, nightly and on dispatch. The iOS journeys need macOS, which the owner rule keeps off pull
   requests and pushes to main, so they run in `ios-native.yml` nightly and on dispatch. No PR job
   is added for AC1, so the 20-minute PR budget is untouched.
2. CC-6.15e prerequisite: the API workspace and the pruned worker tree hold no Expo package, so the
   scan does not wait on the Expo majors. The root tree with the mobile app stays out of the gate.
3. Worker scan source: the prune output's installed `package.json` files, sent to the npm bulk
   advisory endpoint, so both scans read the same advisory database. A Docker image build is not
   needed: the prune script is the step the Dockerfile runs.
4. Premium identity: per-flow entitlement on the run's own member, chosen over a second identity
   because the bundle bakes one token per device and the API checks entitlement per request; the
   section refetches on entry.

## Verification

**Commands:**

- `node --test scripts/ci/*.test.mjs` for the suites listed in `node-test-suites.json` that read
  changed files -- expected: pass.
- `node scripts/ci/dependency-audit.mjs` -- expected: exit 0 with exceptions printed.
- `SHADOW_DATABASE_URL=<isolated pg17>/cc_shadow npm run db:shadow:prepare -w @couture/db` then the
  diff command -- expected: "No difference detected", exit 0.
- tsc in every touched workspace; CI dispatch of `story65-acceptance.yml` and `ios-native.yml`.
