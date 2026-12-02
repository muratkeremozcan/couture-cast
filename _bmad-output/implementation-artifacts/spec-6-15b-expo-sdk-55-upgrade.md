---
title: 'Story CC-6.15b: Expo SDK 55 upgrade'
type: upgrade
ticket: '6-15b-expo-sdk-55-upgrade'
created: '2026-12-01'
status: in-review
baseline_revision: 'd76888103a868af9cc3a65cd27a8fa9691f3c439'
route: full
route_source: auto
risk: high
review: thorough
review_source: pinned
lenses_ran: []
review_loop_iteration: 0
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/implementation-artifacts/spec-6-15-expo-sdk58-live-font-scale-layout.md'
---

<!-- Learning path Step 111: Expo SDK 55 upgrade. -->

<frozen-after-approval reason="human-owned intent: do not modify unless human renegotiates">

## Intent

**Problem:** The app runs Expo SDK 54 with React Native 0.81.5, where Fabric keeps a text
node's first font scale. The fix ships in React Native 0.87 (Expo SDK 58). Expo recommends one
SDK per step, and spec-6-15 D1 makes each step its own pull request on a green `main`.

**Approach:** Step 1 of the spec-6-15 plan (D1 row 1, task line 273): move `apps/mobile` to SDK
55 with `npx expo install expo@^55 --fix`, move React to 19.2.0 across the monorepo (D3), fix
what the upgrade breaks at its source, and record the first live font baseline above the React
Native 0.82 flag change (D5). Target read from `expo@55.0.32` `bundledNativeModules.json` on
2026-12-01: React Native 0.83.10, React 19.2.0, Reanimated 4.2.1, Worklets 0.7.4, Screens
~4.23.0, every `expo-*` module on 55.x.

## Acceptance criteria (epics.md CC-6.15b)

1. Given `apps/mobile` on SDK 54, when `npx expo install expo@^55 --fix` and one root lockfile
   regeneration run, then the app is on SDK 55 with React Native 0.83.x and every module at the
   version the SDK's `bundledNativeModules.json` names (D2).
2. Given the monorepo, when the upgrade lands, then React 19.2.0 and its types match across
   every workspace and the lockfile, checked by the Step 0 node test (D3).
3. Given the live font proof, when it runs on SDK 55, then it records the first observed
   baseline above the React Native 0.82 flag change and classifies the result for that version
   (D5).
4. Given the CC-6.15 AC5 vitest setup, when the mobile suite starts on SDK 55, then both Expo
   internal imports resolve and the console guard still rejects the missing-`ExponentConstants`
   warning.

Rules for CC-6.15b to CC-6.15e apply: D1 exit gate (`npx expo-doctor` clean, fresh
`expo prebuild --clean` on both platforms, Debug and Release on Android and iOS, every D9 suite
green with no skip, quarantine or expected failure, native evidence on the head SHA (CX-10)),
and no macOS runner job on the pull request.

## Decisions

Owner rule (2026-12-01): decide with the safest product-and-privacy choice and keep going.

1. **Third-party native libraries stay.** `react-native-purchases` (^10.7.0) and
   `posthog-react-native` (^4.36.1) keep their versions in this step. D2 lets one move only in a
   step that runs its gate (D15 Test Store journey, S4-06 Release capture), and both gates need
   the preview API webhook, which is paused with Vercel until 2026-12-30. No `overrides`,
   `resolutions` or `--legacy-peer-deps` (D2).
2. **AC3 is Android.** The Step 0 residual baselines are Android, and the iOS live font legs run
   only on the nightly `ios-native.yml` (no macOS PR job). TEA adds an Android live-font leg to
   `android-native.yml` (nightly and `workflow_dispatch`, Linux, never on `pull_request`, proof
   directory uploaded) and dispatches it on the PR head with `--label sdk55-release|sdk55-debug`;
   that run is the AC3 evidence (coordinator, 2026-12-01). TEA writes reviewed `sdk55-*` residual
   entries with their evidence and records the class per screen.
3. **`expo-doctor` is a recorded local run.** It calls the React Native Directory over the
   network. The version half is enforced in CI by TEA's
   `scripts/lib/expo-sdk-alignment.mjs` node test.
