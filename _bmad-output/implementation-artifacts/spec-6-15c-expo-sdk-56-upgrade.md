---
title: 'Story CC-6.15c: Expo SDK 56 upgrade'
type: chore
ticket: '6-15c-expo-sdk-56-upgrade'
created: '2026-12-02'
status: done
baseline_revision: '6c19b0f1cb308d6d325d4b8b8dfed4801c60d0fc'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran:
  - 'independent-claude-full-review'
  - 'codex-security-lens'
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/implementation-artifacts/spec-6-15-expo-sdk58-live-font-scale-layout.md'
  - '_bmad-output/implementation-artifacts/spec-6-15b-expo-sdk-55-upgrade.md'
  - '/Users/murat/opensource/cc/backlog-coord/6.15c-test-plan.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The app is on Expo SDK 55 (React Native 0.83.10, React 19.2.0). Step 2 of the
spec-6-15 plan (D1 row 2, task line 274) moves it to SDK 56, which changes the router's
navigation import, the media library save API, the iOS floor, the global `fetch` and the file
system calls, and ships a Hermes V1 memory regression that must not reach a production build.

**Approach:** `npx expo install expo@~56.0.24 --fix` and the 6.15b lockfile recipe, read from
`expo@56.0.24` `bundledNativeModules.json` on 2026-12-02: React Native 0.85.3, React 19.2.3,
Reanimated 4.3.1, Worklets 0.8.3, Screens ~4.26.0 (resolves 4.26.2), expo-router ~56.2.22, every
`expo-*` module on 56.x. Fix each break at its source, hold production releases (D12), and prove
it natively by `workflow_dispatch` on the head SHA.

## Acceptance criteria (epics.md CC-6.15c)

1. Given the Step 2 entry criterion, when the story opens, then iOS builds use Xcode 26.4 or later
   (the D6 `macos-26` runner move for nightly and dispatch jobs, or D6's fallback), with the
   build identity recorded (D14).
2. Given SDK 56 with React Native 0.85.x and React 19.2.3, when the app runs, then navigation uses
   `expo-router/react-navigation` after the codemod with `@react-navigation/native` removed,
   media library saves use the new API on Android with the iOS adapter kept, every iOS target sets
   minimum 16.4 with the podspecs and watchOS left at 9.0, the app launches on iOS 16.4, and the
   `expo/fetch` global and async file-system calls are in place.
3. Given the TypeScript decision in D3, when the step closes, then it is recorded in the spec.
4. Given Release builds on Step 1 and Step 2, when Hermes memory is measured, then the result is
   recorded and `deploy-mobile` refuses a production build unless Step 2 memory stayed within 10%
   of Step 1 (D12).

The CC-6.15b to CC-6.15e rules apply: D1 exit gate, native evidence on the head SHA (CX-10), no
macOS runner job on the pull request.

## Decisions

Owner rule (2026-12-01): decide with the safest product-and-privacy choice and keep going.

1. **Held third-party closures stay held** (6.15b decision 1): `react-native-purchases` 10.7.0
   and `posthog-react-native` 4.36.1 keep their `main` resolutions; their gates need the preview
   API webhook, paused until 2026-12-30. RevenueCat 12.x needs React Native 0.88 (SDK 58), so the
   newest release that fits SDK 56 is 11.1.1 and moves in a step that runs its gate.
2. **react-native-screens takes the SDK's 4.26.2 with the backport rebased** (Dev Note): 4.26.x
   still creates its removal listener lazily, and upstream PR 4413 first ships in 4.28.0, outside
   the SDK pin. `patches/react-native-screens+4.26.2.patch` has change lines identical to the
   4.23.0 backport; CC-6.15d's Dev Notes name it.
3. **Every macOS job that compiles iOS or watchOS code runs on `macos-26`** through the shared
   `26.4+` selector step, copied verbatim as the first step after checkout:
   `pr-accessibility-focus` `ios`, `pr-share-native-unit` `swift`, `watchos-native`.
   `ios-native-jobs.yml` already moved (D6). Nightly and dispatch only.
4. **iOS evidence comes from `ios-native.yml` dispatched on the head SHA.** The local machine has
   only Xcode 27.2 and the disk floor rules out a second Xcode. The run log's
   `xcodebuild -version` and simulator SDK lines are the build identity record (D14).
5. **iOS 16.4 launch** runs as a dispatch leg on `macos-26` that installs the iOS 16.4 simulator
   runtime and launches the Release app to Home. If Xcode 26.4 cannot install or boot it, the leg
   fails saying so, and this spec records the lowest runtime that ran and why. A 26.x launch never
   counts as the 16.4 proof.
6. **The release hold stays on at Step 2.** `apps/mobile/release-hold.json` lands as
   `heldFrom: 56` with `lifts: []`. The memory result is recorded as an artifact in the
   `mobile-release-hold.mjs` schema but does not enter `lifts`, even within 10%; Step 3 measures on
   `expo` 57.0.17 or later and lifts there. `deploy-mobile.yml` already runs the check.
7. **Memory runs as dispatch-only CI legs** (Android emulator in `android-native.yml`, iOS
   simulator in `ios-native-jobs.yml`), never on `pull_request`, no local native builds. Control:
   SDK 55 Release build of `main` `6c19b0f1c`; candidate: the head SHA. TEA owns drivers and legs.
   Amended 2026-12-02 (TEA, T11): both native workflow guards forbid dispatch inputs and
   conditional jobs, so the memory run is a step after the upgrade journey in `android-upgrade`
   (job limit 150 to 230 minutes) and `ios-upgrade` (180 to 260). It reuses that job's base
   and head Release builds and runs on every nightly and dispatch, never on a pull request.
8. **TypeScript stays 5.9.3 (AC3, D3).** SDK 56 recommends 6.0.3; on 5.9.3, `tsc --noEmit` is 0
   errors in `apps/mobile`, `apps/web` and `apps/api` against SDK 56 types (2026-12-02), so the
   monorepo keeps one TypeScript and records that 5.9.x compiles them.
9. **`expo-doctor` has one finding, the D12 regression.** "Expo SDK versions affected by Hermes V1
   regressions" cannot pass on SDK 56: Expo's fix is SDK 57 (`expo` 57.0.9 or later, React Native
   0.86.2). The hold in decision 6 is the handling; every other check passes. No opt-out of
   Hermes V1 and no worklets flag (D12: no source patch or experimental flag dodges it).
