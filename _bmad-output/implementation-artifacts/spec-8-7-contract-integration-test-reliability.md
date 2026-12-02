---
title: 'Story CC-8.7: Contract and integration test reliability'
type: chore
ticket: '8-7-contract-integration-test-reliability'
created: '2026-12-01'
status: done
baseline_revision: 'd76888103a868af9cc3a65cd27a8fa9691f3c439'
route: full
route_source: auto
risk: medium
review: thorough
review_source: pinned
lenses_ran:
  - 'codex-full-review-with-codex-security'
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/implementation-artifacts/epic-8-context.md'
  - '../backlog-coord/8.7-test-plan.md'
---

<frozen-after-approval reason="human-owned intent: do not modify unless human renegotiates">

## Intent

**Problem:** Two test tiers can lie. Pact provider verification flakes about 3 runs in 42 on
Linux, and the consumer suite hides a mock-server race behind `retry: 1` (ledger L95, L584-680).
In `apps/api/integration`, 28 files probe their schema and quietly `context.skip()` every test
when a table or column is missing, so an unmigrated database reports green (L400). Four more
helpers are copied per file: the premium bootstrap and guard override (L154), the locale-parity
scaffolding (L146) and an inline `contrastRatio` (L238).

**Approach:** Pin `@pact-foundation/pact` 17.1.4, give every consumer interaction its own
OS-assigned port from a process-wide allocator that never repeats a port, drop the retry, and
prove the provider with 42 consecutive Linux runs in Actions. Replace the per-file probes with
one schema gate that fails by default and skips only under one exact opt-out. Move the premium
bootstrap, locale-parity scaffolding and `rgb()` contrast maths into one shared helper each.

## Boundaries & Constraints

**Always:** The gate fails the suite on any probe error (missing table or column, connection
refused, Redis down) unless `INTEGRATION_SCHEMA_OPTIONAL` is exactly `true`; with it set, each
test skips with a reason naming the label and the missing objects. Error text redacts the
database password. `integration/global-setup.ts` keeps tolerating an unreachable database so
`vitest run src` needs no database. Existing test ids and assertions are kept or made stricter.

**Never:** No workflow sets the opt-out. No change to production code paths, Vercel, Supabase
or the pact broker. No consumer `retry`. The browser-run luminance copies in
`app-shell.ts` and `painted-contrast.ts` stay (they execute in the page and the ledger does not
name them). CI coverage gaps belong to CC-8.8; test-data hygiene to CC-8.6.

## Decisions

