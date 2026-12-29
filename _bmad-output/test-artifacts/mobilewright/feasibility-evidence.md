# Mobilewright feasibility and qualification evidence (MW-02 to MW-04)

Recorded 2026-12-29 on commit `e96915e05bf010ee5e5c4f6461ada2f4fcc9ee51` (unscored local runs).
Follows [experiment-protocol.md](experiment-protocol.md).

## Standalone release artifacts verified

Both drivers executed against identical, non-debuggable Story 6.8 loopback release builds
verified by `mobilewright/experiment/device.mjs` (`verifyArtifact`) before every run:

- **Android (API 36 Pixel 6 emulator, `arm64-v8a`)**:
  SHA-256 `b11dc5d5dfbb47f398f250b6cfb253017f8a9bc8c94cb58e134862e20ca9d22c`
- **iOS (iPhone 16 Simulator, iOS 27.3, `arm64`)**:
  SHA-256 `509dc7e55aec6a90f3655cfd50bb9406c14dffaa2cdc87d1081bcdeefc3d0921`

## Unscored positive runs (`member` scope: real sign-in + `sanity` + `7.5-MAE-001`)

Every run started signed out on a fresh isolated Story 6.8 PostgreSQL database, Redis container,
synthetic identity, and owned Auth proxy with `MOBILEWRIGHT_FIRST_ATTEMPT=1` (retries disabled).
Every run verified backend `auth.sessions` creation, `GarmentItem` transitions (`cotton` ->
`wool` -> relaunch -> `cotton`), all three PNG evidence files, and zero post-run DB/auth/storage/device leaks.

| Platform       | Arm              | Passed | Cleanup | Setup | UI time | Teardown |  Total |
| -------------- | ---------------- | ------ | ------- | ----: | ------: | -------: | -----: |
| Android API 36 | B (Maestro)      | true   | true    |  4.1s |  162.1s |     0.5s | 166.8s |
| Android API 36 | C (Mobilewright) | true   | true    |  4.9s |   29.4s |     0.6s |  34.8s |
| iOS 27.3       | B (Maestro)      | true   | true    | 25.8s |  147.6s |     0.9s | 174.3s |
| iOS 27.3       | C (Mobilewright) | true   | true    | 38.3s |   55.5s |     3.6s |  97.4s |

Mobilewright field-entry measurements (no raw field contents recorded):

- Android email fill: 87ms (`focused: true`, `keyboard: true`); code fill: 84ms (`focused: true`, `keyboard: true`).
- iOS email fill: 4601ms (`focused: true`, `keyboard: true`); code fill: 1958ms (`focused: true`, `keyboard: true`).

Timing note for Arm B: `scripts/run-story68-native.mjs signin` reuses the existing nightly
`maestro/story65/open-app.yaml` twice, which includes an optional 10s Dev-Client menu wait
(~20s total on Release builds) plus 7 Maestro CLI process launches vs 1 Mobilewright process.
Even subtracting that 20s wait, Arm C UI time was 29.4s vs ~142s on Android and 55.5s vs ~128s on iOS.

## Controlled negative controls

### Product-fault witness (`--fault-witness=persist-cotton`)

An isolated PostgreSQL `BEFORE UPDATE` trigger on `"GarmentItem"` silently retained
`material='cotton'` on shoes updates with zero changes to the standalone APK, Maestro YAML,
or Mobilewright spec. Both unchanged drivers failed at the intended material assertion with
`failureClass: "product_assertion"`, private evidence captured, and clean teardown:

| Platform       | Arm              | Exit | Failure stage  | Intended assertion failure                                                             | Cleanup |
| -------------- | ---------------- | ---: | -------------- | -------------------------------------------------------------------------------------- | ------- |
| Android API 36 | C (Mobilewright) |    1 | `mobilewright` | `ExpectError: Expected element to have text "Wool", but got "Cotton"` (`member.ts:58`) | true    |
| Android API 36 | B (Maestro)      |    1 | `member-save`  | `Assertion is false: "Wool", id: garment-detail-material is visible`                   | true    |

### Harness and aggregation unit controls

Verified via `node --test mobilewright/experiment/harness.test.mjs` (8/8 pass):

- `MOBILEWRIGHT_FIRST_ATTEMPT=1` disables both Maestro watchdog retry and native driver recovery while preserving defaults when unset.
- `verifyArtifact` rejects wrong bundle ID, debuggable build, SHA-256 mismatch, and non-local endpoints.
- `validateRunSet` fails closed on empty run sets, duplicate attempts, missing planned batch/attempt cells, and masked cleanup leaks.
- `wilsonInterval(0, 30)` matches the protocol bound (upper bound 11.4%).
- `summarizeAttempts` tracks unconditional/conditional pass rates, failure classes, paired discordances, and cold/warm timings.

## Next step (MW-05)

All MW-01 through MW-04 local qualification gates pass. Scored comparative runs require
dispatching `.github/workflows/mobilewright-experiment.yml` (`batches=3`, `repeats=10`,
`scored=true`) on GitHub Actions to collect the 30-attempt paired Android dataset across
independent runner allocations before writing the MW-06 go/no-go ADR.
