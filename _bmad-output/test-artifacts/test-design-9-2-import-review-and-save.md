# Test design for CC-9.2 Review and save imported pieces (CI-0)

Updated: 2026-12-24 — coverage and contract answers recorded after the build.

## Scope and boundaries

- **In scope:** the CI-0 shared import review and save with a fixture source on web and native, plus
  rows `CI-A4`, `CI-A8` and `CI-A9` of `spec-closet-import-expansion.md` for that source.
- **Out of scope:** CI-1, CI-2, CI-3, real images, providers, production enablement.
- **Regression guardrail:** single photo, batch photos and flat lay keep their current behavior. The
  flat-lay person check is unchanged.
- **Ownership:** the builder owns product code, the story file and commits. TEA owns this design and
  every test file. Specs start after the builder sends the frozen contract.

## Risk register

Score is probability (1 to 3) times impact (1 to 3).

| Risk | Category   | Failure mode                                                                                           | P x I | Priority |
| ---- | ---------- | ------------------------------------------------------------------------------------------------------ | ----- | -------- |
| R1   | Security   | Another account reads, confirms or cancels a draft, or a forged or cross-draft candidate ID is saved   | 2x3=6 | P0       |
| R2   | Privacy    | Consent is revoked after review and a save still commits, or an old draft works again after re-consent | 2x3=6 | P0       |
| R3   | Data       | A retry after a timeout duplicates a garment or re-saves a row that already succeeded                  | 3x3=9 | P0       |
| R4   | Data       | One failed row hides the rows that saved, so the member cannot tell what is in the closet              | 3x2=6 | P0       |
| R5   | Privacy    | A late response restores previews or adds a garment after cancel, expiry, sign-out or account switch   | 2x3=6 | P0       |
| R6   | Exposure   | The entry or the API route is reachable while the flag is off                                          | 2x3=6 | P0       |
| R7   | Trust      | A possible match is merged or dropped silently, or a deliberate second copy is blocked                 | 2x2=4 | P1       |
| R8   | Trust      | A price, brand or thumbnail is invented, or a row without an image disappears                          | 2x2=4 | P1       |
| R9   | Regression | Shared save or retention changes break flat lay, batch or single capture                               | 2x3=6 | P0       |
| R10  | Access     | Focus is lost after edit, remove or error; controls lack names; a locale misses strings                | 2x2=4 | P1       |

R3 and R4 score high because the flat-lay seam behaves differently from CI-0. `commitFlatLay` throws
when any piece fails, so the response cannot name the pieces that saved. `reserveFlatLaySelection`
hashes the whole selection, so a retry that sends only the failed rows gets `FLAT_LAY_INVALID`.

## Acceptance mapping

Each check sits at the lowest level that can prove it.

| ID         | Row / risk    | Priority | Level                    | Evidence                                                                                                                                                                                       |
| ---------- | ------------- | -------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 9.2-REVIEW | CI-0, R8      | P0       | Client unit, component   | Candidates show label, category, source, and brand or color when present. Editing one and removing one sends exactly the kept IDs with the final fields. Price shows only when supplied.       |
| 9.2-NOIMG  | CI-0, R8      | P1       | Component, API           | A row without a usable image stays visible with a placeholder and an add-photo action. Confirming it without an image is refused and creates no garment.                                       |
| 9.2-OWNER  | CI-A4, R1     | P0       | API integration          | Member B cannot read, confirm or delete member A's draft. An altered candidate ID, a candidate from another draft, a flat-lay token and a client image URL are each refused in their own test. |
| 9.2-REVOKE | CI-A4, R2     | P0       | API integration          | Consent is revoked between review and confirm: refused, zero garments, zero objects. After consent returns, the old draft is still refused.                                                    |
| 9.2-RACE   | CI-A4, R5     | P0       | Client unit, component   | A deferred review or confirm response resolves after cancel, sign-out and account switch: no preview, no committed callback, no error written over the newer read.                             |
| 9.2-EXPIRE | CI-0, R5      | P0       | Client unit, API         | Controlled clock: valid just before the 15-minute limit, refused at the limit. Previews clear, and expired unsaved rows leave no object behind.                                                |
| 9.2-RETRY  | CI-A8, R3, R4 | P0       | API integration          | Row 1 commits and row 2 fails: the response states each outcome. The retry returns the same garment for row 1 if sent and saves row 2 once. Exactly two garments exist.                        |
| 9.2-LOST   | CI-A8, R3     | P0       | API, web E2E             | The commit succeeds and the response is lost. The retry sends the same save keys and returns the same IDs. Two concurrent confirms also produce one garment per key.                           |
| 9.2-RELOAD | CI-A8, R3     | P0       | Client unit or component | After relaunch, the saved row is in the closet once and the import cannot create it again.                                                                                                     |
| 9.2-MATCH  | CI-0, R7      | P1       | Unit, API                | A possible match is shown and never merged. Keeping it saves a second garment. Only the member's own active garments can match.                                                                |
| 9.2-FLAG   | CI-A9, R6     | P0       | API, component           | Flag off or missing: no entry on web or native, and each import route refuses before the source runs. An ineligible member with the flag on is refused.                                        |
| 9.2-KEEP   | CI-A9, R9     | P0       | Existing suites          | The flat-lay, batch and capture suites pass unchanged with the import flag off.                                                                                                                |
| 9.2-HEAD   | CI-0, R1      | P1       | API integration          | Every import response, errors included, is `private, no-store`. Logs carry no token, image bytes, brand or label.                                                                              |
| 9.2-A11Y   | R10           | P1       | Component, web E2E       | Keyboard path through edit, remove and confirm. Focus returns to the edited row, then to the first failed row after a partial save. Errors are announced. Locale keys match across surfaces.   |

