// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { MobilecliDriver } from '@mobilewright/driver-mobilecli'
import { NativeDriver, connectNativeDevice } from './connect.mjs'

/** Connects to a device that only writes down what it was asked. */
async function connected(target) {
  const calls = []
  let parameters
  const app = await connectNativeDevice(target, {
    nameOf: (serial) => `avd-of-${serial}`,
    connect: async (given) => {
      parameters = given
      return {
        screen: 'screen',
        openUrl: async (url) => calls.push(url),
        close: async () => calls.push('close'),
      }
    },
  })
  return { app, calls, parameters }
}

const LINK =
  'couturecast-story68://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8089'

describe('a native device connection', () => {
  test('names an emulator as mobilecli does and gives it its own driver port', async () => {
    const { app, parameters } = await connected('emulator-5576')
    const { platform, deviceId, deviceType, driver, deviceSettings } = parameters
    assert.deepEqual(
      { platform, deviceId, deviceType, deviceSettings },
      {
        platform: 'android',
        deviceId: 'avd-of-emulator-5576',
        deviceType: 'emulator',
        deviceSettings: { animations: 'off' },
      }
    )
    assert.equal(driver.serverUrl, 'ws://localhost:24722/ws')
    assert.equal(app.platform, 'android')
    assert.equal(app.bundleId, 'com.couturecast.story68')
  })

  test('passes the id of a simulator on as it is', async () => {
    const { parameters } = await connected('SIM-1')
    const { platform, deviceId, deviceType, driver } = parameters
    assert.deepEqual(
      [platform, deviceId, deviceType, driver.serverUrl],
      ['ios', 'SIM-1', 'simulator', 'ws://localhost:12000/ws']
    )
  })

  test('opens the debug app by its link, without its menu on iOS', async () => {
    const android = await connected('emulator-5576')
    await android.app.openDevClient()
    await android.app.close()
    assert.deepEqual(android.calls, [LINK, 'close'])
    const ios = await connected('SIM-1')
    await ios.app.openDevClient()
    assert.deepEqual(ios.calls, [`${LINK}&__expo_disable_auto_launch=1`])
  })

  test('refuses to pick a device by itself', async () => {
    await assert.rejects(connectNativeDevice(''), /native_device_required/)
  })
})

describe('the driver of a script', () => {
  const button = { x: 100, y: 200, width: 40, height: 20 }
  const dialog = (title) => [
    {
      identifier: 'android:id/alertTitle',
      text: title,
      children: [{ identifier: 'android:id/aerr_wait', bounds: button, children: [] }],
    },
  ]
  /** Reads `screens` one after the other. */
  function driverOn(t, ...screens) {
    const titles = []
    const taps = []
    t.mock.method(MobilecliDriver.prototype, 'getViewHierarchy', async () =>
      screens.shift()
    )
    t.mock.method(MobilecliDriver.prototype, 'tap', async (x, y) => taps.push([x, y]))
    const driver = new NativeDriver({ port: 1, onDialog: (title) => titles.push(title) })
    return { driver, titles, taps }
  }

  test("answers another app's dialog with Wait and reads the screen again", async (t) => {
    const app = [{ identifier: 'tab-home', children: [] }]
    const title = "System UI isn't responding"
    const { driver, titles, taps } = driverOn(t, dialog(title), app)
    assert.equal(await driver.getViewHierarchy(), app)
    assert.deepEqual([titles, taps], [[title], [[120, 210]]])
  })

  test("leaves our own app's dialog on screen", async (t) => {
    const own = dialog("CoutureCast isn't responding")
    const { driver, titles, taps } = driverOn(t, own)
    assert.equal(await driver.getViewHierarchy(), own)
    assert.deepEqual([titles, taps], [[], []])
  })
})
