---
title: 'Story CC-8.6: Test data hygiene'
type: chore
ticket: '8-6-test-data-hygiene'
created: '2026-12-01'
status: done
baseline_revision: 'd76888103a868af9cc3a65cd27a8fa9691f3c439'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran:
  - 'codex-full-review-with-codex-security'
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/implementation-artifacts/epic-8-context.md'
  - '_bmad-output/implementation-artifacts/deferred-work.md'
---

<frozen-after-approval reason="human-owned intent: do not modify unless human renegotiates">

## Intent

**Problem:** Test runs mint accounts under nine email domains (`@example.com`, `@example.test`,
`@synthetic.test`, `@k6.couturecast.test`, `@sponsorship.test`, `@cc68.test`, `@erasure.test`,
`@couture-cast.test`, a faker domain), so nothing can find or collect them, and the account table
grows by about 38 rows per gate run. The three commerce affiliate integration specs count rows in
shared tables, so two concurrent runs against one database fail each other.

**Approach:** Every ephemeral account moves to `@synthetic.test` with its existing prefix kept as
the sub-tier label; the seed and durable fixtures stay `@example.com`. One local-only repository
sweep deletes namespace accounts with their rows, storage objects and Supabase Auth users. The
commerce specs scope their assertions to per-run ids, and the dev-guide "one at a time" note goes.

## Boundaries & Constraints

**Always:** The sweep refuses before opening any connection unless every target host is
loopback. Seed accounts, their posts and objects are never touched. Retained history
(ModerationDecision, ModerationEvent, CommunityPostReport, CommunityCommentAudit, BillingEvent,
ModerationErasureRequest) keeps its SET NULL behaviour and is never deleted. Output carries
counts and account ids, never email addresses or connection strings.

**Never:** No schema or migration change. No production, preview or hosted run of the sweep; the
production synthetic member (`synthetic-prod-member@example.com`, CC-8.1) is out of reach. No
change to signup validation or Supabase auth config. Pact port and `requireSchema` work belongs
to CC-8.7; Story 6.5 CI lanes belong to CC-8.8.

## Decisions

Owner delegated every choice (RULES, 2026-12-01); each is the safest product-and-privacy option.

1. **Namespace match.** Exact domain `synthetic.test`, case-insensitive, the text after the only
   `@`. No subdomains, no `LIKE`. One TS implementation (`isSyntheticEmail`) and one SQL
   predicate `lower(split_part(email,'@',2)) = 'synthetic.test' AND email NOT LIKE '%@%@%'`
   built from the same constant in the sweep.
2. **Sub-tier labels.** Existing prefixes stay as the local part (`community-e2e-`,
   `mobile-e2e-`, `story65-real-`, `test-store-`, `preview-probe-`, `sweep-`, ...). Tiers without
   one get one: `fx-` for the `@couture/testing` factory, `k6-` for k6.
3. **Durable exemptions.** Stay `@example.com`: every seed address
   (`packages/db/prisma/seeds/**`), `synthetic-prod-member@example.com` (hosted, CC-8.1),
   `tester@example.com` (Playwright `AUTH_USERNAME` default), and fixed addresses a spec uses to
   test email handling itself (`auth-signup-email-case` keeps its case variants, moved to the
   namespace domain in mixed case).
4. **Local-only guard.** Allowed hosts: `localhost`, `127.0.0.1`, `::1`, for `DATABASE_URL` and
   `SUPABASE_URL`. Refused: any other or empty host, a `host`/`hostaddr` query parameter, a set
   non-loopback `PGHOST`/`PGHOSTADDR`, an unparseable URL. `--apply` with storage work and no
   local `SUPABASE_URL` plus `SUPABASE_SERVICE_ROLE_KEY` exits non-zero; `--no-storage` is the
   only way past it (CI pg17 lane).
5. **Order.** Plan, then storage objects, then app rows in one transaction under the privacy
   guards, then Auth users. Objects go first so a failed run is rerunnable: rows still name them.
6. **Grace window.** Accounts created in the last 60 minutes are skipped unless
   `--include-recent`, so a sweep never pulls accounts from a live run.
7. **Auth users.** `auth.users` rows in the namespace are deleted by SQL when the table exists
   (local Supabase); absent (CI pg17), the sweep says so and continues. `User.id` and the Auth
   id are unrelated, so the match is by email.
