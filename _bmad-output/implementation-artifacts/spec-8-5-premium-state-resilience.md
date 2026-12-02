---
title: 'Story CC-8.5: Premium state resilience'
type: feature
ticket: '8-5-premium-state-resilience'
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
  - '_bmad-output/implementation-artifacts/5-3-premium-theme-switcher.md'
  - '_bmad-output/planning-artifacts/refs/ux/ux-color-themes.html'
  - '/Users/murat/opensource/cc/backlog-coord/8.5-test-plan.md'
---

<frozen-after-approval reason="human-owned intent: do not modify unless human renegotiates">

## Intent

**Problem:** Premium state can go stale or stick. A failed GET leaves the web palette and plan
sections in `load_failed` with no way back short of a reload; the SDK carries four spellings of one
palette enum; a Stripe cancel shows "renews" for up to two hours until RevenueCat syncs; entitlement
changes reach an open screen only through the bounded activation poll; and Winter Metallic ships a
flat Ice card where the design shows a two-stop gradient.

**Approach:** Five slices in one PR, one per acceptance criterion of CC-8.5 (epics.md:1652):
a retry control on both web sections, a `$ref`-shaped premium theme contract with a regenerated
SDK, a read-only Stripe cancel display override, a content-free `premium:update` doorbell on the
existing `/api/realtime` socket server, and a `cardBg` stop list rendered as a gradient on web and
native.

## Boundaries & Constraints

**Always:** The one-writer rule stands: only `PremiumEntitlementService` ledger applies write
`PremiumEntitlement`; the AC3 override is computed at read time and never written. The socket
carries no entitlement detail and reaches only the authenticated member's own sockets. The bounded
5 s poll (web 24 attempts, mobile 2 minutes) stays as the fallback. The wire shape of every premium
HTTP response is unchanged. Contrast of `cardText` holds at least 4.5:1 against every stop.

**Never:** No new catalog keys (retry reuses `session.retry`). No Redis or new infrastructure for
the push. No change to Vercel, Supabase or Northflank settings. No mobile retry UI (AC1 is web).
No gradient on dark schemes. No work from CC-8.6 (test data hygiene) or CC-8.7 (contract test
reliability).

## Decisions

Recorded under the RULES file: owner not asked; safest product-and-privacy choice taken.

1. **Retry (AC1).** `SessionRetryButton` gains no new copy. Each section passes
   `recheck={state === 'load_failed' ? retryRead : undefined}`, so the same button (test ids
   `premium-theme-session-retry`, `premium-session-retry`) renders for an unavailable session or a
   failed read, never in `signed_out`, `loading` or `ready`. `retryRead` bumps a `readAttempt`
   counter in the GET effect's deps; the effect re-runs the same read with the same owner check,
   abort and supersede-by-save rules. The state moves to `loading`, which hides the button, so a
   double press issues one GET. A second failure returns to `load_failed` with the button.
2. **Contract shape (AC2).** `premiumThemeKeySchema` and `premiumThemeSchema` carry
   `.openapi('PremiumThemeKey')` and `.openapi('PremiumTheme')` (the `trips.ts` pattern), so both
   responses `$ref` `PremiumTheme` and both `theme` fields reference `PremiumThemeKey` as nullable.
   The SDK keeps exactly one palette enum, `PremiumThemeKey`. The wire is identical; `info.version`
   takes a patch bump with a comment, and the `optic diff` result is recorded in Implementation
   Notes.
3. **Stripe cancel display (AC3).** The Stripe projection gains
   `cancelAtPeriodEnd: boolean | null` (true when `cancel_at_period_end` is true or `cancel_at` is
   set, false when both are absent on a subscription object, null for non-subscription events).
   `PremiumEntitlementService.getEntitlementForDisplay(userId)` returns `willRenew: false` only when
   the row's store is `stripe`, its status is `active` or `grace_period`, the row says
   `will_renew: true`, and the newest recorded Stripe `customer.subscription.created` or
   `customer.subscription.updated` event for that user (by `occurred_at`) has
   `cancelAtPeriodEnd: true`. A newer reactivation or new subscription event returns the row value.
   Differs from the TEA plan's "event after `synced_at`" guard on purpose: the portal return fires a
   refresh pull that stamps `synced_at = now` before RevenueCat learns of the cancel, so that guard
   would hide the override on the exact flow AC3 targets. Ordering among Stripe events carries the
   reactivation case instead. Existing rows without the field read as null and never override.
   A new index `BillingEvent(user_id, provider, occurred_at)` keeps the read off a table scan.