4. **One root lockfile regeneration** means: start from the `main` lock, drop every SDK-owned
   entry (`expo*`, `@expo/*`, `react-native*`, `@react-native/*`, `@react-native-community/*`,
   `metro*`, `babel-preset-expo`, `react`, `react-dom`, `react-test-renderer`, `react-is`,
   `scheduler`, `@types/react*`, `hermes-*`, `@react-navigation/*`, `react-refresh`,
   `jest-expo`) and run one `npm install` at the root. An incremental `expo install` left SDK 54
   placement behind (a hoisted `react-native` 0.81.5, `expo-modules-core` and four other `expo`
   dependencies nested under `node_modules/expo`, three copies of `expo-constants`).
   `react-refresh` keeps the `main` single copy 0.14.2, the version React Native and `expo`
   pin, so the peer of `babel-preset-expo` does not float to 0.19. The held third-party
   closures (decision 1) are excluded from the drop and keep their `main` entries:
   `react-native-purchases` with `@revenuecat/*`, and `posthog-react-native`; the SDK alignment
   test asserts their resolutions while their gates are open. A full regeneration of every
   transitive dependency in the monorepo is out of scope for an SDK step.
   Reproducible procedure: `git show origin/main:package-lock.json > package-lock.json`; delete
   every `packages` key whose path has a `node_modules/<name>` segment matching the list above,
   except the held closures; delete `node_modules`; `npm install`; restore the `main`
   `node_modules/react-refresh` entry and delete its nested copies; `npm install`; `npm ci`.
5. **Declared specifiers equal the SDK's.** `expo ~55.0.32`; `@expo/vector-icons ^15.0.2`,
   `react-native-safe-area-context ~5.6.2`, `react-native-web ~0.21.0` as the SDK lists them;
   `babel-preset-expo ~55.0.25` (what `expo` 55.0.32 depends on); exact `@types/react` 19.2.18
   and `@types/react-dom` 19.2.7, because the D3 parity test requires exact versions.
6. **Native evidence runs in CI on the head SHA** (coordinator, 2026-12-01, after local
   native builds filled the shared disk): `ios-native.yml` and `android-native.yml` dispatched
   with `workflow_dispatch` on the branch head, never as pull request jobs. The iOS record
   names the build identity and shows the built Release `Info.plist` without
   `NSLocalNetworkUsageDescription` and `NSBonjourServices` (TEA plugin spec, below). Every iOS
   release stays held until the D11 device gates, as spec-6-15 states.
