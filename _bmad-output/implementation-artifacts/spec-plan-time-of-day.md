---
title: Choose which times of day Plan shows
type: feature
created: '2026-11-29'
status: in-review
baseline_revision: 0718ff16629386311938b74076bae10fcfec4307
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
---

<frozen-after-approval reason="Approved interaction and scope from the coordinator">

## Intent

Members can choose any combination of Morning, Midday, and Evening for the whole
weekly Plan. A compact disclosure shows their selection on web and mobile.

## Boundaries and constraints

- Store the preference per member and device. Keep Morning as the fresh default.
  Reload previous counts as the original first one, two, or three periods.
- Keep the existing week, per-day reshuffle, outfit figure preview, access checks,
  saved looks, and trip assignments. Selection changes affect display only.
- Keep the collapsed disclosure in the existing phone focus budget. A ready day
  without a selected period keeps its daily action. Fully failed weeks offer Retry.
- Keep server contracts, provider calls, payments, and the completed Epic 7 tracker
  as shipped.

## Acceptance criteria

1. Given a ready week, when a member changes a checkbox, then the seven nonempty
   combinations apply immediately and show matching outfits in chronological order.
2. Given an open chooser, when a member tries to clear the last checkbox, then
   focus and selection stay there and the chooser announces how to proceed.
   Closing restores opener focus. Escape inside the web disclosure keeps the rail open.
3. Given any selection, when a member reads the opener with assistive technology,
   then it reports every selected name, including when its visible summary is All three.
   Each choice has a 44px or 44dp target.
4. Given an account switch, reload, or unavailable store, when Plan opens, then it
   starts with that account's selection, migrated count, or Morning as applicable.
5. Given a pending reshuffle, when the response lands, then the visible-change
   feedback uses the selection at settlement. The figure and day cards use the same
   slot filter. A day with no matching outfit shows its unavailable state and action.
6. Given the ready and sparse phone fixtures, when the chooser is collapsed,
   then both fit the seven-target budget and the first ready outfit and action
   fit the prior phone fold.

</frozen-after-approval>

## Code map

- `packages/utils/src/planner-looks-preference.ts` owns the ordered selection,
  versioned and legacy parsing, card filtering, and reshuffle comparison.
- `apps/web/src/app/components/planner-rail.tsx` uses the existing keyed member scope.
  `apps/mobile/src/features/premium/planner-screen.tsx` uses its existing identity epoch.
  `apps/mobile/src/lib/planner-looks-preference.ts` reads the platform store.
- Both chooser implementations use localized scenario names and platform focus and
  announcement primitives. Each ready-day list already supplies the week figure preview.
- Web and mobile planner locale bundles supply the four new copy keys.

## Tasks

- [x] Implement the shared selection and persistence readers.
- [x] Wire the disclosure, no-match state, figure, and reshuffle settlement into both clients.
- [x] Update Step 97 and link the TEA acceptance. Preserve the shipped sprint tracker.
- [ ] Commit the full diff and get one immutable Antigravity review and matching static
      Codex Security scan. Repair findings before publication.
- [ ] Open one ready PR, resolve the included CodeRabbit findings, and verify exact-head CI.

## Implementation notes

Version 2 uses a dedicated member-scoped key and a chronological comma-separated list.
An absent version 2 value consults the legacy key. Invalid version 2 data defaults to
Morning. Each platform writes only version 2 when a member changes a choice.
The separate platform disclosures reuse native checkbox and announcement behavior while
sharing the selection contract.

## Plan change log

## Review triage log

## Verification

Run shared builds, the web, mobile and Playwright TypeScript checks, scoped lint
and whitespace checks locally. Use the pinned branch CI for executable acceptance,
including storage, subsets, focus, eight contrast pairs, and ready and sparse geometry.
