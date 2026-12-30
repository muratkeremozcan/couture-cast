# Move native UI tests from Maestro to Mobilewright

Decided 2026-12-29 by Murat, on the condition that Mobilewright proved stable in CI.
It did after three fixes, described below, so the migration goes ahead.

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

## Runs without Maestro

In the table above both tools shared one emulator, so a Maestro run often came first and warmed
it up. Alone on a fresh emulator, Mobilewright 1.5.0 did worse:

- The first run of its own CI job failed both tests. The signed-out welcome never appeared.
- On 12 fresh emulators, 23 of 24 runs passed. `keyboard.hide()` timed out in the driver once. The
  same call had failed once on iOS with `lldb timed out after 30s`.
- On [18 more](https://github.com/muratkeremozcan/couture-cast/actions/runs/52633773629), 16
  emulators passed all 96 runs and two failed all 12 of theirs. Android's "System UI isn't
  responding" dialog covered the app. A slow boot had raised it before our app was installed.

Three changes followed:

- Device setup taps Wait on that dialog, as the Maestro flows already did. If the dialog keeps
  coming back, setup fails by name.
- The tests no longer call `keyboard.hide()`.
- Mobilewright is now 1.6.0, which stopped using `lldb` on Apple silicon simulators.

After them, Mobilewright alone passed
[108 of 108](https://github.com/muratkeremozcan/couture-cast/actions/runs/52640972006) on 18 fresh
emulators, and one of those had the dialog. iOS sign-in passed 15 of 15 on a local Mac.
A failed run now saves the screen contents and the device's crash log.

A planted bug that kept a garment on Cotton failed both tools at the same assertion. That check
ran on a local Android emulator.

## What this does not show

- **Reliability gap.** One failure against none is too few to say Mobilewright is more reliable.
  108 clean runs still allow a failure rate of up to 3.4%.
- **iOS in CI.** The iOS runs were local, and few.
- **The nightly's debug build.** The comparison used the release build only.
- **CI cost against today's PR suite.** The protocol asked for a comparison with Maestro on Expo
  Go. It was not run. Mobilewright needs a standalone build, which took 13 to 17 minutes.
- **The other flows.** Two journeys were ported. Maps, permissions, photos, visual snapshots and
  share sheets are untested.

The migration settles these story by story. Later on 2026-12-29 Murat also took every Maestro job out
of automatic CI, so these gaps have no Maestro check behind them. The
[plan](../../planning-artifacts/mobilewright-migration-plan.md) lists what is uncovered until then.
The old comparison harness is at commit `471e337bd`.