4. **Push carrier (AC4).** A `/premium` namespace on the existing Socket.IO server at
   `/api/realtime` (`apps/api/api/realtime.ts`, Fluid Compute). It is the only socket server web and
   native connect to, and serverless REST instances cannot reach its sockets directly, so the
   realtime server detects recorded changes itself, the way `/community` does with stream heads:
   each tick reads a per-member premium head (entitlement `status`, `will_renew`, `store`,
   `product_id`, `current_period_end`; the member's unrevoked complimentary grant ids; the newest
   Stripe subscription event id) for connected members only and emits
   `premium:update` `{ version: 1, type: 'premium:update' }` to that member's sockets when it
   changes. Every writer is covered without emitter call sites, and a failed detection never
   touches a webhook or a write. Handshake rules match `/community` (origin allowlist or same host,
   bearer only, expiry, verified identity, 295 s cap) without the community access check; any
   signed-in member may subscribe to their own premium state. Tick interval 2 s.
5. **Client reaction (AC4).** One shared transport per app, ref-counted; each listener re-issues
   its existing GETs, coalescing a burst into at most one extra read while one is out. The poll is
   untouched.
6. **Gradient (AC5).** `cardBg` becomes `CardBackgroundStops = readonly [string, ...string[]]` on
   every palette and scheme. Winter Metallic light is `['#F7FBFF', '#E9EDF6']`; every other entry,
   Winter dark included, is one stop. Web keeps `--cc-theme-card-bg` as the last stop (the solid
   fallback and the worst-case contrast stop) and adds `--cc-theme-card-bg-image`
   (`linear-gradient(135deg,#F7FBFF,#E9EDF6)` or `none`), applied by the `bg-theme-card-bg`
   utility. Native renders `ThemeCardSurface`, an `expo-linear-gradient` `LinearGradient` with
   start `{x:0,y:0}` and end `{x:1,y:1}` for two stops, a plain `View` with `backgroundColor`
   for one. `expo-linear-gradient` is added with `npx expo install` (bundled in Expo Go).

## I/O & Edge-Case Matrix

| Scenario            | Input / State                                                | Expected Output / Behavior             | Error Handling                                  |
| ------------------- | ------------------------------------------------------------ | -------------------------------------- | ----------------------------------------------- |
| Retry recovers      | GET 500 then 200                                             | Button, press, `loading`, ready        | No error after recovery                         |
| Retry fails again   | GET 500 twice                                                | Back to `load_failed`, button shown    | Same error copy                                 |
| Stripe cancel first | Row stripe active `will_renew` true; newest sub event cancel | `willRenew: false`; row untouched      | None                                            |
| Reactivated         | Cancel event then newer update with false                    | Row value                              | None                                            |
| Store not stripe    | `app_store` row, stray Stripe cancel                         | Row value                              | None                                            |
| Entitlement written | Webhook or pull changes visible fields                       | `premium:update` to that member only   | Tick failure logged, sockets told `unavailable` |
| No socket           | Transport refused                                            | Bounded poll still reaches active      | Ordinary disconnect                             |
| Winter light        | Palette `winter_metallic`, light                             | Two-stop 135deg gradient both surfaces | Solid Ice fallback on web                       |

</frozen-after-approval>

## Code Map

- `apps/web/src/app/components/premium-theme-section.tsx:415-488,692` -- GET effect and
  `SessionRetryButton`; add `readAttempt`/`retryRead`.
- `apps/web/src/app/components/subscription-section.tsx:454-602,814` -- same shape; keep the
  checkout poll (`:480-527`) and portal refresh (`:530-571`) as they are.
- `apps/web/src/app/components/session-retry-button.tsx` -- reused unchanged.
- `packages/api-client/src/contracts/http/premium-theme.ts:38-104,152-205` -- schemas and
  registrations; `nullablePremiumThemeKeySchema` keeps its fresh enum array reason (`:44-66`).
