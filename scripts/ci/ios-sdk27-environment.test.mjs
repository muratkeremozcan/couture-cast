// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  SDK27_DEVICE_TYPE,
  SDK27_IPAD_DEVICE_TYPE,
  bootedDeviceEvidence,
  latestIos27,
  latestXcode27,
  preflightInstalledRelease,
  preflightReleaseApps,
  selectedIos27Runtime,
} from './ios-sdk27-environment.mjs'

const device = '376ca4fd-2b9e-4aa2-90e6-5c7c1e58ea99'
const runtime = {
  identifier: 'com.apple.CoreSimulator.SimRuntime.iOS-27-10',
  version: '27.10',
  platform: 'iOS',
  buildversion: '24A100',
  isAvailable: true,
}
const env = {
  CC68_XCODE_VERSION: '27.2',
  CC68_XCODE_BUILD: '18C100',
  CC68_IOS_SIMULATOR_SDK: '27.2',
  CC68_IOS_RUNTIME: runtime.identifier,
  CC68_IOS_RUNTIME_VERSION: runtime.version,
  CC68_IOS_RUNTIME_BUILD: runtime.buildversion,
}
const app = 'com.couturecast.story68'

function temporaryHarness(t, owner = device) {
  const harness = fs.mkdtempSync(path.join(os.tmpdir(), 'ios-release-preflight-'))
  t.after(() => fs.rmSync(harness, { recursive: true, force: true }))
  if (owner) fs.writeFileSync(path.join(harness, 'owned-startup-device.txt'), owner)
  return harness
}

function fakeRun({
  boot = 'Booted',
  type = SDK27_DEVICE_TYPE,
  replies = [],
  installed,
} = {}) {
  const calls = []
  function run(binary, args) {
    if (binary === 'xcodebuild') return 'Xcode 27.2\nBuild version 18C100\n'
    if (args[0] === '--sdk') return '27.2\n'
    if (args[2] === 'runtimes') return JSON.stringify({ runtimes: [runtime] })
    if (args[2] === 'devices')
      return JSON.stringify({
        devices: {
          [runtime.identifier]: [
            { udid: device, state: boot, deviceTypeIdentifier: type },
          ],
        },
      })
    calls.push(args)
    if (args[1] === 'install') installed = args[3]
    if (args[1] === 'get_app_container') return installed
    if (args[1] === 'spawn') return replies.shift()
    return ''
  }
  return { run, calls }
}

test('sorts installed explicit Xcode 27 app versions numerically and rejects the default alias', () => {
  assert.equal(
    latestXcode27([
      'Xcode.app',
      'Xcode_26.9.app',
      'Xcode_27.2.app',
      'Xcode_27.10.app',
      'Xcode_27.10.1.app',
      'Xcode_28.1.app',
    ]),
    'Xcode_27.10.1.app'
  )
  assert.throws(() => latestXcode27(['Xcode.app', 'Xcode_26.10.app']), /xcode_missing/)
})

test('selects the highest usable iOS 27 runtime regardless of the Xcode SDK minor', () => {
  assert.equal(
    latestIos27({
      runtimes: [
        runtime,
        {
          ...runtime,
          version: '27.2',
          identifier: runtime.identifier.replace('10', '2'),
        },
        { ...runtime, version: '27.11', isAvailable: false },
        { ...runtime, version: '28.0' },
        { ...runtime, platform: 'watchOS', version: '27.20' },
      ],
    }),
    runtime
  )
  assert.throws(
    () => latestIos27({ runtimes: [{ ...runtime, version: '26.5' }] }),
    /runtime_missing/
  )
})

test('verifies the exact booted runtime and model and records independently reported Xcode version/build', () => {
  const { run } = fakeRun()
  assert.deepEqual(bootedDeviceEvidence({ device, run, env }), {
    xcode: { version: '27.2', build: '18C100', simulatorSdk: '27.2' },
    runtime: { identifier: runtime.identifier, version: '27.10', build: '24A100' },
    device,
    deviceType: SDK27_DEVICE_TYPE,
  })
  for (const changed of [
    { ...env, CC68_IOS_RUNTIME_BUILD: '24A99' },
    { ...env, CC68_XCODE_BUILD: '18C99' },
    { ...env, CC68_IOS_RUNTIME: 'com.apple.CoreSimulator.SimRuntime.iOS-27-2' },
  ])
    assert.throws(
      () => bootedDeviceEvidence({ device, run, env: changed }),
      /environment_changed/
    )
  for (const options of [{ type: 'another model' }, { boot: 'Shutdown' }])
    assert.throws(
      () => bootedDeviceEvidence({ device, run: fakeRun(options).run, env }),
      /booted_runtime_or_model_mismatch/
    )
})

test('records the exact booted iPad model only with the selected iOS 27 runtime', () => {
  const record = (type) =>
    bootedDeviceEvidence({
      device,
      deviceType: SDK27_IPAD_DEVICE_TYPE,
      run: fakeRun({ type }).run,
      env,
    })
  assert.equal(record(SDK27_IPAD_DEVICE_TYPE).deviceType, SDK27_IPAD_DEVICE_TYPE)
  assert.throws(() => record(SDK27_DEVICE_TYPE), /booted_runtime_or_model_mismatch/)
})

