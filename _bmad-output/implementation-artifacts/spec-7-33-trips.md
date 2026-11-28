---
title: 'Story CC-7.33: Trips'
type: feature
ticket: '7-33-trips'
created: '2026-11-28'
status: built
baseline_revision: '684d4c021a353c4b0a8fbbe7742f52d4be4db8e2'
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
  - '_bmad-output/test-artifacts/test-design-7-33-trips.md'
---

<frozen-after-approval>

## Intent

Members plan one saved look per day for a trip in Looks > Plan. Trips sit below the week on
web and native. Plans persist to the member account and reopen on either device.

## Boundaries and constraints

- Apply the existing Planner Premium entitlement, including its grace period, and the Planner
  feature flag. Check access before showing a trip or draft. Check required guardian consent in
  the same transaction as trip reads and writes.
- A trip covers 1 to 14 inclusive dates in the destination's local calendar. Use a city the
  member has saved. Copy its label and time zone into the trip so removing the weather city
  preserves the itinerary. Members add other cities through existing location settings.
- Use the destination's existing cached daily forecast for exact matching dates. Show
  "Forecast unavailable" for gaps or unavailable data. Trip actions send no destination or
  itinerary to an external weather provider or analytics.
- Keep destinations, dates and look choices owner-scoped and private with no-store responses.
  Scope rendered data to the current account and clear it if access is denied.
- CC-7.34 owns packing lists and checklist state.

| Scenario                           | Expected state                                              |
| ---------------------------------- | ----------------------------------------------------------- |
| Same start and end date            | One destination-local day.                                  |
| Fourteen dates span a DST change   | Fourteen local dates, without time-zone conversion.         |
| End precedes start or day 15       | The date range is rejected without persisting a trip.       |
| Cache contains dates 1 and 3       | Dates 1 and 3 show forecasts. Date 2 says unavailable.      |
| Member replaces a day's choice     | That date has one selection; the other dates keep theirs.   |
| Look was removed or is unavailable | The day can be assigned another saved look.                 |
| Unentitled or consent denied       | Access is blocked before a trip can be drafted or reopened. |
| Trip, city or look is foreign      | The request returns 404.                                    |

</frozen-after-approval>

## Code map

- `packages/db/prisma/` adds API-only trip and day-selection tables, owner and look foreign keys,
  cascading account deletion, row-level security and a date-range constraint.
- `apps/api/src/modules/personalization/trips.*` uses the shared Premium guard and Planner flag,
  transactional guardian consent, and `WeatherQueryService` and `parseDailySummaries`.
- `packages/api-client/src/contracts/http/trips.ts` declares the routes and shapes and feeds the
  HTTP registry. Generate OpenAPI and the SDK from that registry.
- The web and native Looks Plan screens mount the new Trips section below their week. Reuse
  authenticated clients, saved-location and saved-look reads, and shared date validation.
- TEA owns the acceptance plan, automated tests, test review and CI failures. Add learning
  path Step 90 and cross-link the story's tests.

## Tasks and acceptance

- [x] Persist private trips and their owned saved-look assignments.
- [x] Expose authenticated create, list, detail and assignment operations.
- [x] Build destination and date entry, trip reopening and day selection on web and native.
- [x] Integrate TEA coverage and complete the full combined review.

- Given an entitled member, when they open Looks > Plan, then they can open Trips below the
  week, create a trip with a saved destination, and choose a saved look for each date.
- Given a trip saved on one device, when the same account opens it on another, then the
  destination, date range and selected looks match.
- Given a different active account, when it opens Trips, then it sees only its own data.

## Implementation notes

The Plan preview continues through the existing week gate. Trips starts after the week confirms
entitlement and performs its own owner and consent check before displaying any saved trip or draft.
A repeated create for the same member, city and dates reopens the existing plan. Selection writes
preserve other dates, and reads omit deleted saved looks. Request logs and OpenTelemetry use static
trip route patterns. The member can add destinations through the existing location settings.

## Plan change log

## Review triage log

The combined review covered `684d4c021a353c4b0a8fbbe7742f52d4be4db8e2..7ae6ef364418158e84ebfa3ba59f59eea58d4c9a`.
The static Codex Security scan `7ae6ef364418_20261128T203931Z` covered all 70 changed files and
found zero reportable vulnerabilities. Coverage was partial because deployment reachability,
cross-tab timing and shared resource impact had static proof gaps. The fixes below address
those code paths. CI verifies the published revision.

| Finding | Disposition                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------- |
| P0-1    | Use contrasting inverse colors for the trip actions and visible outlines for the fields.          |
| P0-2    | Document the date refinements in OpenAPI and regenerate the SDK.                                  |
| P0-3    | Seed the forecast test with a supported provider name.                                            |
| P0-4    | Extend route, client and screen tests to cover the relevant branches.                             |
| P1-1    | Preserve access errors and clear prior state when authorization or Planner availability changes.  |
| P1-2    | Use verified principal credentials, retry a rotated bearer, and expose draft recovery.            |
| P2-1    | Disable the NestJS instrumenter that records raw request URLs.                                    |
| P2-2    | Cover consent transitions, input validation, forecast degradation and RLS.                        |
| P2-3    | Page the Trips list, require finite forecast temperatures and use the Looks translation instance. |
| P3-1    | Add the Step 90 index and test links and close the sprint story.                                  |

CodeRabbit reviewed the opening head once. The native app announces a saved look through its
shared accessibility announcer. Draft dates survive a successful access recheck within the same
session. The generated contract closes trip objects, checks the calendar sequence and publishes
response cache and error behavior. The private API error filter returns a fixed 500 envelope.
The two fixture findings were fixed in the opening CI repair.

## Design notes

- `GET /api/v1/commerce/premium/trips` lists up to 25 summaries per page. Pass the returned
  `nextCursor` as `cursor` to continue. `POST` takes `locationId`,
  `startDate` and `endDate` and returns a detail. `GET /:tripId` reads a detail.
  `PUT /:tripId/days` takes `date` and `savedLookId` and returns the updated detail.
  Keeping dates in the body keeps them out of infrastructure URL logs.
- Summaries include `id`, `destination` (`label`, `timeZone`), `startDate` and `endDate`.
  Detail adds `days`, whose entries contain `date`, `savedLookId` and a nullable `forecast`
  with `condition`, `highC` and `lowC`. Assigned days include the look's title and look
  reference for display. The API wraps each response in `data`.
- Use PostgreSQL `DATE` for calendar values and atomic replacement on the trip/date key.
  The saved-look reference lets the next story derive stable packing item IDs.

## Verification

Check touched workspaces with TypeScript and targeted lint, and verify the generated SDK.
Use GitHub Actions to verify the acceptance plan and every applicable workflow at the PR head.
