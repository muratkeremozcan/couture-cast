// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  assertIosInstalledApp,
  assertIosTestStoreContainer,
  iosDebugAppIdentity,
} from './test-store-ios-install.mjs'

const appId = 'com.couturecast.app'
const plist = {
  CFBundleIdentifier: appId,
  CFBundleSupportedPlatforms: ['iPhoneSimulator'],
  CFBundleExecutable: 'CoutureCast',
  CFBundleURLTypes: [{ CFBundleURLSchemes: ['mobile'] }],
}

function appFixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-store-ios-install-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return (name, binary, info = plist) => {
    const app = path.join(dir, `${name}.app`)
    fs.mkdirSync(app)
    fs.writeFileSync(path.join(app, 'Info.plist'), JSON.stringify(info))
    fs.writeFileSync(path.join(app, 'CoutureCast'), binary)
    return app
  }
}

test('proves the installed signed simulator app matches the specified artifact exactly', (t) => {
  const app = appFixture(t)
  const built = app('build', 'candidate executable')
  const installed = app('installed', 'candidate executable')
  const baseline = app('base', 'predecessor executable')
  const calls = []
  const read = (file) =>
    iosDebugAppIdentity(file, {
      appId,
      run: (...call) => {
        calls.push(call)
        return 'Signature=adhoc\nTeamIdentifier=not set\n'
      },
      plist: (bundle) =>
        JSON.parse(fs.readFileSync(path.join(bundle, 'Info.plist'), 'utf8')),
    })
  const expected = read(built)
  assert.deepEqual(assertIosInstalledApp(expected, read(installed)), {
    appId,
    artifactSha256: expected.sha256,
    installedSha256: expected.sha256,
    signedSimulatorApp: true,
    signing: 'simulator-ad-hoc',
  })
  assert.throws(
    () => assertIosInstalledApp(expected, read(baseline)),
    /installed_app_mismatch/
  )
  assert.deepEqual(
    calls,
    [built, installed, baseline].flatMap((file) => [
      ['codesign', ['--verify', '--strict', file]],
      ['codesign', ['--display', '--verbose=4', file], { includeStderr: true }],
    ])
  )
})

test('rejects a release, device build, other application, malformed executable or invalid signature', (t) => {
  const app = appFixture(t)('fixture', 'debug executable')
  const options = { appId, run: () => assert.fail('must not verify a mismatched app') }
  for (const override of [
    { CFBundleIdentifier: 'com.couturecast.story68' },
    { CFBundleSupportedPlatforms: ['iPhoneOS'] },
    { CFBundleExecutable: '../CoutureCast' },
    { CFBundleURLTypes: [] },
  ])
    assert.throws(
      () =>
        iosDebugAppIdentity(app, {
          ...options,
          plist: () => ({ ...plist, ...override }),
        }),
      /debug_app_required/
    )
  assert.throws(
    () =>
      iosDebugAppIdentity(app, {
        appId,
        plist: () => plist,
        run: () => {
          throw new Error('signature invalid')
        },
      }),
    /signature invalid/
  )
  assert.throws(
    () =>
      iosDebugAppIdentity(app, {
        appId,
        plist: () => plist,
        run: () => 'Signature size=1094\nTeamIdentifier=unrelated\n',
      }),
    /test_store_ios_debug_ad_hoc_required/
  )
  fs.writeFileSync(path.join(app, 'main.jsbundle'), 'release bundle')
  assert.throws(
    () => iosDebugAppIdentity(app, { ...options, plist: () => plist }),
    /debug_app_required/
  )
})

test('requires over-install retention and reinstall replacement without printing data paths', () => {
  assert.equal(
    assertIosTestStoreContainer('/data/one', '/data/one\n', 'retained'),
    'retained'
  )
  assert.equal(
    assertIosTestStoreContainer('/data/one', '/data/two', 'replaced'),
    'replaced'
  )
  assert.throws(() => assertIosTestStoreContainer('/data/one', '/data/two', 'retained'), {
    message: 'test_store_ios_container_not_retained',
  })
  assert.throws(() => assertIosTestStoreContainer('/data/one', '/data/one', 'replaced'), {
    message: 'test_store_ios_container_not_replaced',
  })
  assert.throws(() => assertIosTestStoreContainer('', '', 'retained'), /not_retained/)
})
