---
title: 'Story CC-7.31: Wear log'
type: feature
ticket: '7-31-wear-log'
created: '2026-11-28'
status: built
baseline_revision: '8d9f85332f82accd2105ac5097e9fa0979181444'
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
  - '_bmad-output/test-artifacts/test-design-7-31-wear-log.md'
---

<frozen-after-approval>

## Intent

Members can record what they wore from Today or a saved look on web and native.
The app keeps one daily wear per owned garment and shows the logged state and Undo after reopening.

## Boundaries and constraints

- Use the server clock and the account's configured time zone, then its primary saved location,
  then the device's IANA time zone. Bind mutations to the day returned by the status read.
- Keep garment IDs and wear dates private to the member. Apply the existing garment eligibility,
  ownership and guardian consent checks. Catalog pieces can be part of a logged look and add
  zero garment wear rows.
- Resolve overlapping selections independently. Undo removes the selected contribution and
  leaves any garment still covered by another logged selection. An undo receipt identifies one
  specific action so a stale retry cannot cancel a later log.
- Keep the Today saved snapshot and View. Opening that snapshot on the same day shows the same
  wear state. Undo also removes the snapshot created by Today. Undo of any other saved look
  preserves the saved look itself.
- Keep earlier saved looks readable; start collecting explicit wear actions at feature rollout.
  CC-7.32 owns statistics. CC-7.33 and CC-7.34 own trips and packing.

| Scenario                                             | Expected state                                                                 |
| ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| Mixed Today and saved looks share a garment          | One owner, garment and date row, with both selections contributing.            |
| Same selection is repeated from two clients          | The same action receipt and Today snapshot are returned.                       |
| Selection contains unavailable owned garments        | The write fails with no partial wear rows or Today snapshot.                   |
| A device remains open across midnight                | Refresh the day when it changes; stale date mutations cannot touch either day. |
| Catalog-only or pending guardian with catalog pieces | Persist the selection state with zero garment rows.                            |

</frozen-after-approval>

## Code map

- `packages/db/prisma/schema.prisma` and its migrations add API-only daily wear rows, action
  receipts and source relations. Composite keys enforce ownership and deduplicate storage.
- `packages/api-client/src/contracts/http/wear-log.ts` defines status, log and undo inputs
  and responses. Its OpenAPI registration drives the generated Wardrobe client.
- `apps/api/src/modules/wardrobe/wardrobe-wear-log.service.ts` resolves the owner, local date
  and garment IDs. Use the existing saved-look validation to create Today snapshots atomically.
- Web and native Today outfit components and saved-look detail screens use a wear control backed
  by the shared save feedback. Keep the member scope alive through asynchronous work.

## Tasks and acceptance

- [x] Add the three wear tables and owner-scoped status, log and undo endpoints.
- [x] Connect Today and saved-look detail on web and native. Keep persistent Undo and Today View.
- [x] Coordinate migrated API, browser, native and contract acceptance with TEA.
- [x] Add Step 88 and its test links. Complete peer review and fix the findings.

- Given a mixed outfit, when the member logs it from Today and logs another saved look with the
  same garment, then both show Worn today and the shared garment counts once for that date.
- Given an already logged look, when the member reopens it and selects Undo, then its selection
  goes back to Wear this and independent overlapping selections keep their contributions.
- Given a different member or a stale date, when a client submits a wear mutation, then the API
  rejects it without changing the affected owner's daily wear rows.

## Implementation notes

Today uses the existing Wear this control for the member's displayed outfit.
The sample preview keeps its own editing entry point.
A sample becomes eligible for catalog-only wear recording from its saved detail.
Forecast refreshes can replace the recommendation ID, so the wear action follows
the displayed slot identities.

Garment purge removes daily wear and source rows for that garment under the same owner
and transaction.
It preserves the saved look, the action receipt, and any recorded wear for other garments.

## Plan change log

## Review triage log

