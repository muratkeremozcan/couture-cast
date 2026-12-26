---
title: 'Story CC-8.9: Native nightly reds'
type: bugfix
ticket: '8-9-native-nightly-reds'
created: '2026-12-04'
status: done
baseline_revision: 'c98ebdc98c329a3c0d0683c12a71ee2e5d76882f'
context:
  - '_bmad-output/planning-artifacts/epics.md'
  - '_bmad-output/implementation-artifacts/epic-8-context.md'
---

## Intent

Restore the SDK 58 native nightlies so a new failure points to a regression. The acceptance
criteria are in [Epic 8](../planning-artifacts/epics.md). Device verification uses the latest
iOS runtime and Android API 36. The release hold and 10% memory limit stay in force.

## Root causes and evidence

| Check                           | Finding and verification                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android Google sign-in          | The SDK 56 flow stalled on the birthdate screen. PR 351 fixed Google profile lookup handling when the signed-in account did not have a profile yet. SDK 58 passed Google sign-in on API 36, including the new-account regression. [Scheduled job](https://github.com/muratkeremozcan/couture-cast/actions/runs/47268771597/job/144825922599)                                                                                                                                                          |
| Android network timeout         | The earlier red stopped at the Expo Go development launcher before the API assertion. SDK 58 reopened the app, showed a pending request at 8 s, then showed the timeout state after the 15 s abort. [Scheduled job](https://github.com/muratkeremozcan/couture-cast/actions/runs/47268771597/job/144825922500)                                                                                                                                                                                        |
| Android debug packaging         | The SDK 57 job stopped at Foojay 1.0.0 plugin marker resolution before `:app:packageDebug`. PR 354 added a bounded retry with `--refresh-dependencies`. The local SDK 58 x86_64 build executed `:app:packageDebug` and passed. [Historical job](https://github.com/muratkeremozcan/couture-cast/actions/runs/47130409630/job/144338243203)                                                                                                                                                            |
| Android Test Store debug build  | The SDK 58 job also stopped at Foojay marker resolution. All four attempts ran before Gradle exhausted the retry. The upstream failure remains unverified. [Scheduled job](https://github.com/muratkeremozcan/couture-cast/actions/runs/47268771597/job/144825922519)                                                                                                                                                                                                                                 |
| Android Release version receipt | The AAB built, then the verifier could not read the original `ReactNativeVersion` descriptor with its initializer. The Android rule keeps that class and initializer. An R8 fixture passes with the kept `0.88.1` class and fails with a renamed or wrong-version class. Full AAB verification remains open. [Scheduled job](https://github.com/muratkeremozcan/couture-cast/actions/runs/47268771597/job/144825922076)                                                                               |
| iOS live-font                   | Maestro projected iOS toolbar wrappers, duplicate pagination labels and grouped hourly text as separate app text. The revised collector passes the archived Release Home and Community journeys and rejects real omissions. The Debug launch URL suppresses the development-menu intercept seen before Settings. It passed the locale flow in the local iOS 26.1 fixture. [Nightly](https://github.com/muratkeremozcan/couture-cast/actions/runs/47266739613)                                         |
| iOS legacy receipts             | Both pinned apps compiled. The receipt parser passed the default `codesign` text listing to `plutil`. Requesting XML works on a real signed fixture and still rejects a debugger entitlement. [SDK 55 build](https://github.com/muratkeremozcan/couture-cast/actions/runs/47266739613/job/144819094823) · [SDK 54 build](https://github.com/muratkeremozcan/couture-cast/actions/runs/47266739613/job/144819094900)                                                                                   |
| Android live font               | Home, Settings and Community stopped before their first capture. The collector discarded explicit native error records for otherwise matching capture tokens. The diagnostic now reports the known native error while keeping the retry for missing or incomplete responses. The hosted receiver cause remains open. [Android run](https://github.com/muratkeremozcan/couture-cast/actions/runs/47268771597)                                                                                          |
| Share                           | The edited receiver reached Detail and Back worked. The trace was unavailable. A replay demonstrates the old cursor disappearing behind unrelated log traffic. The new pre-chooser cursor remains bounded and captures `retire:detail` in replay. The Android pt-PT journey passed its configured opener window. The iOS trace, compact Details parity and Android appearance check still need device evidence. [Share run](https://github.com/muratkeremozcan/couture-cast/actions/runs/47266023281) |

## Candidate verification

[PR #358](https://github.com/muratkeremozcan/couture-cast/pull/358) carries the reviewed fixes.
The original PR browser job passed all 174 Playwright scenarios. Its harness failed on the
stale iPad proof already present on `main`. The PR browser harness now reports that deferral only
when its verified merge checkout inherits every anchor source and the whole evidence tree from
the base. Changed proof inputs and native or release checks still require current evidence.

The [iOS diagnostic](https://github.com/muratkeremozcan/couture-cast/actions/runs/47335967108)
checks Debug Settings and Release Home on the latest iOS runtime. The
[Android startup diagnostic](https://github.com/muratkeremozcan/couture-cast/actions/runs/47337511732)
uses one minified build and startup on API 36 to capture the exception signature and R8 build
evidence. These scoped runs are separate from the nightly acceptance result.

## Closing evidence

Recorded 2026-12-26. On 2026-12-25 the owner ruled that a job hosted Macs cannot pass leaves the
schedule. `ios-shard`, `ios-expo-go`, `ios-story65` and `ios-evidence` therefore run by hand only,
and they sit outside criterion 5.

| Criterion            | Evidence                                                                                                                                                                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1                    | [iOS run 51869140041](https://github.com/muratkeremozcan/couture-cast/actions/runs/51869140041): all eight live-font legs and `ios-live-font-evidence` passed. The residual baselines hold ten Android entries and no iOS entry.                                  |
| 2                    | [Android run 51819626042](https://github.com/muratkeremozcan/couture-cast/actions/runs/51819626042): Google sign-in, the network timeout, the debug Test Store builds and every other lane passed. The root causes are in the table above.                        |
| 3, trace             | [Share-card run 51927338899](https://github.com/muratkeremozcan/couture-cast/actions/runs/51927338899) reported `retire:detail` from the device. Maestro clears the device log when each flow starts, so the marker was always lost; PR 379 follows the log live. |
| 3, Details and pt-PT | iOS run 51869140041 passed `M-A11Y:large-text-pt-PT` (shard 2) and `M-LOCALE:pt-PT` (shard 4). Both open Today's Details and then Share within the existing budget. The Home live-font legs passed on both platforms.                                             |
| 4                    | Commit 13616f85b gives the Android switch fixed colors. Commit 8dbeebe3d re-records X-IPAD-ANCHOR on iPadOS 27.2 for the same composer source.                                                                                                                    |
| 5                    | The two runs above passed every scheduled lane by manual dispatch.                                                                                                                                                                                                |