- `packages/api-client/src/contracts/http/openapi.ts:161-207` -- version bump, nullable enum
  post-pass. Regenerate with `npm run generate:api-client`; commit `docs/http.openapi.json` and
  `src/generated`.
- `apps/api/src/modules/commerce/billing-webhook.service.ts:105-115,214-236` -- projection type and
  Stripe projector.
- `apps/api/src/modules/commerce/premium-entitlement.service.ts:203-219` -- `getEntitlement`; add
  `getEntitlementForDisplay`.
- `apps/api/src/modules/commerce/subscription.service.ts:70,190-213` -- serialize from the display
  read.
- `packages/db/prisma/schema.prisma:1732` -- `BillingEvent` index plus migration.
- `apps/api/src/realtime/community-realtime.server.ts` -- move handshake helpers
  (`HandshakeRefused`, `sameHostOrigin`, `expiry`) to `realtime-handshake.ts`; attach the premium
  namespace on the same `io`.
- `apps/api/src/realtime/premium-realtime.ts` (new) -- `attachPremiumRealtime(io, deps)`, head
  reads and tick.
- `apps/api/api/realtime.ts` -- dependencies unchanged in shape (prisma, identity, origins).
- `packages/api-client/src/contracts/http/premium-sync.ts` (new) -- `premiumUpdateEventSchema`.
- `packages/api-client/src/realtime/premium-transport.ts` (new) -- `connectPremiumTransport`,
  modelled on `community-transport.ts`.
- `apps/web/src/lib/premium-realtime.ts` (new) -- `usePremiumUpdates(onUpdate)`.
- `apps/mobile/src/lib/premium-realtime.ts` (new) -- `usePremiumUpdates(onUpdate)`; consumed by
  `settings-destination-screens.tsx` premium and theme sections and `theme/theme-context.tsx`.
- `packages/utils/src/design-tokens.ts:266-430` -- `cardBg` type, Winter stops, CSS variables.
- `apps/web/tailwind.config.ts:29-40`, `apps/web/src/design-token-plugin.ts` -- card image utility.
- `apps/mobile/src/theme/theme-card-surface.tsx` (new); consumers
  `settings-destination-screens.tsx:1544,1632`, `features/premium/planner-screen.tsx:572`.

## Tasks & Acceptance

**Execution:**

- [x] Web sections -- `readAttempt` and `retryRead` on both (Decision 1).
- [x] Contract -- `.openapi()` handles, version bump, regenerate SDK, record `optic diff`.
- [x] Stripe projection, display read, `BillingEvent` index migration, serialize from the display read.
- [x] Realtime -- extract handshake helpers, `premium-realtime.ts`, attach on `/api/realtime`.
- [x] Clients -- `premium-sync` contract, transport, web and mobile hooks wired into both web
      sections, mobile settings sections and theme context.
- [x] Tokens -- `CardBackgroundStops`, CSS variables, Tailwind utility, `ThemeCardSurface`,
      `expo install expo-linear-gradient`, three native consumers.
- [x] Bookkeeping -- sprint-status, ledger lines L118, L124, L224, L295, L303 closed with the PR
      number, learning path Step 108. Ledger lines and Step 108 are written; the five ledger
      lines carry PR #338, and sprint-status flips to done in this PR.

**Acceptance Criteria:** CC-8.5 AC1 to AC5 as written in epics.md:1652-1675; tests per the TEA plan
with the AC3 guard of Decision 3.

## Implementation Notes

Working rules for this shared worktree (from `/Users/murat/opensource/cc/backlog-coord/RULES.md`):
TEA (pane w75:pJ) owns every test file (`*.spec.ts`, `*.test.ts(x)`, `playwright/`, `maestro/`);
production code, contracts, generated SDK and docs are the builder's. Never run `git stash`,
`git checkout -- <file>`, `git reset`, `git add` or `git commit`. Use `npm exec -w <workspace> --
tsc|vitest|jest` directly; `npm run typecheck` and lint rebuild shared dist. Any database or API
integration run needs an isolated `DATABASE_URL` and `INTEGRATION_TEST_DATABASE_URL` (pg17 via
`scripts/integration-postgres.mjs`), never 127.0.0.1:54322; in apps/api run `vitest run src`, not
bare vitest. After a contract edit, rebuild api-client dist (`npm run build -w packages/api-client`)
before trusting apps tsc. Prisma migration: create the SQL by hand in a new
`packages/db/prisma/migrations/<timestamp>_<name>/migration.sql` and run `npm run db:generate`.

