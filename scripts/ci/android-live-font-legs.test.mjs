// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b AC3 on Android: the legs of android-native.yml's android-live-font job, what each
// builds, and the emulator commands of each, without a device.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, test } from 'node:test'
import {
  LIVE_FONT_APP_ID,
  LIVE_FONT_BUILDS,
  LIVE_FONT_LEGS,
  LIVE_FONT_SCREENS,
  MOBILE_PACKAGE,
  assertLegApi,
  buildEnv,
  deviceCommands,
  harnessArgs,
  legOf,
  proofDir,
  runAll,
  runLabel,
} from './android-live-font-legs.mjs'

const leg = (build, screen) => ({
  build,
  screen,
  device: 'emulator-5554',
  adb: '/sdk/platform-tools/adb',
  label: `sdk55-${build}`,
  out: proofDir({ build, screen }),
})
const argsOf = (commands) => commands.map(({ args }) => args.join(' '))

describe('android-live-font legs', () => {
  test('one leg per build and screen, Release first', () => {
    assert.deepEqual(LIVE_FONT_BUILDS, ['release', 'debug'])
    assert.deepEqual(LIVE_FONT_SCREENS, ['home', 'community', 'settings', 'composer'])
    assert.equal(LIVE_FONT_LEGS.length, 8)
    assert.deepEqual(LIVE_FONT_LEGS[0], { build: 'release', screen: 'home' })
    assert.deepEqual(LIVE_FONT_LEGS.at(-1), { build: 'debug', screen: 'composer' })
    assert.equal(
      new Set(LIVE_FONT_LEGS.map((item) => `${item.build}-${item.screen}`)).size,
      8
    )
  })

  for (const [what, value] of [
    ['an unknown build', { build: 'profile', screen: 'home' }],
    ['no build', { screen: 'home' }],
    ['an unknown screen', { build: 'release', screen: 'wardrobe' }],
    ['every screen at once', { build: 'release', screen: 'home,community' }],
  ])
    test(`${what} is no leg`, () => {
      assert.throws(() => legOf(value), /live_font_leg_(build|screen)_required/)
    })

  // A proposed residual entry names its evidence directory only when the proof wrote inside the
  // repository (proofDirInRepo in live-font-journey.mjs); a leg's directory is one per build and
  // screen, relative to the repository root the job runs in.
  test('each leg writes its own proof directory inside the repository', () => {
    const dirs = LIVE_FONT_LEGS.map(proofDir)
    assert.equal(new Set(dirs).size, dirs.length)
    assert.equal(
      proofDir({ build: 'debug', screen: 'settings' }),
      '_bmad-output/test-artifacts/story-6-15/runs/live-font-ci/android-debug-settings/proof'
    )
    for (const dir of dirs) {
      assert.equal(path.isAbsolute(dir), false, dir)
      assert.equal(path.normalize(dir), dir, dir)
      assert.ok(!dir.split('/').includes('..'), dir)
    }
  })

  test('the label carries the Expo SDK major the app installs', () => {
    assert.equal(runLabel('release', '~55.0.32'), 'sdk55-release')
    assert.equal(runLabel('debug', '^56.1.0'), 'sdk56-debug')
    assert.equal(runLabel('release', '55.0.0'), 'sdk55-release')
    assert.throws(() => runLabel('release', 'latest'), /live_font_expo_sdk_unreadable/)
    assert.throws(() => runLabel('release', undefined), /live_font_expo_sdk_unreadable/)
    const installed = JSON.parse(fs.readFileSync(MOBILE_PACKAGE, 'utf8')).dependencies
      .expo
    assert.match(runLabel('release', installed), /^sdk\d+-release$/)
  })

  test('both builds link the text layout probe into the isolated Story 6.8 identity', () => {
    for (const build of LIVE_FONT_BUILDS) {
      assert.equal(buildEnv(build).COUTURE_TEXT_LAYOUT_PROBE, '1')
      assert.equal(buildEnv(build).STORY68_NATIVE_TEST_BUILD, '1')
    }
  })

  // The Release build reaches the loopback API only through the proof profile's network policy;
  // the debug client must not carry it (with-story68-release-network.js refuses a stale one).
  test('only the Release build takes the loopback proof profile', () => {
    assert.deepEqual(buildEnv('release'), {
      STORY68_NATIVE_TEST_BUILD: '1',
      COUTURE_TEXT_LAYOUT_PROBE: '1',
      CC68_RELEASE_PROOF_LOOPBACK: '1',
      EAS_BUILD_PROFILE: 'cc68-release-proof',
    })
    assert.deepEqual(buildEnv('debug'), {
      STORY68_NATIVE_TEST_BUILD: '1',
      COUTURE_TEXT_LAYOUT_PROBE: '1',
    })
  })

  test('the harness prebuilds clean and builds the leg configuration for x86_64', () => {
    assert.equal(
      harnessArgs('prebuild', 'release').join(' '),
      'scripts/run-story68-native.mjs prebuild --platform android --clean yes'
    )
    assert.equal(
      harnessArgs('build', 'release').join(' '),
      'scripts/run-story68-native.mjs build --platform android --configuration Release --arch x86_64'
    )
    assert.equal(
      harnessArgs('build', 'debug').join(' '),
      'scripts/run-story68-native.mjs build --platform android --configuration Debug --arch x86_64'
    )
    assert.throws(
      () => harnessArgs('install', 'debug'),
      /live_font_harness_action_required/
    )
    assert.throws(() => harnessArgs('build', 'profile'), /live_font_leg_build_required/)
  })

  test('a Release leg installs, starts the activity, signs in, then proves its screen', () => {
    assert.deepEqual(argsOf(deviceCommands(leg('release', 'community'))), [
      '-s emulator-5554 install -r apps/mobile/android/app/build/outputs/apk/release/app-release.apk',
      `-s emulator-5554 shell am start -n ${LIVE_FONT_APP_ID}/.MainActivity`,
      'scripts/run-story68-native.mjs signin --platform android --device emulator-5554',
      'scripts/run-live-font-proof.mjs --platform android --device emulator-5554 --build release --screens community --out _bmad-output/test-artifacts/story-6-15/runs/live-font-ci/android-release-community/proof --label sdk55-release --app-id com.couturecast.story68',
    ])
    const [install, start] = deviceCommands(leg('release', 'community'))
    assert.equal(install.binary, '/sdk/platform-tools/adb')
    assert.equal(start.binary, '/sdk/platform-tools/adb')
  })

  test('a debug leg opens the client on Metro before it signs in', () => {
    assert.deepEqual(argsOf(deviceCommands(leg('debug', 'home'))).slice(0, 3), [
      '-s emulator-5554 install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk',
      'scripts/run-story68-native.mjs open --platform android --device emulator-5554',
      'scripts/run-story68-native.mjs signin --platform android --device emulator-5554',
    ])
    assert.match(
      argsOf(deviceCommands(leg('debug', 'home'))).at(-1),
      / --build debug --screens home .* --label sdk55-debug /
    )
  })

  test('the leg stops at the first failing command with its status', () => {
    const calls = []
    const spawn = (binary, args) => {
      calls.push(args[0])
      return { status: args[0] === 'b' ? 3 : 0 }
    }
    const commands = ['a', 'b', 'c'].map((name) => ({ binary: 'x', args: [name] }))
    assert.equal(runAll(commands, { spawn }), 3)
    assert.deepEqual(calls, ['a', 'b'])
    assert.equal(
      runAll(commands, { spawn: () => ({ status: null, signal: 'SIGKILL' }) }),
      1
    )
    assert.equal(runAll(commands, { spawn: () => ({ status: 0 }) }), 0)
    assert.throws(
      () => runAll(commands, { spawn: () => ({ error: new Error('ENOENT') }) }),
      /ENOENT/
    )
  })

  test('only an API 36 emulator runs a leg', () => {
    assert.doesNotThrow(() => assertLegApi('36\r\n'))
    for (const reported of ['35', '', 'unknown'])
      assert.throws(() => assertLegApi(reported), /live_font_emulator_api_required/)
  })
})
