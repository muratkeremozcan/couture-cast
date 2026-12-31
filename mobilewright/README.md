# Mobilewright

Native Android and iOS tests in TypeScript.
We are moving here from Maestro. The flows in [`maestro/`](../maestro) no longer gate pull requests or run nightly; they start by hand only.
The [decision](../_bmad-output/test-artifacts/mobilewright/decision.md) has the numbers.

## How Mobilewright works

It is Playwright Test with a phone in place of the browser.
You get the same runner, `expect`, fixtures and reports.
The `page` fixture is replaced by two others:

- `screen` finds and touches elements.
- `device` launches, stops and deep-links the app.

```ts
test('opens Profile', async ({ screen }) => {
  await screen.getByTestId('tab-settings').tap()
  await expect(screen.getByTestId('app-top-bar-title')).toHaveText('Profile')
})
```

`getByTestId` reads the React Native `testID`.
Actions wait for the element to be visible, enabled and stable.
Assertions retry until they pass or time out, so tests need no sleeps.
Scrolling is explicit: call `scrollIntoViewIfNeeded()` before touching something off screen.

Under the hood, a bundled tool called `mobilecli` drives the device.
The test runs as one process and keeps its connection open; each `maestro test` call starts a new one.

Three differences from Playwright on the web:

- It needs a standalone build. Expo Go is unsupported.
- The device must already be booted.
- Native screens have no `page.route`, `storageState` or browser trace.

