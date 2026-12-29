# Move native UI tests from Maestro to Mobilewright

Decided 2026-12-29 by Murat, on the condition that Mobilewright proved stable in CI.
It did, so the migration goes ahead.

## Results

Both tools ran the same steps on the same standalone build, with retries off.

| Where                   | Journey                  | Maestro passes | Mobilewright passes | Maestro median | Mobilewright median |
| ----------------------- | ------------------------ | -------------: | ------------------: | -------------: | ------------------: |
| Android, GitHub Actions | Sign-in                  |         99/100 |             100/100 |          179 s |                27 s |
| Android, GitHub Actions | Sign-in and garment edit |          30/30 |               30/30 |          235 s |                52 s |
| iOS 27.3, local Mac     | Sign-in and garment edit |          10/10 |               10/10 |          175 s |                72 s |

Sources: the [member run](https://github.com/muratkeremozcan/couture-cast/actions/runs/52613192416),
the [sign-in run](https://github.com/muratkeremozcan/couture-cast/actions/runs/52613198833)
and the raw [attempts](results/).

Maestro's one failure was a lost driver connection in `signin-request.yaml`, the flow that has
been failing the nightly. The report files it as `unknown`; the diagnostics carry the
`driver-connection` signature.

Before the scored runs, one unscored iOS sign-in failed in Mobilewright with
`keyboard hide failed: inject agent: lldb timed out after 30s`.
It did not recur in the 10 runs above.

A planted bug that kept a garment on Cotton failed both tools at the same assertion. That check
ran on a local Android emulator.

## What this does not show

- **Reliability gap.** One failure against none is too few to say Mobilewright is more reliable.
  100 clean sign-ins still allow a failure rate of up to 3.7%.
- **iOS in CI.** The iOS runs were local, and 10 passes allow a failure rate of up to 28%.
- **The nightly's debug build.** The comparison used the release build only.
- **CI cost against today's PR suite.** The protocol asked for a comparison with Maestro on Expo
  Go. It was not run. Mobilewright needs a standalone build, which took 13 to 17 minutes.
- **The other flows.** Two journeys were ported. Maps, permissions, photos, visual snapshots and
  share sheets are untested.

The migration has to settle these before any Maestro gate is removed.
The old comparison harness is at commit `471e337bd`.
