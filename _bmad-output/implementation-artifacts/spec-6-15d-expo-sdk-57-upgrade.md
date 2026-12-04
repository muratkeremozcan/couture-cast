---
title: Expo SDK 57 upgrade
type: feature
ticket: CC-6.15d
created: '2026-12-03'
status: in-review
baseline_revision: 9a998e6d3c97268d5a53dd1c20aabb95bf130583
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick, codex-security]
review_loop_iteration: 0
context:
  - _bmad-output/planning-artifacts/epics.md
  - _bmad-output/implementation-artifacts/spec-6-15-expo-sdk58-live-font-scale-layout.md
---

<frozen-after-approval reason="human-owned intent">

## Intent

Move CoutureCast to Expo SDK 57 so it can ship again after the SDK 56 Hermes memory regression.
Remove both temporary native patches using upstream fixes. A successful upgrade produces Release
builds with verified memory, scene startup, retained member state, and a valid production lift.

## Boundaries & Constraints

**Always:** Keep the fail-closed production guard. Use isolated loopback test services, native CI
dispatches, and actual non-debuggable Release builds for memory. Preserve the measured candidate
in `main` history via a merge commit so the existing guard can verify provenance. Recheck the
actual merge tree. Keep native jobs off PRs and let CI runs finish before superseding a head.

**Never:** Use the SDK 56 retention predecessor as the SDK 55 memory control. Keep SDK 58 font
relayout work in CC-6.15e and pre-existing native nightly failures in CC-8.9. Preserve existing
test thresholds and production credentials, services, and deployment settings.

</frozen-after-approval>

## Code Map

- `apps/mobile/package.json` and `package-lock.json` select Expo and the native dependency graph.
- `apps/mobile/app.json`, `app.config.ts`, `plugins/`, and `modules/` own native generation and
  runtime hooks. `plugins/prebuild-test-helpers.js` provides isolated prebuild fixtures.
- `scripts/ci/upgrade-base.mjs` selects the immediate retention predecessor.
  `scripts/run-upgrade-journey.mjs` and `scripts/run-memory-journey.mjs` run separate proofs today
  against the same base. The Android and iOS workflows supply build paths and artifact identities.
- `scripts/ci/ios-compat.mjs` owns oldest runtime launch and watch pairing. The existing Android
  live-font and share-card native lanes already assert dark status icons on their own windows.
- `apps/mobile/app/_layout.tsx` sets Activity bar style. `apps/mobile/modules/modal-system-bars/`
  and `apps/mobile/src/lib/use-share-card-status-bar.ts` handle the share-card Dialog window.

## Tasks & Acceptance

- [x] Upgrade `apps/mobile/package.json` and regenerate `package-lock.json` with Expo 57.0.34,
      RN 0.86.3 and React 19.2.3. Pin `react-native-screens` 4.28.0 and verify the release includes
      the listener fix. Confirm SDK 57 dev-launcher restores the last bundle. Remove both patches,
      their paired guards, the root `patch-package` dependency and postinstall, and stale patch
      references in install caches and test dispatchers. Register TEA's `plugins/sdk57-prebuild.test.js`
      as `test:sdk57-prebuild` in the mobile test chain. Keep the shared index untouched until the
      builder has TEA's ACK.
- [ ] Set `ios.enableSceneSupport` in the `expo-build-properties` plugin in `apps/mobile/app.json`.
      Re-prove plugins and native targets using fresh generated projects, including a default-prebuild
      sentinel. Fix SDK 57 mutations in source plugins and modules. Prove iOS on Xcode 26.x and repair
      the 16.4 runtime acquisition and already-active watch pairing in `scripts/ci/ios-compat.mjs`.
- [ ] Reproduce both Android status-bar regressions, restore Activity and share-card Dialog
      behavior, and prove using existing live-font and native-originals oracles. Repair the
      `base-release-use` failure in the native upgrade harness and prove SDK 56 to SDK 57 retention.
- [ ] Decouple D12 memory controls from retention in `.github/workflows/android-native.yml` and
      `.github/workflows/ios-native-jobs.yml`. Use SDK 55 control
      `6c19b0f1cb308d6d325d4b8b8dfed4801c60d0fc`. Freeze the candidate tree before recording exact
      Release artifacts. Record valid evidence under `story-6-15/memory/`, then add its path in
      `apps/mobile/release-hold.json`. Any subsequent non-evidence tree change requires fresh proof.
- [x] Fix carried findings in `scripts/ci/macos-xcode-floor.mjs`, `scripts/lib/expo-removed-root-exports.mjs`,
      `fetch-class-checks.mjs` and `hermes-await-object-checks.mjs`. Re-run the awaited-object shapes
      on SDK 57 and record the upstream Hermes reproduction. Keep the guard while the defect persists.
- [ ] Record evidence in this spec, close the upstream Step 3 task and sprint entry, and add
      learning path Step 121 with test cross-links. Run one full review with Codex Security and one
      CodeRabbit round if eligible. Address findings in the same PR and verify localhost CI.

**Acceptance criteria**

- Given SDK 57 and RN 0.86.3, when bare prebuild runs over stale native folders, then it
  replaces them and the clean tree retains every required plugin effect.
- Given Expo 57.0.23 or later and Xcode 26.x, when the Release app builds and launches, then UIKit
  uses the scene lifecycle and window-dependent app behavior, widgets and watch sync work. The
  same Release app reaches its first screen on iOS 16.4.
- Given the SDK 55 control and frozen SDK 57 candidate, when each platform completes the same
  30-minute Home, Community and composer journey, then peak and settled memory each stay within
  10% and the existing release guard accepts the recorded lift on the actual merge tree.
