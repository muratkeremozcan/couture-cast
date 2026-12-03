---
title: 'Story CC-8.16: Count plural forms in every locale'
type: bugfix
ticket: '8-16-count-plural-forms'
created: '2026-12-03'
status: done
baseline_revision: '4fca7d64f85fd6cc1bdd805fe50fdbfa4c2711d9'
route: full
route_source: auto
risk: medium
review: thorough
review_source: pinned
lenses_ran:
  - independent-full-diff
  - codex-security
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/implementation-artifacts/deferred-work.md'
---

<frozen-after-approval>

## Intent

Use the member's locale for every count plural on web and mobile. In the live community
feed, the announcement and reveal button agree on the number of pending looks.

## Boundaries and constraints

- Use i18next v4 cardinal suffixes. Ship `_one`, `_other` and `_many` for all count
  plural keys in all ten catalogs on each surface. This keeps the key trees aligned.
  English, German and Turkish carry an unused `_many`; their plural rules select only
  `one` and `other`. Retain the four existing compatibility bases.
- Remove the bare entries for the three new count plural keys. Keep community values
  identical between web and mobile. Turkish uses the same text for these three singular
  and plural forms because the noun stays singular after a numeral.
- All new non-English values are machine-translation drafts. Native-speaker review remains
  open at ledger L850. Limit copy changes to the story's count forms and bases. Leave
  deployment and hosted environments outside this change.

| Scenario                                                          | Expected result                                                                                                            |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| One new look is buffered                                          | en-US announces “1 new look is ready.” and the accessible button name is “Show 1 new look”.                                |
| A second look joins the buffer                                    | en-US announces “2 new looks are ready.” and the accessible button name is “Show 2 new looks”.                             |
| A count selects each of a locale's CLDR categories                | i18next returns local text with the count interpolated, including at 1,000,000 in Spanish, French, Italian and Portuguese. |
| A required form is missing or an obsolete bare string is restored | Each surface's guard names the locale, base key and category in the failure.                                               |

</frozen-after-approval>

## Code map

- `apps/web/src/i18n/locales/` and `apps/mobile/assets/locales/` contain the catalogs.
- `community-lookbook-grid.tsx` and `community-screen.tsx` already pass numeric counts
  to i18next. Derive the web live region and both buttons from their current buffers.
  Pass the deduplicated buffer size to the native announcement when looks arrive.
- `community.feed.announceLoadedMore` has no source callers on either surface at the
  baseline. `community.spotlight.announceLoadedMore` is already a separate count plural key.
- Web and mobile component harnesses exercise the real translation catalogs and feed entry
  points. The mobile screen spec registers the realtime, notification and sponsored cases.

## Tasks and acceptance

- [x] Convert the three bare keys and fill the count forms in all twenty catalogs (AC1, AC4).
- [x] Reproduce the live-feed fault and assert both counts on each surface. Update the six
      pinned component files and verify the two localhost Playwright scenarios (AC2, AC3, AC7).
- [x] With TEA, prove auto-discovery, both guard failure modes, interpolation and unchanged
      locale parity invariants. Derive keys from en-US `_other` strings with `{{count}}` so
      the mobile singleton `tabs.tab_one` is outside discovery (AC4, AC5, AC6).
- [x] Record Step 120, mark Step 119 merged and cross-link all touched specs (AC8).
- [x] Complete one full diff review with the Codex Security lens and address its findings.

## Design notes

All count plural bases on both surfaces:

- New: `community.realtime.newLooks`, `community.realtime.showNewLooks`,
  `community.feed.announceLoadedMore`.
- Existing: `wardrobe.insights.wears`, `wardrobe.capsules.unavailableCount`,
  `wardrobe.capsules.garmentCount`, `wardrobe.capsules.repairRemoved`,
  `wardrobe.detail.deleteConfirmTitle`, `shareCardPrivacy.coverCount`, `looks.state.missing`.
- Existing with compatibility bases: `community.reactions.total`,
  `community.spotlight.announceLoadedMore`, `home.spotlightTeaser.reactions` and
  `home.spotlightTeaser.linkLabel`.
