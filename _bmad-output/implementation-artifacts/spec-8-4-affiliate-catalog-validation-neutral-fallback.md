---
title: 'Story CC-8.4: Affiliate catalog validation and neutral fallback'
type: feature
ticket: '8-4-affiliate-catalog-validation-neutral-fallback'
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
  - '_bmad-output/implementation-artifacts/5-1-affiliate-shop-this-look-cta.md'
---

<frozen-after-approval reason="human-owned intent: do not modify unless human renegotiates">

## Intent

**Problem:** PRD NFR Integration 2 asks for weekly affiliate link validation and a neutral outfit
card when a partner feed is unavailable. Story 5.1 validates only at click time, so a bad catalog
row reaches members as a shop action whose tap returns 500 `COMMERCE_OFFER_INVALID_MESSAGE`
(deferred-work L30-35, L37-42).

**Approach:** A weekly worker job runs the existing per-request rules over every catalog entry and
partner and stores the latest health result per entry and per partner. Every catalog read skips
an entry or partner whose latest result is unavailable, so the card renders with
`shopThisLook: null` (its existing neutral state) on web and native. The click path answers 404
for an unavailable entry, and the per-request guard records a newly broken entry unavailable and
answers 404 too, so no request returns 500 `COMMERCE_OFFER_INVALID_MESSAGE`. The next passing
run restores the shop action.

## Boundaries & Constraints

**Always:** The job reuses `buildAffiliateRedirectUrl` unchanged as the entry rule. Health tables
have RLS on, zero policies and no grants for `authenticated` or `anon`, like the catalog. The
gate is one SQL fragment used by all four catalog reads. No network call to partner hosts.

**Never:** No partner admin console, no new client field, no change to `shopThisLookSchema` or
the 5.1 eligibility order. No probing of partner URLs over HTTP. No template, resolved URL or
token in a health row or log line. Test data namespace work stays in CC-8.6.

## Decisions

1. **Storage: latest result per subject.** `AffiliateOfferHealth` (`offer_id` primary key and
   foreign key to `AffiliateOffer`, `ON DELETE CASCADE`; `available` boolean; `failure_reason`
   text, null when available and otherwise required and check-constrained to the six
   `AffiliateRedirectRejection` values; `checked_at`) and `CommercePartnerHealth` (`partner_id`
   primary key and cascading foreign key; `available`; `failure_reason` null or
   `invalid_allowed_host`; `entries_checked` and `entries_failed` integers; `checked_at`). Each
   run writes every row with two set-based statements in one transaction and logs one summary
   line (`affiliate_catalog_validated` with counts, ids and reasons, no URLs or tokens). Every
   write is conditioned on the inputs its verdict came from (the offer's template and its
   partner's `allowed_host`; the partner's `allowed_host`), so a verdict about a row changed since
   the read is skipped and never overwrites a newer result.
