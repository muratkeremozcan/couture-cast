// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// Story 6.15c review H1: the scene class of the Release launch and the choices of the paired
// watch sync, on the shape `xcrun simctl list runtimes --json` prints.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import { parse } from 'yaml'
import {
  LAUNCH_TIMEOUT,
  deviceTypeFor,
  embeddedWatchApp,
  launchRelease,
  quietAndSettle,
  newestWatchRuntime,
  pairAlreadyActive,
  sceneDelegateOf,
  syncedPayload,
} from './ios-compat.mjs'
import { BOOT_TIMEOUT_MS, HOST_LOAD_POLICY } from './native-ios-startup-probe.mjs'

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

// Canary 51602910185: the SDK 58 template names the app's own SceneDelegate, so the check for the
// SDK 57 class refused a good build before it booted a simulator.
test('the scene delegate is the app module class the SDK 58 template declares', () => {
  const plist = (name, executable = 'CoutureCast') => ({
    CFBundleExecutable: executable,
    UIApplicationSceneManifest: {
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [{ UISceneDelegateClassName: name }],
      },
    },
  })
  assert.equal(
    sceneDelegateOf(plist('CoutureCast.SceneDelegate')),
    'CoutureCast.SceneDelegate'
  )
  for (const refused of [
    plist('EXExpoAppSceneDelegate'),
    plist('Other.SceneDelegate'),
    plist('$(PRODUCT_MODULE_NAME).SceneDelegate'),
    plist(''),
    plist('undefined.SceneDelegate', undefined),
    {},
  ])
    assert.throws(() => sceneDelegateOf(refused), /ios_compat_scene_support_required/)
})

test('the watch app comes from inside the iPhone app, and a build without it fails', (t) => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-watch-embed-'))
  t.after(() => fs.rmSync(app, { recursive: true, force: true }))
  assert.throws(() => embeddedWatchApp(app), /watch_app_not_embedded: 0/)
  fs.mkdirSync(path.join(app, 'Watch/WatchApp.app'), { recursive: true })
  assert.equal(embeddedWatchApp(app), path.join(app, 'Watch/WatchApp.app'))
  fs.mkdirSync(path.join(app, 'Watch/Second.app'))
  assert.throws(() => embeddedWatchApp(app), /watch_app_not_embedded: 2/)
})

test('only the already-active watch pair response permits continuing after activation fails', () => {
  assert.equal(
    pairAlreadyActive({
      status: 37,
      stderr:
        'An error was encountered processing the command (domain=NSPOSIXErrorDomain, code=37):\nThis pair is already active.\nOperation already in progress\n',
    }),
    true
  )
  assert.equal(
    pairAlreadyActive({ status: 37, stderr: 'Operation already in progress' }),
    false
  )
  assert.equal(
    pairAlreadyActive({ status: 1, stderr: 'This pair is already active.' }),
    false
  )
})

