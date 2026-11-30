---
title: 'Swipe through Community photos'
type: feature
ticket: ''
created: '2026-11-29'
status: built
baseline_revision: '5730ec1c25fc8347a2299267bcee862f089a135b'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context: []
---

<frozen-after-approval>

## Intent

Replace Community's Latest photo stack with a single full photo. Give web and native members
visible Previous and Next controls and touch swipes while keeping vertical scrolling and the
existing actions, filters and access rules.

## Boundaries and constraints

Keep web and native aligned. Swipe left for Next and right for Previous on the main photo.
Use contained images, existing tokens, 44px/dp controls and no new animation or telemetry.
Keep the existing backend, cursor, access, locale, consent, moderation and action contracts.
Keep City Spotlight behind a compact entry above Latest, with its ranked cards, separate
paging, target routing and analytics. Return to the retained Latest photo and entry focus.
Use synthetic fixtures. Run only typecheck, targeted lint and static checks locally.
CI supplies runtime evidence. Keep the finished Epic 7 tracker intact.

## Acceptance

- Given an eligible feed, when browsing by swipe or controls, then only the active Latest
  post is mounted and exposed. Web also supports arrow keys within the photo browser.
  Native buttons expose focus and activation to assistive input. Navigation keeps control
  focus and announces the new post once. Vertical or diagonal movement scrolls the content.
- Given a loaded last post with a cursor, when Next is triggered, then the current photo stays
  through pending and retryable failure. A successful read advances once to a new successor.
  Previous and confirmed end keep their edge controls visible and cannot wrap.
- Given a refreshed or reordered feed, when the active ID is still eligible, then it remains
  active. Removal uses the next surviving post then the previous one. A new filter or account
  starts from its own first accepted result and retires earlier navigation work.
- Given a normal post link, when its target resolves, then Latest shows and focuses that post.
  Spotlight links reveal and focus the ranked surface. Existing post actions, including owner
  export via the real detail launcher, retain eligibility and restore focus on return.

</frozen-after-approval>

## Code map

- `apps/web/src/app/community/page.tsx` threads normal and Spotlight intents into
  `apps/web/src/app/components/community-lookbook-grid.tsx`. Reuse `LookbookCard`,
  `readFeedPage`, `loadFeed`, restored rows, realtime reconciliation, Spotlight focus and
  `useCommunityShareHost`. Share host retains all eligible rows and its real opener ref.
- `apps/mobile/app/(tabs)/community.tsx` mounts `apps/mobile/src/features/community/community-screen.tsx`.
  Reuse native cursor/generation refs, `loadFeed`, `useCommunitySpotlight`, notification focus,
  scroll restoration and `openShareCard`. Feed detail owns actions and its opener. Use
  `apps/mobile/components/community/community-card.tsx` for the active photo and photo gesture.
- `packages/utils/src/community-feed.ts` owns existing ordering/dedup. Put platform-neutral
  selection and swipe intent there or beside it. Keep complete loaded rows available to realtime
  even though the rendered Latest projection is one row. Keep Spotlight and Latest deduplicated
  within each surface, and preserve ranked precedence for Spotlight targets.

## Execution

- [x] Task 1. Add stable ID selection and cursor request ownership. Bind an edge advance to the accepted
      request, scope and anchor. An empty or duplicate page retains the anchor and its next cursor.
      Refresh later-page selection with the existing authorized data path, retaining loaded order
      where possible. Treat explicit withdrawal/removal separately from absence on page one.
- [x] Task 2. Implement Latest and Spotlight on both normal routes. Preserve deep-link and return focus,
      use existing post action components and keep denial rendering on the existing access boundary.
      Keep Spotlight paging scoped to Spotlight. Use `community-feed-photo-browser`,
      `community-feed-previous`, `community-feed-next`, `community-spotlight-entry` and
      `community-spotlight-back` on both platforms. Keep Next's selector available for retry.
- [x] Task 3. Localize new labels and announcements in all web and mobile locale files.
- [x] Task 4. Integrate TEA-owned browser, Maestro and existing journey updates. Capture learning path
      Step 94, `Swipe through Community photos`, with real paths and test cross-links.
- [x] Task 5. Freeze one local reviewed diff with canonical base and head for Antigravity and defensive
      Codex Security. Keep index and commits with the primary builder, coordinating before staging.

## Design notes

- Native pull refresh currently replaces loaded pages. Web warm refresh already reconciles in
  place. Keep the current loaded tail cursor across in-place or realtime rebuilds when the
  effective climate is unchanged. If a cursor is invalid, retain a retry path through the
  existing restart. Revalidate the selected later-page row via the existing authorized public
  target read and preserve its slot. A single-post response can include owner-only nonpublic
  states, so never project such a result into Latest. Keep all realtime targets subscribed.
- Persist the active ID in the existing authorized snapshot where needed for warm scroll
  restoration. Pass actual mounted rows to scroll anchoring. A route target selects once per
  intent so normal browsing can continue after focus. Feed photo gestures never fire actions.
- The implementation agent edits product code and locales only. Keep Git index, publication,
  story docs, test cross-links and runtime tests with the existing owners.

## Implementation notes

The branch starts at the latest Epic 7 fix in the coordination brief. Community swipe is a
follow-up feature. Its canonical artifact is this standalone spec and its learning path entry
is Step 94. The finished Epic 7 tracker and owner review stay intact.

