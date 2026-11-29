---
title: 'Plan looks per day'
type: feature
ticket: ''
created: '2026-11-29'
status: built
baseline_revision: '0615a03b08afd08816372bc8eb640b49f8b3aa95'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran:
  - codex-correctness
  - antigravity-correctness
  - bmad-ux
  - codex-security
review_loop_iteration: 0
context: []
---

<frozen-after-approval>

## Intent

Plan shows three outfits per day. On a phone, the extra cards push the day's action down.
Give members a compact `Looks per day` control with choices of one, two, and three.
Use one as the default for a member without a preference on this device.

## Boundaries and constraints

The count applies to ready days in the live Planner on web and native. Keep the Planner's
generated outfits and existing selections intact. Preserve the day-level reshuffle action,
weather, retries, recovery, access checks, free preview, saved looks, Trips, and packing lists.
Changing the count must work from the loaded week without any API or provider request.

The value belongs to the current member on this device. Read it on return to Plan and after
reload. Resolve missing, malformed, or unreadable values to one. A storage failure leaves the
choice usable during the current visit. Keep tokens and generated content out of this storage.

</frozen-after-approval>

## Code map

- `apps/web/src/app/components/planner-rail.tsx` owns the shared web Plan UI. `MemberScope` and
  `useWebSessionScope` identify the active member. `apps/web/src/lib/browser-persistence.ts`
  handles blocked storage reads.
- `apps/mobile/src/features/premium/planner-screen.tsx` owns the shared native UI. The mobile
  application user and identity epoch identify the verified member and reset the screen on a
  change. The native store follows the Expo document storage used by existing local settings.
- `packages/api-client/src/contracts/http/planner.ts` requires one outfit for each scenario.
  `packages/utils/src/planner-looks-preference.ts` shares the ordering and persisted values.

## Tasks and acceptance

- [x] Add the shared display rule and make both ready Planner surfaces use it.
- [x] Add labeled controls and translate the label in all web and native catalogs.
- [x] Persist the count by verified member with each platform's local storage.
- [x] TEA adds web phone, native, return, and account-switch acceptance in the existing suites.

**Acceptance criteria**

- Given a ready week and a fresh member, opening Plan shows one Morning card per ready day. At
  phone width the first day's action is reachable near that card.
- Given a loaded week, choosing two shows Morning and Midday, and choosing three adds Evening.
  Choosing one and then three again reveals the same outfits in the same order. Each card
  keeps its scenario label. Changing the count causes zero Planner reads or writes.
- Given a saved choice, returning to Plan or opening it after reload restores that count. On
  the same device a second member starts at one or their own saved choice. Returning to the
  first member restores their count.
- Given a ready Plan, the chooser takes one tap target when closed and exposes its localized
  label and current value. A keyboard can change the web selection, and screen readers can
  identify the native disclosure and the checked radio. A ready day still reshuffles through
  the existing daily action at any count.
- Given an error day, missing city, lock, or signed-out state, the existing recovery or
  preview remains available. Changing the preference leaves Saved and Trips data intact.

## Implementation notes

Web uses a native select. Native shows the current value in a disclosure button with a radio
group below it. This keeps the default Plan at one chooser target in the phone screen budget.
The chooser appears when the week has a ready day. A reshuffle preserves the full response and
reports when only hidden looks changed. Feedback uses the count selected when the response arrives.
The web region starts empty and announces deliberate week loads and reshuffle completions.
Silent refreshes leave the message alone. iOS announces the current hidden-only completion
through the existing native announcement helper.
Expo web gives the checked radio the tab stop. Arrow keys move focus and selection, Space
selects, and Escape closes the choices and returns focus to the disclosure. While a reshuffle
is pending, all Reshuffle buttons are disabled and only the active date shows its busy state.

## Plan change log

## Review triage log

Reviewed `0615a03b08afd08816372bc8eb640b49f8b3aa95..51e9c684e7dcdf06fd67cc852a081951a07e410c`.
Codex Security covered the pinned diff and found no security issues.

| Finding                                                                            | Verdict                       | Resolution                                                                                                                         |
| ---------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Premium palette acceptance assumed 21 cards for a fresh member.                    | High                          | Update the expectation for seven default cards.                                                                                    |
| Shared helper functions enter a workspace with a 100% function-coverage threshold. | High                          | Cover the display rule, value parser, keys, and reshuffle comparison in the utility workspace.                                     |
| Native filesystem, blocked storage, and in-app return had proof gaps.              | Medium                        | Add focused storage and return acceptance with TEA.                                                                                |
| A hidden-only reshuffle could report a visible outfit update.                      | Medium                        | Compare selected outfits by scenario and give the day a visible status when hidden looks changed.                                  |
| The chooser bordered the premium card with a low-contrast edge.                    | Medium                        | Use the strong control border. Static contrast is at least 3.43:1 across the supported pairs.                                      |
| The native count and chevron could wrap with a long localized label.               | Low                           | Let the label shrink, give the value its own slot, and pad the trigger vertically.                                                 |
| Revealing a card can load its existing signed thumbnail.                           | Outside Planner request scope | The change uses the existing image path when the card is shown. Preference changes send zero Planner requests or generation calls. |
| Native Looks retains its state on tab focus.                                       | Visit-local behavior          | A mounted Plan keeps its current choice. A new mount reads storage, including after an account reset.                              |

CodeRabbit reviewed the published `ca7eb902d219dca1723321ba3e38d1efc3ed60da` once. Its two
interaction findings resulted in Expo web radio keyboard handling and disabled Reshuffle
controls during a pending action. The normal-size 390 x 664 check measures the first fold
before interaction. The 320 px, 200% case checks whether keyboard focus brings the action
fully into view at enlarged text.

## Design notes

Keep the Planner's existing Morning, Midday, Evening presentation order. Select the first
one, two, or three scenarios by name even if the payload arrives in a different order.
Store one digit per verified member. Treat fixture sessions without a verified identifier as
visit-local. Each platform uses the shared value and key with its own storage API.

## Verification

- Scoped ESLint, Prettier, and TypeScript passed. Design-token and screen-budget decision checks
  passed. The independent code and UX reviews completed on the pinned range.
- The 390 × 844 seven-target checks cover the closed chooser on web and native, including a
  sparse mixed week. The suites run in CI after publication. The measured outcome is pending.
- Native acceptance uses React Native Web for the interaction and a mock of Expo file storage
  for the device branch. Device screen-reader and filesystem behavior still need a device run.
