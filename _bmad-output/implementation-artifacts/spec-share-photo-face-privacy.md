---
title: 'Face privacy when sharing a photo'
type: feature
ticket: ''
created: '2026-11-29'
status: built
baseline_revision: '0615a03b08afd08816372bc8eb640b49f8b3aa95'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [antigravity, codex-security, ux]
review_loop_iteration: 0
context:
  - '_bmad-output/implementation-artifacts/epic-7-context.md'
---

<frozen-after-approval>

## Intent

Members can obscure faces before sending their own Community photo off-platform.
Add Hide faces to the web Community Share card. Let the member add and undo
opaque covers, review the outgoing PNG, then use the existing Share or Download.
Suggest covers with on-device detection where the browser and platform support it.

## Boundaries & Constraints

**Always:** Default to the current original-card flow. Keep member, source, and
share-capability checks and the existing server export audit. Export only the
reviewed, flattened bytes while Hide faces is selected. Provide retry, cancel,
and an explicit Use original action.

**Never:** Send photos or face coordinates to a detector service. Include source
images, face coordinates, or unnecessary metadata in outputs or telemetry.
Change Community publishing, uploads, account access, or native UX in this slice.

## I/O & Edge-Case Matrix

| Scenario                              | Expected behavior                                                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Multiple faces                        | Add suggested covers where available and let the member correct the result.                                  |
| No face found or unsupported          | Offer manual covers and keep exports unavailable until a cover is applied and reviewed.                      |
| Local rendering failure               | Keep privacy selected, allow retry or cancel, and block export.                                              |
| Source, member or composition changes | Discard covers, preview, review confirmation and cached authorization. Require fresh review or Use original. |
| Save or Share rejects source          | Block handoff and preserve the existing recovery and audit behavior.                                         |

</frozen-after-approval>

## Code Map

- `apps/api/src/modules/share-cards/share-card-renderer.ts` composes the photo
  into the Community card. The outfit branch renders category SVGs.
- `apps/api/src/modules/share-cards/share-cards.service.ts` re-renders and checks
  the server PNG SHA for both export purposes, then checks the source under lock
  with an export audit. Native save and share forward this API PNG.
- `apps/web/src/app/components/share-card-dialog.tsx` owns the owner-facing
  preview, account, source, export and recovery state.
- `apps/web/src/lib/share-cards.ts` verifies server bytes and sends a File or
  downloads a Blob. `packages/api-client/src/share-card-png.ts` validates the
  1080 by 1350 RGB PNG format and forbids ancillary chunks.

## Tasks & Acceptance

- [x] `apps/web/src/lib/share-card-face-privacy.ts` converts cover regions to
      replacement pixels and verifies the bounded, metadata-free PNG.
- [x] `apps/web/src/app/components/share-card-face-privacy.tsx` presents
      reversible manual covers, detection suggestions, and a review action.
- [x] `apps/web/src/app/components/share-card-dialog.tsx` and
      `apps/web/src/lib/share-cards.ts` bind the exact edited Blob to the live
      preview and the existing source authorization. Localize new web controls.
- [ ] TEA verifies pixel output, byte identity and failure paths in
      `playwright/tests/share-card-export.spec.ts` in the existing share-card lane.
- [x] Pin one candidate and review it with Antigravity and defensive static
      Codex Security on the same revisions.

- Given the owner opens the Community card at phone width, when they cover
  faces and review the preview, then Share and Download use that exact PNG.
- Given the owner has an edited preview, when the source or member changes
  before handoff, then the stale result cannot leave the app.
- Given the owner chooses Use original, when they export, then the current
  original-card authorization and payload apply. Outfit cards omit Hide faces.

## Implementation Notes

The click-only fallback uses the pinned TensorFlow.js CPU backend and BlazeFace
model. The worker receives five bounded, local 128 × 128 samples, terminates on
completion, timeout or cancellation, and uses versioned same-origin assets.
Stock iOS Safari and Android Chrome virtual devices and phone-width Chromium
and WebKit found both sizes of synthetic face and zero faces on the blank
control. The standalone encoder produced opaque replacement pixels and a
matching PNG SHA. App-level handoff and phone UI evidence come from CI.

## Plan Change Log

The pinned review expanded browser coverage to the packaged worker and
required a standard Mark corner button in the marker controls. The same
repair clears obsolete recovery on refresh and keeps Hide faces selected
when Community access revalidation suspends the current dialog.

## Review Triage Log

Antigravity, UX, and defensive static Codex Security reviewed
`0615a03b08afd08816372bc8eb640b49f8b3aa95..dab0f1c4a356c43c3a511988b4cf035d674bc250`.

| Finding                                         | Repair                                                                                                                                   |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Antigravity F1 and Codex Security SEC-EXPORT-01 | Retain Hide faces through same-session suspension. Clear approval and export authorization.                                              |
| Antigravity F2                                  | Add a packaged-worker browser smoke with positive synthetic faces and unit coverage for worker, bounds, and PNG behavior.                |
| Antigravity F3 and UX                           | Provide a discoverable marker disclosure and a standard Mark corner button. Keep touch and keyboard placement.                           |
| Antigravity F4                                  | Clear abandoned busy state when rapid watermark reversal restores the valid composition.                                                 |
| Antigravity F5                                  | Clear stale recovery on refresh. Preserve the fresh editor and review heading focus.                                                     |
| Antigravity F6                                  | Use the packaged worker on native detector failure with the current abort signal.                                                        |
| Antigravity F7 and UX                           | Return focus to placement after final Undo or a retry with a pending corner. Add Axe assertions.                                         |
| Antigravity F8                                  | Add the direct Share payload guard, pointer capture handling, wrap spacing and locale tests. Extend stale and activation retry coverage. |
| Codex Security SEC-EXPORT-02                    | Suppress original-image drag and native context actions inside the privacy editor.                                                       |

## Design Notes

The server authorizes the same base SHA it verifies today. The browser
validates the derived PNG independently, using its immutable Blob for both
preview and handoff. Editing and confirmation are local to one composition.
Opaque covers replace pixels entirely and remain visible at phone width.
Use the platform detector where present. In standard browsers lacking it, the
same-origin CPU worker suggests covers. Manual covers work independently of
detection and cancel pending suggestions when placement begins.

Use the standardized CompressionStream deflate encoder for the RGB PNG
scanlines. Keep the original preview test ID `share-card-preview`, and use
`share-card-cover-area` for the pointer input directly over the photo.
Existing labels communicated to TEA are Hide faces, Use original, Undo last cover,
Review covers and Retry preview. Draw manual rectangles by dragging or selecting
two corners, with a keyboard equivalent. The detector adapter returns full-card
pixel boxes. Unsupported detection, rejection or no detections all leave the same
manual input available.

TEA owns `playwright/tests/share-card-export.spec.ts`,
`playwright/support/share-card-face-privacy.ts`, and the fixture and
matrix scripts under `scripts/e2e-share-card/`. Work only on product
code and locale catalogs. The shared index and commits belong to the builder.
Run targeted typechecks/lint only. The trio rules reserve the product test
suites for CI and prohibit default local database use.

## Verification

- Run touched workspace typechecks and lint locally.
- Use the existing CI share-card lane for browser and device regression proof.
- Check synthetic captures at phone width and inspect the outgoing PNG bytes.
