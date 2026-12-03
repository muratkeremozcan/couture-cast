// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { iosTestStoreCommand, runIosTestStoreLeg } from './ios-test-store-legs.mjs'
import { buildPlan, planInputs } from './upgrade-builds.mjs'
import { LEGS } from '../lib/evidence-manifest.mjs'

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)))
const device = 'd981910b-4210-4382-8939-1e65719432a4'
const base = 'a'.repeat(40)
const head = 'b'.repeat(40)
const env = {
  RUNNER_TEMP: '/runner/temp',
  UPGRADE_BASE_SHA: base,
  UPGRADE_HEAD_SHA: head,
}
const inputs = planInputs(env)
const args = {
  ...inputs,
  device,
  base,
  head,
  out: '/runner/temp/ios-test-store-upgrade/evidence',
  secretsEnv: '/runner/temp/test-store.env',
}
const flag = ({ args }, name) => args[args.indexOf(name) + 1]

function ownedEnv(t, owner = device) {
  const harness = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-test-store-owner-'))
  t.after(() => fs.rmSync(harness, { recursive: true, force: true }))
  fs.writeFileSync(path.join(harness, 'owned-startup-device.txt'), owner)
  return { ...env, CC68_HARNESS_DIR: harness }
}

for (const [role, tree, output] of [
  ['base', inputs.baseDir, 'base-CoutureCast.app'],
  ['candidate', root, 'head-CoutureCast.app'],
]) {
  test(`builds the ${role} app as a signed Debug simulator app in its own tree`, () => {
    const [prebuild, pods, xcode, removePrevious, keep] = buildPlan(
      `ios-test-store-${role}`,
      inputs
    )
    assert.deepEqual(prebuild.args, [
      '--no-install',
      'expo',
      'prebuild',
      '--clean',
      '--platform',
      'ios',
      '--no-install',
    ])
    assert.equal(prebuild.cwd, path.join(tree, 'apps/mobile'))
    assert.deepEqual(
      [pods.binary, pods.args, pods.cwd],
      ['pod', ['install'], path.join(tree, 'apps/mobile/ios')]
    )
    assert.equal(xcode.binary, 'xcodebuild')
    assert.equal(xcode.cwd, pods.cwd)
    assert.equal(flag(xcode, '-workspace'), 'CoutureCast.xcworkspace')
    assert.equal(flag(xcode, '-scheme'), 'CoutureCast')
    assert.equal(flag(xcode, '-configuration'), 'Debug')
    assert.equal(flag(xcode, '-destination'), 'generic/platform=iOS Simulator')
    assert.ok(xcode.args.includes('CODE_SIGN_IDENTITY=-'))
    assert.ok(xcode.args.includes('CODE_SIGNING_ALLOWED=YES'))
    assert.equal(prebuild.env.STORY68_NATIVE_TEST_BUILD, '0')
    assert.equal(prebuild.env.COUTURE_CONFIG_NO_ENV_FILES, '1')
    assert.equal(prebuild.env.EXPO_NO_DOTENV, '1')
    assert.doesNotMatch(JSON.stringify([prebuild, pods, xcode]), /REVENUECAT/)
    assert.deepEqual(removePrevious.args, [
      '-rf',
      '--',
      path.join(inputs.upgradeDir, output),
    ])
    assert.deepEqual(
      [keep.binary, ...keep.args],
      [
        'ditto',
        path.join(
          flag(xcode, '-derivedDataPath'),
          'Build/Products/Debug-iphonesimulator/CoutureCast.app'
        ),
        path.join(inputs.upgradeDir, output),
      ]
    )
  })
}