10. **`expo/fetch` stays the global** (AC2). Its multipart encoder rejects React Native
    `{ uri }` parts, so the native flat-lay upload appends an expo-file-system `File`.
11. **expo-dev-launcher 56.0.29 carries a debug-only backport** (coordinator, 2026-12-02). On an
    Android `ACTION_MAIN` launch with a recent app (an icon launch, and the expo-notifications
    cold-tap relaunch), 56.0.29 loads `DEV_CLIENT_DEFAULT_LAUNCHER_URL`, empty here, where 55.0.42,
    57.0.23 and 58.1.0 load `lastOpenedApp.url`, so the development client opened its launcher home
    and every Story 6.5 open failed. 56.0.29 is the newest SDK 56 release.
    `patches/expo-dev-launcher+56.0.29.patch` backports the 55 and 57 branch in
    `android/src/debug` only; no Release build contains it. This is a recorded exception to the
    spec-6-15 rule against `patch-package` on Expo, which Story 6.8 set for the live font-scale fix:
    a per-lane `DEV_CLIENT_DEFAULT_LAUNCHER_URL` cannot fit lanes that serve Metro on different
    ports, and a harness workaround would stop testing the real cold-tap path.
    `scripts/lib/expo-dev-launcher-last-bundle-patch.test.mjs` fails once expo-dev-launcher moves,
    so CC-6.15d deletes the patch with its guard (its Dev Notes say so).

</frozen-after-approval>

## Code Map

- `apps/mobile/package.json`, `apps/web/package.json`, `package-lock.json` -- SDK 56
  specifiers; React and react-dom 19.2.3 in both apps, `react-test-renderer` 19.2.3,
  `babel-preset-expo` ~56.0.21, `@react-navigation/native` removed. Lockfile by the 6.15b
  decision 4 recipe; one `react-refresh` 0.14.2; no `@react-navigation/*` left in the lockfile.
- `patches/react-native-screens+4.26.2.patch` -- the rebased backport (4.23.0 patch deleted).
- `apps/mobile/app.json` -- SDK 56 drops top-level `splash`; it moves into the
  `expo-splash-screen` plugin with the values SDK 55's legacy branch produced (`imageWidth` 200 on
  both platforms, `enableFullScreenImage_legacy` on iOS), so the native splash is unchanged.