test('rejects stale runtime selection before the focused iPad can be created', () => {
  const older = {
    ...runtime,
    identifier: 'com.apple.CoreSimulator.SimRuntime.iOS-27-2',
    version: '27.2',
    buildversion: '24A56',
  }
  const observed = { runtimes: [older, runtime] }
  assert.equal(selectedIos27Runtime(observed, env), runtime)
  assert.throws(
    () =>
      selectedIos27Runtime(observed, {
        CC68_IOS_RUNTIME: older.identifier,
        CC68_IOS_RUNTIME_VERSION: older.version,
        CC68_IOS_RUNTIME_BUILD: older.buildversion,
      }),
    /selected_environment_changed/
  )
})

for (const failure of [null, 'control', 'candidate'])
  test(`short Release preflight on one simulator: ${failure ?? 'both apps remain running'}`, async (t) => {
    const harness = temporaryHarness(t)
    const out = path.join(harness, 'evidence')
    const control = '/owned/control.app'
    const candidate = '/owned/candidate.app'
    const running = `42\t0\tUIKitApplication:${app}[test]\n`
    const { run, calls } = fakeRun({
      replies: [
        failure === 'control' ? '' : running,
        failure === 'candidate' ? '' : running,
      ],
    })
    const wait = []
    const options = {
      device,
      control,
      candidate,
      out,
      harness,
      run,
      env,
      digest: (file) => file,
      sleep: async (ms) => wait.push(ms),
    }
    if (failure)
      await assert.rejects(
        preflightReleaseApps(options),
        new RegExp(`preflight_exited:${failure}`)
      )
    else await preflightReleaseApps(options)

    for (const [, , target] of calls) assert.equal(target, device)
    const expected = failure === 'control' ? [control] : [control, candidate]
    assert.deepEqual(
      calls.filter(([, command]) => command === 'install').map(([, , , file]) => file),
      expected
    )
    assert.deepEqual(
      wait,
      expected.map(() => 15_000)
    )
    assert.equal(calls.at(-1)[1], 'uninstall')
    const evidence = JSON.parse(
      fs.readFileSync(path.join(out, 'ios-release-preflight.json'), 'utf8')
    )
    assert.equal(evidence.runtime.build, runtime.buildversion)
    assert.equal(evidence.builds.control.artifactDigest, control)
    assert.equal(evidence.builds.control.installedDigest, control)
    assert.equal(evidence.builds.control.launched, failure !== 'control')
    if (failure !== 'control')
      assert.equal(evidence.builds.candidate.launched, failure === null)
  })

test('refuses to launch a preflight install that differs from its input Release artifact', async (t) => {
  const harness = temporaryHarness(t)
  const { run, calls } = fakeRun()
  await assert.rejects(
    preflightReleaseApps({
      device,
      control: '/owned/control.app',
      candidate: '/owned/candidate.app',
      out: path.join(harness, 'evidence'),
      harness,
      env,
      run: (binary, args) => {
        if (args[1] === 'get_app_container') return '/owned/different.app'
        return run(binary, args)
      },
      digest: (file) => file,
    }),
    /preflight_digest_mismatch:control/
  )
  assert.ok(calls.every(([, command]) => command !== 'launch'))
})

test('a verified predecessor launches on the owned simulator without discarding its install', async (t) => {
  const harness = temporaryHarness(t)
  const out = path.join(harness, 'evidence')
  const artifact = '/owned/predecessor.app'
  const { run, calls } = fakeRun({
    installed: artifact,
    replies: [`42\t0\tUIKitApplication:${app}[test]\n`],
  })
  await preflightInstalledRelease({
    device,
    app: artifact,
    out,
    harness,
    env,
    digest: (file) => file,
    expectedDigest: artifact,
    run,
    sleep: async (duration) => assert.equal(duration, 15_000),
  })
  assert.deepEqual(
    calls.map(([, command]) => command),
    ['get_app_container', 'launch', 'spawn', 'terminate']
  )
  const report = JSON.parse(
    fs.readFileSync(path.join(out, 'ios-predecessor-preflight.json'), 'utf8')
  )
  assert.deepEqual(report.build, {
    app: 'predecessor.app',
    artifactDigest: artifact,
    installedDigest: artifact,
    launched: true,
  })
})

test('the memory control and direct predecessor refuse a mismatched receipt before changing the device', async (t) => {
  const harness = temporaryHarness(t)
  const { run, calls } = fakeRun()
  const common = {
    device,
    out: path.join(harness, 'evidence'),
    harness,
    env,
    digest: (file) => file,
    run,
  }
  await assert.rejects(
    preflightReleaseApps({
      ...common,
      control: '/owned/control.app',
      candidate: '/owned/candidate.app',
      expectedControlDigest: 'a'.repeat(64),
    }),
    /legacy_release_receipt_digest_mismatch/
  )
  await assert.rejects(
    preflightInstalledRelease({
      ...common,
      app: '/owned/predecessor.app',
      expectedDigest: 'a'.repeat(64),
    }),
    /legacy_release_receipt_digest_mismatch/
  )
  assert.deepEqual(calls, [])
})

for (const [name, owner, failure] of [
  ['missing', null, { code: 'ENOENT' }],
  [
    'foreign',
    'e204e51e-3b5c-4fb8-abc9-9413dd71f966',
    /owned_created_device_receipt_required/,
  ],
])
  test(`refuses any device action with a ${name} ownership receipt`, async (t) => {
    const harness = temporaryHarness(t, owner)
    const { run, calls } = fakeRun()
    const out = path.join(harness, 'evidence')
    await assert.rejects(
      preflightReleaseApps({
        device,
        control: '/owned/control.app',
        candidate: '/owned/candidate.app',
        out,
        harness,
        env,
        run,
      }),
      failure
    )
    assert.deepEqual(calls, [])
    assert.equal(fs.existsSync(out), false)
  })
