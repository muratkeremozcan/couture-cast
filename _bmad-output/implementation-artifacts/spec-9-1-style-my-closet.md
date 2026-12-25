---
title: 'Story CC-9.1: Style my closet from a plain request'
type: feature
ticket: '9-1-style-my-closet'
created: '2026-12-24'
status: done
baseline_revision: '780832c3578271d2cff24af584d1ebd9a333d1af'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/spec-closet-first-styling.md'
  - '_bmad-output/test-artifacts/test-design-9-1-style-my-closet.md'
---

<frozen-after-approval>

## Intent

**Traces:** ST-1; ST-A1, ST-A2, ST-A3, ST-A4, ST-A5, ST-A8, ST-A9

**Problem:** Look ideas come from the example catalog, and Style this piece needs a garment picked
first. A member cannot say what they want to wear and get it from their own closet.

**Approach:** Add "Style my closet" to Looks > Ideas on web and native. The request is parsed on the
device into constraints the member can edit. Rules pick up to three looks from owned pieces, and the
existing Save action stores the result.

**Success signal:** "dinner outside, use my black jacket, no heels" returns a saved look that holds
the jacket and no heels, and reopens with the same pieces on the other client.

## Boundaries & Constraints

**Always:** Parse locally. Owned pieces only unless the member turns on example pieces, which carry a
label. Recheck owner, readiness, exclusions and weather on every swap and save. Say when the forecast
is unknown. Clear results on account change.

**Never:** No text model, no external provider, no photo input (ST-2), no try-on (ST-3). No request
text in the saved look, logs or analytics. No new location or calendar permission. No change to Ideas,
Today, the planner or Style this piece.

## I/O & Edge-Case Matrix

| ID    | Input / State                                    | Expected behavior                                                         |
| ----- | ------------------------------------------------ | ------------------------------------------------------------------------- |
| ST-A1 | One black jacket, tagged boots, untagged heels   | Every look keeps the jacket. Shoes that may be heels stay out.            |
| ST-A2 | Two black jackets                                | Ask which one. No look until the member picks.                            |
| ST-A2 | No eligible black jacket                         | Say it is missing. Offer to drop the request. No catalog jacket.          |
| ST-A3 | No shoes, examples off                           | Partial look with the shoes slot named. Save is unavailable.              |
| ST-A3 | No shoes, examples on                            | Example shoes carry a label.                                              |
| ST-A4 | Requested piece does not suit the weather        | Name the conflict. The member drops the piece or changes the weather.     |
| ST-A4 | No forecast for the date                         | Say so. Pieces are not weather checked until the member picks conditions. |
| ST-A5 | Nothing understood, or some words not understood | Keep the text and controls. List the unused words.                        |
| ST-A8 | Swap, save, reopen on the other client           | Same pieces, order and owned or example roles.                            |
| ST-A8 | Saved garment deleted later                      | Existing missing-piece state.                                             |
| ST-A9 | Account change, or closet read finishing late    | Old closet, results and saves are dropped.                                |

</frozen-after-approval>

## Code Map

- `packages/utils/src/closet-styling/` -- new: request parser, forecast lookup, selector, saved payload, strings.
- `packages/utils/src/sample-wardrobe/style-one-piece.ts` -- reuse `isStylePieceTagged`; leave unchanged.
- `packages/utils/src/sample-wardrobe/selector.ts` -- reuse `buildSampleContext`, `garmentSuitsRange`, `sampleSwapCandidates`.
- `packages/utils/src/sample-wardrobe/today-outfit.ts` -- local date and hour rules.
- `apps/api/src/modules/wardrobe/wardrobe-saved-look.service.ts` -- create checks for `closet:` look ids.
- `apps/web/src/app/components/looks-screen.tsx`, `apps/mobile/src/features/looks/looks-screen.tsx` -- entry in `IdeasPanel`.
- `saved-look-detail` and `looks-tile` on both clients -- source and weather labels.

## Tasks & Acceptance

**Execution:**

- [x] `packages/utils/src/closet-styling/` -- parser, forecast lookup, selector, swap, save payload, ten-locale strings.
- [x] `apps/api/src/modules/wardrobe/wardrobe-saved-look.service.ts` -- accept and check `closet:` compositions.
- [x] `apps/web` -- entry, panel, swap, save, saved-look labels.
- [x] `apps/mobile` -- the same.
- [x] TEA: unit, API, component, Playwright and Maestro coverage from the test design.
- [x] `learning-path-step-by-step.md` -- Step 127 and test cross-links.

**Acceptance Criteria:**

- ST-A1 to ST-A5, ST-A8, ST-A9: the matrix above holds on web and native.
- WHEN a member opens Looks > Ideas, the system shall show one neutral "Style my closet" control within the screen budget.
- WHEN the app locale is not English, the system shall offer the same constraints as controls and hide the text box.

## Implementation Notes

- The entry sits in the idea card, under Shuffle, Reset and Style for today. As a separate control
  below Save look it made 8 targets above the fold on Ideas, over the limit of 7. The guard does not
  count controls inside an idea card, so the limit and its known list are unchanged.
- `cool-dry` was added to the weather a member can pick. The shared examples have no calm, cool day,
  so "it is cold" read as windy and blocked every owned layer.

## Plan Change Log

## Review Triage Log

