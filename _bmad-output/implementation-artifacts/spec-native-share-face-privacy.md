---
title: 'Step 101: Cover faces in native Community Share cards'
type: feature
ticket: ''
created: '2026-11-30'
status: in-review
baseline_revision: 'ca372f5f2815192dfdc19f97744a3af1c4caab7f'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran: [claude-code, codex-security]
review_loop_iteration: 0
context:
  - '_bmad-output/implementation-artifacts/spec-share-photo-face-privacy.md'
  - '_bmad-output/implementation-artifacts/epic-7-context.md'
---

<frozen-after-approval>

## Intent

Members can cover faces in their own Community Share card on iOS and Android before saving it or handing it to another app.
The existing native composer opens a local editor and displays the flattened PNG before allowing export.

## Boundaries & Constraints

Keep the existing source eligibility, consent, server composition, original digest authorization and audit, permission prompt, file ownership and native handoff.
Keep the redacted PNG in memory until the existing verified file boundary writes it for the selected action.
Use synthetic pictures and receivers for proof.
Evaluate a one-action local detector and the existing PNG encoder without a remote model, image upload or paid provider.

## I/O & Edge-Case Matrix

| Scenario                                                  | Expected behavior                                                                                                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Eligible Community photo                                  | Hide faces opens the manual editor. Two points within the photo place an opaque rectangle. Standard controls offer equivalent marker movement and activation. |
| Undo, Retry or Cancel                                     | Undo removes the pending corner or latest cover. Retry retains covers. Cancel discards the edits and returns focus to the opener.                             |
| Source, composition, ownership or access changes          | Discard stale results and approvals. Same-source access verification retains privacy intent. Identity or source replacement drops the old edit.               |
| Edited preview and export                                 | The same loaded PNG and its client digest reach each receiver only after authorization of the original server digest.                                         |
| Rendering, stale authorization, denial or storage failure | Block the affected handoff and show recovery without falling back to the original.                                                                            |
| Outfit card                                               | Existing preview, Save and Share behavior apply.                                                                                                              |

</frozen-after-approval>

## Code Map

- `apps/mobile/components/share-card-composer.tsx` owns the composition, preview load, operation generations, safe areas and accessibility focus.
- `apps/mobile/components/android-share-card-presentation.tsx` and `apps/mobile/src/lib/share-card-presentation.ts` retain the Android presentation through Fabric root recreation.
- `apps/api/src/modules/share-cards/share-cards.service.ts` reauthorizes the original PNG and writes the existing export audit.
- `apps/mobile/src/lib/share-card-file.ts` verifies the outgoing PNG digest and owns the native cache write.
- `apps/mobile/src/lib/share-card-save.native.ts` and `apps/mobile/src/lib/share-card-share.native.ts` commit the existing native adapters under the global operation guard.
- `apps/mobile/src/lib/garment-capture-image.ts` already uses `pngjs/browser` on mobile.

## Tasks & Acceptance

- [x] Add the bounded pixel editor, native placement controls and translations under `apps/mobile/`.
- [x] Bind preview approval and native handoff to one edited payload in the composer and adapters.
- [ ] Record synthetic encoder and detector evidence and the native phone layout and focus checks.
- [x] Integrate TEA acceptance and receiver tests and add Step 101 to `../project-knowledge/learning-path-step-by-step.md`.
- [ ] Freeze a committed candidate for full static and security review. Triage CodeRabbit and verify exact PR checks.

Given a current eligible card, when the member reviews their manual covers and the edited PNG loads, then Save and Share can hand off only those reviewed bytes after a fresh authorized prepare request.
Given change or failure before handoff, when the member invokes or retries an export, then stale or unapproved bytes cannot leave the app.

## Implementation Notes

The app's existing `pngjs/browser` took about 0.5 s to decode and 1.1 s to encode
the 1080 × 1350 synthetic portrait in host Hermes with a fixed filter.
The high-entropy synthetic card took about 0.8 s to decode and 1.8 s to encode.
The async browser build still put roughly 1.1 s of portrait encoding in one timer
callback. The dedicated Expo module draws the rectangles and encodes RGB PNG on
the platform background queue. A macOS probe of the Swift renderer took 39 ms
and matched all 157,700 covered and 1,300,300 outside pixels. The host probe
does not establish native-device timing or memory use.