- Router codemod (`sdk-56-expo-router-react-navigation-replace`): `app/_layout.tsx`,
  `components/share-card-tab-heading.tsx` and its test, `src/test-utils/fold-band.tsx`,
  `src/test-utils/screen-budget.tsx`; by hand: `vi.mock` path in
  `src/screens/root-layout-startup.test.tsx`, the comment in `src/theme/theme-context.tsx`.
- SDK 56 types: tab `color`/`tintColor` are `ColorValue` in `app/(tabs)/_layout.tsx`,
  `components/tab-bar-label.tsx`, `components/tab-bar-icon.tsx`,
  `components/share-card-tab-heading.tsx`; `StyleSheet.absoluteFillObject` (removed in React Native
  0.85) becomes `absoluteFill` in `src/features/settings/settings-destination-screens.tsx`.
- `apps/mobile/src/lib/share-card-save.native.ts` -- Android save through
  `MediaLibrary.Asset.create(fileUri)`; no asset id throws `nativeSaveFailed` (composer shows its
  storage error). The root `saveToLibraryAsync` is a stub that throws on SDK 56. iOS
  `saveOriginalPng` adapter and its module unchanged; permissions keep the root API, still real.
- `apps/mobile/components/wardrobe/flat-lay-capture.tsx` -- decision 10.
- File system: no `copy`/`move` call exists in mobile source, so no new await is needed; the
  `/legacy` imports stay (still exported in 56); `.write()` turns async in SDK 58 (6.15e).
- iOS floor: `plugins/with-supported-ios-target.js` Pods floor 16.4; five
  `modules/*/ios/*.podspec` at 16.4; four `modules/*/ios/Package.swift` at `.iOS("16.4")`. Clean
  prebuild: app and widget targets 16.4, watch targets 9.0.
- `apps/mobile/vitest.config.ts` -- an esbuild prebundle plugin resolves a relative import inside
  react-native-screens to its `.web.js` file only when the plain file is missing (4.26 ships
  `TabsHost`, `TabsScreen`, `StackHeaderConfig` as platform files only).
- `scripts/lib/expo-go-version.mjs` -- Expo Go 56.0.4 (api.expo.dev, Android and iOS).
- `apps/mobile/release-hold.json` -- decision 6.
- `.github/workflows/{pr-accessibility-focus,pr-share-native-unit,watchos-native}.yml` --
  decision 3.
- TEA-owned (6.15c test plan T1 to T11): `scripts/lib/no-react-navigation*.mjs`,
  `scripts/lib/ios-deployment-floor*.mjs`, `scripts/ci/macos-xcode-floor*.mjs`,
  `apps/mobile/plugins/with-watchos.test.js`, `scripts/ci/mobile-release-hold.test.mjs`,
  `scripts/lib/react-native-screens-listener-patch.test.mjs`, the media-library guard and
  share-card save spec, the flat-lay and `expo/fetch` specs, live font 0.85.3 fixtures, the
  upgrade Photos states and the memory legs.

## Tasks & Acceptance

**Execution:**

