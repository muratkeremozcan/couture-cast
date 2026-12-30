# Mobile flow inventory

MW-01 at [e96915e](https://github.com/muratkeremozcan/couture-cast/tree/e96915e05bf010ee5e5c4f6461ada2f4fcc9ee51), 2026-12-29.
**41 root flows** comprise 37 members, two guests, one visual regression and one native export.
The nightly sign-in is a separate native journey assembled by the runner.

The 84 distinct YAML files include 361 explicit visibility checks, 267 wait conditions,
139 scroll targets and 66 screenshot sites across the roots and native sign-in.
Follow each `runFlow` edge for nested assertions, including repeated calls with different parameters.
Source lines include optional waits, conditional branches, retries and cleanup. These are static
sites. Only a device run can establish which branches executed.

## Nightly sign-in

[Attempt 1, job 160804268803](https://github.com/muratkeremozcan/couture-cast/actions/runs/52008249474/job/160804268803)
failed during Android live font scale (release, settings).
[PR 385](https://github.com/muratkeremozcan/couture-cast/pull/385) records two driver losses
during email entry. The cause remains unknown.
The [nightly harness](https://github.com/muratkeremozcan/couture-cast/blob/a67d22579a29981527f2d5f56ef1ab62c57ce495/scripts/run-story68-native.mjs#L723-L757)
reached [email input](../../../maestro/story65/signin-request.yaml#L27) on its debug client.

1. The [API 36 Play Store Pixel 6 job](../../../.github/workflows/android-native.yml#L548)
   uses x86_64, 4096 MB and disabled animations.
   [deviceCommands](../../../scripts/ci/android-live-font-legs.mjs#L172) installs the debug APK,
   opens the app and signs in. Only then does it install Release with the session intact.
   Distinguish this from clean Release login in B and C.
2. [signin](../../../scripts/run-story68-native.mjs#L724) opens the tabs, sets en-US and
   selects a ready owned identity.
   [Request](../../../maestro/story65/signin-request.yaml) opens Profile, notifications and
   Sign in. It waits for Send, types the address, checks the whole address, submits and
   checks the code-sent status. Android uses the second label match. iOS uses the input ID.
   The [driver recovery](../../../scripts/run-story68-native.mjs#L700) can restart the request
   once from the tabs. Record it separately from the YAML's bounded action retries.
3. The [local Auth proxy](../../../scripts/e2e-share-card/auth.mjs) supplies a newly issued
   code for that address through private storage. [Verify](../../../maestro/story65/signin-verify.yaml)
   requires the typed code, submits and waits for the member's
   [notification controls](../../../maestro/story65/wait-notification-settings.yaml).
   The runner reopens the tabs. For B/C also require independent backend identity confirmation.
   Keep credentials, raw auth logs, field values and screenshots private.

## Root cases

The [PR matrix](../../../.github/workflows/pr-mobile-e2e.yml#L190) runs Android API 34,
google_apis x86_64 on medium_phone for rows 1 through 14. Rows 1 through 13 use a member.
The [local runner](../../../scripts/run-maestro.mjs) also accepts those member cases on iOS.
The face-cover flow guards its entire body on Android. Counting that file on iOS gives no evidence.
Rows 14 and 15 are Android only. Native export has distinct Android and iOS jobs.
The smoke selection is analytics, premium-subscription and sanity.

The filename is the stable case key. Each link contains the full sequence and exact selectors.
The ID column gives story or test references, using learning-path steps where needed.

| Root case                                                                                            | Row    | Story or test                                 | Evidence and fixture changes                                                                                                        |
| ---------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| [accessibility-hardening](../../../maestro/accessibility-hardening.yaml)                             | 12     | 3.8                                           | Five tabs, Community, swap dismissal, About and privacy, Back. Speech and contrast need separate proof.                             |
| [analytics](../../../maestro/analytics.yaml)                                                         | 13     | 0.14                                          | Switch forecast period and record alert_received in Account diagnostics.                                                            |
| [chip-navigation-bottom-nav](../../../maestro/chip-navigation-bottom-nav.yaml)                       | 3      | 3.6, 7.13                                     | Today hides chips, all tabs visible, Community opens.                                                                               |
| [commerce-affiliate](../../../maestro/commerce-affiliate.yaml)                                       | 1      | 5.1                                           | Seeded offer, partner disclosure, opt-out across relaunches, re-enable CTA.                                                         |
| [community-comments](../../../maestro/community-comments.yaml)                                       | 4      | 6.4                                           | Seed and clean a long root. Check keyboard, draft reopen, submission, private state and replies.                                    |
| [community-feed](../../../maestro/community-feed.yaml)                                               | 5      | 6.1, 7.15                                     | Seeded cards, swipe and buttons, cancel report, discard draft, keyboard and character counts.                                       |
| [community-reactions](../../../maestro/community-reactions.yaml)                                     | 6      | 6.3                                           | Add, replace, relaunch, remove. Restore captured tallies and selection.                                                             |
| [community-share-card-face-cover](../../../maestro/community-share-card-face-cover.yaml)             | 9      | Step 101                                      | Android only. Seed and remove synthetic post and image. Cover both faces, assert unavailable native encoder and sharing in Expo Go. |
| [community-sponsored-highlights](../../../maestro/community-sponsored-highlights.yaml)               | 3      | 6.7b                                          | Partner disclosures and CTA from Home and Spotlight. Check browser host, return and rank.                                           |
| [community-spotlight](../../../maestro/community-spotlight.yaml)                                     | 11     | 6.6                                           | Seeded Chicago ranking, image, proximity label, rank 1, load more through card 7.                                                   |
| [deep-link-handling](../../../maestro/deep-link-handling.yaml)                                       | 6      | 3.7                                           | Owned alert ID opens focused severe weather. Invalid source and slot show fallback banner.                                          |
| [five-tab-navigation](../../../maestro/five-tab-navigation.yaml)                                     | 8      | 7.11 AC1-4                                    | Titles, selected tabs, Closet menu, Profile to Style, capsule back to Looks.                                                        |
| [garment-capsule-create-flow](../../../maestro/garment-capsule-create-flow.yaml)                     | 6      | 4.3                                           | Two owned garment IDs, count and reorder, save, reopen, delete and check absence.                                                   |
| [garment-capsule-localization-flow](../../../maestro/garment-capsule-localization-flow.yaml)         | 11     | 4.3                                           | Turkish labels, count and validation on seeded wardrobe. Restore en-US.                                                             |
| [garment-capsule-repair-flow](../../../maestro/garment-capsule-repair-flow.yaml)                     | 13     | 4.3                                           | Repair seeded capsule by replacement ID, check Ready, tap favorite and return to Looks.                                             |
| [garment-capture-flow](../../../maestro/garment-capture-flow.yaml)                                   | 10     | 4.1, 9.2-REVIEW, 9.2-MATCH                    | Fixture photo, crop and cleanup controls, capture. Reset imports, save three, reopen match and cancel.                              |
| [garment-delete-flow](../../../maestro/garment-delete-flow.yaml)                                     | 2      | 7.6-MAE-001                                   | Seed isolated dress, delete, undo, delete again. Poll server state before cleanup.                                                  |
| [garment-detail-tag-edit-flow](../../../maestro/garment-detail-tag-edit-flow.yaml)                   | 7      | 7.5-MAE-001                                   | Shoes, back, photo, Cotton and Style action. Save Wool, reopen after relaunch, restore Cotton and return to hub.                    |
| [garment-smart-tagging-flow](../../../maestro/garment-smart-tagging-flow.yaml)                       | 9      | 4.2                                           | Fixture photo and tagging worker. Choose bottom, no subtype and mild, confirm garment after reopen.                                 |
| [guest-preview](../../../maestro/guest-preview.yaml)                                                 | 14     | 6.16, 7.21-NATIVE                             | First launch, age rejection and admission, comfort, swaps, cancel, undo, vote, relaunch and exit.                                   |
| [guest-preview-conversion](../../../maestro/guest-preview-conversion.yaml)                           | 14     | E-CONV-REAL-STACK, 7.21-NATIVE, 8.1           | Real signup and code, birthdate, comfort review, saved look detail and database proof.                                              |
| [hero-experience](../../../maestro/hero-experience.yaml)                                             | 3      | 3.1, 7.13                                     | Comfort notes hidden until outfit details open.                                                                                     |
| [home-spotlight-teaser](../../../maestro/home-spotlight-teaser.yaml)                                 | 10     | 6.7                                           | Seeded image and accessible teaser, proximity, deep link, return focus requests.                                                    |
| [localization](../../../maestro/localization.yaml)                                                   | 10     | 3.2                                           | Turkish Profile, Today, period and hourly forecast. Restore en-US.                                                                  |
| [location-capture](../../../maestro/location-capture.yaml)                                           | 7      | 1.2b                                          | Clear places and sentinel weather. Save city, check temperature, band, primary and provider calls. Restore Chicago.                 |
| [location-use-my-location](../../../maestro/location-use-my-location.yaml)                           | 2      | PR 257                                        | Start empty. Deny and retain search, grant simulated fix, save Chicago, verify rounded reverse lookup and restore baseline.         |
| [palette-advisor-entitled](../../../maestro/palette-advisor-entitled.yaml)                           | 11     | 5.4                                           | Entitle, grant consent, see wardrobe source, verify active DB consent, clean premium state.                                         |
| [palette-advisor](../../../maestro/palette-advisor.yaml)                                             | 1      | 5.4                                           | Free member reaches locked Style advisor and upsell.                                                                                |
| [premium-planner-week](../../../maestro/premium-planner-week.yaml)                                   | 12     | 5.5                                           | Entitle, reshuffle, verify seven consecutive stored days with only day one reshuffled once. Remove premium data.                    |
| [premium-planner](../../../maestro/premium-planner.yaml)                                             | 7      | 5.5, 7.12                                     | Free Plan preview with upgrade and day controls.                                                                                    |
| [premium-subscription](../../../maestro/premium-subscription.yaml)                                   | 9      | 5.2                                           | Free status, disclosure and unavailable SDK in Expo Go. Subscribe and restore controls absent.                                      |
| [premium-theme-gallery](../../../maestro/premium-theme-gallery.yaml)                                 | 8      | 8.8 AC4                                       | Entitle, check gallery and preview without locked or error states, remove entitlement and theme.                                    |
| [premium-theme-locked](../../../maestro/premium-theme-locked.yaml)                                   | 4      | 8.8 AC4                                       | Free member copy. Signed-out copy, gallery and errors absent.                                                                       |
| [sanity](../../../maestro/sanity.yaml)                                                               | 5      | 0.13                                          | Keep app state. Home tab, Profile via tab-settings, settings screen, first Account row, Profile text and screenshot.                |
| [share-card-export](../../../maestro/share-card-export.yaml)                                         | native | 6.8                                           | Owned session and rebuilt client. Outfit, watermark on/off/on by digest, save, OS original and cache proof.                         |
| [shell-visual-snapshots](../../../maestro/shell-visual-snapshots.yaml)                               | 15     | 7.9-NVIS-001..008, 7.13-NAT-003, 7.14-PIC-005 | Live theme change, twelve pixel comparisons, ribbon, wear log, figures and enlarged text.                                           |
| [style-my-closet](../../../maestro/style-my-closet.yaml)                                             | 5      | 9.1 ST-A8                                     | Capture and tag fixture top, request look, save, open saved detail and check origin.                                                |
| [wardrobe-onboarding-flow](../../../maestro/wardrobe-onboarding-flow.yaml)                           | 8      | 4.4                                           | Camera and photo permissions, skip starter, adjust silhouette, finish and verify done status.                                       |
| [wardrobe-onboarding-localization-flow](../../../maestro/wardrobe-onboarding-localization-flow.yaml) | 12     | 4.4                                           | Turkish setup, permission and silhouette copy. Restore en-US.                                                                       |
| [wardrobe-onboarding-my-form-flow](../../../maestro/wardrobe-onboarding-my-form-flow.yaml)           | 13     | 4.4                                           | My Form fixture photo, image ready, remove and verify sliders.                                                                      |
| [widget-deep-link](../../../maestro/widget-deep-link.yaml)                                           | 4      | 3.3, 3.7                                      | Widget URLs select morning and evening scenarios. Morning becomes unselected.                                                       |

## State and evidence boundaries

- **Member.** [Identity setup](../../../scripts/run-maestro.mjs#L2304) seeds the location,
  ritual, alert, garments and capsule. Metro supplies a development-only token per identity.
  [Shared reset](../../../scripts/lib/mobile-e2e-flow-state.mjs#L25) clears onboarding,
  reaction data, commerce preference, premium entitlement and theme, and wear logs.
  It leaves the wardrobe intact. A failure after saving Wool needs explicit restoration.
  The [7.5 design](../test-design-7-5-garment-detail-tag-edit.md#L117) mentions Saved.
  The flow checks the saved material. 7.5-NAT-004 owns the transient notice and Undo.
- **Local device assignment.** [User-scoped cases](../../../scripts/run-maestro.mjs#L5062)
  run serially on device one after the local parallel pass. These are the deep link, capsule
  creation and repair, both location cases, comments, face cover, garment capture and deletion,
  both theme cases, entitled planner and entitled palette. Preserve the
  [hooks](../../../scripts/lib/mobile-e2e-flow-state.mjs#L631), [face-cover setup](../../../scripts/run-maestro.mjs#L1761)
  and [weather double checks](../../../scripts/lib/mobile-e2e-flow-state.mjs#L696).
  The [generic watchdog](../../../scripts/lib/mobile-e2e-flow-retry.mjs) resets state before
  one timeout retry. The usual limit is 360 seconds, commerce 480.
- **Guest.** [Auth selection](../../../scripts/lib/maestro-auth-mode.mjs) removes both tokens,
  forces real auth and requires clear state on one Android device. The iOS keychain can survive
  reinstalls. [Conversion](../../../scripts/lib/guest-preview-conversion.mjs) records cleanup
  before signup, reads Mailpit, registers the code for scanning, runs the private
  [second leg](../../../maestro/guest-preview/guest-preview-conversion-verify.yaml) on the
  same device, checks persisted comfort and removes both app and Auth identities.
- **Visual.** Require small_phone at 360 x 640 dp, fresh Metro, seeded wardrobe, Today fixtures,
  system appearance controls and restoration of locale, theme, text size and status bar.
  The [comparator](../../../scripts/visual-baselines/compare-native.mjs#L21) covers five tabs
  in light and dark plus empty closet and missing photo in light. Preserve masks, channel
  tolerance 16 and at most 1% changed pixels. The [original eight](../test-design-7-9-one-app-shell-visual-system.md#L194)
  predate Looks and the Today variants.
- **Native.** Keep [Android API 32 and 36](../../../.github/workflows/pr-share-card-native.yml)
  and the [iOS native jobs](../../../.github/workflows/ios-native-jobs.yml). The
  [resource check](../../../scripts/run-story68-native.mjs#L2269) requires exactly one fresh PNG
  from Android MediaStore or simulator DCIM, byte hash matching the approved preview, valid PNG
  and empty feature cache. Preserve permission denials, sharing, focus and lifecycle cases outside
  the root YAML. Keep separate Google sign-in, account deletion, upgrades, memory, Test Store,
  networking, live font, widget and watch evidence.
- **Packaging.** Preserve Expo Go fallback behavior and development-only fixture sources until
  equivalent coverage is proven. The [brief](../../project-knowledge/couturecast_brief.md) and
  [roadmap](../../project-knowledge/couturecast_roadmap.md) retain their age, privacy,
  localization, accessibility and release conditions.
