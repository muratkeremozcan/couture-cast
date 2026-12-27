---
title: Expo SDK 58 upgrade and live font-scale fix
type: feature
ticket: CC-6.15e
created: '2026-12-03'
status: done
baseline_revision: 0767dadce724efa23104c4fd811fd5d924814131
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
context:
  - _bmad-output/planning-artifacts/epics.md
  - _bmad-output/implementation-artifacts/spec-6-15-expo-sdk58-live-font-scale-layout.md
---

<frozen-after-approval reason="Owner-approved SDK 57 carry and CC-6.15e scope">

## Intent

Upgrade the mobile app to Expo 58.0.25 and React Native 0.88.1 so every covered screen
relayouts when a member changes the system text size while the app is open. Prove the
Step 4 dependency, native build, lifecycle, and retention changes on the exact candidate.

## Boundaries and constraints

Use the SDK 57 carry authorized by Murat on December 3, 2026. Keep the SDK 57 source
and evidence on their recorded heads. The zero-lift release hold keeps the SDK 55
control at `6c19b0f1cb308d6d325d4b8b8dfed4801c60d0fc` and a limit on both peak
and settled memory: 10% on Android and 20% on iOS (10% until 2026-12-27). Any lift needs
valid Release evidence of an ancestor with the same Expo and React Native (the exact head
until 2026-12-27). Retention and memory use their own builds.

Use existing exact-head CI workflows, latest iOS only, and one iOS runtime for both
Debug and Release. Keep local validation bounded and native Release builds in CI.
Protect existing attempts. CC-8.9 owns unrelated native nightly failures. Production
deployment and legacy iOS runtime acquisition are outside this pass.

</frozen-after-approval>

## Code map

- `apps/mobile/package.json`, `apps/web/package.json`, and `package-lock.json` own SDK alignment.
- `apps/mobile/app.json`, `app.config.ts`, `plugins/`, and `modules/` own prebuild and native configuration.
- `scripts/run-live-font-proof.mjs`, `scripts/lib/live-font-{capture,journey,scale-proof}.mjs`, and
  `scripts/ci/{android,ios}-live-font-legs.mjs` own direct and aggregated live evidence.
- `scripts/ci/upgrade-{base,builds,legs}.mjs`, `scripts/run-upgrade-journey.mjs` and
  `scripts/run-test-store-journey.mjs` own predecessor retention and purchase proof.
- `.github/workflows/{android-native,ios-native-jobs}.yml` own native builds. The memory collector,
  verifier, and `apps/mobile/release-hold.json` keep their existing comparison and gate.

## Tasks and acceptance

- [ ] Align Expo dependencies and React across mobile and web. Resolve strict React Native
      TypeScript, async file writes and Router 58. Prove Expo Doctor, both internal Vitest imports,
      console warning rejection, and clean generation on Android and iOS.
- [ ] Preserve required native plugin effects in fresh prebuilds. Prove the SDK 58 scene delegate,
      Release R8 and native launch, the targeted reflection mutant, environment selection, and
      early foreground-notification policy. Hosted builds cover every shipped Android ABI and
      latest-runtime iOS Debug and Release, including the Xcode 27 iPad checks.
- [ ] Delete the below-0.87 oracle branch. Prove live, same-process relayout on Home, Community,
      Settings, and the composer on both platforms and configurations, including post-change updates,
      return scale, reachable controls, clipping, and cold-reference parity. Record the D5 measured
      verdict for each composer or Activity workaround before removing it.
- [ ] Prove same-signer paid SDK 57 to SDK 58 Test Store over-install and restore, including the
      minified debuggable variant. Prove direct SDK 54 to SDK 58 Release retention. Keep loopback
      and production bundle key gates and exact installed artifact identities.
- [ ] Use the pinned SDK 55 Release control for both D12 comparisons. Keep zero lifts until both
      exact candidate ratios pass. Verify the actual source and evidence provenance.
