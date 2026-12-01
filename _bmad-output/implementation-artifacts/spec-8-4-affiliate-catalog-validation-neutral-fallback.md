---
title: 'Story CC-8.4: Affiliate catalog validation and neutral fallback'
type: feature
ticket: '8-4-affiliate-catalog-validation-neutral-fallback'
created: '2026-12-01'
status: in-progress
baseline_revision: 'd76888103a868af9cc3a65cd27a8fa9691f3c439'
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
   text, null when available, check-constrained to the five `AffiliateRedirectRejection`
   values; `checked_at` timestamptz) and `CommercePartnerHealth` (`partner_id` primary key and
   cascading foreign key; `available`; `failure_reason` null, `invalid_allowed_host` or
   `all_entries_failed`; `entries_checked` and `entries_failed` integers; `checked_at`). Each run
   upserts every row in one transaction and logs one summary line (`affiliate_catalog_validated`
   with counts, no URLs or tokens). History is the log; the table holds what the gate reads.
2. **Entry rule.** Every `AffiliateOffer` row, any status, is validated with
   `buildAffiliateRedirectUrl(deep_link_template, partner.allowed_host, probe)` where `probe` is
   the fixed base64url-shaped string `catalogValidationProbe`. Unavailable when it returns
   `ok: false`; `failure_reason` is the returned reason.
3. **Partner rule.** Every `CommercePartner` row, any status. Unavailable with
   `invalid_allowed_host` when the trimmed lowercase `allowed_host` is empty or differs from
   `new URL('https://' + host + '/').hostname` (which catches scheme, port, path, userinfo and
   spaces). Otherwise unavailable with `all_entries_failed` when it has at least one `active` entry
   and every `active` entry failed. A partner with no active entries is available (nothing to
   hide), and one failing entry never hides a healthy sibling.
4. **Gate.** `findBestOffer`, `findBestAdvisorOffer`, `findActiveClickOffer` and
   `findEligibleCommunitySponsorships` add: no `AffiliateOfferHealth` row with
   `available = false` for the offer and no `CommercePartnerHealth` row with `available = false`
   for the partner. A missing health row counts as available, so a fresh deploy keeps today's
   catalog live until the first run, and the click-time check still guards it.
5. **Click path never answers 500.** An unavailable entry or partner makes
   `findActiveClickOffer` return null, so the existing order answers 404
   `COMMERCE_OFFER_NOT_FOUND_MESSAGE` with no click row. The per-request guard stays as defence in
   depth for a row that broke after the last run: on rejection it upserts that entry's
   `AffiliateOfferHealth` as unavailable with the reason, logs `affiliate_offer_redirect_invalid`
   (offer and partner ids plus reason only) and answers the same 404, so the next ritual drops it.
   A failed health write is logged and still answers 404. `COMMERCE_OFFER_INVALID_MESSAGE` and the
   click operation's documented 500 leave the HTTP contract (`commerce.ts`, regenerated
   `docs/http.openapi.json`); the 404 description names unavailable offers. Owner-decision rule
   applied (safest member-facing choice, TEA decision 4), recorded here.
6. **Schedule.** Job `affiliate-catalog-validation` on the existing `billing-reconciliation`
   queue, pattern `0 4 * * 1` (Mondays 04:00 UTC, clear of the monthly 03:00 retention sweep),
   attempts 3 with exponential backoff, registered in `registerBillingReconciliationSchedulers`
   and dispatched by job name in `workers/bootstrap.ts`.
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
| Every active entry fails | Partner with 2 bad active entries                    | Partner `all_entries_failed`                                | Card neutral               |
| Recovery                 | Bad row fixed, next run passes                       | Rows flip to available; shop action returns                 | None                       |
| No health row yet        | New offer inserted after the last run                | Treated as available                                        | Guard records it; 404 (D5) |
| Deleted offer            | Offer row removed                                    | Health row cascades away                                    | None                       |
| Sponsored community post | Post sponsored by an unavailable offer               | No sponsored block; click re-check 404                      | None                       |