Pass 1, 2026-12-24: one independent review, all findings verified against the code. The Codex Security
scan did not run: the Codex account is out of quota until 2026-12-26. It is still owed on this change.

| Finding                                                                   | Verdict | Action                                                                      |
| ------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------- |
| Exclusion lists end at the first comma; common negations become requests  | high    | Patched. Lists, verbs after a negation and spoken negations stay exclusions |
| Refusing example pieces turned them on                                    | high    | Patched                                                                     |
| A second fabric replaced the first; the seventh exclusion was dropped     | high    | Patched                                                                     |
| Clearing a piece for one exclusion cleared it for all                     | high    | Patched. Clearing is per exclusion                                          |
| Real words corrected into constraints; "dress shoes", "look cool"         | medium  | Patched                                                                     |
| Exclusions such as "no black or white shoes" were too broad               | medium  | Patched                                                                     |
| An excluded slot gave an unsaveable look with no reason                   | medium  | Patched. The look names the exclusion to relax                              |
| Weather was not rechecked on save                                         | medium  | Patched                                                                     |
| Find looks again discarded the member's edits                             | medium  | Patched. Unchanged text keeps them                                          |
| Non-English request could read the device's day                           | medium  | Patched                                                                     |
| Server accepted incomplete, untagged or mislabeled `closet:` compositions | medium  | Patched. The server recomputes the id and checks the outfit                 |
| A reopened look did not say which pieces are examples                     | medium  | Patched on both clients                                                     |
| Answering a question lost focus; new results were not announced           | medium  | Patched on both clients                                                     |
| Browser test: a superseded closet read showed a load error                | medium  | Patched on both clients                                                     |

Pass 2, 2026-12-24: CodeRabbit on PR #366. Each finding was checked against the code.

| Finding                                                                                 | Verdict | Action                                                                                                     |
| --------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------- |
| "work tomorrow evening" read the morning forecast                                       | medium  | Patched. A named time beats the occasion's usual time                                                      |
| "skip the jacket and my boots" asked for the boots                                      | medium  | Patched. The whole list stays out                                                                          |
| "avoid outfits with catalog examples" turned them on                                    | medium  | Patched. Every refusal word counts                                                                         |
| "cool evening" lost the evening                                                         | low     | Patched                                                                                                    |
| A swap on a look with an open slot snapped back                                         | medium  | Patched. Only saving needs a complete look                                                                 |
| A swapped look kept expired photo addresses                                             | medium  | Patched. It is rebuilt from the newest closet read                                                         |
| Controls could not name a fabric or a colored garment                                   | medium  | Patched. Add offers fabrics, and colors and fabrics for a garment already listed                           |
| A look swapped during the save check was still saved                                    | medium  | Patched on both clients                                                                                    |
| Another save source could use a `closet:` id                                            | low     | Patched. The server refuses it                                                                             |
| An API from before this change refuses forecast weather on save                         | low     | Accepted. It lasts for one deploy, shows the normal save error, and a later retry works                    |
| Android run: with the keyboard up, the first tap on Find looks only closed the keyboard | high    | Patched. The Looks screen's scroll view no longer takes that tap                                           |
| The closet read has no deadline                                                         | low     | Accepted. Unverified by the reviewer; every closet screen reads this way, and closing the panel cancels it |

Pass 3, 2026-12-24: findings CodeRabbit raised on this code while reviewing PR #367, after #366 merged.

| Finding                                                                    | Verdict | Action                                           |
| -------------------------------------------------------------------------- | ------- | ------------------------------------------------ |
| Narrowing a repeated exclusion dropped an unrelated one                    | medium  | Patched                                          |
| "no black shoes with heels" lost the color                                 | medium  | Patched                                          |
| "no black or leather" only ruled out black leather                         | medium  | Patched. Either detail counts                    |
| "not in 2 days" set that day                                               | medium  | Patched. Relative days read like "tomorrow"      |
| Found with it: "no heels, boots or sandals tomorrow" asked for the sandals | medium  | Patched                                          |
| A late Undo dropped a newer save                                           | medium  | Patched on both clients                          |
| A retried look got a new key after another look was saved                  | medium  | Patched on both clients. Each look keeps its key |
| Swapping away and back during the save check saved without a confirmation  | low     | Patched on both clients                          |

## Design Notes

- **Saved source.** The look is stored as `style_piece` with a `closet:<composition key>` look id and the
  first requested owned piece as anchor. This needs no migration or contract change, and older clients
  show it as a saved look. A new source value would fail their strict response parse.
- **Weather check on save.** `style_piece` accepts three example conditions and rejects owned layers in
  wind and rain. A real forecast does not fit those, so the server checks a `closet:` look for ownership,
  readiness, category, duplicates, catalog ids and a known weather value.
- **Words the closet cannot confirm.** Tags have no heel, sneaker or coat type. A piece that may match an
  exclusion is held out, and the member can clear it. A piece that may match a request is offered for
  confirmation.
- **English text only.** The parser reads English. Other locales use the controls.

## Verification

**Commands:**

- `npm exec --workspace @couture/utils vitest run src/closet-styling` -- expected: pass
- `npm exec --workspace api vitest run src/modules/wardrobe` -- expected: pass
- `tsc --noEmit` in `packages/utils`, `apps/api`, `apps/web` and `apps/mobile` -- expected: no new errors