[Locators](https://mobilewright.dev/docs/guides/locators), [actions](https://mobilewright.dev/docs/guides/actions) and [assertions](https://mobilewright.dev/docs/guides/assertions) are the docs worth reading first.

## What is in here

| Path               | Purpose                                                                              |
| ------------------ | ------------------------------------------------------------------------------------ |
| `tests/<area>/`    | One spec per Maestro root flow, with the same base name                              |
| `fixtures/`        | What a test asks for: `backend`, `member`, `guest`, a cleared app                    |
| `screens/`         | Steps and checks that belong to one app area                                         |
| `support/actions/` | Shared actions: sign in, open a tab, relaunch, choose a language, append text        |
| `support/os/`      | The phone around the app: driver, permissions, position, photos, browser             |
| `support/visual/`  | The small phone, its fixed Today, and the approved pictures                          |
| `coverage/`        | Which specs are accepted, which Maestro flows are pending or retained, and the check |
| `run.mjs`          | Starts the backend and app once, runs the specs, cleans up                           |
| `ci.sh`            | What each CI emulator runs: the tests the plan gave it                               |
| `native/`          | Mobilewright in a Node script: one connection, steps, share card checks              |
| `snapshots/`       | The twelve approved pictures                                                         |

## Write a spec

```ts
import { openTab } from '../../support/actions/navigation'
import { expect, test } from '../../support/merged-fixtures'

test(
  'a member opens a seeded garment',
  {
    tag: '@P1',
    annotation: [
      { type: 'replaces', description: 'maestro/some-flow.yaml' },
      { type: 'evidence', description: 'garment-detail' },
    ],
  },
  async ({ screen, member, signIn, saveScreenshot }) => {
    await signIn()
    await openTab(screen, 'wardrobe')
    await screen.getByTestId(`garment-open-${member.garments.top}`).tap()
    await expect(screen.getByTestId('garment-detail-category')).toHaveText('Top')
    saveScreenshot('garment-detail', await screen.screenshot({ format: 'png' }))
  }
)
```

- `signIn()` is setup. The spec asserts its own outcome after that.
- Give every test a `@P0` to `@P3` tag. `--grep @P0` selects by it.
- Name each screenshot the test owes in an `evidence` annotation. The test fails when one is missing.

- `member` is new for every test, and always on the `auto` arm of the community beta. It has a
  Chicago location, a ritual, a weather alert, one top, bottom, outerwear and shoes, and one
  capsule. `scripts/lib/mobile-e2e-identity.mjs` seeds it, and the Maestro runner uses the same
  file.
- The app starts cleared and signed out. `signIn()` goes through the real email and code screens.
- A test without an account asks for `guest`. It starts on the signed-out Home of a first launch.
  `guest.newAddress()` gives an address to sign up with, and `guest.accounts()` the app users that
  have it. Local Auth mails the code, and `backend.mailedCode()` reads it from Mailpit. Every account
  is deleted when the test ends.
- To start over inside a test, call `firstLaunch()`. It also empties the iOS keychain, where the app
  keeps its session.
- Everything a test creates is listed in the run's `owned-resources.jsonl` as soon as its id is known.
  When the test ends, the kit deletes what the list names. It then searches the database, Auth and
  storage again, and anything left fails the test with `member_leak` and the name of the spec.
- The member's own rows, and the photos of its community posts, need no extra step. For a file, garment,
  capsule or post that a test creates another way, call `own({ kind, id })`.
- To check saved state after the app has closed, pass the check to `beforeRemoval(check)`. It runs
  before the member is deleted. `signIn()` uses it to prove that the session count did not change.
- Use `apiRequest`, `recurse` and `log` from playwright-utils for API calls, polling and steps.
  `apiRequest` never retries here. A call that needs a retry passes `retryConfig` and says why.
- A spec that ports no Maestro flow says why it exists in an `adds` annotation.
- Never put a code or an address in a step name or a plain `toHaveText`. Use `fillPrivately` and
  `expectPrivately`. When a run ends, `support/public-text.mjs` reads its reports, the device log and
  the line it prints. A code, an address or a token fails the run with `private_value_in_report`.
- The run prints and uploads only the fields that `support/public-report.mjs` names.
- `scrollIntoViewIfNeeded()` moves half a screen at a time. When a list glides past the element on
  iOS, use `scrollDownTo`.
- `scrollIntoViewIfNeeded()` looks in one direction only, and Android leaves out what is scrolled away.
  A swipe that starts before the element is on the page goes past it for good. The driver waits until a
  window is on the screen. When the page itself still has to change, wait for that change first.
- `scrollIntoViewIfNeeded()` also accepts one line of an element at the edge of its page, and a tap on
  that line hits nothing. Before a tap at the top or end of a page, use `scrollWhole`.
- `fill()` types into whatever has the focus, which can still be another field or none. Use
  `fillFocused`.
- Animations are off on every device, and Android's spell checker is off, because it crashes Google's
  keyboard on the emulator. Wait for a state.
- The Play Store is disabled during a run. On a new phone it updates Google Play services a few minutes
  after the boot, and that ends Chrome, also in the middle of a test.
- Take the ported flow out of its `coverage/pending/` file. The check fails on a flow that nobody
  lists, that two files claim, or that does not exist.
- Prove a new spec with `--repeat-each=10` on a freshly booted emulator.
- Write its acceptance record. See [Join the gate](#join-the-gate).

## Use the phone around the app

The `phone` fixture changes the phone and undoes it when the test ends. The other helpers answer the
phone's own screens. They are in `support/os/system-screens.ts`.

A tap on another app's screen can miss without an error. Until a new window has drawn its first frame,
the tap goes to the app below. When the window opens while the keyboard closes, it sits higher first and
moves down once the keyboard is gone. These helpers call `phone.waitForTouch()`, and then read the
screen they tap. Do the same before you tap another screen of the phone.

On a slow phone Android also restarts Google Play services, which then miss a position. `setLocation`
waits until they can hear it, and `expectAfterPosition` reports the position again until the result is
there, as a real GPS does.

| You need                      | Use                                                                                                       |
| ----------------------------- | --------------------------------------------------------------------------------------------------------- |
| An answer to a permission     | `answerPermission({ screen, phone }, /location/i, 'allow', () => button.tap())`                           |
| The phone at a place          | `await phone.setLocation({ latitude, longitude })`, then `expectAfterPosition({ screen, phone }, result)` |
| A photo from the library      | `await phone.addPhoto(png)` returns a name for `pickPhoto({ screen, phone }, name, () => button.tap())`   |
| A picture you can check later | `drawPicture()` and `comparePortraitCutout(bytes)` in `support/os/picture.mjs`                            |
| An Android permission held    | `await phone.hasPermission('android.permission.CAMERA')`                                                  |
| A link into the app           | `openLink({ screen, phone }, device, 'couturecast-story68:///?...', result)`, app open or closed          |
| A partner page                | `await phone.readyBrowser()` first, then `closeBrowserAt({ screen, phone }, platform!, host)`             |
| What the weather provider got | `weatherDouble(apiRequest)` in `support/weather-double.ts`                                                |

- Every test starts with cleared app data, so the phone asks for each permission again. After a refusal
  Android asks once more. iOS does not: use `await phone.allowLocationInSettings(bundleId!)` and start the
  app again.
- Await every `phone` and `look` call. ESLint fails on one that is not awaited.
- To run `adb` or `simctl` in a test, use `command` or `run` from `support/os/command.mjs`. A
  synchronous call such as `execFileSync` blocks the test, and mobilecli hangs up on a test that it
  cannot reach for 6 seconds. The next step then fails with `WebSocket connection closed (code=1006)`.
  ESLint fails on that import in the code that tests run.
- Use `phone.setLocation()` in place of `device.setGeolocation()`. On Android the driver moves the GPS
  alone, and the app's low accuracy request never reads the GPS.
- The element tree does not know about the keyboard: it calls a covered button visible, and a tap on it
  lands on a key. Scroll with `screen.swipe('up')` first, and leave the keyboard open as a person does.
  A button that stays covered is a fault in the app. `KeyboardScroll` fixes it.
- Android's keyboard app can take a request and draw nothing. Every further tap on the field is then
  dropped. `scrollAboveKeyboard()` leaves the app and comes back with `phone.returnToApp()`.

## Compare the screen with an approved picture

Specs in `tests/visual/` run on the smallest supported phone, 360 x 640 dp on API 34, in their own
project. Import `test` from `support/visual/fixtures`. It fixes the status bar at 12:00 until the text
size changes, and shows the same Today at any hour. When the test ends, passed or failed, it puts back
the theme, text size, status bar, app data and API address.

- `pictures.take('light-home')` saves the screen once it stands still. Each name works once.
  `pictures.expectBaselines()` compares all twelve and names each one that differs. A channel may move by
  16, and 1% of the pixels may change. A picture that is not one of the twelve fails too.
- `snapshots/shell-visual/close-ups.json` lists small parts that are also compared on their own, with the
  same limits. The photo of the top on Today is one: it covers 0.15% of the screen.
- `look.setTheme()`, `look.setEnlargedText()` and `look.setToday()` change the phone or Today while the
  app is open.
- A small element can move without changing 1% of the pixels. Give a position that matters its own
  assertion, such as `isAbove`.
- After a failure the pictures and red `-diff.png` files are in the private folder the run names. CI
  uploads the ones without private text. When the change is wanted, look at each picture, then copy it
  to `snapshots/shell-visual/`.

```sh
node mobilewright/run.mjs emulator-5574 "$APP" "$HASH" --project=visual
```

A run that was killed can leave the phone 640 pixels wide. Reset it with `adb shell wm size reset`.

## Run it

Install once with `npm ci` at the repo root and `npm --prefix mobilewright ci`.
You also need Docker, local Supabase, built packages and API, and `ANDROID_HOME` set, even for iOS.
For Android, put `platform-tools` and `build-tools/36.0.0` on your `PATH`.

Android needs a booted API 36 Pixel 6 emulator whose name starts with `cc-mw-poc-`. The visual project
needs an API 34 `small_phone` with the same start of its name.
iOS creates and deletes its own simulator.

```sh
APP=test-results/mobilewright-artifacts/story68-android-release.apk
HASH=$(shasum -a 256 "$APP" | cut -d' ' -f1)
node mobilewright/run.mjs emulator-5574 "$APP" "$HASH"
node mobilewright/run.mjs emulator-5574 "$APP" "$HASH" wardrobe --repeat-each=10
```

Arguments after the hash go to Playwright, so a path, `--grep` or `--shard` picks the specs. The run
passes only when every test they select ran and passed.
A run stops after 12 minutes. Set `MW_RUN_TIMEOUT_MS` for a longer burn-in.

For iOS, pass `ios` as the device and the simulator zip as the app.

Two emulators can run at the same time. Each run has its own database, Redis, host ports and driver
server, and `adb reverse` leads the ports built into the app to them.

Explore a booted device from this folder with `npx mobilewright inspect`, or record a test with `npx mobilewright codegen`.

On a hosted Mac, start the `Mobilewright iOS` workflow by hand. The first line runs
the specs, the second 100 fills, and the third breaks the database and expects the garment edit to fail:

```sh
gh workflow run mobilewright-ios.yml --ref <branch>
gh workflow run mobilewright-ios.yml --ref <branch> -f suite=fills -f prepared-run=<run id>
gh workflow run mobilewright-ios.yml --ref <branch> -f fault=wrong-material -f prepared-run=<run id>
```

`prepared-run` reuses the app and services of an earlier run of the same commit.
On your Mac, `node scripts/ci/mobilewright-ios.mjs run --app <folder> --out <folder>` does the same.

`npm run test:mobilewright:unit` runs the checks that need no device.

A run that was killed leaves its members and its database behind. The next run in the same checkout
removes them and leaves runs that are still going alone.

## Run the share card specs

They are a project of their own, so a local run leaves them out unless you ask. CI gives them their
own emulator, as it does the visual specs. The emulator needs root, which a `google_apis` image has
and a Play image has not: only root can read the cache of a Release app. The last spec sends a card to
a small test app, built with Gradle from
`apps/mobile/modules/share-card-native-share/android/test-receiver`.

```sh
export MW_SHARE_RECEIVER_APK=<receiver apk>
node mobilewright/run.mjs emulator-5576 "$APP" "$HASH" --project=share
```

## Use Mobilewright in a Node script

The nightly runners need `adb` between two steps, so they use Mobilewright as a library.
`connectNativeDevice()` keeps one connection open, and `stepsOn()` takes the place of `maestro(flow)`:

```js
const app = await connectNativeDevice('emulator-5576')
const step = stepsOn(app)
const adb = adbFor('emulator-5576')
await app.openDevClient()
await step('maestro/story65/open-app.yaml')
await adb('shell', 'cmd', 'statusbar', 'collapse')
await step('maestro/story68/open-outfit.yaml')
await app.close()
```

Use `adbFor(serial)` from [`native/evidence.mjs`](native/evidence.mjs), and await it. A script that
still calls `spawnSync` cannot answer mobilecli meanwhile, and mobilecli hangs up after a minute. The
next read of the screen connects again.

`STEPS` in [`native/steps.mjs`](native/steps.mjs) lists the flows that have a step. Any other name
throws `native_step_unknown`. This proves all of it on the debug app, 20 sign-ins and one share card:

```sh
node mobilewright/native/prove-debug-client.mjs emulator-5576 <debug apk> <receiver apk>
```

## Run it in CI

The `Mobilewright` workflow gates pull requests. It also runs every night on main, or by hand.
The `mobilewright` lane in [`scripts/ci/lanes.mjs`](../scripts/ci/lanes.mjs) decides which pull requests
need it. No job may run longer than 20 minutes, and retries are off.

| Change in the pull request                                  | What runs                                                                     |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| A new or changed spec                                       | Burn-in: that spec five times, on at least five fresh emulators               |
| The app, the API, Supabase, `maestro/`, or files they share | The whole suite once: six emulators or more, one for visual and one for share |
| Only text or the web app                                    | Nothing                                                                       |

One run takes at most 20 emulators. A pull request that changes more than about 25 tests at once burns
each of them in less often, and the names of the jobs say how often. When even one repeat of each does
not fit, the plan fails: change fewer specs at once.

Your spec has to pass all five repeats. A test that fails one time in three is caught in 87 of 100
burn-ins, so prove it with ten local repeats too.

[`scripts/ci/mobilewright-plan.mjs`](../scripts/ci/mobilewright-plan.mjs) picks the tests and the
emulators. `playwright-smart-parallelization` balances the shards by the times of earlier runs on main.
The last job fails unless every planned test ran exactly once and passed. Its report, in the job
summary and on the pull request, names each failed test with its step, reason and logs. It also gives
the job minutes and the Maestro flows that are still pending, by story. After a rerun it counts only
the last attempt of each job.

### Join the gate

A new spec joins without a change to the workflow or the lane. The plan finds it, and adds emulators
when the suite outgrows ten tests on each. The 20 emulators of one run hold 200 tests that way. Your
story adds one file, `coverage/accepted/<story>.json`:

```json
{
  "tests/navigation/analytics.spec.ts": {
    "assertions": [
      "One line for each thing the spec checks, compared with the Maestro flow"
    ],
    "negativeControls": [
      { "fault": "What you broke", "fails": "The check that went red" }
    ],
    "burnIn": { "passed": 10, "total": 10, "emulators": 10, "runs": [52707205210] }
  }
}
```

`burnIn` counts how often each test of the spec ran in those GitHub Actions runs, and on how many fresh
emulators. Every job of the workflow boots its own emulator, and Maestro never runs beside it. Get the
runs before you open the pull request:

```sh
gh workflow run mobilewright.yml --ref <branch> -f specs=navigation/analytics -f repeat=10 -f runners=10
```

After a failure you fixed, count again from the fix. `node mobilewright/coverage/check.mjs` fails on a
spec without a complete record, so the gate stays red until it has one. The check reads the numbers.
Whether they are true is for the reviewer, who opens the runs. A run by hand with `specs` asks for the
rest of the record only, because it is the run that produces the numbers.

Run chosen specs by hand, each as often as you like and on up to 20 fresh emulators:

```sh
gh workflow run mobilewright.yml --ref <branch> -f specs=guest -f repeat=20 -f runners=20
gh workflow run mobilewright.yml --ref <branch> -f as-pull-request=true
```

The second line plans the branch as a pull request against main, burn-in included.

To measure the sign-in, set `sign-ins` to 15. Each of 20 fresh runners signs in 15 times, 300 in all,
and the last job judges them together: at most one failure, a 95th percentile of 25 seconds or less,
and a cause for every failure. A runner that had only a sign-in failure with a known cause stays green,
so the last job decides.

```sh
gh workflow run mobilewright.yml --ref <branch> -f sign-ins=15
```

After ten nightly runs, `node scripts/ci/mobilewright-lane.mjs timing` checks that the slowest shard and
the app job each stay within 17 minutes at the 95th percentile, and prints the job minutes of each run.
When a shard does not, raise `SUITE_SHARDS` or lower `RUNS_PER_SHARD` in the plan.

## When Android says an app isn't responding

- Before the first test, setup taps Close app until a window has held the focus for five seconds.
  After 120 seconds the run fails with `device_not_responding`. Wait would not end the usual case:
  the emulator action presses a key before the launcher has a window, and Android then opens the
  dialog again five seconds after every Wait.
- During a test, the driver in `support/os/` taps Wait on a dialog about another app, such as System
  UI, and the run report lists it under `answeredDialogs`.
- A dialog about our own app is never answered. It stays on screen and fails the test. Before the first
  test it fails the run with `app_not_responding`.
