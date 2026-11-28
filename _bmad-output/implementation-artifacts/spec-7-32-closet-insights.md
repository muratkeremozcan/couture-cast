---
title: 'Story CC-7.32: Closet insights'
type: feature
ticket: '7-32-closet-insights'
created: '2026-11-28'
status: built
baseline_revision: 'efe7dea51c2721fa474dc70b37b0885f0e5cab3e'
route: full
route_source: pinned
risk: high
review: thorough
review_source: pinned
lenses_ran:
  - independent-full-diff
  - codex-security
review_loop_iteration: 1
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/implementation-artifacts/epic-7-context.md'
  - '_bmad-output/test-artifacts/test-design-7-32-closet-insights.md'
---

<frozen-after-approval>

## Intent

Members can see how much of their closet they use and find garments they have left unworn.
Closet has one summary row. It opens a separate screen on web and native.

## Boundaries and constraints

- Use the server clock and count today plus the previous 29 member-local calendar dates.
  Use the wear log's configured account zone, primary saved location and device-zone fallback.
- Active inventory consists of the member's ready garments with active retention and no deletion
  request, matching wear-log eligibility. Exclude pending uploads, removed garments and catalog
  items. Count a qualifying garment once for usage and count its distinct wear dates for ranking.
- Keep insights owner-only and deny pending or revoked guardian consent where required. Return
  private, non-cacheable responses with garment identifiers, display labels and aggregate counts.
  Keep wear dates, selection history and photo URLs out of the response.
- Keep Today focused on the outfit. Leave trip planning and packing to CC-7.33 and CC-7.34.

| Scenario                                                 | Expected state                                                       |
| -------------------------------------------------------- | -------------------------------------------------------------------- |
| Two of five active garments have wear rows in the window | Summary reads "You wore 40% of your closet in the last 30 days".     |
| A garment has two daily rows in the window               | It counts once toward usage and twice in Most worn.                  |
| No active garment has a wear row                         | Summary shows 0%; all active garments appear in Not worn in 30 days. |
| No active garments                                       | Summary and detail read "No garments yet". Usage is null.            |
| A wear was undone                                        | Subsequent reads reflect the remaining daily rows.                   |
| A member switches accounts or loses access               | Prior private insight data clears.                                   |

</frozen-after-approval>

## Code map

- `apps/api/src/modules/wardrobe/` adds a read controller and service. Reuse wear-log timezone
  resolution, the member auth guard, guardian consent state and private-cache middleware.
- `packages/api-client/src/contracts/http/` and the HTTP registry define the typed read.
  Regenerate the OpenAPI document and Wardrobe API with the repository generator.
- `apps/web/src/app/wardrobe/` and `apps/mobile/src/features/wardrobe/` add the collapsed row
  and standalone detail. Use the authenticated clients, app header and existing garment detail.
- `_bmad-output/project-knowledge/learning-path-step-by-step.md` adds Step 89 and test links.
  TEA owns API, browser, native and Pact coverage and cross-links its files.

## Tasks and acceptance

- [x] Read active garments and daily wear counts with one consistent owner-scoped inventory query.
- [x] Expose the authenticated GET route and regenerate the client.
- [x] Add the compact row above the Closet filters and the two sections on the detail route.
- [x] Coordinate TEA coverage, complete the full peer and security review, and address its findings.

- Given a member with an eligible Closet, when Closet loads, then one summary row opens Closet
  insights. Returning takes the member to Closet. Today displays no summary or rankings.
- Given active garments with logged wears on the window boundaries, when the member opens
  insights, then the percentage counts each garment once and the lists reflect the same window.
- Given a visitor or a member without required consent, when they request insights, then they see
  no private Closet data.

## Implementation notes

The summary revalidates on return to Closet and after a committed inventory change.
The insight read starts alongside inventory. A noninteractive slot preserves the grid position
during loading or consent denial. The link appears after the read settles. The inventory opens
on its normal readiness signal.
Wider scrollable filter chips keep the seven-target limit. Smaller gaps leave room below the
160 px Closet chrome limit.
The API uses the existing guardian transaction lock and returns a private, no-store response.

## Plan change log

## Review triage log

The independent review and Codex Security scanned
`efe7dea51c2721fa474dc70b37b0885f0e5cab3e..97cd59721f806d10e1985bfac51217b48e44303d`.
Codex Security scan `97cd59721f80_20261128T184707Z` closed 58 canonical and 40 supplemental
paths with zero reportable vulnerabilities. The review grouped both same-account display
candidates under P1-1.

| Finding | Disposition                                                                                 |
| ------- | ------------------------------------------------------------------------------------------- |
| P0-1    | Register the handler in the transactional guardian route sweep.                             |
| P0-2    | Put both screen paths in the static analytics route lists.                                  |
| P0-3    | Keep the seven-target and 160 px limits with a scrollable filter row and compact gaps.      |
| P0-4    | Serve a validated default insights payload through both MSW helpers.                        |
| P0-5    | Limit the Playwright exception to the expected guardian refusal.                            |
| P1-1    | Clear prior ready data when access is rechecked and cover the pending-to-denied transition. |
| P1-2    | Cover detail navigation, empty and error states, and lifecycle reads.                       |
| P1-3    | Show the row after the insight read settles and keep the inventory gate independent.        |
| P2-1    | Serve the insight read in the style-piece fixture.                                          |
| P2-2    | Cover owner consent, primary-location fallback, private responses, and log exclusion.       |
| P2-3    | Cross-link Step 89 and refresh changed visual baselines from the opening CI actuals.        |
| P3-1    | Record Step 89, check its test links, and close the sprint story.                           |

CodeRabbit reviewed the opening head once. The summary now names the rolling 30-day period
in every locale. The reserved slot holds the layout through access rechecks and inventory
updates. Results from a previous inventory are hidden while the new read settles.

## Design notes

- GET `/api/v1/wardrobe/closet-insights?timeZone=America%2FChicago` requires a valid IANA zone.
  Accept-Language supplies the display locale. The route uses the authenticated owner.
  The controller and service are WardrobeClosetInsightsController and
  WardrobeClosetInsightsService. The SDK operation is getClosetInsights and the Zod
  response schema is closetInsightsResponseSchema.
  The response wraps `activeGarmentCount`, `wornGarmentCount`, `usagePercent`, `mostWorn`
  and `notWorn` in `data`. Entries contain a string `garmentId` and `label`.
  Most worn entries also contain `wearCount`. Round usage to the nearest whole percent.
- Order Most worn by daily wear count descending and garment ID ascending for ties. Order Not worn
  in 30 days by garment ID ascending. The two lists partition the active inventory.
- Web uses `/wardrobe/insights`. Native uses `/wardrobe-insights`. Refresh when the member
  returns to Closet and scope pending responses to the current authenticated session.
  Use test IDs closet-insights-link, closet-insights-screen, closet-insights-most-worn
  and closet-insights-not-worn.

## Verification

Run workspace types and lint for touched files locally. Use the acceptance plan and GitHub
Actions to verify behavior and every applicable workflow on the final PR head.
