---
title: 'CC-10.13 Spotlight, sponsor and shopping specs'
type: chore
ticket: ''
created: '2027-01-01'
status: built
baseline_revision: '80758820f2b98992c677caf39795bd5dd136a423'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context:
  - _bmad-output/planning-artifacts/mobilewright-migration-plan.md
  - _bmad-output/implementation-artifacts/epic-10-coordination.md
---

<frozen-after-approval reason="human-owned intent">

## Intent

Move the four remaining Spotlight and affiliate journeys from Maestro into the standalone
Mobilewright suite. Members must see the sponsor before following a paid link and retain control
of shopping suggestions across sign-ins. Each spec must pass ten fresh emulator runs across at
least two runners. Both planted regressions must fail at their intended assertions.

## Boundaries & Constraints

**Always** use a seeded member, the shared device helpers and the same account across restarts.
Antigravity owns BMAD TEA automation, test review and code review. Codex owns screen helpers
and development fixes. Keep retries off and limit local Android emulators to two.

**Never** remove Maestro coverage, change the shared gate or retire the old suite here.
CC-10.22 owns migration closure.

## I/O & Edge-Case Matrix

| ID  | Scenario          | Input / State                               | Expected behavior                                                            | Failure signal                                |
| --- | ----------------- | ------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------- |
| AC1 | Four flows        | Seeded Chicago member                       | One spec and checked assertion list per flow                                 | Unmapped assertion                            |
| AC2 | Disclosure        | Offer visible                               | Disclosure ends above its button                                             | Missing or overlapping bounds                 |
| AC3 | Partner visit     | Tap sponsored link                          | Address bar shows partner.couturecast.test and closing returns to the source | Wrong host, error marker or unexpected detail |
| AC4 | Opt out           | Cached restart then clear data and sign in  | Offer stays hidden on both launches                                          | Block or button visible                       |
| AC4 | Opt in            | Restore preference                          | Offer and disclosure return                                                  | Missing offer                                 |
| AC5 | Teaser            | Return by tab then Android back             | One focus request per return                                                 | Wrong counter                                 |
| AC6 | Negative controls | Remove disclosure or expose opted-out offer | Each matching spec fails                                                     | Pass or unrelated failure                     |

</frozen-after-approval>

## Code Map

- Read the four matching YAML files under `maestro/` and `subflows/assert-in-app-browser-host.yaml`.
- Reuse `mobilewright/screens/community.ts` for all climates and `screens/profile.ts` for settings.
- Under `mobilewright/support/actions/`, use `scroll.ts` for offscreen controls and
  `position.ts` for measured order. Use `support/os/system-screens.ts` for closeBrowserAt.
- Follow the Community acceptance records in `mobilewright/coverage/accepted/CC-10.12.json`.

## Tasks & Acceptance

- [x] Implement navigation, ranking, teaser return and sponsor interactions in
      `mobilewright/screens/spotlight.ts`. Verify the first ranked detail and pagination to item seven.
- [x] Implement shopping and preference interactions in `mobilewright/screens/shop.ts`.
      Establish the outfit is loaded and the offer area reached before checking absence.
- [x] Antigravity ports `community-spotlight`, `community-sponsored-highlights` and
      `home-spotlight-teaser` under `mobilewright/tests/spotlight/` and `commerce-affiliate`
      under `mobilewright/tests/commerce/`. Check each against the source flow.
- [x] Collect independent review, negative evidence and ten hosted passes per spec.
      Record the evidence and add learning-path step 143.

## Implementation Notes

The four journeys passed on Android with cleanup and no retries. The sign-in helper verifies
the prior session list on every sign-in and the final list at member removal. The browser
helper captures the address after verifying the host. Scrolling uses the tab bar as its limit.

Antigravity verified all four negative controls in an isolated copy. The opt-out leak made
the block visible and a shifted API rank produced Rank 2. The missing partner label and
missing focus marker timed out while scrolling to their respective targets.

[Hosted run 53136375163](https://github.com/muratkeremozcan/couture-cast/actions/runs/53136375163)
verified commit `83e7c2a92`. Each journey passed on ten fresh Android emulators. All ten
jobs reported successful cleanup with zero skips and zero flaky results. Antigravity
independently verified the runs and approved the test and code changes.

## Plan Change Log

## Review Triage Log

Antigravity found two medium issues and one low issue. All three were addressed before burn-in.

- M1. Settings now uses the default upward swipe to reach the toggle.
- M2. The scroll helper accepts an edge-aligned focus marker and checks clipped card bounds.
- L1. The browser address bar must be absent before either partner button is tapped.

## Design Notes

Use the last line of the affiliate block as the scroll target so the full offer is in view.
Check the browser address bar even when the seeded test domain displays a browser error page.
Check the source screen again after dismissal. Keep the cached restart separate from the
cleared-data sign-in so a local preference cannot mask failed server persistence.

## Verification

- `mobilewright/node_modules/.bin/tsc --noEmit -p mobilewright/tsconfig.json` must pass when
  TypeScript is installed locally. Otherwise use the root TypeScript binary.
- Run each folder through the Mobilewright workflow with repeat 10 and runners 10.
  Inspect all 40 results and the independent TEA report before merge.