8. **Concurrency proof.** A CI step in the API integration job runs the three commerce specs as
   two concurrent processes on one database. TEA owns it.
9. **AC3 scoping per spec.** Reproduced first on an isolated pg17: two concurrent runs of the
   three specs went red in 10 of 10 rounds (clicks: the `affiliate_cta_clicked` count read by
   event type and time; offers: `findBestOffer` selected the other run's `accessory`/`outerwear`
   and `*` rows). Clicks: every telemetry read and delete is scoped to the run's partner slug
   (`properties.partner_id`), which also stops one run deleting the other's events. Offers: the
   selection reads every catalog row in the database by design, so no prefix can scope it, and a
   per-run schema is not available (migrating a second schema collides on the shared
   `private.*` functions). Each offers test instead seeds and selects inside its own transaction
   that is rolled back, so neither run can see the other's rows; committed seed and sibling-file
   rows stay out by garment category as before. Webhook: already scoped to its partner and
   namespace; unchanged. After: 10 of 10 concurrent rounds green, 1120 of 1120 tests, no residue.

## I/O & Edge-Case Matrix

| Scenario       | Input / State                                          | Expected Output / Behavior                                                                    | Error Handling          |
| -------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ----------------------- |
| Dry run        | default flags                                          | prints plan per table and bucket, writes nothing                                              | exit 0                  |
| Apply          | `--apply`, local DB and Supabase                       | namespace accounts older than 60 min, their rows, objects and Auth users gone; seed unchanged | exit 0                  |
| Hosted DB      | `DATABASE_URL` host `db.x.supabase.co`                 | refuses, names the variable                                                                   | exit 1, no connection   |
| Storage fails  | remove returns error                                   | no row deleted                                                                                | exit 1; rerun completes |
| No auth schema | CI pg17                                                | rows swept, Auth step reported skipped                                                        | exit 0                  |
| Look-alike     | `a@sub.synthetic.test`, `a@synthetic.test.example.com` | untouched                                                                                     | none                    |
| Rerun          | after a clean apply                                    | no-op                                                                                         | exit 0                  |

</frozen-after-approval>

## Code Map

- `packages/testing/src/synthetic-account.ts` (new) -- `SYNTHETIC_EMAIL_DOMAIN`,
  `syntheticEmail(label)`, `isSyntheticEmail(email)`; exported from `packages/testing/src/index.ts`.
- `packages/testing/src/factories/user.factory.ts:102` -- `@example.test` to `fx-<uuid>@synthetic.test` (~87 call sites follow).
- `scripts/lib/synthetic-account-sweep.mjs` (new) -- guard, planner, executor; injectable `db`
  (pg client) and `storage`. Reuse `isLoopbackHost` from `scripts/e2e-real-session/harness.mjs:122`.
- `scripts/sweep-synthetic-accounts.mjs` (new) + root `db:sweep-synthetic` -- CLI over the lib, `pg` + `@supabase/supabase-js` (root deps).
- Row order inside the transaction (facts from the migrations): `SELECT community_privacy_guards(members, posts, true)` with members = namespace ids plus teens of their guardian consents, posts = their posts plus posts they commented on (mirror `apps/api/integration/helpers/privacy-guards.ts` `memberSubjects`); then delete RESTRICT children: `CommunityPostSponsorship` (created_by/ended_by), `OutfitRecommendation`, `PaletteInsights`, `GarmentItem`, `GuardianInvitation` (teen), `GuardianConsent` (guardian or teen), `UserProfile`, `ComfortPreferences`, `WardrobeObjectDeletion` rows for swept paths; `AuditLog` under `SET LOCAL session_replication_role='replica'` in a savepoint, then `RESET`; then `DELETE FROM "User"` (cascades the rest; User trigger calls `community_forget_subject`). Never delete `CommunityCommentReport` rows (audit append-only).
- Storage: `wardrobe-images` by listing `wardrobe/<uid>/`, `staging/<uid>/`, `held/<uid>/` recursively; `community-images` only from `LookbookPost.image_object_path` of namespace-owned posts (report and moderation copies point at seed images).
- Tier helpers: `playwright/support/helpers/{api-test.ts:145,159, community-session.ts:179, commerce-session.ts:58, location-session.ts:64, wardrobe-onboarding-session.ts:60, community-real-session.ts:102}`, `playwright/support/helpers/factories/user.ts` (dead faker file, delete), `k6/helpers/config.ts:194`, `scripts/run-maestro.mjs:2195`, `scripts/lib/{test-store-api.mjs:54, guest-preview-conversion.mjs:80, google-native-flows.mjs:194}`, `scripts/probe-community-preview.mjs:162`, `scripts/run-story65-native.mjs:211`, `scripts/e2e-share-card/prepare.mjs`, `scripts/e2e-real-session/harness.mjs` (`REAL_SESSION_EMAIL`), `scripts/community-screening-canary.mjs:563`.
- Email matchers move with the emails: `scripts/e2e-real-session/harness.mjs:63`, `scripts/e2e-share-card/cleanup.mjs:24`, `scripts/lib/guest-preview-conversion.mjs:77`. Privacy scrubbers `scripts/lib/share-card-audit-screens.mjs:49` and `scripts/e2e-share-card/public-evidence.mjs:359` must also match `@synthetic.test` (old domains kept) or emails leak into evidence.
- Full census: `/Users/murat/opensource/cc/backlog-coord/8.6-census.md` and `8.6-tea-census-notes.md`.
- `_bmad-output/project-knowledge/development-guide.md:319-329` -- replace the paragraph.

