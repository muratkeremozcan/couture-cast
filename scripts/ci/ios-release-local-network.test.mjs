// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b review finding 3: the built Release app must carry neither local network key that
// expo-dev-launcher adds for a Debug build. plutil is stubbed, so this runs on Linux too.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  LOCAL_NETWORK_KEYS,
  localNetworkKeys,
  main,
  readInfoPlist,
} from './ios-release-local-network.mjs'

const APP =
  '/tmp/cc68-ios-build/Build/Products/Release-iphonesimulator/CoutureCastStory68.app'
const RELEASE = {
  CFBundleIdentifier: 'com.couturecast.story68',
  NSCameraUsageDescription: 'x',
}
const DEBUG = {
  ...RELEASE,
  NSLocalNetworkUsageDescription:
    'Expo Dev Launcher uses the local network to find Metro.',
  NSBonjourServices: ['_expo._tcp'],
}
const plutil =
  (plist, { status = 0, stdout } = {}) =>
  (binary, args) => {
    assert.equal(binary, 'plutil')
    assert.deepEqual(args, ['-convert', 'json', '-o', '-', `${APP}/Info.plist`])
    return { status, stdout: stdout ?? JSON.stringify(plist) }
  }
const quiet = () => {
  const lines = []
  return { lines, log: { log: (l) => lines.push(l), error: (l) => lines.push(l) } }
}

test('the two keys are the dev launcher local network keys', () => {
  assert.deepEqual(LOCAL_NETWORK_KEYS, [
    'NSLocalNetworkUsageDescription',
    'NSBonjourServices',
  ])
})

test('a Release app without either key passes', () => {
  assert.deepEqual(localNetworkKeys(RELEASE), [])
  const { log } = quiet()
  assert.equal(main([APP], { spawn: plutil(RELEASE), log }), 0)
})

for (const [what, plist, keys] of [
  ['both keys (the strip phase never ran)', DEBUG, LOCAL_NETWORK_KEYS],
  [
    'the usage text alone',
    { ...RELEASE, NSLocalNetworkUsageDescription: 'x' },
    ['NSLocalNetworkUsageDescription'],
  ],
  [
    'the Bonjour service alone',
    { ...RELEASE, NSBonjourServices: [] },
    ['NSBonjourServices'],
  ],
])
  test(`a Release app with ${what} fails`, () => {
    assert.deepEqual(localNetworkKeys(plist), keys)
    const { lines, log } = quiet()
    assert.equal(main([APP], { spawn: plutil(plist), log }), 1)
    for (const key of keys)
      assert.ok(
        lines.some((line) => line.includes(key)),
        key
      )
  })

for (const [what, result, reason] of [
  ['a missing Info.plist', { status: 1, stdout: '' }, /exit_1/],
  ['plutil not found', { error: { code: 'ENOENT' } }, /ENOENT/],
  ['output that is no JSON', { status: 0, stdout: '<plist/>' }, /no_json/],
])
  test(`${what} fails instead of passing`, () => {
    assert.throws(() => readInfoPlist(APP, () => result), reason)
    assert.throws(() => main([APP], { spawn: () => result, log: quiet().log }), reason)
  })

test('a plist that is no dictionary fails', () => {
  assert.throws(() => localNetworkKeys([]), /not_a_dictionary/)
  assert.throws(() => localNetworkKeys(null), /not_a_dictionary/)
})

test('the app path is required', () => {
  assert.equal(main([], { log: quiet().log }), 2)
  assert.equal(main([APP, APP], { log: quiet().log }), 2)
})