7. **react-native-screens 4.23.0 carries the upstream removal listener fix** (coordinator,
   2026-12-02, option A). Android run 46815846004 closed the Google sign-in app with a SIGSEGV in
   `MountingCoordinator::pullTransaction`: 4.23.0 creates its removal listener lazily without a
   lock and captures `this`. Upstream fixed it in PR 4413 (4.28.0, which needs React Native 0.84).
   `patches/react-native-screens+4.23.0.patch` is the v4 backport (PR 4637), byte-identical to
   upstream, four Android and shared C++ files. Root `postinstall` runs `patch-package` 8.0.1
   with `--error-on-fail --error-on-warn`, so a version mismatch or failed apply fails the
   install. The CI dependency tree cache keys on `patches/**`; the native client cache keys on the
   Expo fingerprint, which hashes the installed package directory. The no `patch-package` rule
   covers Expo and React Native only. CC-6.15c removes or rebases the patch (its Dev Note), and
   `scripts/lib/react-native-screens-listener-patch.test.mjs` fails until it does.
   Condition 4 (the Google sign-in rerun on the patched code): android-native runs 46845223485
   (`387fe78b8`) and 46880107626 (`b85329b67`) passed all 10 Google sign-in flows, and run
   46888297250 (`6b2c72ceb`, PR #347) passed 9 of 10. Its job log and all 10 device logcat
   captures carry no SIGSEGV, no Fatal signal and no `MountingCoordinator` line. The one failure,
   `google-preview-conversion`, was a Maestro step: Android `hideKeyboard` presses Back, and with
   no keyboard up it left the finish step; the flow now taps the birthdate field first.

## Boundaries & Constraints

**Always:** shared worktree rules (no stash, checkout or reset; announce before `git add`); tsc
per touched workspace by error code; isolated `DATABASE_URL` and
`PLAYWRIGHT_SKIP_DB_RESET=true` for any DB or Playwright run.

**Never:** a React Native source build, renderer patch or `patch-package` on Expo or React
Native; a skipped, quarantined or expected-failure test; a macOS job on the PR; Vercel changes.
SDK 56 work (router codemod, media library API, iOS 16.4, `expo/fetch`, async file system,
TypeScript decision) belongs to CC-6.15c; Hermes memory and scene lifecycle to CC-6.15c and
CC-6.15d; the strict TypeScript API, R8 keep rules and font workaround verdicts to CC-6.15e.

</frozen-after-approval>

## Code Map

- `apps/mobile/package.json`, `apps/web/package.json`, root `package.json` (`@expo/env`),
  `package-lock.json`: versions (AC1, AC2, decisions 4 and 5).
- `apps/mobile/plugins/*.js`: required `@expo/config-plugins`, which SDK 55 no longer hoists.
  They now require `expo/config-plugins` (the export `expo` ships for this); `@expo/plist`, used
  by `with-watchos.js`, `with-widgets.js` and two specs, becomes a declared mobile dependency at
  the `^0.5.4` that `@expo/config-plugins` 55 uses.
- Root `@expo/env` 2.0.12 to 2.1.3: `scripts/ci/revenuecat-key-hygiene.mjs` loads env files with
  it to mirror Expo CLI, so it tracks the version SDK 55's `expo-constants` uses.
- `apps/mobile/expo-file-system-legacy.d.ts`: deleted. `expo-file-system` 55 types
  `expo-file-system/legacy` through its exports map, and the shim's deep `build/legacy/index`
  path is no longer exported, so it shadowed the real types with an empty module (45 TS2339).
- `apps/mobile/app/_layout.tsx:161`: `Appearance.setColorScheme` takes `'unspecified'` for the
  system appearance on React Native 0.83 (`ColorSchemeName` no longer accepts `null`).
- `apps/mobile/vitest.config.ts` and `src/test-utils/mocks/`: `@expo/log-box` (SDK 55) requires
  React Native's Flow-typed `Libraries/Core/Devtools/getDevServer` behind a runtime `EXPO_OS`
  check that Metro inlines and Vite does not; it is aliased to
  `mocks/react-native-dev-server.js`. `react-native-screens` 4.23 imports `codegenNativeComponent`
  and `codegenNativeCommands` from the `react-native` root, so `mocks/react-native-proxy.js`
  exports the same stubs the deep-path aliases already use.
- `scripts/lib/expo-go-version.mjs`: Expo Go pin 54.0.8 to 55.0.7, the newest SDK 55 release
  with an Android APK.
- TEA-owned: `scripts/lib/expo-sdk-alignment.mjs` and test (AC1), `react-parity.test.mjs` SDK
  binding (AC2), `live-font-scale-proof.test.mjs` 0.83.10 fixtures (AC3),
  `src/test-utils/expo-env-setup.spec.ts` (AC4), `plugins/with-share-card-permissions.test.js`
  (SDK 55 dev-launcher local-network keys), `scripts/lib/expo-android-autolinking.mjs` (SDK 55
  removed `generate-package-list`), the residual baselines file.

## Tasks & Acceptance

- [x] SDK 55 install, aligned specifiers, React 19.2.0 in mobile and web, lockfile regenerated
      per decision 4; `npm ci` from it passes, `npm ls --all` reports no missing dependency.
- [x] `expo-doctor` 20 of 20 (recorded below).
- [x] Config plugins on `expo/config-plugins`; `@expo/plist` declared; root `@expo/env` 2.1.3.
- [x] tsc fixes: legacy file-system shim deleted, `setColorScheme('unspecified')`.
- [x] Mobile vitest Expo web setup fixed for `@expo/log-box` and `react-native-screens` 4.23.
- [x] Expo Go pin 55.0.7.
- [ ] D1 Android: `expo prebuild --clean`, Release AAB four ABIs plus `minifiedDebuggable`,
      `android-release-abis` and `minified-debuggable-evidence`, Debug build.
- [ ] D1 iOS: `expo prebuild --clean`, Debug and Release simulator builds, Release `Info.plist`
      check (decision 6).
- [ ] AC3 live font baseline on Android Release and Debug (TEA), recorded below.
- [ ] D9 suites: vitest per workspace, node-test-gate, mobile plugin specs, tsc by code, lint.
- [x] spec-6-15 D1 row 1 ticked with the PR number (#343); sprint status done; learning path Step 111.

## Verification

- `npx expo-doctor` (expo-doctor 1.21.9) in `apps/mobile`: 20 of 20 checks passed, 2026-12-01.
- `node --test scripts/lib/react-parity.test.mjs scripts/lib/expo-go-version.test.mjs`
- `cd apps/mobile && npx vitest run --config vitest.config.ts`
- `node scripts/ci/node-test-gate.mjs native-harness`
- tsc per workspace: `apps/mobile`, `apps/web`, `apps/api` with `npx tsc --noEmit -p tsconfig.json`
- Native evidence on the head SHA (decision 6): `ios-native.yml` and `android-native.yml`
  dispatched on the branch, including the AC3 Android live-font legs, D13 Android and iOS
  simulator legs and the D15 Android Test Store leg. The D15 job uses the Test Store project's
  GitHub secrets (`REVENUECAT_TEST_STORE_API_KEY`, `REVENUECAT_TEST_STORE_SECRET_API_KEY`), refuses
  any key without the `test_` prefix and never passes the secret to a Release build.

## Implementation Notes

- Lockfile (decision 4). The first attempt ran `expo install` and patched the lock in place.
  It kept a root `react-native` 0.81.5 (a stale peer), nested `expo-modules-core` and
  `expo-asset`, `expo-keep-awake`, `@expo/cli` and `@expo/metro-config` under `node_modules/expo`
  with no root copy, and left three `expo-constants` copies (expo-doctor's duplicate check).
  TEA's alignment guard caught the nesting. The regeneration from the `main` lock fixed all of it.
- The drop pattern also matched `react-native-purchases` and floated it to 10.16.2 with
  `@revenuecat/*` 19.x. The local SDK 55 `minifiedDebuggable` build then failed
  `minified-debuggable-evidence` with `minified_debuggable_revenuecat_shrunk:
com.revenuecat.purchases.APIKeyValidatorKt`. The HEAD entries for `react-native-purchases`
  10.7.0 and `@revenuecat/*` were restored (decision 1). Every other version change against
  `main` is a dependency of an SDK package.
- Local D1 Android on the pre-fix tree, 2026-12-01: `expo prebuild --clean`, then the
  `android-native.yml` command for `:app:bundleRelease :app:assembleMinifiedDebuggable` on four
  ABIs, BUILD SUCCESSFUL in 11 min 39 s; `android-release-abis`: arm64-v8a, armeabi-v7a, x86 and
  x86_64 with 22 libraries each, `ReactNativeVersion` 0.83.10. The build used 13 GiB of disk;
  on the coordinator's disk rule (2026-12-01) every further native build runs in CI only:
  `android-native.yml` and `ios-native.yml` dispatched on the PR head are the D1 native
  evidence, and TEA's Android live-font leg in `android-native.yml` is the AC3 evidence.
- Vitest: `react-native-screens` 4.23 imports the codegen helpers from the `react-native` root,
  and `@expo/log-box` requires `Libraries/Core/Devtools/getDevServer`; both are stubbed as
  described in the Code Map.

## Plan Change Log

## Review Triage Log

Codex full review of `85cec9fb` with Codex Security, 2026-12-01
(`backlog-coord/6.15b-review.md`): 0 critical, 1 high, 7 medium, 2 low; no security regression.

| #   | Finding                                                  | Resolution                                                                                                                                                                                |
| --- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | iOS Expo Go downloaded for SDK 54                        | `EXPO_GO_SDK_VERSION` derived from the shared pin, read by `run-story68-native.mjs` and as `run-maestro.mjs`'s fallback; the Expo Go guard covers the iOS caller                          |
| 2   | Fresh Release sign-in in every live-font leg             | TEA: Release legs sign in on Debug, then over-install Release under the pinned certificate                                                                                                |
| 3   | Local-network keys not checked on the built Release app  | TEA: the ios-native Release job asserts both keys absent from the built `Info.plist`                                                                                                      |
| 4   | Live-font artifact can pass with an empty capture        | TEA: invalid screencaps fail; each leg's report RN version, build and screen are checked                                                                                                  |
| 5   | Launcher and workflow missing from the evidence manifest | TEA: both added, manifest uploaded, run-specific proof paths                                                                                                                              |
| 6   | AC4 guard rejection untested                             | TEA: negative fixture through the real setup, red with the hook removed                                                                                                                   |
| 7   | D13 and D15 every-step journeys missing                  | Coordinator, option A: TEA adds dispatch and nightly legs (never `pull_request`) for D13 Android, D15 Android `--server local` and iOS simulator D13; they serve CC-6.15c to CC-6.15e too |
| 8   | Lock recipe repeats the RevenueCat bump                  | Decision 4 excludes the held closures and gives the procedure; the alignment test asserts the held resolutions                                                                            |
| 9   | Parity test breaks on a path with spaces                 | TEA: `fileURLToPath`                                                                                                                                                                      |
| 10  | Test imports undeclared `xcode`                          | `xcode ^4.0.0` declared as a mobile devDependency, the range `@expo/config-plugins` 55 uses                                                                                               |

Also from the review: the Expo CLI's nested `zod` 3.25.76 carries GHSA-mrhx-c7xc-m3w5. It parses
developer-installed plugin data in the CLI only; shipped mobile, web and API code use `zod`
4.6.7. No `overrides` (D2); it moves with the Expo CLI in a later SDK step.

S4-08 (Reanimated `zIndex`): no animated style comes from Reanimated. `app/_layout.tsx` imports
it for side effects only, and the two `zIndex` styles in `save-feedback-context.tsx` use React
Native's `Animated`. Nothing to move.

Xcode: SDK 55 needs Xcode 26 or later. `ios-native-jobs.yml` builds the Release app on
`macos-26` with Xcode 26.4 or later; the dispatched run's log records the exact build identity,
which replaces the 26.3 named in the test plan.