1. **Pact version.** 17.1.4, the latest 17.x (AC1 allows 17.1.2 or later). Its only breaking
   change drops Node 20; the repo runs Node 24. 17.0.0 fixes the verifier `beforeEach`/`afterEach`
   desync (#1865), the likely provider-flake cause. No upstream consumer port fix exists, so the
   allocator ships.
2. **Ports.** `allocateDistinctPort()` binds `127.0.0.1:0`, reads the port, closes, and retries
   when the OS returns a port this process already handed out. A `beforeEach` registered by
   `createConsumerPact()` writes that port into the PactV4 options object, which `executeTest`
   reads per interaction.
3. **Provider evidence.** `contract-testing.yml` gets a `workflow_dispatch` input
   `provider_runs` (default `1`). A dispatch with `42` loops provider verification and stops at
   the first failure. The run id goes into this spec.
4. **Opt-out.** One env var, `INTEGRATION_SCHEMA_OPTIONAL`, exact `true` only, documented in
   `development-guide.md`. Default is fail in CI and locally. No workflow sets it; a static spec
   pins that.
5. **Gate scope.** Every `requireSchema`/`probeSchema`/`schemaReady` copy, plus the probe-only
   skips in `photo-ai-consent`, `weather-alert-cooldown`, `community-moderation-crash-recovery`
   and the Redis skip in `community-worker-heartbeat`. Env-gated `runIf`/`describe.skip` lanes
   and `packages/db/test/community-schema.spec.ts` (Supabase-only `storage` schema, absent on
   pg17 by design) stay, each listed with its reason in the guard allowlist.
6. **Contrast.** `@couture/utils` gains `contrastRatioRgb(a, b)` over 0-255 channel triples;
   hex `contrastRatio` delegates to it. The Playwright adapter parses `rgb()` and calls it with
   no hex round trip, so fractional channels are no longer rounded. The hardening spec imports
   the adapter.
7. **Locale parity.** Harness at `packages/utils/src/testing/locale-parity.ts`, exported as
   `@couture/utils/testing/locale-parity` (not from the package index, so it never reaches an
   app bundle). Every web and mobile `*-locales.spec.ts` carrying a flatten, placeholder or
   catalog-map copy moves to it; per-app catalog maps live in
   `apps/{web,mobile}/src/i18n/testing/locale-catalogs.ts`.
8. **Scarf.** Pact 17 adds `@scarf/scarf` download analytics. Root `package.json` sets
   `scarfSettings.enabled: false` so installs report nothing.
9. **Unset opt-in lanes (AC 5, coordinator 2026-12-01).** `WEATHER_REAL_DB_INTEGRATION` is set
   by no workflow, so `weather.integration.spec.ts` real-database tests never ran. Set it at
   workflow level in `pr-checks.yml` beside `LOCATION_PREFERENCES_REAL_DB_INTEGRATION` and fix
   whatever those tests surface. Audit result: every other opt-in lane is set by a workflow, is
   CC-8.8's (`RUN_STORY65_ACCEPTANCE`), or is a release-only model or licensed-corpus command.
10. **CC-8.3 specs after the rebase (2026-12-02).** CC-8.3 merged first with four integration
    specs outside the gate and a second opt-out, `INTEGRATION_SKIP_REDIS=1`
    (`helpers/redis-opt-out.ts`). AC3 allows one opt-out, so `community-feed-keyset`,
    `community-admin-retry` and `queue-health` now probe PostgreSQL and Redis through
    `createSchemaGate`, the leftover `requireSchema` call in `community-feed-query-plan` uses
    `schema.check`, and `redis-opt-out.ts` is deleted. A failed Redis probe still fails the suite
    and names the host and port; `INTEGRATION_SCHEMA_OPTIONAL=true` is the only way to skip it.
    The two queue-health outage cases drive a local refused or silent port and carry the
    no-database marker.
11. **CC-8.4 specs after the second rebase (2026-12-02).** CC-8.4 (2fda6ced4) merged
    `commerce-affiliate-validation` with a private schema probe and `wardrobe-maintenance-lock`
    with a private Redis skip, and new `requireSchema` calls in the offers and clicks suites.
    All four now use `createSchemaGate`; the wardrobe lock probe is bounded at 5 s like the
    CC-8.3 Redis probes, and 8.4-INT-063 carries the no-database marker. The offers, clicks,
    offers-query-plan and palette-advisor probes also name `AffiliateOfferHealth` and
    `CommercePartnerHealth`, since the shared catalog query reads them. This branch adds no
    migration, so nothing reorders after 20261201130000_add_affiliate_catalog_health.

## I/O & Edge-Case Matrix

| Scenario                          | State                          | Expected                                       |
| --------------------------------- | ------------------------------ | ---------------------------------------------- |
| Migrated DB                       | all tables and columns present | tests run                                      |
| Missing table, no opt-out         | relation absent                | `beforeAll` throws naming tables, redacted URL |
| DB unreachable, no opt-out        | connection refused             | same failure                                   |
| Opt-out `true`                    | any probe error                | every test skips with reason                   |
| Opt-out `1`, `yes`, `TRUE`, empty | any probe error                | fails as without opt-out                       |
| 500 allocations, one process      | allocator                      | 500 distinct bindable ports                    |

</frozen-after-approval>

## Code Map

- `package.json`, `package-lock.json` -- pact 17.1.4 pin (done), `scarfSettings`.
- `pact/http/vitest.consumer.config.mts` -- remove `retry: 1` and its comment.
- `pact/http/consumer/support/distinct-port.ts` (new) -- `allocateDistinctPort`,
  `createConsumerPact({ consumer })`.
- `pact/http/consumer/web-api-client.pacttest.ts:244`, `mobile-api-client.pacttest.ts:220` --
  use `createConsumerPact`.
- `.github/workflows/contract-testing.yml` -- `provider_runs` dispatch input and loop.
- `apps/api/integration/helpers/schema-gate.ts` (new) -- `integrationDatabaseUrl()`,
  `isSchemaOptional(env)`, `createSchemaGate(label)` returning `{ probeTables(prisma, tables,
columns?), probeWith(label, fn), check(context) }`. `check` returns `true` when ready, skips
  under the opt-out, throws otherwise (also when no probe ran).
- 28 `apps/api/integration/*.spec.ts` files listed in the TEA census -- delete local
  `databaseUrl`/`schemaReady`/`probeSchema`/`requireSchema`; `if (!requireSchema(context)) return`
  becomes `if (!schema.check(context)) return`; cleanup-hook `if (!schemaReady) return` becomes
  `if (!schema.ready) return`.
- `apps/api/integration/integration-schema-required.spec.ts` -- TEA rewrites or retires.
- `apps/api/integration/helpers/premium-auth.ts` (new) -- `premiumTestToken(userId)`,
  `premiumTestGuardOverride()`; used by `premium-{stripe-rail,subscription,revenuecat-webhook,
theme}`.
- `packages/utils/src/contrast.ts` -- `contrastRatioRgb`; `playwright/support/helpers/
accessibility.ts:80-121` adapter; `playwright/tests/accessibility-hardening.spec.ts:155-170`
  inline copy deleted.
- `packages/utils/src/testing/locale-parity.ts` (new), `packages/utils/package.json` exports,
  `apps/mobile/vitest.config.ts` alias `^@couture\/utils\/testing\/(.*)$`.
- `_bmad-output/project-knowledge/development-guide.md:308` -- opt-out documented.

## Tasks & Acceptance

**Execution:**

- [x] `package.json` -- pin pact 17.1.4 -- AC1.
- [x] `pact/http/consumer/support/distinct-port.ts` + two consumer files + consumer config -- ports,
      no retry -- AC2.
- [x] `.github/workflows/contract-testing.yml` -- `provider_runs` input -- AC1 evidence.
- [x] `apps/api/integration/helpers/schema-gate.ts` + 28 suites + dev guide -- AC3.
- [x] `apps/api/integration/helpers/premium-auth.ts` + four premium suites -- AC4.
- [x] `packages/utils/src/contrast.ts` + Playwright adapter + hardening spec -- AC4.
- [x] `packages/utils/src/testing/locale-parity.ts` + catalog modules + locale specs -- AC4.
- [x] `.github/workflows/pr-checks.yml` -- `WEATHER_REAL_DB_INTEGRATION: 'true'`; fix what
      `apps/api/integration/weather.integration.spec.ts` surfaces -- AC5.
- [x] Ledger L95, L584, L400, L154, L146, L238 closed with the PR number; sprint-status done;
      learning path Step 110.

**Acceptance Criteria:**

- Given pact 17.1.4, when `provider_runs=42` runs on ubuntu, then 0 runs fail with "request was
  expected but not received".
- Given the consumer suites, when `npm run test:pact` runs, then each interaction gets a distinct
  port, no retry is configured, and the determinism check passes.
- Given an unmigrated pg17 database, when an integration suite runs without the opt-out, then it
  fails; with `INTEGRATION_SCHEMA_OPTIONAL=true` it reports skipped.
- Given the PR coverage shards, when they run, then the weather real-database tests run and pass.
- Given the tree at merge, when the TEA guards run, then no file defines `requireSchema`,
  `probeSchema`, `schemaReady`, a `premium-test:` parser, a locale `flatten`/placeholder copy or
  a second `contrastRatio` maths body.

## Implementation Notes

- **Pact.** `createConsumerPact` passes `host: 127.0.0.1` explicitly (the old default). Its
  `beforeEach` binds a pool of four never-reused ports and keeps each listener bound;
  `addInteraction()` closes the next listener synchronously and hands its port to `executeTest`,
  which binds the mock server in the same synchronous chain. `afterEach` closes untaken
  listeners. `pendingPorts()` is a read-only view of the pool for the unit spec. Pact 17 types `buildVerifierOptions`' `stateHandlers` as
  `StateHandlers & MessageStateHandlers`; `pact/http/provider/state-handlers.ts` now types its map
  as the plain function form, which every handler already was. The consumer config also includes
  `pact/http/consumer/**/*.spec.ts` for the allocator spec. `provider-repeat` in
  `contract-testing.yml` runs only on a dispatch with `provider_runs` above 1: `npm run test:pact`
  once, then per iteration: delete `./pacts`, run the consumer suite, compare each pact file's
  normalized hash with iteration 1 (`check-pact-determinism.sh --hashes`), run provider
  verification. It rejects a `provider_runs` that is not a whole number of at least 2, stops at
  the first failure with the iteration number, and the summary states completed iterations. Run id: pending the first dispatch after push.
- **Schema gate.** `probeTables` probes `SELECT 1 FROM "T"` per table and `SELECT "c" FROM "T"`
  per column through `$queryRawUnsafe` with identifiers checked against `^[A-Za-z_]\w*$`. A
  "does not exist" error records the object and continues; any other error (refused
  connection) records it and stops. Without the opt-out the probe rejects in `beforeAll`; with it
  the probe resolves `false`, `ready` stays false and `check` skips with the reason. Cleanup
  hooks stay behind `schema.ready`, so an unset id never reaches a `deleteMany`. Diagnostics name
  the database as `host:port/database` only, and URLs inside probe errors get the same form. A
  `probeTables` call with no tables and no columns rejects. Redis
  (`community-worker-heartbeat`) and the isolated database in `photo-ai-consent` go through
  `probeWith`. `weather-alert-cooldown`'s `afterEach` now returns when the gate is not ready.
- **Premium auth.** Five callers: the four premium suites plus
  `complimentary-access-premium.integration.spec.ts` (TEA census). Literal
  `Bearer premium-test:` headers became `premiumTestToken(id)`.
- **Locale parity.** 39 locale specs moved (20 web, 19 mobile). `flattenCatalog` throws on a
  non-string leaf, naming its dotted path. Placeholder tokens are the raw inner text of every
  `{{...}}`; the shell and share-card specs that compared order use
  `placeholderMismatches(..., { ordered: true })` or `placeholderTokensInOrder`. `@couture/utils/testing/*` has a tsconfig path in web and mobile and a
  mobile Vitest alias; web resolves the package export from `dist`.
- **Weather lane.** `WEATHER_REAL_DB_INTEGRATION: 'true'` sits beside the location flag. The one
  real-database test now opens Prisma on `integrationDatabaseUrl()` (it used the bare
  `DATABASE_URL`) and keys its rows with `randomUUID()`.
- **Docs.** `vitest.config.ts` and `global-setup.ts` comments no longer say suites skip
  themselves. Ledger lines carry `PR #342`.

## Plan Change Log

- 2026-12-02: rebased on CC-8.3 (ab1fcc8c6); Decision 10 folds its Redis opt-out into the gate.
- 2026-12-02: rebased on CC-8.4 (2fda6ced4); Decision 11 gates its new integration suites.

## Review Triage Log

**Pass 1 (Codex full review plus Codex Security, `backlog-coord/8.7-review.md`, 2026-12-01).**
Builder self-review before it: 8 consumer interaction functions run 2 to 4 `executeTest` calls
in one test, so one port per test reused a port across mock servers; fixed with a four-port pool
taken per `addInteraction` (TEA UNIT-006b). Codex verdicts: 0 high, 5 medium, 5 low, 0 false.
All ten route to patch in this PR (nothing deferred).

| #   | Verdict | Route       | Evidence and action                                                                                                                    |
| --- | ------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | medium  | patch       | `6.2-INT-030` asserted `schema.ready` directly, red under the opt-out; now gated by `check`.                                           |
| 2   | medium  | patch       | Feed query-plan migrated before probing; connectivity now goes through `probeWith` first.                                              |
| 3   | medium  | patch       | Cooldown probe saw only `EventEnvelope`; now probes the cooldown migration's table and column, teardown disconnects in `finally`.      |
| 4   | medium  | patch       | `String(child)` coerced null and numbers into passing values; non-string leaves now throw.                                             |
| 5   | medium  | patch       | Matcher dropped whitespace, punctuation and order rules of shell and share-card specs; any brace token plus an ordered variant.        |
| 6   | low     | patch       | Query-string credentials survived redaction; diagnostics show host, port and database only.                                            |
| 7   | low     | patch       | Empty probe certified readiness with no SQL; now a programming error.                                                                  |
| 8   | low     | patch (TEA) | Guard counted one gate call per file; now per gated callback.                                                                          |
| 9   | low     | patch       | Pool released ports at `beforeEach`; listeners now stay bound until `addInteraction` takes the port.                                   |
| 10  | low     | patch       | Repeat iterations merged into a stale `./pacts`; each iteration regenerates and matches iteration 1's hashes; integer input validated. |

## Verification

**Run constraints (shared worktree with TEA):** never `git stash`, `git checkout -- <file>`,
`git reset`, `git add` or `git commit`. Never touch the default database on 127.0.0.1:54322:
every DB, API integration or Playwright run exports an isolated `DATABASE_URL` and
`INTEGRATION_TEST_DATABASE_URL` from `node scripts/integration-postgres.mjs start --name cc87-builder-pg17 --port 54387` (TEA uses its own name and port; check `docker ps` first, then apply migrations with `node scripts/prisma-migrate-deploy.mjs`) plus
`PLAYWRIGHT_SKIP_DB_RESET=true`; in apps/api run `npx vitest run src` or explicit integration
paths, never bare `vitest`. Use `npx tsc`/`npx vitest` directly, not `npm run typecheck`. TEA
(another session) writes the new guard and unit specs named in `../backlog-coord/8.7-test-plan.md`
and owns `integration-schema-required.spec.ts`; do not create or edit those files. Run
`/bmad-tea` guidance only if editing an existing test's assertions changes what it checks.

**Evidence so far (TEA, 2026-12-01):**

- AC3: 21 migrated non-premium suites 228/228 green under `CI=true` on isolated migrated pg17,
  0 skipped. Against an empty unmigrated database `planner` and `palette-advisor` fail in
  `beforeAll` (exit 1, redacted URL); with `INTEGRATION_SCHEMA_OPTIONAL=true` exit 0, 33/33
  skipped with the reason.
- AC2: the story 5.5 stress recipe (12 busy cores, retry off) passed 10/10 on 17.1.4 and also
  10/10 on a 16.4.0 control. Local stress no longer reproduces the race, so it gives no
  before/after. The `provider_runs=42` Linux dispatch, which runs the consumer suite and then
  provider verification in every iteration, is the evidence for AC1 and AC2.
- AC1/AC2 result: Contract testing dispatch run 46789424715 on 0bbd7784 with `provider_runs=42`
  finished "Completed 42 of 42 consumer and provider iterations" with no port collision, no
  request-not-found and no pact hash drift between iterations.
- The 120-minute `provider-repeat` job is dispatch-only, so `scripts/ci/pr-job-ceilings.test.mjs`
  counts a `github.event_name == 'workflow_dispatch'` condition with no `||` as skipped on pull
  requests and pins `contract-testing.yml:provider-repeat` in the skipped set.
- Run 46789424715 covers 0bbd7784 only. The rebase on CC-8.3 (ab1fcc8c6) changed the Pact
  provider harness, API contracts and generated api-client, so a new 42-run dispatch on the
  rebased head 1097ddc2, run 46810021124, is the AC1/AC2 evidence for the final code. Result:
  success, "Completed 42 of 42 consumer and provider iterations", with no "expected but not
  received" line.
- The second rebase on CC-8.4 (2fda6ced4) changed the commerce contract and generated
  api-client, so run 46810021124 covers 1097ddc2 only. A third 42-run dispatch, run 46845766645
  on 87367fad, is the AC1/AC2 evidence for the final head; its result is recorded in a PR #342
  comment so recording it does not restart CI.
- After 87367fad the branch changes only `apps/api/integration` probes and this spec, outside the
  Pact consumer, provider and workflow path, so run 46845766645 covers the final head.

**Commands:**

- `npm run test:pact` -- consumer determinism and provider pass.
- `cd apps/api && npx vitest run src integration/<touched>` on isolated pg17
  (`scripts/integration-postgres.mjs`), `PLAYWRIGHT_SKIP_DB_RESET=true` -- green.
- `npx vitest run` for `packages/utils`, web and mobile locale specs -- green.
- `tsc --noEmit` in apps/api, apps/web, apps/mobile, packages/utils, playwright, pact -- 0 new errors.
