---
title: See an outfit on a figure
type: feature
created: '2026-11-29'
status: in-review
baseline_revision: 5730ec1c25fc8347a2299267bcee862f089a135b
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
---

<frozen-after-approval reason="Approved scope from the coordinator">

## Intent

Members can see how the pieces of a current outfit go together. Today and Looks
show the same neutral illustration on web and native.

## Boundaries and constraints

- Today keeps the 176px picture frame, each named Swap action, and the first action budget.
- Ideas shows the current draft. Opened Saved shows the stored composition. Plan previews
  one ready date and scenario from its existing set of visible looks.
- Preserve outfit actions, ordering, entitlement, permissions, and compatible API responses for existing clients.
- Compose existing garment images and catalog art locally. Keep signed URLs ephemeral.
- Closet's multi-recipe editor is a follow-up candidate when one recipe is focused. Trips
  retains its compact picker and uses opened Saved for preview. Keep saved grids and the
  free weekly teaser compact. Closet Silhouette and My Form stay outside this feature.

## Acceptance criteria

1. Given a sample or live Today outfit, when a member swaps a piece or changes the scenario,
   then the figure shows the current outfit, the Swap buttons remain usable, and Wear this
   still fits the existing phone budget.
2. Given an Ideas draft, when a member pins a piece and shuffles, then the figure retains the
   pinned piece, uses the new draft, and Save records that same selection.
3. Given an opened Saved look, when the member reviews its pieces, then the figure follows the
   stored composition. Missing, expired and failed images use category art in the same positions.
4. Given an entitled Plan with a ready date, when the member opens a scenario preview, then
   exactly one figure shows its pieces. The preview leaves the weekly density and reshuffle
   controls intact and closes back to its trigger.
5. Given a session change or denial, when the current screen invalidates its outfit, then
   the figure drops the old outfit and its photo URLs with it.

</frozen-after-approval>

## Code map

| Surface     | Input and entry point                                                                                                                                                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Today       | Web and native `today-outfit-picture.tsx` consume the selected `TodaySlot[]` from the live and member sample paths. The ritual signer scopes private photos to the owner and teen permission. Swap uses the existing owner-scoped wardrobe read. |
| Looks Ideas | Both `looks/member-lookbook.tsx` files own `result.garments`, pin state, shuffle and save. Catalog data supplies the art.                                                                                                                        |
| Looks Saved | Web `saved-look-detail-screen.tsx` and native `saved-look-detail.tsx` consume the owner-bound detail with source-specific photo permissions. `slotIndex` preserves the stored order.                                                             |
| Looks Plan  | Web `planner-rail.tsx` and native `planner-screen.tsx` consume owner-scoped `garmentIds` and `displayGarments`. PR #322 changes which scenarios are visible and the per-day density.                                                             |
| Closet      | Both `style-piece-panel.tsx` files show sibling recipe cards with anchor and companions. A focused recipe can adapt the same ordered pieces.                                                                                                     |
| Trips       | Both `trips-section.tsx` files show `LooksCollage` in `TripDetailView` from Saved look cells. A full figure belongs in the selected Saved detail.                                                                                                |

## Tasks

- [x] Add shared positioning and category art adapters in `packages/utils/src/sample-wardrobe/`.
- [x] Add platform figure components and integrate Today, Ideas and opened Saved, retaining the
      same selection and image access boundaries.
- [x] Add a single explicit Plan preview on web and native. Check both files against #322 before
      asking the coordinator to clear the base for publication.
- [x] Add Step 95 to the learning path with TEA's test backlinks and verify numbering against main.
- [ ] Run touched workspace type checks and lint. Freeze the same diff for Antigravity and
      defensive static Codex Security. External test lanes use the coordinator's CI slot.

## Implementation notes

## Plan change log

## Review triage log

## Integration map

| Change                                                                        | Reconcile on the publication base                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #322 and the local focus repair at `e9e190f313d77c6d45b8bd513226fb08631901e6` | Read the final base's `planner-rail.tsx` and `planner-screen.tsx`. Feed the same `visiblePlannerOutfits(day.outfits, looksPerDay)` result to both the existing list and the preview. Preserve the busy Reshuffle button's focus and disabled semantics. |
| Photo privacy                                                                 | Keep its changes to `AccessibleModal`, the modal stack and web locales. Verify preview Escape and trigger focus return on the integrated base.                                                                                                          |
| Community photo swipe                                                         | Keep its locale keys and the shared utility exports. Figure exports are in the sample-wardrobe barrel.                                                                                                                                                  |
| Looks canary diagnostics                                                      | The release base retains the original route classifier. The outfit fixture adds the cutout marker. The separate diagnostics branch at `6a1045677733830c6a36ca042ac7cc9f6e189935` extracts `shellApiRead` and can merge independently.                   |
| Steps 92 through 94                                                           | Keep the merged header notes, current position and project-map rows. Add Step 95 after Step 94.                                                                                                                                                         |

The beta and older native clients parse signed access with strict schemas. The new clients opt in
with `x-couture-outfit-figure: 1`; older clients retain the existing response shape. The server
computes the hint from the stored capture flag and approved image format only after the existing
owner and consent checks permit signing. The hint carries no URL by itself. Web uses direct
referrer-free image rendering with the existing private storage policy. Native figure photos use
`cachePolicy="none"`. Both drop access at expiry and with the owner-scoped component.

The cutout marker reports the stored capture decision. It applies to images marked by the
existing upload flow. An unmarked or opaque source stays available in its existing piece view,
while category art supplies the layer. A legacy untagged Today recommendation still uses its
wearable catalog fallback. Outfit details retain the original unplaced identity using a localized
Garment label. Plan keeps untagged identities in the read-only list without inventing a position.

The web and native visual comparison flows cover intentional Today and Looks changes. Refresh
affected baselines from the matched integrated CI capture after UX review.

The preview introduces a keyboard stop between a ready day's Reshuffle and a later failed day's
Retry. Update the integrated mixed-week keyboard witness to traverse both controls, keep its
single-POST assertion, and verify Reshuffle focus through settlement. Measure the first action
and ordered fold targets at 390 x 664 and 390 x 844 against the same fixture on the final base.

The release base is `2f0c9158c997b23975c4451e8f95232e7aa3f267`. Both Planner screens share
their visible scenario slice between the list and the preview. The inherited browser and native
keyboard tests visit each enabled Preview stop and reach Retry during a pending Reshuffle.
