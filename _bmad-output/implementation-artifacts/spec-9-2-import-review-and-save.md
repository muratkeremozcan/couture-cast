---
title: 'Story CC-9.2: Review and save imported pieces'
type: feature
ticket: '9-2-import-review-and-save'
created: '2026-12-24'
status: in-review
baseline_revision: 'bc6ed5c923a6e5cbd77214c8962485da5321a210'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran:
  - quick
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/spec-closet-import-expansion.md'
  - '_bmad-output/test-artifacts/test-design-9-2-import-review-and-save.md'
---

<frozen-after-approval>

## Intent

**Traces:** CI-0; CI-A4, CI-A8, CI-A9 (fixture source)

**Problem:** Outfit photos, product matches and receipts will all return pieces a member may own.
There is no shared place to check those pieces before they enter the closet.

**Approach:** Add one private review for import candidates on web and native, fed by a fixture source.
The member picks, corrects and confirms pieces. The server saves each one through the existing
reviewed-piece commit and reports each result.

**Success signal:** With the fixture source on, a member keeps two of the pieces, one save fails, the
retry adds only that one, and the closet holds two garments.

## Boundaries & Constraints

**Always:** Bind every candidate to one account, one draft, 15 minutes and the consent state at
review. Resolve source images on the server. Recheck the source, the upload policy and consent on
save. Keep responses private and no-store. Clear previews on cancel, expiry, sign-out and account
change. Show possible matches and let the member add a second copy.

**Never:** No worn-photo processing (CI-1), product search (CI-2) or receipt intake (CI-3). No
provider, no production source, no PostHog change, no migration. No invented price or thumbnail. No
silent merge or drop. No change to single, batch or flat-lay behavior or the flat-lay person check.

## I/O & Edge-Case Matrix

| ID    | Input / State                                        | Expected behavior                                                                          |
| ----- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| CI-0  | Draft with five pieces; one removed, one edited      | Only kept pieces are saved, with the final tags.                                           |
| CI-0  | Piece without a category or comfort range            | Saved as a garment that still needs tags.                                                  |
| CI-0  | Piece without a source image                         | Row stays with a placeholder and Add your photo. It cannot be kept until a photo is added. |
| CI-0  | Piece looks like one already owned                   | The match is shown and the piece starts unselected. Selecting it saves a second garment.   |
| CI-A4 | Forged, altered, expired, foreign or mixed-draft row | 400, nothing saved.                                                                        |
| CI-A4 | Guardian consent revoked, or revoked and re-granted  | 403 while revoked. 400 for the old draft after a new grant. Nothing saved.                 |
| CI-A4 | Cancel, sign-out or account switch in flight         | Previews clear. A late response adds no preview, callback or error.                        |
| CI-A8 | One row saves, one fails                             | Both outcomes are returned. Retry sends the unsaved row only, and it is saved once.        |
| CI-A8 | Save lands but the response is lost                  | The same keys return the same garments.                                                    |
| CI-A8 | App relaunches, then the same source is reviewed     | A new draft starts. Pieces already saved show as matches and start unselected.             |
| CI-A9 | Source off, or member not allowed to upload          | No entry on either client. Review and confirm refuse before the source runs.               |

</frozen-after-approval>

## Contract

All routes sit under `/api/v1/wardrobe/imports`, use `RequestAuthGuard`, and answer
`private, no-store`, errors included. The zod source is
`packages/api-client/src/contracts/http/closet-import.ts`.

| Route           | Body                                           | 200                                                    | Refusals                                                                     |
| --------------- | ---------------------------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `GET /sources`  | none                                           | `{ sources: [{ id: 'fixture', kind: 'receipt' }] }`    | Source off or upload not allowed: 200 with `[]`; 403 for a locked teen       |
| `POST /review`  | `{ sourceId }`                                 | `{ draftId, sourceKind, expiresAt, candidates[1..5] }` | 400 `IMPORT_INVALID`, 403 `GUARDIAN_CONSENT_REQUIRED`, 503 `IMPORT_DISABLED` |
| `POST /confirm` | `{ items[1..5]: { id, token, tags, photo? } }` | `{ results: [...] }`, one per item, same order         | The same, plus 413                                                           |

- Candidate: `{ id, token, label, brand|null, colorFamily|null, tags, preview|null, possibleMatches[0..3] }`.
  `preview` is base64 WebP. `tags` is the flat-lay tag shape. `possibleMatches` are garments.