2. **Entry rule.** Every `AffiliateOffer` row, any status, is validated with
   `buildAffiliateRedirectUrl(deep_link_template, partner.allowed_host, probe)` where `probe` is
   the fixed base64url-shaped string `catalogValidationProbe`. Unavailable when it returns
   `ok: false`; `failure_reason` is the returned reason. The shared validator rejects a
   placeholder in the scheme, userinfo, host or port (`token_in_authority`, judged on the raw
   template's authority span and on two parse probes), so its verdict does
   not depend on the token and the probe agrees with every minted token.
3. **Partner rule.** Every `CommercePartner` row, any status. Unavailable with
   `invalid_allowed_host` when the trimmed lowercase `allowed_host` is empty or differs from
   `new URL('https://' + host + '/').hostname` (which catches scheme, port, path, userinfo and
   spaces). A failing entry hides only itself, so no verdict depends on a sibling row.
4. **Gate.** `findBestOffer`, `findBestAdvisorOffer`, `findActiveClickOffer` and
   `findEligibleCommunitySponsorships` add: no `AffiliateOfferHealth` row with
   `available = false` for the offer and no `CommercePartnerHealth` row with `available = false`
   for the partner. A missing health row counts as available, so a fresh deploy keeps today's
   catalog live until the first run, and the click-time check still guards it.
5. **Click path never answers 500 for catalog data.** An unavailable entry or partner makes
   `findActiveClickOffer` return null, so the existing order answers 404
   `COMMERCE_OFFER_NOT_FOUND_MESSAGE` with no click row. The per-request guard stays as defence in
   depth for a row that broke after the last run: on rejection it records that entry unavailable
   with the reason (conditioned on the template and host it checked), logs
   `affiliate_offer_redirect_invalid` (offer and partner ids plus reason only) and answers the
   same 404, so the next ritual drops it. A failed health write is logged and still answers 404.
   `COMMERCE_OFFER_INVALID_MESSAGE` leaves the HTTP contract; the operation keeps the generic
   500 every operation documents, and its description and 404 name rejected catalog URLs. Optic
   passes against the base. Owner-decision rule applied (safest member-facing choice, TEA
   decision 4), recorded here.
6. **Schedule and hosted owner.** The hosted wardrobe worker's maintenance loop
   (`WARDROBE_MAINTENANCE_ENABLED=true`, `wardrobe-maintenance.ts`) owns the weekly run as task
   `affiliate-catalog-validation`: it ticks hourly, and its Redis lock lives a week less an hour,
   so every tick, restart or rollout inside the week skips. A failed run releases the lock with
   an ownership-checked compare-and-delete and the next hourly tick retries; a release that
   fails is retried before the next acquisition. The general worker keeps a BullMQ copy for local development
   (`affiliate-catalog-validation` on `billing-reconciliation`, pattern `0 4 * * 1`, `tz: 'UTC'`,
   attempts 3), as it does for the wardrobe sweeps; the general worker has no hosted target and
   refuses to start where the hosted loop owns maintenance.
7. **Surfaces.** Web `today-live-outfit.tsx` already renders `TodayOutfitCommerce` only when
   `shopThisLook` is set, and mobile `outfit-recommendation-card.tsx` gates on
   `resolveRenderableShopThisLook`. Both cards already render whole without the block; no UI
   code changes. Advisor offers and community sponsored cards follow the same gate.

## I/O & Edge-Case Matrix

| Scenario                 | Input / State                                        | Expected Output / Behavior                                  | Error Handling             |
| ------------------------ | ---------------------------------------------------- | ----------------------------------------------------------- | -------------------------- |
| Clean catalog            | All templates valid                                  | Every entry and partner `available = true`                  | None                       |
| Bad entry                | `http://`, userinfo, foreign host, no `{clickToken}` | Entry unavailable with that reason; partner stays available | Card neutral; click 404    |
| Bad partner host         | `allowed_host` `''`, `https://x.test`, `x.test:443`  | Partner `invalid_allowed_host`; all its entries hidden      | Card neutral; click 404    |
| Placeholder in host      | `https://{clickToken}.partner.test/`                 | Entry `token_in_authority`                                  | Card neutral; click 404    |
| Row edited during a run  | Template fixed after the read, before the write      | Stale verdict skipped; next run decides                     | None                       |
| Recovery                 | Bad row fixed, next run passes                       | Rows flip to available; shop action returns                 | None                       |
| No health row yet        | New offer inserted after the last run                | Treated as available                                        | Guard records it; 404 (D5) |
| Deleted offer            | Offer row removed                                    | Health row cascades away                                    | None                       |
| Sponsored community post | Post sponsored by an unavailable offer               | No sponsored block; click re-check 404                      | None                       |

</frozen-after-approval>

## Code Map

- `packages/db/prisma/schema.prisma` -- the two health models with back-relations.
- `packages/db/prisma/migrations/20261201130000_add_affiliate_catalog_health/migration.sql` --
  tables, reason checks (unavailable requires a reason), cascades, RLS on with no grants.
- `apps/api/src/modules/commerce/affiliate-deep-link.ts` -- `buildAffiliateRedirectUrl`, shared
  by the job and the click guard; adds `token_in_authority`.
- `apps/api/src/modules/commerce/affiliate-catalog-validation.service.ts` -- pure
  `evaluateCatalog(snapshot)` and `AffiliateCatalogValidationService.validateCatalog()`.
- `apps/api/src/modules/commerce/commerce.repository.ts` -- `catalogHealthGateSql` in the four
  catalog reads; `listCatalogForValidation`, set-based conditioned `saveCatalogHealth`,
  conditioned `recordOfferUnavailable`.
- `apps/api/src/modules/commerce/affiliate-click.service.ts` -- guard records health, answers 404.
- `packages/api-client/src/contracts/http/commerce.ts` -- constant removed, generic 500 kept,
  404 and operation description name rejected catalog URLs; `npm run generate:api-client`.
- `apps/api/src/workers/wardrobe-maintenance.ts` and `wardrobe.bootstrap.ts` -- hosted weekly
  task. `billing-reconciliation.scheduler.ts` and `workers/bootstrap.ts` -- local BullMQ copy.
- `_bmad-output/project-knowledge/deployment-guide.md` -- hosted ownership line.

## Tasks & Acceptance

**Execution:**

- [x] Schema, migration and Prisma generate for the two health tables (D1).
- [x] `affiliate-catalog-validation.service.ts` with D2 and D3; repository list and upsert.
- [x] Health gate fragment in the four repository reads (D4, D5).
- [x] Hosted weekly task and the local scheduler (D6).
- [x] Click guard per D5, contract and OpenAPI regeneration, 5.1 spec pointer to this story.
- [x] TEA: tests per `/Users/murat/opensource/cc/backlog-coord/8.4-test-plan.md`.
- [x] Close deferred-work L30 and L37 with the PR number, sprint-status done, learning path
      Step 107.

**Acceptance Criteria:**

- Given the catalog, when the weekly job runs, then every entry and partner has a health row
  with the D2 and D3 result (AC 1).
- Given an entry or partner marked unavailable, when the ritual renders on web or native, then
  the card shows without `shop-this-look-block` and a click on that offer returns 404, never 500
  (AC 2).
- Given the next run passes, when the ritual renders, then the shop action returns (AC 3).
- Given the suite, when it runs, then integration tests cover pass and fail paths, a Playwright
  spec and a mobile test cover the neutral card (AC 4).

## Implementation Notes

- The validation service is worker-only and stays out of `CommerceModule`: the API never runs
  it. The hosted loop and the general worker build it with
  `new AffiliateCatalogValidationService(new CommerceRepository(prisma))`.
- The migration applied clean on an isolated pg17 and `prisma migrate diff` against the schema
  is empty. `npm run generate:api-client` changed `docs/http.openapi.json` and the click
  operation's doc comment in `CommerceApi.ts`.
- The four existing catalog integration suites (offers, query plan, community sponsorship
  eligibility, palette advisor) passed unchanged with the gate: 75 tests.
- The wardrobe worker image gate (`prune-wardrobe-worker-deps.mjs`) passes with the commerce
  import graph: 68.9 of 150 MB, no forbidden package.

## Plan Change Log

- Review round 1 (P1 hosted owner): the general worker has no hosted target, so the weekly run
  moved to the hosted wardrobe maintenance loop; the BullMQ scheduler stays for local
  development. Avoids a job that never runs in production.
- Review round 1 (P2 stale verdicts, P2 token in authority): partner `all_entries_failed`
  removed so every verdict depends on its own row; writes conditioned on their inputs; the
  validator rejects a placeholder in the authority. Avoids a stale or token-dependent verdict
  restoring or hiding the wrong offer.
- Review round 1 (P1 Optic): the generic 500 stays in the contract; only the invalid-offer
  message and wording left. Avoids a breaking-change failure in the contract workflow.

## Review Triage Log

Reviewer (Codex, full review with Codex Security) at `f4b6e63a3c102a4a8e4e27ac83a215e61d2fb896`:
2 P1, 3 P2, 4 P3, 0 security findings. Every finding is fixed in this branch.

| Finding                                   | Verdict | Resolution                                                                                    |
| ----------------------------------------- | ------- | --------------------------------------------------------------------------------------------- |
| P1 weekly job has no hosted worker        | high    | Builder: hosted wardrobe loop task, week lock, release on failure; TEA: loop and wiring specs |
| P1 Optic fails on removed 500             | high    | Builder: generic 500 kept, wording updated, Optic passes; TEA: contract spec                  |
| P2 stale verdict overwrites newer health  | medium  | Builder: input-conditioned writes, sibling roll-up removed; TEA: stale sweep, click, host     |
| P2 token in authority                     | medium  | Builder: `token_in_authority` rule; TEA: minted-token parity with a synthetic key             |
| P2 transaction size                       | medium  | Builder: two set-based statements in one transaction; TEA: 40 x 50 catalog under 5 s          |
| P3 cron time zone                         | low     | Builder: `tz: 'UTC'` on both crons; TEA: scheduler options                                    |
| P3 null reason accepted                   | low     | Builder: `IS NOT NULL` in both checks; TEA: rejection on both tables                          |
| P3 real API journey weak neutral evidence | low     | TEA: same-outfit `shopThisLook: null` with no wildcard fallback                               |
| P3 Playwright fixture DB safety           | low     | TEA: local-database guard, atomic fixture, nested `finally` for the lock                      |

CodeRabbit (PR #340) at `5818c4fbe14dd8a943e3f7c62ad587041a7f0cf6`: 3 minor findings, all fixed.

| Finding                                          | Verdict | Resolution                                                                              |
| ------------------------------------------------ | ------- | --------------------------------------------------------------------------------------- |
| Placeholder in authority passes when probes fail | medium  | Builder: raw authority-span check before the probes; TEA: percent, port, IPv6 cases     |
| Failed lock release blocks a week                | low     | Builder: ownership-checked release, retried before the next acquisition; TEA: loop spec |
| Schema probe hides unexpected DB errors          | low     | TEA: rethrow anything but a missing table, with its cause                               |

## Verification

**Commands:**

- `cd apps/api && npx vitest run src/modules/commerce src/workers` -- expected: all pass.
- `npx optic diff <base spec> packages/api-client/docs/http.openapi.json --check` -- expected: exit 0.
- API integration on `scripts/integration-postgres.mjs` with isolated `DATABASE_URL` and
  `INTEGRATION_TEST_DATABASE_URL`: commerce affiliate offers, clicks, catalog validation and
  community sponsorship specs -- expected: all pass.
- `npx tsc -p apps/api --noEmit` and `packages/db` tests -- expected: zero errors.
- Playwright neutral-card spec and mobile jest per the TEA plan.