Expo Go uses the existing PNG package and the composer keeps native handoff
availability checks. The platform output is stripped to the structural RGB PNG
chunks and validated before the reviewed digest is computed. The shared
validator keeps its existing size, framing and CRC checks with table-based CRC
and base64 decoding.

The iOS Vision host probe found two synthetic faces at both tested sizes and
zero in a blank control. Android's on-device platform detector supplies eye
geometry. The native device fixtures measure both systems with regular and
96-pixel synthetic portrait pairs and a blank control. The fixture records
latency, face count and landmark coverage. The production editor's manual
path is available on both platforms. Automatic suggestions require actionable
device results and a focused review of the product integration. The existing
[web treatment and workflow](spec-share-photo-face-privacy.md) supply the
color, labels and review sequence.

The existing native jobs collect encoder elapsed time, PNG bytes and peak
process memory sampled at the decode, draw and output boundaries. The sample
uses iOS physical footprint and Android PSS. The acceptance caps are five
seconds, 64 MiB above the starting sample and the existing 3 MiB PNG limit.
The small-phone path checks opening, placement, final Undo, Retry, reviewed
preview and Cancel. Android supplies active TalkBack node evidence. The iOS
fixture observes attached focus requests. Physical screen-reader speech is
outside this evidence.

Android originals run `46410967151` at `8dc6a56d` proved real edited Save in
API32 job `141821460962` and API36 job `141821460735`. Both saved PNGs matched
the approved digest, the covered landmarks and the untouched pixel samples.
The native encoder used 98 ms and a 6,908 KiB sampled increase on API32, and
103 ms and a 6,500 KiB sampled increase on API36. Both local Android detector
probes returned `probe_failed` with `actionable: false`. These runs did not
produce regular, small or blank detector results. Android offers manual covers.
The iOS detector remains a fixture probe pending device evidence.

## Plan Change Log

The maintainer requested the device-local detector evaluation after the full
review. Provisioned device fixtures run the probes on the existing Android
originals and iOS 18.5 branch workflows. Expo Go exercises the real composer
with its existing Share bridge availability.

## Review Triage Log

The full independent and defensive static reviews used
`ca372f5f2815192dfdc19f97744a3af1c4caab7f..4c08b6341fa35ae68bbbb9c17f7261cadcb8de83`.
The full-index binary diff SHA-256 was
`d355877f42d6f6dfb55828795c54e0b307b75ceb618e6bf30148125dab93063d`.

| Finding                                   | Disposition                                                                                                                                              |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1, automatic suggestions                 | Evaluate both OS-local detectors on the target devices. Manual covering stays available.                                                                 |
| M2, encoder and interaction evidence      | Require native runtime metrics and small-phone focus proof in the existing device jobs.                                                                  |
| L1, Android root recreation               | Retain the rectangles for the same source and digest. The replacement root requires a new review.                                                        |
| L2, outfit UIKit coverage                 | Keep the original outfit witness and exercise edited Community in a separate case.                                                                       |
| L3, Undo focus                            | Check that the last focus move returns to the cover area.                                                                                                |
| L4, offline export                        | Hold the reviewed PNG through offline failure and check a fresh explicit Share.                                                                          |
| L5, aligned second corner                 | Keep the first corner and tell the member to choose the diagonal opposite corner.                                                                        |
| L6, preview description                   | Read the original card description before the accessible placement control.                                                                              |
| Defensive static, access lifetime         | Synchronously retire the active source on known denial or eviction. Cover owner cancellation, foreground re-verification and the image failure revision. |
| Defensive static, stale receiver evidence | Require a fresh receiver file and validate an extracted PNG before publishing it as evidence.                                                            |

## Design Notes

Use the mobile Share composer layout and the shipped web privacy reference from PR #323.
The editor uses the original card's photo bounds and the shared cover color.
Show the full flattened composition at review and keep a side gutter for scrolling.
Keep native Save and Share as the owners of permission, file lifetime and system UI.

## Verification

- Run type checking and targeted lint locally.
- Run the existing PR workflows on the exact head. The coordinator owns scheduled device proof on both adapters.
