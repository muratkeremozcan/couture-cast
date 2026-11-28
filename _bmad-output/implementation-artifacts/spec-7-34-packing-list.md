---
title: 'Story CC-7.34: Packing list'
type: feature
ticket: '7-34-packing-list'
created: '2026-11-28'
status: built
baseline_revision: '0a2f6f20fa345687be2236f9071ccc148ea20ba8'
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
  - '_bmad-output/test-artifacts/test-design-7-34-packing-list.md'
---

<frozen-after-approval>

## Intent

Members open a packing checklist from a saved trip in Looks > Plan. The list combines the
pieces in their chosen looks and saves each check to their account for use on another device.

## Boundaries and constraints

- Apply the trip's existing Planner flag, Premium entitlement, owner scope and transactional
  guardian consent. Send private, no-store responses. Keep IDs and contents out of logs and
  telemetry. Use text labels and categories. Shopping actions and media are outside scope.
- Treat a ready, active, owned garment with no pending deletion as "From your closet".
  Label catalog pieces "Catalog suggestion". Both can be checked manually.
- Use the stable pair of saved-look slot kind and item ID as row identity. Keep the first
  occurrence in date and slot order. For an empty list, prompt the member to choose trip looks.
- Derive membership from the trip's current active looks. Replacing a look removes rows unique
  to it, adds newly referenced rows, and preserves checks for overlapping rows. If an earlier
  item returns to the same trip, restore its saved check. Each trip has its own checklist.

| Scenario                                        | Expected behavior                                    |
| ----------------------------------------------- | ---------------------------------------------------- |
| Two selected looks share an item                | One row for that kind and ID.                        |
| A closet garment and catalog piece share an ID  | Two rows, each marked with its source.               |
| A look or owned garment is deleted              | Omit its unavailable rows and refuse writes to them. |
| Two devices edit different rows                 | Both writes persist.                                 |
| Two devices edit the same row from one revision | A stale write gets 409 and the screen refreshes.     |
| Another member supplies the trip ID             | Read and write return 404.                           |

</frozen-after-approval>

## Code map

- `apps/api/src/modules/personalization/trips.*` provides the authenticated Trips controller,
  access transaction and day selection. Add packing read and write operations with that boundary.
- `packages/db/prisma/schema.prisma` and the packing migration add an API-only checklist table
  with row-level security and an owner-scoped trip foreign key.
- `packages/api-client/src/contracts/http/trips.ts` declares the request, response and errors.
  Generate OpenAPI and the SDK from the registry.
- `packages/api-client/src/trips-client.ts` shares the account-scoped view and request state
  across the existing native and web `trips-section.tsx` screens.
- TEA owns the acceptance plan, automated tests, test review and CI repairs.

## Tasks and acceptance

- [x] Derive checklist rows from current choices and persist independently versioned item changes.
- [x] Add the checked, empty, loading, retry and save states to both trip detail flows.
- [x] Integrate TEA coverage and resolve the combined review.
- [x] Add Step 91 and test links, verify all 34 story rows, and close Epic 7 implementation.
      The owner's post-ship account review remains recorded in the epic context.

Given selected trip looks with repeated pieces, when the member opens Packing list, then each
piece appears once per source and owned pieces are distinguishable from catalog suggestions.

Given a member checks or unchecks an item, when they close and reopen the list or sign in from
another device, then the item's last saved check is shown.

## Implementation notes

Packing reads the saved composition rendered by Looks. Current saves and legacy imports
put the anchor garment in a composition slot, including when it occurs after the first slot.

## Plan change log

## Review triage log

The combined review covered `0a2f6f20fa345687be2236f9071ccc148ea20ba8..8ef13cb13fc4110fa07515bd68dd5d127b507571`.
Codex Security scan `8ef13cb13fc4_20261128T220843Z` statically covered all 51 changed files.
It found no reportable vulnerabilities. Runtime verification runs in GitHub Actions.

| Finding | Verdict | Disposition                                                                                                                |
| ------- | ------- | -------------------------------------------------------------------------------------------------------------------------- |
| P0-1    | High    | Extend SDK, web and native coverage for save, conflict, fallback labels and navigation.                                    |
| P2-1    | Medium  | Exercise an unavailable checked garment, invalid route IDs and the private 500 envelope.                                   |
| P2-2    | Low     | Give the keyboard focus outline a visible width, refresh trip and packing together, and skip catalog-only garment queries. |
| P3-1    | Low     | Record review dispositions and verify Epic 7 closeout in sprint status.                                                    |

## Design notes

- `GET /api/v1/commerce/premium/trips/:tripId/packing` returns `{ data: { items } }`.
  Each item has `kind` (`garment` or `catalog`), `itemId`, `category`, nullable
  `label`, `checked` and integer `revision`. A row with no stored check starts at revision 0.
- `PUT` to the same route accepts `{ kind, itemId, checked, revision }` and returns the
  updated checklist. A missing current row or stale revision returns 409. Item IDs stay out
  of the URL. Lock owner-scoped trip writes so day replacement and item updates are ordered.
- Use `tripPackingResponseSchema`, `updateTripPackingInputSchema`, `TripPackingItem`
  and `UpdateTripPackingInput`. The controller methods are `getTripPacking` and
  `updateTripPacking`. `TripsService` and the typed client expose `readPacking` and
  `updatePacking`. The client unwraps to `{ items }`.
- Open the "Packing list" view with `TripsPlan.openPacking()`. Its state uses
  `view: 'packing'` and `packing` as an array or null. Use `updatePacking(item, checked)`.
  Back returns to the trip detail. Account and foreground refresh reread the open checklist.
  A 409 refreshes the checklist and shows conflict feedback.
- Use accessible checkboxes grouped under "From your closet" and "Catalog suggestion".
  Checkboxes show the server-confirmed state. Preserve the private route template in logs.

## Verification

Run targeted lint and TypeScript checks and verify generated contracts. Use GitHub Actions
for acceptance coverage and confirm every workflow on the final PR head.