- Existing web only: `moderation.sla.attempts`, `moderation.decision.days`.

Interpolate the count in `looks.state.missing_one`. The `one` category also contains 0 in
fr-CA, fr-FR and pt-BR, so a literal 1 is incorrect in those locales.

## Implementation notes

The component tests failed on the old catalogs with “Show 1 new looks”. After fixing the
catalogs, both tests still failed on the second arrival. The button already counted two
buffered looks, and the announcement counted only the latest arrival. Both now count the
deduplicated buffer. The first local Playwright attempt stopped at the configured DB port
check. Both scenarios passed with the isolated Supabase port exported to that check.

### Locale guard mutation proof

TEA ran each guard in a detached worktree after mutating the appropriate JSON files
on both surfaces. The web command from `apps/web` was:

```sh
node ../../node_modules/vitest/vitest.mjs run --config vitest.config.ts \
  src/i18n/count-plural-locales.spec.ts -t 'count plurals in fr-FR'
```

The mobile command from `apps/mobile` used the same arguments with a scratch copy of
`vitest.config.ts` that isolated Vite's cache and resolved the worktree's mobile catalog files.

| Mutation                                                                                  | Failure on both surfaces                                                   |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Delete the fr-FR `community.reactions.total_many` entry and retain its compatibility base | `fr-FR community.reactions.total [many]: missing form`                     |
| Restore fr-FR `community.realtime.showNewLooks` alongside its three forms                 | `fr-FR community.realtime.showNewLooks [bare]: obsolete unsuffixed string` |
| Add `pluralMutationProbe_other` with a count in en-US and omit its fr-FR `_many`          | `fr-FR pluralMutationProbe [many]: missing form`                           |

Both clean runs and both restored runs exited 0. The mutations exited 1 on both surfaces.

## Plan change log

## Review triage log

The independent review identified one medium finding. A reachable `_many` template
could reuse singular wording and pass the locale guards. Both guards now compare the
three story keys' singular templates with each reachable plural category in the
inflecting locales. Both guards exited 1 when the fr-FR `community.realtime.newLooks_many`
template copied its `_one` counterpart, reporting `fr-FR community.realtime.newLooks
[one/many]`. Baseline and restored runs exited 0.

The Codex Security lens reviewed all 44 paths in the frozen working-tree diff against
the baseline revision. It found zero reportable findings. Both reviews used static
analysis.

CodeRabbit found that web retained the count from the last arrival when target validation
removed a buffered look. The regression checks the reveal button and live region as the
buffer goes from one to two, back to one and then to zero. The web live region reads its
count from the same buffer as the button and clears the message when the buffer is empty.

## Verification

- All locale specs passed, 334 web and 197 mobile. The shared utils coverage lane passed
  1,157 tests with 100% function coverage.
- The web Community component suite passed 393 tests, including the live region
  regression. The mobile Community screen passed 239 tests.
- Web, mobile, utils and Playwright type checks completed with zero TypeScript errors
  after Prisma generation and the package builds. Targeted ESLint passed.
- Both full Chromium specs passed all 17 tests, including E2E-001 and 6.7b-E2E-07. The
  localhost stack used isolated database URLs and `PLAYWRIGHT_SKIP_DB_RESET=true`.
- The first PR run's Android shard 1 exhausted its 20-minute job budget. The commerce
  affiliate flow's 360-second watchdog fired after its final preferences write had
  succeeded at 354 seconds. The retry needed another 62 seconds after that write to
  relaunch and verify the CTA. Both runner modes now use 480 seconds for that flow.
  The change preserves the 20-minute job cap, the other flow budgets and every assertion.
  The affected Node guards passed 229 tests, and the Playwright runner guards passed 9.
- The next PR run captured Android shard 3 staying on Style after its Back tap. The trace
  recorded one tap into Style and one Back tap. The five-tab flow lets the Back transition
  settle and retries once while Style is still visible. It still requires the Profile screen
  and selected Profile tab. The pinned Maestro parser and 37 Node harness guards passed.
- The final PR head must pass the localhost checks before merge.