## Tasks & Acceptance

**Execution:**

- [x] `packages/testing/src/synthetic-account.ts` + index export -- namespace module.
- [x] `packages/testing/src/factories/user.factory.ts` -- factory email to namespace.
- [x] Tier helpers and runner scripts (Code Map) -- converge onto `@synthetic.test`, keep prefixes.
- [x] `scripts/lib/synthetic-account-sweep.mjs`, `scripts/sweep-synthetic-accounts.mjs`, `package.json` -- sweep.
- [x] `development-guide.md` -- note out, one line on per-run scoping and the sweep in.
- [ ] TEA: spec email literals, commerce spec scoping, census/guard/sweep tests, CI concurrency step.
- [x] `deferred-work.md` L315, L931, L1108 entries -- mark closed with PR number; sprint-status done; learning path Step 109.

**Acceptance Criteria:**

- Given API integration, Playwright, Maestro and k6 runs, when they create accounts, then every ephemeral account uses `@synthetic.test` with its prefix as label, the seed keeps `@example.com`, and no test uses a random email domain.
- Given a database with seed and ephemeral accounts, when the sweep runs with `--apply`, then it deletes every namespace account with the rows and storage objects it owns, leaves seed accounts and their posts untouched, and refuses a non-local database.
- Given two concurrent local runs of the commerce affiliate offer, click and webhook integration specs against one database, when both finish, then both pass, and the "run one at a time" note is gone from the development guide.

## Implementation Notes

Working rules for this shared worktree (TEA works in it at the same time):

- Builder scope only: the namespace module, the factory, tier helpers and runner scripts, email
  matchers and privacy scrubbers, the sweep lib + CLI + npm script, the development guide. TEA
  owns every `*.spec.ts`, `*.test.mjs`, `*.test.ts`, `playwright/tests/**`, the three
  `commerce-affiliate-*` integration specs and CI workflow edits: do not edit those files. A
  spec-file email literal that must move is TEA's; list it in the report.
- Never `git stash`, `git checkout -- <file>`, `git reset`, `git add` or `git commit`. No mutant
  files. No `npm ci` / `npm install`.
- Any DB run: isolated `DATABASE_URL` and `INTEGRATION_TEST_DATABASE_URL` from
  `node scripts/integration-postgres.mjs` (pg17), `PLAYWRIGHT_SKIP_DB_RESET=true`. Never
  127.0.0.1:54322. In `apps/api` use `vitest run src` or a named integration file, never bare
  `vitest`. No Playwright runs.
- Typecheck with `npm exec tsc` per workspace, not `npm run typecheck` (it rebuilds shared dist).
- The sweep lib exports pure functions (`assertLocalTargets`, `planSweep`, `executeSweep` or
  similar) taking injected `db` (a `pg` client-like `{ query }`) and `storage`
  (`{ list(bucket, prefix), remove(bucket, paths) }`) so TEA's unit and integration tests drive
  it; a `.d.mts` beside it like other `scripts/lib` modules.

## Plan Change Log

- 2026-12-01 (builder): the SQL predicate also requires a non-empty local part
  (`split_part(email,'@',1) <> ''`) so it agrees with `isSyntheticEmail` on `@synthetic.test`.