- [x] SDK 56 install, React 19.2.3 across workspaces, lockfile recipe, screens patch rebased.
- [x] `expo-doctor`: splash schema fixed; only decision 9's finding remains.
- [x] Router codemod, `@react-navigation/native` dropped; mobile, web and api `tsc` at 0 (AC3).
- [x] Android media library on `Asset.create`; flat-lay multipart on `File`; Expo Go 56.0.4.
- [x] iOS 16.4 floor; watch 9.0; three macOS workflows on `macos-26` (AC1).
- [x] `release-hold.json` (AC4 refusal); CC-6.15d Dev Note names the new patch.
- [x] Mobile vitest runs on SDK 56 (236 files, 3373 tests green before TEA's new cases).
- [x] Web vitest on React 19.2.3; every `node-test-suites.json` suite TEA's changes touch.
- [x] Dispatch on the head SHA: `android-native.yml` (live font `sdk56-*`, Test Store, upgrade
      with Photos states, Google sign-in without SIGSEGV, network timeout, memory leg),
      `ios-native.yml` (build identity, shards, Expo Go, live font, upgrade, 16.4 launch, memory
      leg), `watchos-native`, `pr-accessibility-focus`, `pr-share-native-unit`.
- [x] spec-6-15 D1 row 2 ticked with PR #350; sprint status done; learning path Step 119.

**Acceptance Criteria:**

- Given the branch, when `node --test` runs TEA's T1, T2, T3, T7 and T8 guards, then each passes
  on the repo and fails on its seeded mutant.
- Given the head SHA, when the dispatches above finish, then every leg is green and the iOS log
  shows Xcode 26.4 or later.

## Implementation Notes

- Story 6.5 cold notification tap (Android): red on `main` since the SDK 55 merge and still red
  here after decision 11's backport. Run 46986984818 shows no last-bundle attempt at all: the
  development client declines the forwarder's `ACTION_MAIN` intent earlier. It runs only on
  push to `main` and nightly, never on a pull request, so it moves to CC-8.9 (Native nightly reds,
  Dev Notes added); this PR ships the debug-only `DevLauncher` trace lines that name the branch.
  Sign-in, the permission cases, warm and background taps and the community legs pass.

- `npx expo install --fix` fails at `patch-package --error-on-warn` until the patch is renamed;
  the rename is part of the install, never skipped.
- npm 11 lists install scripts it did not run (`prisma` and others): a fresh worktree needs
  `prisma generate` in `packages/db` and the package builds before `tsc` reads
  `@couture/testing`.

- Merge (owner, 2026-12-02): merged on the owner's instruction with every pull request
  workflow on localhost green except the Vercel jobs (paused account). Native dispatches on the
  final head `7773c60e8` were still running at merge: android-native 46996907526, ios-native
  46996911683 (memory legs, the iOS 16.4 launch, watch sync) and story65 46996991018. Earlier
  heads passed share-native unit, watchOS and accessibility focus. AC4's refusal holds either
  way: `release-hold.json` has no lift, so `deploy-mobile` refuses production on SDK 56 until
  CC-6.15d records a lift; the memory artifact from those runs is recorded in CC-6.15d.

## Plan Change Log

## Review Triage Log

- Pass 1, 2026-12-02, diff `6c19b0f1c..fff3e2b56`
  (`/Users/murat/opensource/cc/backlog-coord/6.15c-review.md`). Antigravity reached its quota
  mid-review, so an independent Claude reviewer ran the full review and the Codex Security lens
  (RULES fallback). Verdicts: 0 critical, 1 high, 2 medium, 3 low; all patch, all in this PR.
  - H1 patch (TEA): a dispatch leg installs the iOS 16.4 runtime and launches the Release app;
    the paired-watch sync check joins the watchOS run.
  - M1 patch (TEA): the memory journey runs each pass through `createSyncMaestro` with a pass
    timeout and writes its report as it goes.
  - M2 patch (TEA): a failed sampling call retries; only a real process death counts as a crash.
  - L1 patch (TEA): the Story 6.5 launch logcat keeps app JavaScript lines out.
  - L2 patch (TEA): the removed-root-export guard covers destructuring from a dynamic import.
  - L3 patch (TEA): upgrade job limits fit the step caps plus the memory step.
- CI finding outside the review: the Maven Central mirror retry failed in settings-owned Gradle
  builds (PR 350 run 46964159053); fixed in `97484ec82`, regression test
  `scripts/ci/gradle-mirror-init.test.mjs`.

## Verification

**Commands:**

- `cd apps/mobile && npx expo-doctor` -- expected: 21/22, only the Hermes V1 check (decision 9).
- `npx tsc --noEmit -p apps/mobile` (and `apps/web`, `apps/api`) -- expected: 0 errors.
- `cd apps/mobile && npx vitest run`; `cd apps/web && npx vitest run --config vitest.config.ts` --
  expected: all green.
- `node --test scripts/lib/no-react-navigation.test.mjs scripts/lib/ios-deployment-floor.test.mjs
scripts/ci/macos-xcode-floor.test.mjs scripts/ci/mobile-release-hold.test.mjs
scripts/lib/react-native-screens-listener-patch.test.mjs scripts/lib/expo-go-version.test.mjs
scripts/ci/ios-native-workflow.test.mjs` -- expected: all pass.
- `gh workflow run android-native.yml --ref feat/story-6-15c-expo-sdk-56-upgrade` and the iOS,
  watchOS, accessibility and share-native dispatches -- expected: green on the head SHA.