</frozen-after-approval>

## Code Map

- `packages/db/prisma/schema.prisma:1507,1562` -- add the two health models with back-relations.
- `packages/db/prisma/migrations/<ts>_add_affiliate_catalog_health/migration.sql` -- tables,
  checks, cascades, RLS block copied from `20260811090000_add_commerce_affiliate:283-294`.
  `packages/db/test/migration-hygiene.spec.ts` must stay green.
- `apps/api/src/modules/commerce/affiliate-deep-link.ts` -- reuse `buildAffiliateRedirectUrl`;
  export the rejection list for the check constraint parity test.
- `apps/api/src/modules/commerce/affiliate-catalog-validation.service.ts` (new) -- pure
  `evaluateCatalog(partners, offers)` plus `validateCatalog()` that reads all rows, evaluates and
  upserts through the repository.
- `apps/api/src/modules/commerce/commerce.repository.ts:314,381,426,466` -- shared
  `catalogHealthGateSql` fragment in all four reads; add `listCatalogForValidation` and
  `saveCatalogHealth`.
- `apps/api/src/modules/commerce/affiliate-click.service.ts:401-431` -- guard rejection records
  health and throws `NotFoundException(COMMERCE_OFFER_NOT_FOUND_MESSAGE)`; rewrite the stale "no
  validation job" comment.
- `packages/api-client/src/contracts/http/commerce.ts:282,457-469` -- drop the constant and the
  500 response; `npm run gen:openapi:http -w packages/api-client`; `apps/api/src/contracts/http.ts:164`
  re-export goes.
- `apps/api/src/modules/commerce/billing-reconciliation.scheduler.ts` -- third scheduler.
- `apps/api/src/workers/bootstrap.ts:258-314` -- construct the service with
  `new CommerceRepository(prisma)`, route the job name.
- Tests reuse `packages/testing/src/factories/commerce.factory.ts`,
  `playwright/support/helpers/commerce-session.ts`, `maestro/commerce-affiliate.yaml` patterns.

## Tasks & Acceptance

**Execution:**

- [ ] Schema, migration and Prisma generate for the two health tables (D1).
- [ ] `affiliate-catalog-validation.service.ts` with D2 and D3; repository list and upsert.
- [ ] Health gate fragment in the four repository reads (D4, D5).
- [ ] Scheduler and worker dispatch (D6).
- [ ] Click guard per D5, contract and OpenAPI regeneration, 5.1 spec pointer to this story.
- [ ] TEA: tests per `/Users/murat/opensource/cc/backlog-coord/8.4-test-plan.md`.
- [ ] Close deferred-work L30 and L37 with the PR number, sprint-status done, learning path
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
  it, and integration builds it with `new AffiliateCatalogValidationService(new
CommerceRepository(prisma))`, the way `workers/bootstrap.ts` does.
- The migration applied clean on an isolated pg17 and `prisma migrate diff` against the schema
  is empty. `npm run generate:api-client` changed only `docs/http.openapi.json` (the 500 left
  the click operation); no generated SDK file moved.
- The four existing catalog integration suites (offers, query plan, community sponsorship
  eligibility, palette advisor) pass unchanged with the gate: 75 tests.

## Plan Change Log

## Review Triage Log

## Verification

**Commands:**

- `cd apps/api && npx vitest run src/modules/commerce src/workers` -- expected: all pass.
- API integration on `scripts/integration-postgres.mjs` with isolated `DATABASE_URL` and
  `INTEGRATION_TEST_DATABASE_URL`: commerce affiliate offers, clicks, catalog validation and
  community sponsorship specs -- expected: all pass.
- `npx tsc -p apps/api --noEmit` and `packages/db` tests -- expected: zero errors.
- Playwright neutral-card spec and mobile jest per the TEA plan.
