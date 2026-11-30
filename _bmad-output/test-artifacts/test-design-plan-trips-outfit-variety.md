# Test design for Plan Trips and outfit variety

Learning path [Step 99](../project-knowledge/learning-path-step-by-step.md#step-99-make-weekly-plan-easier-to-use).
Base `24030ed38951288d298f4063b2fa9dfdd473b3f9`. Use synthetic members,
wardrobes, locations, trips, and packing items.

| Priority | Risk                                                     | Acceptance evidence                                                                                                                                                                                                                                                                                                                         |
| -------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0       | A phone member misses Trips                              | Start on Looks > Plan with no scroll. On web and native, measure ready and sparse weeks at 390 × 844, preserve ordered targets and the seven-target ceiling, and keep the first Morning outfit and action within the 360 × 640 content band.                                                                                                |
| P0       | The jump loses the member's place                        | Activate Trips from the first fold. Confirm the existing Trips destination is visible and focused. Verify focus and scroll on return through the web page control, browser Back, and the native return control.                                                                                                                             |
| P0       | The generator repeats an outfit when alternatives fit    | Use a unique saved location without a weather snapshot. Drive the actual mobile-web entry with one suitable dress and suitable separates, then with multiple dresses. Compare garment compositions for the same Morning scenario across consecutive dates and repeat the read after reload.                                                 |
| P0       | A cache refresh overwrites a member's reshuffle          | Plant an eligible legacy generated fallback row with a valid payload and matching legacy fingerprint. Keep another date reshuffled through its public action. Require the generated row to refresh once and the reshuffled date to keep its source, version, and composition. Cover the conditional write when a concurrent reshuffle wins. |
| P1       | Rotation selects unsuitable or incomplete pieces         | Use the shared policy tests to exercise a one-outfit closet, unsuitable alternates, real versus sample pieces, and deterministic reload. Keep published weather and sample indicators aligned with each actual result.                                                                                                                      |
| P1       | Trips navigation bypasses gates or disturbs private data | Exercise no session, free access, gate refusal, and account switch. Retain existing authorized trip assignment, reopen, and packing confirmation coverage.                                                                                                                                                                                  |

Measure the first fold against the app header and bottom navigation. Archive the
ordered target keys, measured rectangles, and browser screenshots by exact
candidate SHA. Native Chromium verifies focus and layout. Android and iOS
screen-reader speech would require device evidence.

Use the existing GitHub Actions lanes for executable acceptance. Reconcile every
PR check, workflow conclusion, retry, and policy skip for the same published head
before reporting it ready. Builder owns dependencies, staging, commits, and publication.