- `photo` is a base64 JPEG, PNG or WebP of at most 600 KiB and at least 256 px per side. It is
  required for a candidate without a preview and refused with 400 for one that has a preview.
- Consent revoked during a save answers 403, and consent that changed answers 400, when nothing was
  saved. When a piece was saved first, the answer is 200 and the others fail with `IMPORT_DRAFT_ENDED`.
- Result: `{ id, status: 'saved', garment }`, `{ id, status: 'in_progress' }` or
  `{ id, status: 'failed', code }`. `in_progress` means the save may still land, so
  the retry can take a few minutes. Codes: `IMPORT_SAVE_FAILED` (nothing started, retry now), `IMPORT_PHOTO_INVALID`
  (choose another photo), `IMPORT_KEY_REUSED` and `IMPORT_UNAVAILABLE` (final).
- Source switch: `CLOSET_IMPORT_FIXTURE=true` on the API, honored only when
  `allowsTestOnlySecrets()` is true. Clients have no flag; they show what `GET /sources` returns.

Answers to the test design's questions:

1. Yes, one outcome per row.
2. Yes. Each row has its own reservation, key and payload hash.
3. A key reused with different tags or photo is refused for that row with `IMPORT_KEY_REUSED`. The
   stored garment is unchanged. Clients lock a row once it has been sent.
4. The token carries a digest of the member's guardian consent rows. A revoke and a new grant change
   it, so the draft fails with `IMPORT_INVALID`. Cancel is client side: it aborts the request and
   discards the tokens, which exist nowhere else.
5. Yes: `couture/wardrobe/closet-import/v1`.
6. The early expiry in `wardrobe-retention.service.ts` covers the `closet-import:` prefix too.
7. One to five.
8. `CLOSET_IMPORT_FIXTURE`. Off answers 503 `IMPORT_DISABLED` on review and confirm. The auth and upload guards run before it; the body, token and source after it.
9. Server side, over the member's active committed garments: the same image digest, or the same
   category with at least one of subtype, material and color family equal and none in conflict.
10. The member starts again. Saved pieces come back as matches.

Test IDs, the same on web and native: `closet-import-entry`, `closet-import-review`,
`closet-import-row-N`, `closet-import-keep-N`, `closet-import-edit-N`, `closet-import-remove-N`,
`closet-import-photo-N`, `closet-import-match-N`, `closet-import-status-N`, `closet-import-save`,
`closet-import-cancel`, `closet-import-done`. `N` is the position in the draft, from 0, and does not shift after a removal.
Web also has `closet-import-photo-input`.

Fixture pieces in order: white T-shirt (top), striped shirt (top), blue jeans (bottom), black boots
(no category), wool scarf (no image).

## Code Map

- `packages/api-client/src/contracts/http/flat-lay.ts` -- `flatLayTagsSchema` is reused for tags.
- `packages/api-client/src/flat-lay-capture.ts` -- request, session ticket and deadline pattern.
- `apps/api/src/modules/wardrobe/flat-lay.service.ts` -- token signing to share; behavior unchanged.
- `apps/api/src/modules/wardrobe/wardrobe.service.ts` -- `commitGarmentRequest` publishes, replays
  and moves a reserved row. `reserveFlatLaySelection` stays whole-selection.
- `apps/api/src/modules/wardrobe/wardrobe-publication.ts`, `wardrobe-retention.service.ts` --
  reservation prefixes and early expiry.
- `apps/api/src/bootstrap/configure-app.ts`, `apps/api/src/logger/request-context.ts` -- body limit and
  private route list.
- `apps/web/src/app/components/{garment-capture-modal,flat-lay-capture}.tsx` and
  `apps/mobile/components/wardrobe/` equivalents -- entry, review host, tag form to reuse.

## Tasks & Acceptance

**Execution:**

- [x] `packages/api-client` -- contract, OpenAPI registration, generated client, review state machine.
- [x] `packages/utils/src/wardrobe/closet-import-strings.ts` -- copy for ten locales.
- [x] `apps/api/src/modules/wardrobe/` -- fixture source, controller, service, per-row commit, matches, retention.
- [x] `apps/web/src/app/components/closet-import.tsx` -- entry and review in the capture modal.
- [x] `apps/mobile/components/wardrobe/closet-import.tsx` -- the same.
- [x] TEA: coverage from the test design.
- [x] `learning-path-step-by-step.md` -- Step 128 and test cross-links.