- 2026-12-01 (builder): `scripts/lib/synthetic-account.mjs` (+ `.d.mts`) carries the same
  `SYNTHETIC_EMAIL_DOMAIN` and a `syntheticEmail` builder for the Node runners and the Playwright
  helpers, which import it the way they import other `scripts/lib` modules; the sweep builds its
  SQL predicate from it. No runner script depends on a built `@couture/testing` dist.
- 2026-12-01 (builder): `PushToken` (RESTRICT on User) is not deleted by the sweep; the User
  delete trigger's `community_forget_subject` removes it. The guard subjects also include posts
  the members reacted to (superset of `memberSubjects`).
- 2026-12-01 (builder, superseded by review High 1 below): community objects named by retained
  history were kept.
- 2026-12-01 (builder, narrowed by review Medium 4 below): `db:sweep-synthetic` runs with
  `TEST_ENV=local` and fills a missing `DATABASE_URL` from the local Supabase stack without
  printing it; the guard still checks whatever is set.
- 2026-12-01 (builder): beyond the Code Map, mocked session fixtures
  (`playwright/support/helpers/{app-shell,shell-fixtures,style-one-piece-fixtures}.ts`,
  `real-session-fake-playwright.mjs`), integration helpers
  (`apps/api/integration/helpers/{community-sponsorship-fixtures,share-card-api,location-capture-harness}.ts`,
  `sponsorship-` and `cc68-` labels) and DB test support (`packages/db/test/rls/harness.ts`,
  `packages/db/test/support/moderation-history-fixture.ts`) moved to the namespace;
  `community-screening-canary.mjs` moved from `@couturecast.invalid` to
  `community-canary+<run>@synthetic.test`.
- 2026-12-01 (review 8.6-review.md, builder fixes):
  - High 1: a community object is kept only when a post that stays (not swept) names it.
    Every other swept path is removed, and inside the row transaction `image_object_path` is
    set to NULL on `ModerationEvent` and `CommunityPostReport` rows naming it; the history rows
    stay (as account erasure does in `community-maintenance.service.ts`).
  - High 2: the plan pins `cutoff` (naive UTC text from the database clock: now minus the
    grace window, or now under `--include-recent`). `executeSweep` opens ONE transaction,
    takes the privacy guards, re-selects `plan.accounts` with `FOR UPDATE` (still in the
    namespace, `created_at < cutoff`, still eligible per the deferral rules), and uses only
    that locked set for object paths, storage removal (done while the transaction is open),
    the history pointer update and every delete. After the remove it checks this database's
    `storage.objects` no longer lists any removed object; a leftover throws and rolls back.
    A SQL failure after the remove leaves the rows; a rerun finds nothing left to remove and
    finishes. Auth: the plan pins `authCandidates` (namespace `auth.users` ids with
    `created_at < cutoff`, no age filter without the column); each is deleted in its own
    transaction after `pg_advisory_xact_lock(hashtext('user_email:' || lower(email)))`, and
    only when no `public."User"` row holds the address case-insensitively, mirroring
    `orphan-auth-user-sweep.ts`.
  - Medium 1: `--apply` with no storage client on a database that has `storage.objects`
    refuses (exit 1) before any write; a storage client on a database without
    `storage.objects` refuses too, since it cannot be that database's stack. Plain pg17 with
    `--no-storage` works.
  - Medium 2: accounts with an open write window are deferred (kept, reported with id and
    reason): `LookbookPost.upload_expires_at` within 70 hours, `GarmentItem`,
    `SilhouetteProfile.my_form_*` and `PaletteProfile.selfie_*` upload expiry within 2 hours or
    a `*_cleanup_until` horizon in the future, or a `WardrobeObjectDeletion` with
    `repeat_until` in the future under the account's folders. Only settled deletion rows are
    deleted.
  - Medium 3: the CLI's storage client uses `originBoundFetch`: any request outside the
    validated `SUPABASE_URL` origin is refused and every request sets `redirect: 'error'`.
  - Medium 4: wardrobe objects are listed from the same database's `storage.objects`
    (`bucket_id` plus folder prefix), and removal is verified there. The CLI fills
    `SUPABASE_URL` and the service role key from `supabase status` only when it also filled
    `DATABASE_URL`; an explicit `DATABASE_URL` needs explicit storage credentials.
  - Medium 5: an account that created or ended a sponsorship on a post that stays is deferred
    (repeated until no sponsorship crosses the swept set); only sponsorships of swept posts
    are deleted.
  - Medium 6: recorded-identity cleanup also accepts the exact legacy shapes
    (`story65-real-<uuid>@example.test`, `mobile-guest-<uuid>@example.test`); provisioning,
    recording and OTP issuance stay `@synthetic.test` only.
  - Low 1: every app table is schema-qualified as `public."X"`.
  - Low 2: `scripts/lib/synthetic-account.mjs` joined the screening input set.
  - Low 4: the CLI connects through `pgConnectionConfig`, which strips IPv6 brackets.
  - Low 6: the L1108 closure says only new accounts are in the namespace; legacy domains are
    not swept.