- [ ] Record Step 122 and cross-link touched tests. Run the independent full review with Codex
      Security, verify local gates and exact-head evidence, and follow the coordinator's PR terms.

## Implementation notes

- Carry `0767dadce724efa23104c4fd811fd5d924814131`, tree
  `b5b09888ac92e4c6e76fb5b196e6695a6265b151`. Its four-file Store patch is sealed as
  `6123e4ea65b9a53b6d88b327bb2083a5cdf8fea7f403e33e7a9ea02ac267e71c`.
  SDK 57 PR #353 remains at `fc8cff7466a288834cabdde5bac9d189ed31c451`.
- Exact SDK 57 candidate `8998e482592128cc24eec10813f39ddff85e5357` failed Android D12.
  The pinned control and candidate measured 240.609 → 284.648 MiB peak (+18.303%) and
  228.824 → 272.863 MiB settled (+19.246%). Installed Release receipts match, with 44/43
  clean journeys and 197/198 valid raw samples. [Android artifact](https://github.com/muratkeremozcan/couture-cast/actions/runs/47130409630/artifacts/15755655303).
  The latest-runtime iOS attempt on the same source also failed D12. Footprint rose
  119.366 → 161.319 MiB peak (+35.15%) and 113.710 → 158.491 MiB settled (+39.38%).
  Both installed Release receipts verified, with 36/35 clean journeys and 193/194 valid
  raw samples. The memory verifier rejected both ratios. [iOS artifact](https://github.com/muratkeremozcan/couture-cast/actions/runs/47130412088/artifacts/15764428307).
- The BMAD ticket resolver reports no active initiative. This repository tracks the
  canonical story in the Epic 6 entry and sprint-status ledger.
- Keep PostHog React Native at 4.36.1. The SDK upgrade trial with 4.90.1 sent a
  remote-config request despite the existing disable option and changed the batch envelope.
  The browser wire privacy tests reproduced both changes before restoring the held version.
- The owner approved a compile-only path for the pinned SDK 54 direct predecessor and SDK 55
  memory control. Build each on Xcode 26 from the pinned tree, stamp its Xcode and SDK, and
  transfer only the scanned Release app and its receipt within the same run and attempt.
  The borrowed public fixture aliases the consumer's newly signed anonymous key on the
  loopback gateway. That fixture and the receipt carry no signing or service credential.
  Xcode 27 builds the scene-enabled SDK 57 predecessor and SDK 58 candidate. The iOS 27
  consumer verifies installed Release app digests and launch before retention or sampling.
- The Xcode 27 hosted image lists iOS 27.2 and Xcode 27.2. It ships no Xcode 26 installation.
  [GitHub runner inventory](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md)
  · [Expo scene-lifecycle requirement](https://expo.dev/changelog/sdk-57).

## Local evidence and open native proof

- Node 24.22.3 and the requested Expo 58.0.25 pass Expo Doctor's bundled checks offline
  and the SDK aligner. Online Expo Doctor recommends the later 58.1.1 and web browser 58.1.0.
- The mobile Chromium suite passed 3,417 tests across 238 files, including the Expo
  imports, the warning guard, the Router migration and analytics privacy. Mobile and web
  typechecks passed.
- Clean prebuild verifies the generated iOS SceneDelegate, the matching app factory,
  and the SDK 58 Android Release minify setting. A real synthetic DEX witness verifies
  the WorkManager constructor gate. The hosted CX-06 device mutation and packaged
  Release proof remain pending.
- Local iOS acceptance tests exercise same-run handoff, canonical public fixture,
  signed Release receipt validation, and fail-closed install and launch conditions
  with synthetic tool output. The oldest pinned apps' actual launch on iOS 27 and
  the D12, D13 and D15 device results still require the exact hosted build.
- The source scene probe preserves window identity for iOS font captures. D14 needs
  a fresh iPad observation covering lock-honored and genuinely resized windows,
  reachable controls, the in-scene popover and retained state. The current host has
  only iOS 26.0 and 26.1 runtimes, and the existing iPad anchor proof has different
  source blobs.
- The existing iOS native workflow has a manual `ipad-evidence` mode. It runs only
  the client build and the owned latest-runtime iPad proof. Commit the refreshed
  anchor screenshot and its provenance before selecting the normal D12 candidate.
  SDK 57 and SDK 58 both allow all four iPad orientations under the same multitasking
  policy. Record the observed configuration and orientation. A lock-honored
  verdict requires an effective lock and an actual rotation stimulus.

## Plan change log

- Keep the approved focused iPad dispatch separate from ordinary native evidence. The iPad
  route passes empty RevenueCat inputs, publishes both scanned XCTest PNGs, and preserves
  the existing anchor verification. The normal Test Store caller preserves its current inputs.
- The focused photo proof precedes the final native run. An effective orientation-lock case,
  composer feedback, notification timing, and full APK reflection proof still require their
  actual device observations. The local fixtures establish the runner and oracle behavior.

## Release memory against the SDK 55 control

Read 2026-12-26 from the nightly evidence. Android is inside the 10% limit on both attempts. iOS
is over it on all three runs, so `apps/mobile/release-hold.json` keeps its zero lifts. The iOS
candidate levels off within minutes and holds there, which suggests a fixed extra cost at launch
more than a leak. The control is built with Xcode 26.6 and the candidate with Xcode 27.2.

| Platform | Run                                                                                                | Candidate | Peak, control to candidate | Settled, control to candidate |
| -------- | -------------------------------------------------------------------------------------------------- | --------- | -------------------------- | ----------------------------- |
| Android  | [51819626042](https://github.com/muratkeremozcan/couture-cast/actions/runs/51819626042), attempt 1 | 25ff281d6 | 220.4 to 227.2 MB (+3%)    | 201.8 to 217.9 MB (+8%)       |
| Android  | 51819626042, attempt 2                                                                             | 25ff281d6 | 239.5 to 232.1 MB (-3%)    | 229.1 to 223.0 MB (-3%)       |
| iOS      | [51797135958](https://github.com/muratkeremozcan/couture-cast/actions/runs/51797135958)            | 68fa7efe4 | 96.8 to 123.0 MB (+27%)    | 95.2 to 122.9 MB (+29%)       |
| iOS      | [51835045753](https://github.com/muratkeremozcan/couture-cast/actions/runs/51835045753)            | 280d35e9a | 99.1 to 126.1 MB (+27%)    | 94.7 to 126.0 MB (+33%)       |
| iOS      | [51869140041](https://github.com/muratkeremozcan/couture-cast/actions/runs/51869140041)            | 8073e1393 | 98.6 to 135.1 MB (+37%)    | 96.3 to 119.2 MB (+24%)       |

### Cause and repair (2026-12-26)

SDK 55 shipped the older Hermes, which stores heap values in 32 bits. SDK 58 ships Hermes V1, whose
build keeps 64-bit values unless told otherwise. React Native's Android build still asks for 32 bits
(`HERMESVM_HEAP_HV_MODE=HEAP_HV_PREFER32` in `build.gradle.kts`) and the prebuilt iOS engine does
not, so only iOS grew. The same modules hold about 1.4 times the memory: 11.7 MB of live heap after
launch became 16.1 MB. A self-built engine was turned down, because it would replace the binary Meta
tests with one only this app runs.

The app now loads less. Shared contracts and helpers run when a screen first uses them, and the plural
polyfill dropped its CLDR tables. Signed-in journey on an iOS 27.3 simulator, Release, read after each
of ten passes (four for the middle row) and after 25 s idle:

| Build          | Peak          | Settled       |
| -------------- | ------------- | ------------- |
| SDK 55 control | 92.9 MB       | 92.3 MB       |
| SDK 58 before  | 99.3 MB       | 99.3 MB       |
| SDK 58 now     | 98.9 MB (+6%) | 95.6 MB (+4%) |

The hold stays until the nightly measures both platforms on one commit of `main`.

### Nightly result and the new iOS limit (2026-12-27)

Both platforms were measured on `a67d22579`, which has the repair above.

| Platform | Run                                                                                     | Peak, control to candidate | Settled, control to candidate |
| -------- | --------------------------------------------------------------------------------------- | -------------------------- | ----------------------------- |
| Android  | [52008249474](https://github.com/muratkeremozcan/couture-cast/actions/runs/52008249474) | 241.7 to 226.5 MB (-6%)    | 230.9 to 214.3 MB (-7%)       |
| iOS      | [52008246600](https://github.com/muratkeremozcan/couture-cast/actions/runs/52008246600) | 111.0 to 111.8 MB (+1%)    | 95.1 to 111.8 MB (+18%)       |

The iOS peak looks level because the control had two single readings near 110 MB; between them it held
91 to 96 MB. The +4% in the simulator table above was too low for a similar reason: the control
jumped 11 MB late in that run.

The owner accepted the iOS cost on 2026-12-27. The iOS limit is 20% on peak and settled memory, and
Android keeps 10%. These runs are the lift: [sdk-58.json](story-6-15/memory/sdk-58.json).

The guard used to accept only a measurement of the exact commit being released, which cost every
release up to eight hours of native runs. The owner capped a release at 30 minutes, 15 preferred. A
lift now covers later commits on the same Expo, React Native, Reanimated and Worklets, where the engine and its memory cost
are the same. Growth from app code is the nightly's job: it measures `main` on both platforms and
its memory step now fails over the limit.

## Review triage log

The four independent lenses reviewed the 173-path frozen tree
`56adfd9a928a258dcb559c40895250469dc112d7`. The base was the approved SDK 57 carry.

| Lens and finding                                            | Verdict | Disposition and evidence                                                                                                                                                                                              |
| ----------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Blind, eager Expo notification module                       | High    | Gate synchronous module evaluation on Android Expo Go. The installed SDK emits warnings while evaluating the package entry points.                                                                                    |
| Blind, full CX-06 mutation                                  | High    | The ordinary workflow currently inspects stock DEX. The remaining acceptance witness is a device failure of the targeted, verified APK mutation. The synthetic R8 and reflection results are recorded separately.     |
| Blind, Android paid minified over-install                   | High    | Add the minified pair to the existing Test Store matrix. Build both source-defined variants with the pinned signer and switch Metro after replacement.                                                                |
| Blind, iOS signing proof                                    | Medium  | Verify the app bundle and explicitly attest the simulator's ad-hoc signing mode for both installed artifacts. The pinned certificate comparison applies to Android.                                                   |
| Blind, reuse of Release candidates                          | Medium  | Give D12 its own exact-source Release output on each platform. Keep the predecessor builds and D13 outputs separate.                                                                                                  |
| Blind, reused font artifact names                           | High    | Include the attempt in iOS font uploads and downloads, with exact same-attempt CLI verification.                                                                                                                      |
| Blind, missing font capture verification                    | High    | Require raw capture bytes, recorded digests and named stage references on the exact candidate.                                                                                                                        |
| Blind, mislabeled cold references                           | High    | Verify requested versus observed OS and JavaScript scale in both cold captures.                                                                                                                                       |
| Blind, composer feedback geometry                           | High    | Existing device stages change the watermark and measure the controls. Fixed-scale feedback and the unchanged anchor remain an open device acceptance case.                                                            |
| Blind, iPad orientation lock                                | Medium  | Preserve the multitasking policy confirmed by the owner. The focused report records observed orientation and explicit unobserved lock status. An applicable lock needs its own real stimulus.                         |
| Blind, second iPad PNG unavailable                          | Medium  | Publish the original second decoded screenshot alongside the first, with its matching native attachment receipt and the same scan.                                                                                    |
| Blind, native notification timing                           | High    | Keep the responsive policy, cold and session fences, and root registration tests. Actual device stimuli are still needed to prove deadline fallback and cleanup.                                                      |
| Edge, Android Expo Go module side effects                   | High    | The guarded synchronous load prevents package evaluation and preserves startup ordering.                                                                                                                              |
| Edge, failed iOS termination falsely relabeled              | High    | Require native process exit before recording a new launch. Compare the cold PID and native identities with the live evidence.                                                                                         |
| Edge, stale captures stamped as current                     | High    | Hash only captures written by this invocation and fail on absent, mismatched or unqualified source identity.                                                                                                          |
| Edge, partial iOS rerun loses the legacy build              | Low     | Keep the required exact-attempt artifact boundary. A consumer-only rerun needs the matching producer included in the same retry.                                                                                      |
| Intent, Android minified paid pair                          | High    | The existing matrix gains a minified paid upgrade leg with predecessor map/usage proof and both owned Metro phases.                                                                                                   |
| Intent, native notification device timing                   | High    | The exact on-device timing assertions remain open under D4.                                                                                                                                                           |
| Intent, exact packaged reflection control                   | High    | Keep the existing R8 constructor checks. The paired APK device witness remains open under D4.                                                                                                                         |
| Intent, composer geometry and coverage                      | High    | Keep the measured workarounds and preserve the remaining fixed-scale feedback and anchor device acceptance.                                                                                                           |
| Intent, iPad lock                                           | Medium  | The exact iPad windowed proof records observed orientation separately from a lock.                                                                                                                                    |
| Intent, iOS matrix exact build/source identity              | High    | Pin RN 0.88.1, Story68 app identifier, source and attempt in the aggregate.                                                                                                                                           |
| TEA, root registration deleted                              | High    | Actual Chromium root loading now rejects the deleted import and detects loading the SDK on Android Expo Go.                                                                                                           |
| TEA, iPad clone-prevention evidence                         | High    | The command-call fixture checks the exact owned device and explicit disabled parallel testing.                                                                                                                        |
| TEA, iOS Test Store container call sites                    | High    | Actual CLI fixtures distinguish retention from replacement and reject the inverse cases, using isolated device I/O and the real loopback service.                                                                     |
| TEA, preview route native removal                           | Medium  | Mounted parent-route fixtures deliver removal after unmount. Both synchronous cleanup mutants keep state and fail the tests.                                                                                          |
| Frozen suite, iPad CLI direct run                           | High    | Resolve the real path before evaluating the direct-run guard. Verified the CLI through a symlink.                                                                                                                     |
| Frozen suite, stale iPad anchor                             | High    | Preserve the guard and prior archive. Record and visually inspect a real same-runtime screenshot before selecting the D12 tree.                                                                                       |
| Security, RevenueCat on selectable dispatch refs            | Medium  | Both inputs are empty for focused iPad dispatch and the Test Store job is ineligible. Normal approved Test Store remains a trusted-ref operation. Baseline Android access supports no new privilege-escalation claim. |
| Security, D15 manifest omits executed source                | Medium  | Bind the scheduled iOS caller and the Xcode/runtime selector in the Test Store evidence inputs.                                                                                                                       |
| Security, job-wide Test Store credentials escape validation | Medium  | Reject both keys in any job-level env or metadata. Normal named step scope stays explicit. A bracket-form key regression is covered.                                                                                  |

## Verification

Run Expo Doctor, focused mobile and web typechecks and suites, isolated prebuild and plugin
specifications, and every reader of the changed workflow files. Run the Android and iOS native
acceptance on the authorized exact head. Replay D12 summaries from raw samples against the
installed Release receipts and preserve the memory verdict, including any threshold failure.
