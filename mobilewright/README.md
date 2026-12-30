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

| Path                     | Purpose                                              |
| ------------------------ | ---------------------------------------------------- |
| `mobilewright.config.ts` | Device, app and timeouts                             |
| `tests/`                 | The specs                                            |
| `support/`               | Fixtures, screen helpers and the local test database |
| `run.mjs`                | Starts the backend and app, runs a spec, cleans up   |
| `ci.sh`                  | What CI runs on the emulator                         |

## Run it

Install once with `npm ci` at the repo root and `npm --prefix mobilewright ci`.
You also need Docker, local Supabase, built packages and API, and `ANDROID_HOME` set, even for iOS.
For Android, put `platform-tools` and `build-tools/36.0.0` on your `PATH`.

Android needs a booted API 36 Pixel 6 emulator whose name starts with `cc-mw-poc-`.
iOS creates and deletes its own simulator.

```sh
APP=test-results/mobilewright-artifacts/story68-android-release.apk
HASH=$(shasum -a 256 "$APP" | cut -d' ' -f1)
node mobilewright/run.mjs emulator-5574 member "$APP" "$HASH"
```

`member` signs in and edits a garment; `signin` stops after sign-in.
For iOS, pass `ios` as the device and the simulator zip as the app.

Explore a booted device from this folder with `npx mobilewright inspect`, or record a test with `npx mobilewright codegen`.

In CI, the `Mobilewright` workflow runs on PRs that change this folder, or by hand.