## Review Triage Log

Pass 1 (2026-12-01): Codex full review with Codex Security
(`backlog-coord/8.6-review.md`, 0 critical, 2 high, 8 medium, 6 low). Every finding verified
real and fixed in this branch; none deferred.

| Finding                         | Verdict | Route | Evidence and action                                                                                                                           |
| ------------------------------- | ------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| H1 published images kept        | high    | patch | `screening_passed` events name every published path; paths now kept only when a surviving post names them, history pointers cleared (builder) |
| H2 stale apply scope            | high    | patch | apply used plan ids; now pinned cutoff, `FOR UPDATE` revalidation, per-row Auth under the `user_email` lock (builder)                         |
| M1 `--no-storage` on Storage DB | medium  | patch | refused when `storage.objects` exists (builder)                                                                                               |
| M2 late uploads, active jobs    | medium  | patch | open write windows deferred; only settled `WardrobeObjectDeletion` rows deleted (builder)                                                     |
| M3 redirect leaks key           | medium  | patch | `originBoundFetch` pins origin, `redirect: 'error'` (builder)                                                                                 |
| M4 DB and storage stacks differ | medium  | patch | wardrobe paths and removal checked in the same DB's `storage.objects` (builder)                                                               |
| M5 seed sponsorship deleted     | medium  | patch | operators on surviving posts deferred (builder)                                                                                               |
| M6 legacy cleanup refused       | medium  | patch | cleanup matchers accept the exact legacy shape (builder)                                                                                      |
| M7 privacy guard race           | medium  | patch | shared advisory-lock lease in `privacy-capability.ts` (TEA)                                                                                   |
| M8 webhook shared rows          | medium  | patch | negative checks read this app's insert log; prune test rolled back (TEA)                                                                      |
| L1 search path                  | low     | patch | `public.` qualified (builder)                                                                                                                 |
| L2 canary fingerprint           | low     | patch | helper in `INPUT_FILES` (builder), release-gate test (TEA)                                                                                    |
| L3 census gaps                  | low     | patch | id plus domain literals and digit-first domains (TEA)                                                                                         |
| L4 IPv6 to pg                   | low     | patch | `pgConnectionConfig` strips brackets (builder)                                                                                                |
| L5 green skip                   | low     | patch | sweep spec throws under CI, independent cases (TEA)                                                                                           |
| L6 ledger overstates k6         | low     | patch | L1108 closure reworded (builder)                                                                                                              |

## Verification

**Commands:**

- `node --test scripts/lib/synthetic-account-sweep.test.mjs scripts/ci/synthetic-account-census.test.mjs` -- pass.
- `npm exec vitest run test/synthetic-account.spec.ts` (in `packages/testing`) -- pass.
- `apps/api` sweep and commerce integration specs on `scripts/integration-postgres.mjs` pg17 with isolated `DATABASE_URL` -- pass, commerce twice concurrently.
- `npm exec tsc -- --noEmit` in `packages/testing`, `apps/api`, `playwright` -- zero new errors by code.

**Manual checks:**

- T2.4 (TEA, 2026-12-01) on a disposable local Supabase (`tea86`, stopped and removed after):
  real `npm run db:sweep-synthetic`. A hosted `DATABASE_URL` refused with exit 1; the dry run
  wrote nothing; `--apply` removed 2 namespace accounts, their 2 Auth users, 4 wardrobe objects
  (nested `palette/`, `staging/` and `held/` included) and the draft community object; the seed
  post and object, the look-alike and the recent account stayed; a rerun deleted 0. Evidence:
  `backlog-coord/8.6-t24-evidence.md` (coordination folder outside the repository).
