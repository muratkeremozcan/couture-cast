// Learning path Step 111: Expo SDK 55 upgrade.
// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b AC3 on Android: the legs of android-native.yml's android-live-font job, what each
// builds, the emulator commands of each and the report check that accepts a leg, without a
// device.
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
  accountDeletionCommands,
  deviceCommands,
  harnessArgs,
  installedVersion,
  keptDebugApk,
  legOf,
  legStatus,
  nativePlan,
  proofDir,
  reportProblems,
  runAll,
  runLabel,
  runOf,
} from './android-live-font-legs.mjs'

const KEPT = '/runner/temp/android-live-font-debug-client.apk'
const leg = (build, screen) => ({
  build,
  screen,
  device: 'emulator-5554',
  adb: '/sdk/platform-tools/adb',
  label: `sdk55-${build}`,
  out: proofDir({ build, screen }, '46792266027-1'),
  kept: KEPT,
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
  // repository (proofDirInRepo in live-font-journey.mjs). Review finding 5: the directory is one
  // per build, screen and run, so two approved runs never share a path.
  test('each leg of each run writes its own proof directory inside the repository', () => {
    const dirs = ['46792266027-1', '46792266027-2', '46800000000-1', 'local'].flatMap(
      (run) => LIVE_FONT_LEGS.map((item) => proofDir(item, run))
    )
    assert.equal(new Set(dirs).size, dirs.length)
    assert.equal(
      proofDir({ build: 'debug', screen: 'settings' }, '46792266027-2'),
      '_bmad-output/test-artifacts/story-6-15/runs/live-font-ci/android-debug-settings-46792266027-2/proof'
    )
    for (const dir of dirs) {
      assert.equal(path.isAbsolute(dir), false, dir)
      assert.equal(path.normalize(dir), dir, dir)
      assert.ok(!dir.split('/').includes('..'), dir)
    }
    for (const run of [undefined, '', '1', '../1-1', '1-1/../..'])
      assert.throws(
        () => proofDir({ build: 'debug', screen: 'home' }, run),
        /live_font_run_id_invalid/
      )
  })

  test('the run is GitHub run id and attempt, or local outside Actions', () => {
    assert.equal(
      runOf({ GITHUB_RUN_ID: '46792266027', GITHUB_RUN_ATTEMPT: '2' }),
      '46792266027-2'
    )
    assert.equal(runOf({}), 'local')
    assert.throws(
      () => runOf({ GITHUB_RUN_ID: '46792266027' }),
      /live_font_run_id_invalid:46792266027-undefined/
    )
  })

  test('the label carries the Expo SDK major the app installs', () => {
    assert.equal(runLabel('release', '55.0.32'), 'sdk55-release')
    assert.equal(runLabel('debug', '56.1.0'), 'sdk56-debug')
    assert.throws(() => runLabel('release', 'latest'), /live_font_expo_sdk_unreadable/)
    assert.throws(() => runLabel('release', undefined), /live_font_expo_sdk_unreadable/)
    const declared = JSON.parse(fs.readFileSync(MOBILE_PACKAGE, 'utf8')).dependencies.expo
    const installed = installedVersion('expo')
    assert.match(installed, /^\d+\.\d+\.\d+/)
    assert.equal(runLabel('release', installed), runLabel('release', declared))
  })

  test('the installed React Native is the version the app resolves', () => {
    const declared = JSON.parse(fs.readFileSync(MOBILE_PACKAGE, 'utf8')).dependencies[
      'react-native'
    ]
    assert.equal(installedVersion('react-native'), declared)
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

  test('a debug leg builds only the debug client', () => {
    assert.deepEqual(argsOf(nativePlan('prebuild', 'debug', { kept: KEPT })), [
      'scripts/run-story68-native.mjs prebuild --platform android --clean yes',
    ])
    assert.deepEqual(nativePlan('prebuild', 'debug')[0].env, buildEnv('debug'))
    const plan = nativePlan('build', 'debug', { kept: KEPT })
    assert.deepEqual(argsOf(plan), [
      'scripts/run-story68-native.mjs build --platform android --configuration Debug --arch x86_64',
    ])
    assert.deepEqual(plan[0].env, buildEnv('debug'))
  })

  // Review finding 2: the debug client signs in, then the Release proof build installs over it.
  test('a Release leg keeps the debug client, then prebuilds and builds Release clean', () => {
    const plan = nativePlan('build', 'release', { kept: KEPT })
    assert.deepEqual(argsOf(plan), [
      'scripts/run-story68-native.mjs build --platform android --configuration Debug --arch x86_64',
      `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk ${KEPT}`,
      'scripts/run-story68-native.mjs prebuild --platform android --clean yes',
      'scripts/run-story68-native.mjs build --platform android --configuration Release --arch x86_64',
    ])
    assert.equal(plan[1].binary, 'cp')
    assert.deepEqual(
      plan.map((item) => item.env),
      [buildEnv('debug'), {}, buildEnv('release'), buildEnv('release')]
    )
    assert.throws(
      () => nativePlan('build', 'release'),
      /live_font_kept_debug_apk_required/
    )
    assert.throws(
      () => nativePlan('install', 'release', { kept: KEPT }),
      /live_font_action_required/
    )
  })

  test('the debug client is kept in the runner temp directory', () => {
    assert.equal(
      keptDebugApk({ RUNNER_TEMP: '/home/runner/work/_temp' }),
      '/home/runner/work/_temp/android-live-font-debug-client.apk'
    )
  })

  test('a Release leg signs in on the debug client, then installs Release over it', () => {
    assert.deepEqual(argsOf(deviceCommands(leg('release', 'community'))), [
      `-s emulator-5554 install -r ${KEPT}`,
      'scripts/run-story68-native.mjs open --platform android --device emulator-5554',
      'scripts/run-story68-native.mjs signin --platform android --device emulator-5554',
      '-s emulator-5554 install -r apps/mobile/android/app/build/outputs/apk/release/app-release.apk',
      'scripts/run-live-font-proof.mjs --platform android --device emulator-5554 --build release --screens community --out _bmad-output/test-artifacts/story-6-15/runs/live-font-ci/android-release-community-46792266027-1/proof --label sdk55-release --app-id com.couturecast.story68',
    ])
    const commands = deviceCommands(leg('release', 'community'))
    assert.equal(commands[0].binary, '/sdk/platform-tools/adb')
    assert.equal(commands[3].binary, '/sdk/platform-tools/adb')
    assert.throws(
      () => deviceCommands({ ...leg('release', 'home'), kept: undefined }),
      /live_font_kept_debug_apk_required/
    )
  })

  test('a debug leg opens the client on Metro, signs in, then proves its screen', () => {
    const args = argsOf(deviceCommands(leg('debug', 'home')))
    assert.deepEqual(args.slice(0, 3), [
      '-s emulator-5554 install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk',
      'scripts/run-story68-native.mjs open --platform android --device emulator-5554',
      'scripts/run-story68-native.mjs signin --platform android --device emulator-5554',
    ])
    assert.equal(args.length, 4)
    assert.match(args.at(-1), / --build debug --screens home .* --label sdk55-debug /)
  })

  // Learning path Step 129: Delete my account.
  // See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
  test('only the debug Settings leg deletes its account, after the proof', () => {
    for (const { build, screen } of LIVE_FONT_LEGS)
      assert.deepEqual(
        argsOf(accountDeletionCommands(leg(build, screen))),
        build === 'debug' && screen === 'settings'
          ? [
              'scripts/run-story68-native.mjs open --platform android --device emulator-5554',
              'scripts/run-story68-native.mjs delete-account --platform android --device emulator-5554',
            ]
          : []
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
    const envs = []
    runAll([{ binary: 'x', args: ['a'], env: { COUTURE_TEXT_LAYOUT_PROBE: '1' } }], {
      env: { PATH: '/bin' },
      spawn: (_, __, options) => envs.push(options.env) && { status: 0 },
    })
    assert.deepEqual(envs, [{ PATH: '/bin', COUTURE_TEXT_LAYOUT_PROBE: '1' }])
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

  // Review finding 4: a leg passes only on a report of its own build, label and only screen, on
  // Android, from the React Native version installed.
  const expected = {
    build: 'release',
    screen: 'home',
    label: 'sdk55-release',
    reactNativeVersion: '0.83.10',
  }
  const report = (change = {}) =>
    JSON.stringify({
      platform: 'android',
      build: 'release',
      label: 'sdk55-release',
      appId: LIVE_FONT_APP_ID,
      reactNativeVersion: '0.83.10',
      verdict: { pass: true, reasons: [] },
      results: [{ screen: 'home', pass: true }],
      ...change,
    })

  test("the leg's own report passes", () => {
    assert.deepEqual(reportProblems(report(), expected), [])
    assert.equal(legStatus(0, report(), expected), 0)
  })

  test('an otherwise matching report must contain a passing live-font verdict', () => {
    for (const verdict of [
      { pass: false, reasons: ['home: post-update controls unreachable'] },
      { pass: 'true' },
      undefined,
    ]) {
      assert.equal(legStatus(0, report({ verdict }), expected), 1)
    }
  })

  for (const [what, change, problem] of [
    ['an SDK 54 app', { reactNativeVersion: '0.81.5' }, /^reactNativeVersion "0\.81\.5"/],
    ['an unread version', { reactNativeVersion: null }, /^reactNativeVersion null/],
    ['the debug build', { build: 'debug' }, /^build "debug"/],
    ['another label', { label: 'sdk54-release' }, /^label "sdk54-release"/],
    ['an iOS report', { platform: 'ios' }, /^platform "ios"/],
    ['another app', { appId: 'com.couturecast.app' }, /^appId "com\.couturecast\.app"/],
    ['another screen', { results: [{ screen: 'settings' }] }, /^screens "settings"/],
    [
      'an extra screen',
      { results: [{ screen: 'home' }, { screen: 'community' }] },
      /^screens "home,community"/,
    ],
    ['no screen', { results: [] }, /^screens ""/],
  ])
    test(`a report of ${what} fails a leg whose driver passed`, () => {
      const problems = reportProblems(report(change), expected)
      assert.ok(
        problems.some((item) => problem.test(item)),
        problems.join('\n')
      )
      assert.equal(legStatus(0, report(change), expected), 1)
    })

  test('a missing or unreadable report fails a leg whose driver passed', () => {
    assert.deepEqual(reportProblems(null, expected), ['no live font report'])
    assert.deepEqual(reportProblems('{', expected), ['the live font report is no JSON'])
    assert.equal(legStatus(0, null, expected), 1)
    assert.equal(legStatus(0, '{', expected), 1)
  })

  test("a failed command keeps its status, the proof's included", () => {
    assert.equal(legStatus(4, null, expected), 4)
    assert.equal(legStatus(1, report(), expected), 1)
    assert.equal(legStatus(1, report({ build: 'debug' }), expected), 1)
  })
})