**Acceptance Criteria:**

- CI-0, CI-A4, CI-A8, CI-A9: the matrix above holds on web and native.
- WHILE the fixture source is off, the capture modal shall look and behave as before.

## Implementation Notes

- The builder implemented this directly instead of through a subagent, because the contract was agreed
  with the tester while the code was being written.
- Token signing moved from the flat-lay service to `review-token.ts`, and the client request from
  `flat-lay-capture.ts` to `capture-request.ts`. Flat-lay behavior is unchanged.
- A failed storage write keeps its publication claim for about five minutes, so that row answers
  `in_progress` and the copy asks the member to try again in a few minutes.
- Opening the capture sheet now sends `GET /sources`. A failed or empty answer shows no entry.
- The batch photo checkbox on web had the same oversized box as the new one. Both are fixed.

## Plan Change Log

## Review Triage Log

Pass 1, 2026-12-24: one independent review, every finding checked against the code. The Codex Security
scan did not run: the Codex account is out of quota until 2026-12-26. It is still owed on this change.

| Finding                                                                        | Verdict | Action                                                                                       |
| ------------------------------------------------------------------------------ | ------- | -------------------------------------------------------------------------------------------- |
| A photo still being prepared was dropped when the member pressed Add           | medium  | Patched. The row shows that it is being prepared, and Add waits for it                       |
| Consent revoked during a save answered 200 and left the draft on screen        | medium  | Patched. The request answers 403, and the client drops the draft                             |
| The check inside the save did not compare the draft's consent                  | medium  | Patched. A changed consent answers 400 and saves nothing                                     |
| A piece that was already saved could be reported as failed                     | medium  | Patched. Saved pieces are answered from their garment first                                  |
| A detailed own photo could exceed the size limit with no way forward           | medium  | Patched on both clients. Smaller sizes are tried before the photo is refused                 |
| The match lookup had no upper bound                                            | low     | Patched. Two bounded reads. A per-member review limit waits for a source that does real work |
| Two photo picks for one row could finish out of order on web                   | medium  | Patched. The latest pick wins                                                                |
| `CLOSET_IMPORT_FIXTURE` was missing from `.env.example`                        | low     | Patched                                                                                      |
| Tester: a piece and a garment that both lack an image ranked as the same image | low     | Patched                                                                                      |

Pass 2, 2026-12-24: CodeRabbit on `2c2e0d5ae`. Six findings are on this story. Six more are on CC-9.1
code that is already in main and went to the coordinator.

| Finding                                                                     | Verdict | Action                                                                               |
| --------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------ |
| A saved piece was not reported when consent changed during the same save    | medium  | Patched. Saved pieces are reported, and the rest end the draft                       |
| Recovery could report a garment saved with other choices                    | medium  | Patched. Recovery compares the key and the choices                                   |
| An answer that left a piece out could close an expired review as complete   | medium  | Patched. Completion is judged by the pieces that were sent                           |
| The exact-image match limit was shared by the whole draft                   | low     | Patched. Each image is read apart                                                    |
| The larger confirm body was parsed before sign-in while imports are off     | low     | Patched. The larger limit applies only while a source is on                          |
| Maestro reused a running API without the fixture, and a retry kept garments | low     | Tester. The flow refuses such an API, and each attempt first removes earlier imports |

## Design Notes

- **No stored draft.** Signed candidates hold the draft, as in flat lay. Nothing private waits in the
  database, and cancel has nothing to delete. CI-3 receives mail while the member is away, so it will
  need a stored draft of its own.
- **Environment switch.** A registry flag must exist in production PostHog or the hourly drift check
  fails. The fixture can never run there, so the switch is an API variable. Each real source adds its
  own registry flag.
- **Brand, color and label** help the member recognize a line. A garment has no columns for them, so
  they are not saved. CI-2 owns the product snapshot.
- **Price** is absent because no source supplies one.

## Verification

**Commands:**

- `npm exec --workspace @couture/api-client vitest run testing` -- expected: pass
- `npm exec --workspace api vitest run src/modules/wardrobe src/modules/auth src/bootstrap` -- expected: pass
- `tsc --noEmit` in `packages/utils`, `packages/api-client`, `apps/api`, `apps/web` and `apps/mobile` -- expected: no new errors
