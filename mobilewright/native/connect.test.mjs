// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  connectNativeDevice,
  devClientUrl,
  resolveDriverUrl,
  withNativeDevice,
} from './connect.mjs'

function fakeDevice() {
  const calls = []
  return {
    calls,
    screen: { tag: 'screen' },
    async openUrl(url) {
      calls.push(['openUrl', url])
    },
    async applyDeviceSettings(settings) {
      calls.push(['applyDeviceSettings', settings])
    },
    async close() {
      calls.push(['close'])
    },
  }
}

describe('mobilewright/native/connect', () => {
  test('builds the Story 6.8 Expo dev-client link with optional menu auto-launch flag', () => {
    assert.equal(
      devClientUrl('http://127.0.0.1:8089'),
      'couturecast-story68://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8089'
    )
    assert.equal(
      devClientUrl('http://127.0.0.1:8089', { disableMenuAutoLaunch: true }),
      'couturecast-story68://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8089&__expo_disable_auto_launch=1'
    )
  })

  test('resolves distinct driver ports per Android emulator serial', () => {
    assert.equal(
      resolveDriverUrl({ deviceId: 'emulator-5576' }),
      'ws://localhost:24722/ws'
    )
    assert.equal(
      resolveDriverUrl({ deviceId: 'emulator-5576', port: 24999 }),
      'ws://localhost:24999/ws'
    )
    assert.equal(
      resolveDriverUrl({ deviceId: 'emulator-5576', url: 'ws://127.0.0.1:9999/ws' }),
      'ws://127.0.0.1:9999/ws'
    )
  })

  test('keeps one open device connection across dev-client launches and closes idempotently', async () => {
    const device = fakeDevice()
    let connectParams
    const session = await connectNativeDevice({
      platform: 'android',
      deviceId: 'emulator-5576',
      resolveAvdName: () => 'cc-mw-poc-share36',
      connect: async (params) => {
        connectParams = params
        return device
      },
    })
    assert.equal(connectParams.platform, 'android')
    assert.equal(connectParams.deviceId, 'cc-mw-poc-share36')
    assert.equal(session.serial, 'emulator-5576')
    assert.equal(connectParams.deviceType, 'emulator')
    assert.deepEqual(connectParams.deviceSettings, { animations: 'off' })

    const opened = await session.openDevClient()
    assert.equal(opened, devClientUrl())
    assert.deepEqual(device.calls, [
      ['openUrl', devClientUrl()],
      ['applyDeviceSettings', { animations: 'off' }],
    ])

    await session.close()
    await session.close()
    assert.equal(device.calls.filter(([name]) => name === 'close').length, 1)
  })

  test('appends __expo_disable_auto_launch=1 on iOS dev-client open', async () => {
    const device = fakeDevice()
    const opened = await withNativeDevice(
      {
        platform: 'ios',
        deviceId: 'sim-1',
        connect: async () => device,
      },
      (session) => session.openDevClient()
    )
    assert.match(opened, /__expo_disable_auto_launch=1$/)
    assert.deepEqual(device.calls.at(-1), ['close'])
  })

  test('rejects invalid platform or empty device id', async () => {
    await assert.rejects(
      () => connectNativeDevice({ platform: 'web', deviceId: 'emulator-5576' }),
      /native_platform_required/
    )
    await assert.rejects(
      () => connectNativeDevice({ platform: 'android', deviceId: '  ' }),
      /native_device_id_required/
    )
  })
})