test('upgrade buys on the predecessor and uses the exact head app and its own Metro after install', () => {
  const journey = iosTestStoreCommand('upgrade', args)
  assert.equal(journey.args[0], 'scripts/run-test-store-journey.mjs')
  for (const [key, value] of Object.entries({
    platform: 'ios',
    device,
    'app-id': 'com.couturecast.app',
    build: 'debug',
    server: 'local',
    'api-url': 'http://127.0.0.1:4000',
    scenario: 'purchase',
    artifact: '/runner/temp/upgrade/base-CoutureCast.app',
    'base-metro-root': '/runner/temp/upgrade-base',
    'build-sha': base,
    'over-install': '/runner/temp/upgrade/head-CoutureCast.app',
    'over-install-build': 'debug',
    'over-install-sha': head,
    'secrets-env': '/runner/temp/test-store.env',
    out: args.out,
  }))
    assert.equal(flag(journey, `--${key}`), value)
  assert.ok(journey.args.includes('--verify-ios-install'))
})

test('restore starts another local run using the candidate for install and reinstall', (t) => {
  let invoked
  const status = runIosTestStoreLeg('restore', device, {
    env: { ...ownedEnv(t), UPGRADE_BASE_SHA: undefined },
    execute: (...call) => {
      invoked = call
      return 19
    },
    expoVersion: (checkout) => {
      assert.equal(checkout, root)
      return '58.0.34'
    },
  })
  const [[journey], execution] = invoked
  assert.equal(status, 19)
  assert.equal(execution.cwd, root)
  assert.equal(flag(journey, '--scenario'), 'restore')
  assert.equal(flag(journey, '--build-sha'), head)
  assert.equal(flag(journey, '--artifact'), '/runner/temp/upgrade/head-CoutureCast.app')
  assert.equal(flag(journey, '--out'), '/runner/temp/ios-test-store-restore/evidence')
  assert.ok(!journey.args.includes('--base-metro-root'))
  assert.ok(!journey.args.includes('--over-install'))
  assert.ok(journey.args.includes('--verify-ios-install'))
})

test('requires the owned simulator, distinct exact commits and the declared SDK majors', (t) => {
  for (const [overrides, error] of [
    [{ device: 'booted' }, /device_udid_required/],
    [{ head: 'HEAD' }, /head_sha_required/],
    [{ base: head }, /predecessor_required/],
    [{ baseDir: 'upgrade-base' }, /predecessor_required/],
    [{ base: undefined }, /predecessor_required/],
  ])
    assert.throws(() => iosTestStoreCommand('upgrade', { ...args, ...overrides }), error)

  assert.throws(
    () => runIosTestStoreLeg('upgrade', device, { env, expoVersion: () => '57.0.1' }),
    /candidate_sdk_58_required/
  )
  assert.throws(
    () => runIosTestStoreLeg('upgrade', device, { env, expoVersion: () => '58.0.1' }),
    /predecessor_sdk_57_required/
  )
  let executed
  runIosTestStoreLeg('upgrade', device, {
    env: ownedEnv(t),
    expoVersion: (cwd) => {
      assert.ok(cwd === root || cwd === inputs.baseDir)
      return cwd === root ? '58.0.34' : '57.0.34'
    },
    execute: (commands) => {
      executed = commands
    },
  })
  assert.equal(executed.length, 1)
})

test('a valid simulator UUID for another device never runs either journey', (t) => {
  const foreign = 'e204e51e-3b5c-4fb8-abc9-9413dd71f966'
  for (const leg of ['upgrade', 'restore'])
    assert.throws(
      () =>
        runIosTestStoreLeg(leg, foreign, {
          env: ownedEnv(t),
          expoVersion: (cwd) => (cwd === root ? '58.0.25' : '57.0.34'),
          execute: () => assert.fail('unexpected device action'),
        }),
      /owned_created_device_receipt_required/
    )
})
test('the evidence inventories the iOS workflow and the planner as a historical-optional input', () => {
  const leg = LEGS['test-store']
  assert.ok(leg.paths.includes('.github/workflows/ios-native-jobs.yml'))
  assert.ok(leg.paths.includes('scripts/ci/ios-test-store-legs.mjs'))
  assert.ok(!leg.entries.includes('scripts/ci/ios-test-store-legs.mjs'))
})