## Where the coverage lives

| File                                                              | Checks                                                                                 |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `packages/api-client/testing/closet-import-capture.spec.ts`       | REVIEW, NOIMG, RACE, EXPIRE, RETRY, LOST, MATCH and REVOKE in the shared state machine |
| `packages/utils/src/wardrobe/closet-import-strings.spec.ts`       | A11Y: ten locales, complete and translated                                             |
| `apps/api/integration/wardrobe-closet-import.integration.spec.ts` | OWNER, REVOKE, EXPIRE, RETRY, LOST, RELOAD, MATCH, NOIMG, FLAG and HEAD over HTTP      |
| `apps/web/src/app/components/closet-import.test.tsx`              | REVIEW, MATCH, NOIMG, RETRY, RACE, REVOKE, FLAG and focus on web                       |
| `apps/mobile/components/wardrobe/closet-import.test.tsx`          | REVIEW, MATCH, NOIMG, RETRY, LOST, RACE and FLAG on native                             |
| `apps/mobile/src/lib/garment-capture-image.test.ts`               | NOIMG: smaller sizes for a large photo, and no file left behind                        |
| `playwright/tests/closet-import-review.spec.ts`                   | One keyboard path through a lost response, a partial save and a retry; one cancel      |
| `maestro/subflows/closet-import-review.yaml`                      | Save three pieces, reopen and see the match, cancel                                    |

- The Maestro steps run at the end of `garment-capture-flow.yaml`. A flow of their own pushed one CI
  shard over its seven-minute budget. `run-maestro.mjs` turns the fixture source on for the local API.
- The Playwright lane leaves the source off and stubs the three routes, so every other browser spec
  still sees the sheet without the entry (`CI-A9`).
- The Maestro steps passed a syntax check only. The pull request's mobile lane is their first run.

## Test rules for this story

- Break one rule per negative test. Each refusal test first proves the same request succeeds unmodified.
- Assert the stored garment rows and storage objects as well as the response.
- Force race order with deferred promises and controlled clocks. No fixed waits.
- API integration runs on an isolated database. Never use port 54322. Set `PLAYWRIGHT_SKIP_DB_RESET=true`.
- No provider call anywhere: the fixture source is the only source in every lane.

## Contract answers that shape the tests

The Contract section of `spec-9-2-import-review-and-save.md` answers the ten questions asked before the
freeze. Three behaviors are easy to misread as defects:

- A storage write that fails leaves the row `in_progress` for 5 minutes 25 seconds, because the write
  may still land. A retry inside that time cannot save it. A failure after about 9.5 minutes cannot
  recover before the draft expires.
- When consent is revoked during the storage write, the whole request answers 403 and nothing is
  saved. When it is also granted again before the write ends, the answer is 400. The private object
  stays until the draft expires, then retention removes it.
- Closing the review while a save is under way hides its result. The garment may still be saved, and
  then shows after the closet reloads.

## Exit gate

- Every P0 check passes. P1 checks pass or have a reason recorded here.
- Zero duplicate garments and zero accepted cross-account operations across the suites.
- `guardian-lock-route-sweep.spec.ts` covers each new route, and the generated client is current.
- All CI checks are green except the Vercel deploy checks that are paused until 2026-12-30.