describe('the Release launch on the latest iOS', () => {
  const id = 'com.apple.CoreSimulator.SimRuntime.iOS-27-2'
  const appId = 'com.couturecast.app'
  function launch(t, { running = true, failAt, settleMs = 0 } = {}) {
    const previous = process.env.CC68_IOS_RUNTIME
    process.env.CC68_IOS_RUNTIME = id
    t.after(() => {
      if (previous === undefined) delete process.env.CC68_IOS_RUNTIME
      else process.env.CC68_IOS_RUNTIME = previous
    })
    const events = []
    const report = {}
    const io = {
      run(binary, args, { timeout } = {}) {
        const name = binary === 'xcrun' ? args[1] : binary
        events.push({ name, timeout })
        if (name === failAt) throw new Error(`${name} failed`)
        if (name === 'create') return 'owned-device\n'
        if (name === 'spawn') return running ? `42\t0\tUIKitApplication:${appId}[1]` : ''
        return 'Xcode 27.2\nBuild version 27B52\n'
      },
      settle: async (device) => {
        assert.equal(device, 'owned-device')
        events.push({ name: 'settle' })
        if (settleMs) t.mock.timers.tick(settleMs)
        return { outcome: 'settled' }
      },
      evidence: ({ run: ask }) => {
        events.push({ name: 'evidence' })
        ask('xcodebuild', ['-version'])
        return {}
      },
      openFirstScreen: () => events.push({ name: 'first-screen' }),
      wait: (ms) => events.push({ name: 'keeps-running', timeout: ms }),
      listRuntimes: () => ({
        runtimes: [
          { ...runtime('iOS', '27.2'), identifier: id, buildversion: '24B8117' },
        ],
      }),
      plist: () => ({
        CFBundleExecutable: 'CoutureCast',
        UIApplicationSceneManifest: {
          UISceneConfigurations: {
            UIWindowSceneSessionRoleApplication: [
              { UISceneDelegateClassName: 'CoutureCast.SceneDelegate' },
            ],
          },
        },
      }),
    }
    return {
      events,
      report,
      result: launchRelease({ app: '/owned.app', appId, out: '/out', report }, io),
    }
  }

  test('waits for the host after the boot, before it asks anything of the simulator', async (t) => {
    const { events, report, result } = launch(t)
    await result
    assert.deepEqual(
      events.map(({ name }) => name),
      [
        'xcodebuild',
        'create',
        'boot',
        'bootstatus',
        'settle',
        'evidence',
        'xcodebuild',
        'install',
        'launch',
        'first-screen',
        'keeps-running',
        'spawn',
        'shutdown',
        'delete',
      ]
    )
    assert.equal(
      events.find(({ name }) => name === 'bootstatus').timeout,
      BOOT_TIMEOUT_MS
    )
    assert.equal(report.firstScreen, true)
  })

  // Proof run 51795789064 waited out the whole cap while the load rose from 361 to 635. The Story
  // 6.5 lane stops the background services first, and its load fell below 80 in about 3 minutes.
  test('stops the background services before it waits, and keeps their raw output private', async (t) => {
    const order = []
    let recorded
    const result = await quietAndSettle('owned-device', {
      quiet: (device, execute) => {
        order.push(`quiet ${device}`)
        assert.equal(typeof execute, 'function')
        return { stopped: [] }
      },
      settle: async () => {
        order.push('settle')
        return { outcome: 'settled' }
      },
      recorder: (directory) => {
        recorded = directory
        return () => ({ stdout: '' })
      },
    })
    t.after(() => fs.rmSync(recorded, { recursive: true, force: true }))
    assert.deepEqual(order, ['quiet owned-device', 'settle'])
    assert.deepEqual(result, { outcome: 'settled' })
    assert.ok(recorded.startsWith(os.tmpdir()))
  })

  test('quieting and the wait get only the time left before the launch deadline', async (t) => {
    const timeouts = []
    const waits = []
    const io = (budget) => ({
      recorder: (directory) => {
        t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
        return (_operation, _binary, _args, { timeout }) => timeouts.push(timeout)
      },
      quiet: (_device, execute) => {
        execute('list-services', 'xcrun', [], { fatal: false })
        execute('stop-widgets', 'kill', [], { timeout: 5_000 })
      },
      settle: async ({ policy }) => waits.push(policy.maxWaitSeconds),
      remaining: (limit) => {
        if (budget <= 0) throw new Error('ios_launch_deadline')
        return Math.min(limit, budget)
      },
    })
    await quietAndSettle('owned', io(40_000))
    assert.deepEqual(timeouts, [40_000, 5_000])
    assert.deepEqual(waits, [40])

    await quietAndSettle('owned', io(9_000_000))
    assert.deepEqual(timeouts.slice(2), [60_000, 5_000])
    assert.equal(waits[1], HOST_LOAD_POLICY.maxWaitSeconds)

    // A spent deadline ends the launch; it never starts another full wait.
    await assert.rejects(
      async () => quietAndSettle('owned', io(0)),
      /ios_launch_deadline/
    )
    assert.equal(waits.length, 2)
  })

  test('fails when the app stops after its first screen, and still deletes the simulator', async (t) => {
    const { events, report, result } = launch(t, { running: false })
    await assert.rejects(result, /ios_app_exited/)
    assert.equal(report.firstScreen, undefined)
    assert.equal(events.at(-1).name, 'delete')
  })

  test('deletes the simulator when the install fails', async (t) => {
    const { events, result } = launch(t, { failAt: 'install' })
    await assert.rejects(result, /install failed/)
    assert.equal(events.at(-1).name, 'delete')
  })

  test('the environment evidence cannot outlive the launch deadline', async (t) => {
    t.mock.timers.enable({ apis: ['Date'] })
    const late = launch(t, { settleMs: LAUNCH_TIMEOUT - 40_000 })
    await late.result
    const asked = late.events.filter(({ name }) => name === 'xcodebuild').at(-1)
    assert.equal(asked.timeout, 40_000)

    const spent = launch(t, { settleMs: LAUNCH_TIMEOUT })
    await assert.rejects(spent.result, /ios_launch_deadline/)
    assert.equal(spent.events.at(-1).name, 'delete')
  })

  test('its own deadline ends before the step does', () => {
    const { jobs } = parse(
      fs.readFileSync('.github/workflows/ios-native-jobs.yml', 'utf8')
    )
    const step = jobs['ios-app-build'].steps.find((row) => row.id === 'latest_ios')
    assert.ok(step['timeout-minutes'] * 60_000 >= LAUNCH_TIMEOUT + 120_000)
  })
})