Web enters through `/community`. Native enters through the Community tab. The existing card
opens detail, which owns the eligible Community share-card launcher on both clients. Latest
and Spotlight use independent presentation, focus and paging while retaining the existing
feed and ranked read contracts. The selection helpers live in `packages/utils/src/community-feed.ts`.

Photo privacy overlaps `playwright/tests/share-card-export.spec.ts` and web locale catalogs.
iOS nightly overlaps the Maestro Community share opener and its source and timeout checks.
Android nightly also touches the timeout module. Plan per day shares locale catalogs and the
utils export barrel. Reconcile these against the coordinator's chosen publication base and
preserve each journey's existing assertions, consent and timing budget.

## Plan change log

## Review triage log

The review used base `5730ec1c25fc8347a2299267bcee862f089a135b` and head
`ff67c410c7a647b4e492400028302e9c9bc66d88`. The candidate stays immutable while fixes are
applied in a follow-up. Codex Security closed all 63 static file rows. Its report includes one
low-severity previous-session announcement and a runtime visibility proof gap for the denied
web target lookup. Review coverage is static.

| Finding                                                                                                              | Verdict | Repair                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1 Native title press supplies an event where detail expects a photo opener.                                         | High    | Bind title and photo to their actual focus targets.                                                                                                                           |
| F2 A retained first page with a null cursor can never gain a new page.                                               | High    | Adopt the newly accepted cursor when the retained tail is null.                                                                                                               |
| F3 and UX. A post-swipe guard can consume a fresh touch.                                                             | High    | Clear it on fresh input across Latest. Keep yielded vertical motion and pinch usable.                                                                                         |
| F4 Re-verification can reset Spotlight focus and scroll.                                                             | High    | Give manual entry a one-shot focus intent. Keep target and restoration ownership separate.                                                                                    |
| F5 The old tests still assume multiple mounted Latest rows, inline Spotlight and multiple skeletons.                 | High    | Exercise real navigation and separate Spotlight. Preserve the checks and timing budgets. Correct effective-band fixtures and reacquire live controls after filter settlement. |
| F6 Native drops an off-band route target after first focus.                                                          | High    | Keep the authorized route target until its route or filter intent retires.                                                                                                    |
| F7 and static denial check. Definitive read or target refusal can leave cached rows, modals and stale action guards. | Medium  | Retire denied data and actions. Keep compatible ordinary reads for narrow guardian-only refusal.                                                                              |
| F8 Refresh can retain withdrawn rows without live validation and keep a nonpublic selected target.                   | Medium  | Evict nonpublic rows on the target answer and preserve eligible selection across read reconciliation.                                                                         |
| F9 Final cursor exhaustion can be silent.                                                                            | Medium  | Announce a confirmed end once after a qualifying read or move.                                                                                                                |
| F10 Modal dismissal can lose a removed post's replacement focus and announcement.                                    | Medium  | Carry recovery through dismissal and keep the share-specific heading fallback.                                                                                                |
| F11 Edge feedback can outlive its post or session and falsely announce empty while a cursor remains.                 | Medium  | Expire old feedback at scope or position changes and wait for terminal status to announce empty.                                                                              |
| F12 Failed filter can restart web sync and leave filter controls in Spotlight.                                       | Medium  | Key sync on the accepted feed and hide the climate control while Spotlight is open.                                                                                           |
| F13 Duplicate review keys and missing Step 94 entry.                                                                 | Low     | Keep one set of keys. Add the learning entry with verified owner and test links.                                                                                              |
| F14 A focus query interpolates a post ID into CSS.                                                                   | Low     | Look up the ID directly.                                                                                                                                                      |
| F15 A short native horizontal drag can activate photo detail.                                                        | Low     | Claim clear horizontal movement early and advance at the completed-swipe threshold.                                                                                           |
| Quick review. Native comment link can open over the wrong Latest post.                                               | Medium  | Mount the eligible linked post before showing the comments sheet.                                                                                                             |
| Quick review. Native realtime outage can leave Spotlight blank.                                                      | Medium  | Use the existing unavailable view while ranked content is hidden.                                                                                                             |
| Quick review. Native Latest pull-to-refresh can erase Spotlight pages.                                               | Medium  | Refresh the foreground surface and keep location updates for both feeds.                                                                                                      |
| Quick review. A late ordinary web target can supersede a deliberate filter.                                          | Medium  | Fence stale route selection and keep accepted rows, selection and cursor through failure.                                                                                     |
| UX. A repeated cursor leaves no actionable recovery.                                                                 | Medium  | Offer a named restart and preserve selection and stable focus.                                                                                                                |
| Codex Security. A previous-session photo label can remain in the live region.                                        | Low     | Retire member-derived announcements with their scope.                                                                                                                         |

## Verification

- Run workspace TypeScript checks for `@couture/utils`, web and mobile. Check formatting and
  lint on changed source and run `git diff --check`.
- TEA owns all acceptance tests, test evidence and runner adjustments. Leave those paths to TEA.
  Leave the Step 94 entry and test cross-links to the primary builder. Publication requires the
  coordinator's base and CI slot clearance.

The repaired candidate passed static checks. Browser and native suites run in CI after the
publication slot opens. Device gestures, assistive speech and focus, live font behavior and
visual reference updates remain runtime evidence. The sealed static security report describes
the original pin, and the follow-up test source covers scope retirement and denied refresh.
