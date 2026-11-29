---
title: 'Plan looks per day'
type: feature
ticket: ''
created: '2026-11-29'
status: in-review
baseline_revision: '0615a03b08afd08816372bc8eb640b49f8b3aa95'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: []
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

## Plan change log

## Review triage log

## Design notes

Keep the Planner's existing Morning, Midday, Evening presentation order. Select the first
one, two, or three scenarios by name even if the payload arrives in a different order.
Store one digit per verified member. Treat fixture sessions without a verified identifier as
visit-local. Each platform uses the shared value and key with its own storage API.

## Verification

- Run scoped ESLint, Prettier, and TypeScript for the affected workspaces.
- Use GitHub Actions for the suites. TEA verifies the phone Playwright and native Planner
  coverage and all workflow checks at the published revision.
- Review a pinned diff with Antigravity and run a defensive Codex Security scan on that range.