The full peer review and Codex Security used
`8d9f85332f82accd2105ac5097e9fa0979181444..2da06a19f189b93277dcb14cd5502ad3c1d3e9a0`.
Codex Security scan `2da06a19f189_20261128T165142Z` reviewed 37 canonical and 35
supplemental paths and reported zero security vulnerabilities.
The peer review included its retained-wear evidence once as P1-6.

| Finding | Disposition                                                                                       |
| ------- | ------------------------------------------------------------------------------------------------- |
| P0-1    | Document null-byte and slot-order constraints in the contract and regenerate the SDK.             |
| P0-2    | Cover inline save feedback and the Worn today locale entries.                                     |
| P0-3    | Read wear status for an existing saved look with missing pieces. Disable new wear from that look. |
| P1-1    | Cover shared client lifecycle, selection identity and failed reads and writes.                    |
| P1-2    | Resolve stored receipts before checking garment eligibility for a new wear.                       |
| P1-3    | Keep save feedback through the initial status retry. Reset it on a new known date.                |
| P1-4    | Ignore duplicate Undo presses while one request is pending.                                       |
| P1-5    | Announce snapshot Undo from the owner-scoped status bar before navigation.                        |
| P1-6    | Remove the purged garment's raw wear under transaction and retain the rest of the look.           |
| P2-1    | Cover reopening, errors, snapshot Undo and readiness before image capture.                        |
| P2-2    | Check RLS, owner-qualified relations and cascades in the database tests.                          |
| P2-3    | Restrict Undo cleanup to garment rows contributed by its receipt.                                 |
| P3-1    | Record Step 88, link the tests and mark the sprint story done.                                    |

CodeRabbit reviewed the opening head once.
The test repairs wait for persisted status, reject stale Undo receipts,
preserve Today snapshot provenance, and surface invalid shell-fixture requests.
CI caught the shared Save control blocking a newer Save during a pending Undo.
Duplicate Undo remains guarded, and a newer Save can supersede it.

## Design notes

- Routes are POST `/api/v1/wardrobe/wear-log/status`, PUT `/api/v1/wardrobe/wear-log` and
  POST `/api/v1/wardrobe/wear-log/undo`. Status accepts `{ selection, timeZone }`. A Today
  selection is `{ kind: 'today', outfitId, weather, title, composition }` and a saved selection
  is `{ kind: 'saved-look', savedLookId }`. Writes also require `wornOn`; undo requires
  `actionId`. Return 200 with `{ data: { wornOn, logged, savedLookId, actionId } }`.
  The saved look ID is null for unlogged Today. The action ID is null when unlogged.
  Invalid input is 400, missing auth 401, guardian-owned access denial 403, a foreign or inactive
  Today garment or unavailable saved look 404, and stale dates or undo receipts 409.
- Prisma `WearLog` keys are `user_id, garment_id, worn_on`. `WearLogAction` has
  `user_id, worn_on, source_key, id, saved_look_id`. `WearLogSource` joins them on
  `user_id, garment_id, worn_on, source_key`. Serialize owner mutations inside a transaction.
  Persist the Today snapshot in the same transaction as wear changes. Keep the existing Saved
  Looks API stable for older clients. Revoke direct table access and cascade user erasure.
- On both clients use Wear this, Worn today and Undo. Keep `today-primary-action`; add
  `saved-look-wear-action` and `wear-log-undo`. Keep the Today View action.
- The builder and TEA share this worktree. TEA owns tests, including Pact, plus their plan
  and CI. Product implementation owns the endpoint, clients and UI. The coordinator owns
  Step 88 and all Git staging, commits and remote work. Do not stage or commit.
- RULES limits local execution to trivial checks such as types and targeted lint.
  TEA supplies acceptance suite proof in CI. Do not use the local default database.

## Verification

Run type checks and lint locally. TEA owns the acceptance plan and suites in CI.
Confirm every PR workflow passes on the final head.
