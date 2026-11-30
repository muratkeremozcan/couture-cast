# Native Community photo face-cover acceptance

Step 101 starts at `ca372f5f2815192dfdc19f97744a3af1c4caab7f`. The native
composer renders privacy help for Community photos and hands the authorized
server PNG to Save or Share. PR #323 shipped the editable browser flow.

| Acceptance | Risk                                     | Required evidence                                                                                                                                                                                                                                                                                                                                                                             |
| ---------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 101-OWNER  | P0 cross-account or stale export         | Open through the owned Community detail. Other members' posts and outfits lack the editor. Hold authorization across sign-out, source replacement and same-source Community re-verification. Drop stale work and require fresh approval after re-verification while preserving privacy intent. A denied or changed source produces zero writes and handoffs.                                  |
| 101-BYTES  | P0 original exposure or unreviewed image | Approve the loaded synthetic edited PNG. Require the preview, cached file and receiver bytes to have one SHA-256. Require a different original SHA-256 and keep that original SHA in each Save/Share authorization. Independently decode RGB PNG output and check opaque covered landmarks, unchanged outside pixels, size and image framing. A bad edited digest must fail before any write. |
| 101-EDIT   | P0 implicit original export              | Before approval, after undoing the final cover, and during or after an encoding error, disable Save and Share. Check Retry, explicit Use original, and Cancel. Confirm manual placement works with detector absent, empty or failing if a detector ships. Invalidate late suggestions after a manual start or ownership change.                                                               |
| 101-ASYNC  | P0 permission or system handoff race     | Hold permission, file write and Share settlement. Assert permission precedes Save authorization and writer. Check denial and late permission, abort before handoff, suppression of stale settlement, Save cleanup and Share lease.                                                                                                                                                            |
| 101-A11Y   | P1 editor is unusable at phone width     | Confirm touch coordinates honor the scaled photo offset and dimensions. Place two corners with labeled marker buttons. Check deliberate focus after open, final Undo, retry, and Cancel. At a narrow phone width and increased text size, confirm controls and Cancel remain reachable. Record the platform, OS, font scale and evidence type for each device observation.                    |
| 101-ORIG   | P1 original flow regression              | Preserve the original digest and Save, Share, Cancel order before activation and after explicit Use original. Keep watermark, source opener return, iOS add-only access and Android permission paths. Run the existing web privacy matrix and native original regression lanes.                                                                                                               |

The component cases exercise the composed UI with controlled network, file
system, and OS boundaries. The adapter tests inject bad digests on both platform branches. The
standard Android Maestro PR runs the real editor and two touch covers through
Expo Go on a synthetic post in its local fixture storage. The native Save
matrix opens the owned synthetic photo and compares a fresh OS photo-library
resource with the loaded edited preview and the original PNG. Android's
separate test app receives Share via the real chooser. The iOS simulator
observes the actual UIKit activity-item file and verifies its leased bytes.
The two Share checks independently inspect masked landmarks.
Keep private snapshots and raw device outputs inside the harness. Public proof
may report case, platform, device class, and validation results.

The coordinator schedules device jobs after the Step 100 runs settle. For the
candidate, record the exact workflow name, event, SHA, run ID, attempt and
conclusion for every applicable PR workflow. Check mobile workspace coverage
and the share-card browser privacy lane. Check selector results against the
changed files and verify expected jobs executed. Capture every CodeRabbit
thread and review-body finding under the two-round limit. Native dispatches
must identify the candidate SHA and the actual editor case. The
original-only Step 100 runs cover the baseline. The final exact-head Android
dispatch uses existing lanes and caps. The API32 all-1 and API36 matrix-1
jobs prove edited Save. The API36 interaction job proves the chooser receiver.
The isolated iOS 18.5 dispatch proves edited Save on shard 1 and UIKit
handoff on shard 4. Physical screen-reader speech and store
availability require their own evidence.

## Device measurements and accessibility

The exact native Save cases require the registered encoder marker and record
encoding time, sampled process memory before and at peak, and PNG size on
the 1080 by 1350 synthetic card. The measurement accepts an encode within
five seconds, a sampled peak increase of at most 64 MiB, and the existing
3 MiB file limit. The memory reading is process-level and sampled.

The owned native matrix also stages regular and small synthetic portrait
pairs and a blank photo. The local probe runs the stock platform detector.
Its report exposes only availability, time, counts and landmark coverage.
Two distinct actionable suggestions must cover both eyes and the mouth on
each face at both sizes, with zero suggestions on the blank control.
The release path remains manual on a platform until device evidence meets
that bar and a focused follow-on verifies any user-facing detector change.

The pre-existing Android TalkBack lane and iOS XCTest share lane exercise an
actual phone viewport. They check the editor and reviewed headings, manual
placement, final Undo, a one-shot encoder failure followed by Retry, and
Cancel restoring the Community opener. Android checks the active TalkBack
node. iOS checks the posted native focus request and captures the synthetic
editor in the test result. The original iOS outfit presenter case still runs.
