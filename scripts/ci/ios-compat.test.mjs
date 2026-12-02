// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c review H1: the runtime and device choices of the iOS 16.4 launch and the paired
// watch sync, on the shape `xcrun simctl list runtimes --json` prints.
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  deviceTypeFor,
  newestWatchRuntime,
  runtimeFor,
  syncedPayload,
} from './ios-compat.mjs'

const iphone = {
  identifier: 'com.apple.CoreSimulator.SimDeviceType.iPhone-14',
  name: 'iPhone 14',
  productFamily: 'iPhone',
}
const ipad = {
  identifier: 'com.apple.CoreSimulator.SimDeviceType.iPad-Air',
  name: 'iPad Air',
  productFamily: 'iPad',
}
const watch = {
  identifier: 'com.apple.CoreSimulator.SimDeviceType.Apple-Watch-Series-10-46mm',
  name: 'Apple Watch Series 10 (46mm)',
  productFamily: 'Apple Watch',
}
const runtime = (platform, version, available = true, types = []) => ({
  identifier: `com.apple.CoreSimulator.SimRuntime.${platform}-${version.replace(/\./g, '-')}`,
  platform,
  version,
  isAvailable: available,
  supportedDeviceTypes: types,
})
const list = {
  runtimes: [
    runtime('iOS', '26.1', true, [ipad, iphone]),
    runtime('iOS', '16.4', false, [iphone]),
    runtime('watchOS', '11.5', true, [watch]),
    runtime('watchOS', '26.1', true, [watch]),
  ],
}

describe('runtime choice', () => {
  test('an unavailable 16.4 runtime is no runtime, and 26.x never stands in for it', () => {
    assert.equal(runtimeFor(list, '16.4'), null)
  })
  test('an available 16.4 or 16.4.x runtime is chosen', () => {
    const ready = { runtimes: [runtime('iOS', '16.4.1', true, [iphone])] }
    assert.equal(runtimeFor(ready, '16.4')?.version, '16.4.1')
    assert.equal(runtimeFor({ runtimes: [runtime('iOS', '16.40', true)] }, '16.4'), null)
  })
  test('the newest available watchOS runtime pairs', () => {
    assert.equal(newestWatchRuntime(list)?.version, '26.1')
    assert.equal(newestWatchRuntime({ runtimes: [] }), null)
  })
  test('the device type comes from the runtime, by product family', () => {
    assert.equal(deviceTypeFor(list.runtimes[0], 'iPhone')?.name, 'iPhone 14')
    assert.equal(deviceTypeFor(list.runtimes[3], 'Apple Watch')?.name, watch.name)
    assert.equal(deviceTypeFor(list.runtimes[3], 'iPhone'), null)
  })
})

describe('synced payload', () => {
  test('a non-empty JSON object is a sync', () => {
    assert.equal(syncedPayload('{"outfit":"Light jacket","temperature":61}\n'), true)
  })
  test('nothing, an empty object or broken JSON is no sync', () => {
    for (const text of ['', '{}', 'null', '[]', '{"outfit"'])
      assert.equal(syncedPayload(text), false, text)
  })
})