- Given the SDK 56 predecessor, when signed Release installs over it, then the expected session,
  ritual cache, locale, theme, deep links and applicable task and Photos behavior still work.
  Android light-screen and focused share dialog status icons remain dark.

## Implementation Notes

- SDK 56 failed the D12 threshold. Android peak and settled grew 60.6% and 60.2%. iOS peak and
  settled grew 122.0% and 121.9%. Native runs 46996907526 and 46996911683 also captured the
  pre-install retention failures, the 16.4 download stall, and the already-active watch pair.
- Android API 36 SystemUI painted the cold Settings icons `#666` on `#fff` with
  [SDK 55 Release](https://github.com/muratkeremozcan/couture-cast/actions/runs/46929123829),
  [SDK 56 Debug](https://github.com/muratkeremozcan/couture-cast/actions/runs/46996907526), and
  [SDK 57 Debug](https://github.com/muratkeremozcan/couture-cast/actions/runs/47095512064).
  The SDK 55 report predates the status-bar assertion. Keep the 0.35 Rec. 601 path, light
  background share, and 100-pixel floor. On API 36 only, the app's own window must be focused
  with native `LIGHT_STATUS_BARS` immediately before and after the screenshot. This is the
  focused share-card Dialog for Composer and the MainActivity for other screens. The fallback
  also requires 100 stock-tint pixels at 4.5:1 against a uniform light backing visible on
  the adjacent glyph edges. The report records the window and contrast evidence for this pre-upgrade
  false-negative. The API 32 focused Dialog keeps its existing native gate.
- In the isolated API 32 Debug fixture, a same-scheme root rerender on RN 0.86.3 cleared
  dark icons from the focused Dialog. Scoping the Activity writer to its own native window
  preserved the Dialog through both the same-scheme rerender and an Activity style change.
  Dismissal returned focus to the Activity with its expected style.
- The same 15 Hermes probes ran on one Android API 36 emulator. Expo Go 56.0.4 with React Native
  0.85.3 and compiler `250829098.0.10` failed six, including both face-cover branches. Expo Go
  57.0.9 passed all 15 with the SDK 57.0.34 Metro project and compiler `250829098.0.17`. That
  Expo Go runtime reports React Native 0.86.2. A separate Android Debug client using React Native
  0.86.3 and Hermes `250829098.0.17` also passed all 15.
  The related async conditional fix is recorded in [Hermes issue #2010](https://github.com/meta/hermes/issues/2010).
- `react-native-screens` 4.28.0 contains the upstream listener fix. Expo dev-launcher 57.0.23
  loads the last opened bundle from its own Android Debug controller. Both temporary patches
  and the postinstall are removed. Reanimated 4.5.1 links Worklets via Prefab, so legacy staging
  now applies only to builds that still need it, including the SDK 55 control.
- Local verification passed Expo Doctor, mobile TypeScript, 3,419 mobile cases, and 38 plugin
  assertions. TEA passed 1,382 native workflow readers and proved the stale-tree and scene
  tests fail on their intended mutations. Native CI still has to measure the Release candidate.

## Plan Change Log

## Review Triage Log

- High, patched. The Android wrapper waits for the owned Metro manifest and checks early exit.
- High, patched. The lift requires SDK 57 Release receipts for both installed builds on both
  platforms, checks platform and build identity, and preserves raw measurements at the threshold.
- Medium, patched. Strict iOS cleanup verifies removal before the next boot and preserves the
  prior simulator receipt if cleanup fails.
- Medium, patched. A wrapper-only edit now invalidates the Android upgrade evidence digest.
- Medium, scoped compatibility. An isolated SDK 57 Android Debug client reopened the last bundle
  on `ACTION_MAIN`. The original Activity saw `cold-main`, and the bundle's Activity saw no marker.
  The explicit development URL passed its marker to both Activity instances. CoutureCast's icon
  launch harnesses send `ACTION_MAIN` without extras. Keep the launcher patch removed and carry
  the device evidence into the separate CC-8.9 cold notification work.
  [Expo's earlier launch extras fix](https://github.com/expo/expo/pull/37172)
- Low, patched. The fetch guard catches a bound `isPrototypeOf` reference. The file-system guard
  accepts consumed short-circuit values and awaited aggregates and rejects unobserved promises.
  Both regressions failed their new tests before the fix. All 54 related checks then passed.
- Medium, patched. The iOS 16.4 test replays the stalled download and retries. The runtime proof
  reserves 20 minutes for simulator launch and evidence collection.
- Medium, patched. Candidate readiness is separate from SDK 56 predecessor readiness. A failed
  predecessor build leaves the SDK 55 memory comparison eligible.
- Codex Security checked all 49 files in the frozen review and reported zero findings.

## Verification

- Builder runs `npm ci`, `npm run db:generate`, `npm run build:packages`, touched workspace
  typechecks, Expo Doctor, and affected tests. TEA owns clean prebuild, scene and guard coverage
  plus CI triage. TEA is editing `apps/mobile/plugins/sdk57-prebuild.test.js`,
  `scripts/ci/mobile-release-hold.test.mjs`, and their PR-checks and Node suite registrations.
  Run all specs that reference edited workflows and plugins.
- Dispatch Android and iOS on the measured revision. Collect matched Release digests, Android
  PSS and iOS footprint, retention, Xcode identity, iOS 16.4 launch, watch sync, and the Android
  status-bar evidence. Verify the release guard on the prospective and actual merge trees.
