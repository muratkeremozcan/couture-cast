---
title: Make weekly Plan easier to use
type: feature
created: '2026-11-30'
status: built
baseline_revision: 24030ed38951288d298f4063b2fa9dfdd473b3f9
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [antigravity, codex-security]
review_loop_iteration: 0
---

<frozen-after-approval reason="Scope set by the Step 99 coordinator brief">

## Intent

Trips is hard to find below the week on a phone. Consecutive Plan days can repeat
an outfit when forecasts are unavailable and the closet has alternatives.

## Boundaries and constraints

- Keep the existing Plan and Trips eligibility, consent, account and packing flows.
- Keep the first outfit and daily action within the compact phone fold and at most
  seven above-fold targets with the chooser collapsed in ready and sparse Plan.
- Preserve member reshuffles during the fallback rollout. Preserve saved looks and
  trip assignments, deterministic reloads, and the weather and sample labels.
- Use synthetic data. Keep the completed Epic 7 tracker intact.

| Scenario                         | Expected outcome                                                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Entitled, Trips accessible       | An entry before the week jumps to the existing Trips heading. Return restores the entry's focus. Browser Back returns to Plan. |
| Trips access denied              | Its entry and contents stay hidden.                                                                                            |
| Complete suitable alternatives   | Adjacent no-forecast dates vary with one Morning outfit shown per day.                                                         |
| One usable outfit                | Reuse its suitable pieces, with existing sample markers when needed.                                                           |
| Cached legacy generated fallback | Refresh the eligible row once. A racing reshuffle and refresh use the same row version.                                        |

</frozen-after-approval>

## Code map

- `apps/web/src/app/components/planner-rail.tsx` and
  `apps/mobile/src/features/premium/planner-screen.tsx` own the Plan gate and order.
  The member layouts keep Times of day and preview controls in place.
- Both `looks/trips-section.tsx` implementations own the Trips gate, request
  lifecycle and destination. They can expose the entry at the caller's chosen slot.
- `apps/api/src/modules/personalization/ritual-generation.engine.ts` owns fallback
  selection. Reuse the existing temperature preference and closest range order.
- `planner.service.ts` and `planner-payload.schema.ts` in the same directory own
  scoped invalidation and conditional writes. Keep the rollout marker internal.

## Tasks and acceptance

- [x] Give TEA the isolated exact-base fixture and record the reproduction before
      changing generation.
- [x] Add localized Trips entry and return in web and native. Verify web focus,
      history, seven targets and first look and action against the BMad UX phone fixtures.
      Verify the native fold in acceptance CI.
- [x] Rotate suitable pieces and silhouettes in Planner fallback. Update only
      generated legacy fallback rows with valid cached dependencies. Verify both
      orders of the refresh and reshuffle race.
- [x] Record Step 99 and link the acceptance and source. Keep Epic 7 complete.
- [x] Review one committed pin with Antigravity and defensive static Codex Security.
- [x] Publish one ready PR and address the included CodeRabbit findings.

## Design notes

Use absolute local dates for rotation so opening the same calendar day in a new
week window preserves composition. Respect the best comfort tier for each slot.
When both real silhouettes are suitable, let both participate. Explicit reshuffle
prefers fresh choices among usable pieces and softly reuses essentials. Existing
regular Ritual generation and the outfit figure use their current contracts.

For cached rows, the dependency hash and eligible ID check still apply. An internal
policy marker lets Planner identify the legacy generated fallback payloads without a
schema migration. The existing row version is a compare-and-swap token for both
writes. If refresh loses the race, use the current valid row. If reshuffle loses,
the member's existing conflict and reread path applies.

## Implementation notes

The base repeated the same Morning outfit over three dates in the real synthetic
phone fixture. The candidate alternated dress and separates, and alternated two
dresses in a second closet. The legacy generated row refreshed once beside an
unchanged reshuffled row. Both outfits kept their applicable sample label.

At 360 x 640 web the Trips link was y223 to y267. The first Reshuffle ended
at y556, above the bottom bar at y583. Keyboard entry, browser Back and Forward,
and explicit return focused their destinations. The 390 x 844 budget measures
the visible band above the shell. The failed-day card gives Retry room and keeps
the next date's action below the first fold in the two sparse forecasts.

At 320 x 640 dark German, doubled text exposed overlap in the tab labels and
overflow in the day summary. Wrapping the labels and retaining the design token
for horizontal padding let the text fit. Tabs reached the chooser, Trips, and
the first Reshuffle with zero horizontal page overflow.

## Plan change log

React Native Web gives the scroll host React Native's `scrollTo` signature.
The Trips jump now passes the measured `y` offset through the ScrollView API.
The browser probe verified the heading and return inside the fold with the
outer page at its original scroll position.

The web Trips component test covers direct fragments, both returns and a
permission refresh while focus is in the week.

## Review triage log

Antigravity and defensive static Codex Security reviewed
`24030ed38951288d298f4063b2fa9dfdd473b3f9..61a7f46ca3ffc37c9a81374b2dbc3b80ee2b60ac`.
Antigravity approved with three low findings. Codex Security reported no findings
across 34 canonical rows and six additional changed files.

| Finding                                               | Disposition                                                                                                                   |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Trips access can settle after the first outfit paints | Reserve the height of the entry while its access request is pending. Show the link only with the existing Trips access state. |
| Native measurement can fail                           | Handle that callback and request accessibility focus for the current member.                                                  |
| A blank line before `TripStatus` was removed          | Restore the separator in both clients.                                                                                        |

CodeRabbit reviewed the opening head `6a14bed24dd144e69f8714aab0662a83d49a6632`.
The review body repeated the four inline findings.

| Finding                                                        | Disposition                                                                            |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| An excluded exact-range garment could hide a fresh close match | Reshuffle searches all suitable tiers for unused pieces before reusing a prior piece.  |
| A same-fragment refresh could scroll back to Trips             | Keep the last handled hash through access refresh and focus when the fragment changes. |
| The native refusal assertion could pass during loading         | Hold the response and wait for the loading slot to disappear before checking access.   |
| A real Plan test could run across the date cutoff              | Place its synthetic city far from the API's 08:00 local cutoff.                        |

## Verification

Build shared packages, typecheck touched workspaces and lint touched files.
Use the manual synthetic Plan fixture for the baseline and phone evidence.
Use the exact PR head for executable acceptance and CI verification.