TEA test seams for `premium-realtime.ts` (agreed 2026-12-01): injectable tick interval (default
2000 ms) and fake-timer friendly scheduling; the member's head baseline is read at handshake, so the
first tick emits nothing unless the head changed since; exactly ONE batched head query per tick for
all connected members (a single SQL statement covering entitlement, unrevoked grants and the newest
Stripe subscription event), zero queries while nobody is connected; a disconnected member drops out
of the next tick's query; a tick failure logs a reason (never an identifier) and sends
`premium:availability` `{ version: 1, status: 'unavailable' }` then disconnects those sockets,
while the loop keeps running for later connections; head values never leave the server (the only
payloads are `premium:update`, `premium:connected` and `premium:availability`, all content-free).
TEA already has red ATDD files: `apps/web/src/app/components/premium-theme-section.retry.test.tsx`,
`apps/web/src/app/components/subscription-section.retry.test.tsx`,
`packages/api-client/testing/premium-theme-sdk.spec.ts`. Do not edit them; make them green.

### Builder record (2026-12-01)

**Optic diff (AC2).** `optic lint` passes. `optic diff` of the regenerated
`packages/api-client/docs/http.openapi.json` against `origin/main` reports two changed
operations and 8 of 9 checks passing. The one failure is `prevent expanded in request union
types` on `PUT /api/v1/commerce/premium/theme` request property `theme`: "request property
changed to anyOf did not overlap with the previous schema. anyOf/0: enums were added". It is a
false positive. Optic splits the old `type: [string, null]` node into a string branch whose
enum still listed `null`, so the new string branch (`$ref PremiumThemeKey`, three values) looks
like it dropped a value. The accepted set is the same three palettes plus `null` before and
after; the response side reports "changed" with no failure. An `x-optic-exemptions` marker
cannot clear it: Optic 1.0.9's `createRequestPropertyResult`
(`@useoptic/rulesets-base/build/rule-runner/request.js`) drops the `exempted` flag for property
assertions inside a request rule, so a media-type or property exemption is computed and then
lost. The marker was tried at both levels and removed. Schema forms that keep the `$ref` were
also tried (a `type: [string, null]` sibling, `oneOf`, reversed branches, the old enum beside the
`anyOf`): Optic still fails each, because every new branch must match a split branch of the old
node and the old string branch's enum lists `null`. Coordinator decision (2026-12-01): no major
bump, since the wire is identical. `info.version` takes a patch bump to 1.14.1, and the PUT
operation carries `x-optic-accepted-change: cc-8-5-premium-theme-components`, honored only by
the object-form `exclude_operations_with_extension` entry in `optic.dev.yml` that lists exactly
that value, so a tag alone exempts nothing. The exclusion covers that one operation while the tag
stays, so `packages/api-client/testing/optic-accepted-change-guard.spec.ts` pins it: the
generated and the checked-in PUT operation, every `$ref` resolved (request body, parameters,
each response status and body, security), must equal the literal pin
`testing/pins/optic-accepted-put-premium-theme.json`; exactly the pinned operations may carry
the marker; and `optic.dev.yml` may list only pinned values in one object-form entry. Seven
counterexamples (dropped enum value, non-nullable `theme`, changed status, marker on the GET,
unreviewed config value, blanket exclusion, drifted checked-in document) each fail it. **Optic diff review (AC2):** against main
`d76888103` with the repo config: 2 operations changed, both premium theme; `GET` response
`data.theme` changed, checks 3/3 passed; `PUT` request `theme` and response `data.theme` changed
plus `/x-optic-accepted-change added`, excluded by the reviewed acceptance. Without the tag the
same diff fails only `prevent expanded in request union types` on `PUT` request property
`theme` ("request property changed to anyOf did not overlap with the previous schema. anyOf/0:
enums were added"); every other operation is unchanged.

**Nullable publication (AC2).** `premiumThemeKeySchema.nullable()` on the registered enum
publishes `allOf: [$ref, { type: [string, null] }]`, which no validator satisfies with `null`.
`z.union([premiumThemeKeySchema, z.null()])` publishes `anyOf: [$ref, { type: 'null' }]` with the
description on the wrapper; parse behavior and the inferred type are unchanged. The
`preserveNullableEnumValues` hazard the 5.3 comment described is gone because no inline enum
remains.

**AC3 check on real PostgreSQL.** On a disposable pg17 with every migration applied: no event
answers the row (`true`), a newer cancel answers `false`, a newer reactivation `true`, and a
newest pre-8.5 row with no `cancelAtPeriodEnd` key `true`. The lookup plans as an Index Scan
Backward on `BillingEvent_user_id_provider_occurred_at_idx`.

**AC4 shape.** `attachPremiumRealtime` is attached inside `attachCommunityRealtime`, so both
`api/realtime.ts` and the long-running `main.ts` server serve `/premium`. The two namespaces
share one dependency loader through `shareRealtimeDependencies`: each namespace releases only
for itself, and the Nest context closes once both are idle, so an idle `/community` never
closes the database client `/premium` is using. Web takes the socket bearer from
`webSessionVerifiedBearer()` (or the E2E fixture bearer) so opening the socket starts no session
verification of its own. On web, a bell during the checkout activation poll reads once through
the poll and ends it only on `active` or `grace_period`; the poll keeps its schedule and attempt
count otherwise. On mobile, a bell while a purchase or restore flow is in flight is skipped: the
flow owns the section and its bounded poll and final read show the result; a bell after the poll
gave up (`still-processing`) clears that note when the read is entitled. The mobile palette
settings section reads through `AppThemeProvider`, so the provider's listener covers it.

**Decision 6 deviation (AC5), agreed with TEA through the coordinator.** Native does not use a
fixed start `{x:0,y:0}` and end `{x:1,y:1}`: those equal CSS 135deg only on a square.
`gradientPointsForCssAngle(angleDeg, width, height)` maps the CSS gradient line (direction
`(sin a, -cos a)`, length `w*|sin a| + h*|cos a|`) to unit points for the measured card;
`ThemeCardSurface` measures with `onLayout` and uses corner to corner until the first layout and
for a zero size. The palette gallery card is a `Pressable`, so it keeps `backgroundColor` = the
last stop and draws the gradient as an absolute `ThemeCardSurface` layer clipped by the card's
`overflow: hidden`; the preview card and the planner day card are `ThemeCardSurface` roots.

## Plan Change Log

- 2026-12-01: Decision (TEA, local Playwright 7.9-E2E-008): under the Winter light gradient the
  reaction pill's emoji pixels were rated as text ink (3.05:1) because emoji and count shared one
  text node. `community-reactions.tsx` now renders the emoji as a decorative glyph in its own
  element; the painted-contrast helper skips pictograph-only elements (WCAG 1.4.3 covers text,
  the emoji is decorative and `aria-hidden`, the button carries an `aria-label`).

- 2026-12-01: AC5 native gradient points follow the CSS angle on the measured card instead of
  a fixed 0,0 to 1,1 (coordinator and TEA); see the Decision 6 deviation above.
- 2026-12-01: Decision 2's patch bump briefly became a major bump (2.0.0) to clear Optic; the
  coordinator rejected it because a major tells consumers a break happened when the wire is
  identical. Final: patch bump 1.14.1 plus a single operation-scoped, value-listed Optic
  acceptance (`x-optic-accepted-change`). KEEP: the `anyOf: [$ref PremiumThemeKey, null]` shape
  and one SDK palette enum.

## Review Triage Log

Pass 1 (2026-12-01, Codex full review plus Codex Security, `backlog-coord/8.5-review.md`): 13
findings; verdicts 0 high, 11 medium, 2 low, 0 false, 0 maybe-false. Every finding is fixed in this
PR (RULES: nothing deferred); production fixes by the builder, test changes by TEA.

| Id  | Verdict | Route | Evidence and action                                                                                                                                                                                                                                           |
| --- | ------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | medium  | patch | `statusLineFor` (web) and the native status line ignore `willRenew`; no catalog has non-renewing copy, so AC3 is invisible. Add a localized non-renewing active line on both surfaces (all catalogs).                                                         |
| F2  | medium  | patch | Baseline is set at each handshake; a change between the initial GET and a (re)connect never rings. Treat every `premium:connected` as a bell on the client (coalesced reread).                                                                                |
| F3  | medium  | patch | Premium handshake and tick queries bypass the Community `CommunityConnectionGate` and deadline on the shared pool. Share the gate and budget; coalesce concurrent baseline reads per member. Security Medium.                                                 |
| F4  | medium  | patch | Override reads the member's newest Stripe event across all subscriptions; a parallel subscription's cancel would flip the label. Project the subscription id and override only when exactly one live subscription exists and its newest event is unambiguous. |
| F5  | medium  | patch | Native theme bell GET checks only abort; a late response after account switch can repaint the previous member's palette. Gate apply on an identity epoch and clear on identity change.                                                                        |
| F6  | medium  | patch | Native plan reads (initial, focus, bell) race; a late older answer can revert fresh state, and a skipped bell during a store flow can strand "Still processing". Sequence by member and keep one pending refresh.                                             |
| F7  | medium  | patch | Save versus bell refresh ordering on native and web can keep a stale palette or drop an entitlement loss. Order saves and refreshes; reconcile a queued bell after the save.                                                                                  |
| F8  | medium  | patch | A bell that sees an entitled plan clears only `still-processing`, not `pending-approval` (Ask to Buy). Clear the pending banner on active or grace.                                                                                                           |
| F9  | medium  | patch | Playwright E2E registers the frame waiters late; one-shot frames can be missed. TEA.                                                                                                                                                                          |
| F10 | medium  | patch | `app-shell-premium-palettes.spec.ts` still pixel-matches solid Ice on Winter light. TEA.                                                                                                                                                                      |
| F11 | low     | patch | `/premium` skips the commerce guardian-consent policy in consent-required mode. Apply the same policy at admission and on revalidation. Kept: privacy-safest.                                                                                                 |
| F12 | low     | patch | Dependency lease registers a holder before the loader settles; a Community deadline can strand it. Make acquire and release deadline-safe.                                                                                                                    |
| F13 | medium  | patch | Web checkout poll rejection after a bell-observed activation can restore `still_processing`. Check activation first.                                                                                                                                          |

CodeRabbit, one round on PR #338 (13 threads and 1 review-body finding), all fixed in this PR:

| ID   | Severity | Fix                                                                                                   |
| ---- | -------- | ----------------------------------------------------------------------------------------------------- |
| CR1  | major    | Premium realtime integration suite skips itself without a database; teardown only runs with one.      |
| CR2  | major    | Handshake identity reads (app user, profile) wait for a shared gate slot; the Supabase call does not. |
| CR3  | minor    | Alice's connections are fenced before asserting Bob's update did not reach them.                      |
| CR4  | minor    | Integration schema probes print the original error and skip only for no database or a missing table.  |
| CR5  | minor    | The premium head fingerprints every Stripe event id in the display read's window.                     |
| CR6  | minor    | A loaded realtime context is released at most once, however many abandoned loads reach it.            |
| CR7  | minor    | A superseded first access answer never configures RevenueCat; the accepted answer decides.            |
| CR8  | minor    | A native plan read a store flow made stale is read again unless the flow's own answer landed.         |
| CR9  | minor    | The theme provider publishes Default and `loading` on the first render for a new member.              |
| CR10 | minor    | A web palette read dropped for an already settled save is followed by one more quiet read.            |
| CR11 | minor    | Checkout poll and bell reads land in send order; a read sent after activation still shows.            |
| CR12 | minor    | The billing event index builds `CONCURRENTLY` (single statement, proven through `migrate deploy`).    |
| CR13 | minor    | Premium-local closes leave only `/premium`; a multiplexed `/community` stays connected.               |
| CR14 | trivial  | Theme provider tests assert the first render after an account switch.                                 |

## Verification

**Commands:**

- `npm exec -w packages/api-client -- vitest run testing/premium-theme-contract.spec.ts` -- green.
- `npm exec -w apps/api -- vitest run src/modules/commerce src/realtime` -- green.
- `npm exec -w apps/web -- vitest run src/app/components/premium-theme-section src/app/components/subscription-section` -- green.
- `npm exec -w apps/mobile -- jest src/theme src/lib/premium src/screens` -- green.
- `npm exec -w packages/utils -- vitest run` -- green.
- tsc in packages/api-client, packages/utils, apps/api, apps/web, apps/mobile -- zero errors.
