// Learning path Step 122: Expo SDK 58 upgrade and live font-scale fix.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-122-expo-sdk-58-upgrade-and-live-font-scale-fix
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { parse } from 'yaml'
import { RUNTIME_QUERY_CAP_MS } from './native-ios-preflight.mjs'
import { QUIESCE_POLICY } from './native-ios-quiesce.mjs'
import {
  BOOT_TIMEOUT_MS,
  DEV_CLIENT_APP,
  HOST_LOAD_POLICY,
  INSTALL_CLIENT_TIMEOUT_MS,
  RELEASE_APP,
  finishOwnedStartup,
  probeAppPath,
  startupDeviceType,
  upgradeBaseApp,
  settleHostLoad,
} from './native-ios-startup-probe.mjs'
import { SDK27_DEVICE_TYPE, SDK27_IPAD_DEVICE_TYPE } from './ios-sdk27-environment.mjs'

const device = 'A63391DE-17A2-4B16-9C93-16B986580C99'
function fixture(prepareForFlow, gateFailure = false) {
  const events = []
  return {
    events,
    input: {
      device,
      prepareForFlow,
      appPath: '/owned/client.app',
      command: (operation, _binary, args, options) => {
        events.push({ operation, args, options })
      },
      sample: (label) => {
        events.push({ operation: label })
      },
      quiet: (owned) => {
        assert.equal(owned, device)
        events.push({ operation: 'quiet' })
      },
      quiesce: async (owned) => {
        assert.equal(owned, device)
        events.push({ operation: 'gate' })
        if (gateFailure) throw new Error('ios_quiesce_cap_hit')
      },
      settleHost: async () => {
        events.push({ operation: 'host-load' })
      },
    },
  }
}

test('the focused dispatch selects one exact iPad model and retains the normal iPhone default', () => {
  const argv = ['--for-native-flow', '--ipad-evidence']
  const env = {
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_JOB: 'ios-build',
    CC68_IOS_RUNTIME: 'com.apple.CoreSimulator.SimRuntime.iOS-27-2',
  }
  assert.equal(startupDeviceType([], env), SDK27_DEVICE_TYPE)
  assert.equal(startupDeviceType(argv, env), SDK27_IPAD_DEVICE_TYPE)
  for (const changes of [
    { GITHUB_EVENT_NAME: 'schedule' },
    { GITHUB_JOB: 'ios-shard' },
    { CC68_IOS_RUNTIME: '' },
    { CC68_IOS_RUNTIME: 'com.apple.CoreSimulator.SimRuntime.iOS-26-5' },
  ])
    assert.throws(
      () => startupDeviceType(argv, { ...env, ...changes }),
      /owned_latest_runtime_ipad_evidence_required/
    )
  for (const extra of [['--boot-only'], ['--app', DEV_CLIENT_APP]])
    assert.throws(
      () => startupDeviceType([...argv, ...extra], env),
      /owned_latest_runtime_ipad_evidence_required/
    )
})

test('the native-flow mode installs the real client before gating and retains the ready exact device', async () => {
  const f = fixture(true)
  await finishOwnedStartup(f.input)
  assert.deepEqual(
    f.events.map((e) => e.operation),
    [
      'boot-device',
      'bootstatus',
      'after-simulator-boot',
      'quiet',
      'host-load',
      'install-client',
      'gate',
      'host-load',
      'before-first-flow',
    ]
  )
  assert.deepEqual(f.events.find((e) => e.operation === 'install-client').args, [
    'simctl',
    'install',
    device,
    '/owned/client.app',
  ])
})

test('a simulator that cannot be quieted still gets its host wait and its app', async () => {
  const f = fixture(true)
  f.input.quiet = () => {
    throw new Error('owned_simulator_command_failed:simulator-processes:ETIMEDOUT')
  }
  await finishOwnedStartup(f.input)
  const operations = f.events.map((e) => e.operation)
  assert.ok(operations.indexOf('host-load') < operations.indexOf('install-client'))
  assert.equal(operations.at(-1), 'before-first-flow')
})

test('a failed gate prevents flow readiness and deletes only the owned device', async () => {
  const f = fixture(true, true)
  await assert.rejects(finishOwnedStartup(f.input), /ios_quiesce_cap_hit/)
  assert.equal(
    f.events.some((e) => e.operation === 'before-first-flow'),
    false
  )
  assert.deepEqual(f.events.at(-1).args, ['simctl', 'delete', device])
  assert.equal(f.events.at(-1).options.fatal, false)
})

test('boot-only keeps the latest-runtime native-flow simulator without preinstalling an app', async () => {
  const env = { CC68_IOS_RUNTIME: 'com.apple.CoreSimulator.SimRuntime.iOS-27-2' }
  const argv = ['--for-native-flow', '--boot-only']
  const f = fixture(true)
  f.input.appPath = probeAppPath(argv, env)
  await finishOwnedStartup(f.input)
  assert.deepEqual(
    f.events.map((event) => event.operation),
    [
      'boot-device',
      'bootstatus',
      'after-simulator-boot',
      'quiet',
      'gate',
      'host-load',
      'before-first-flow',
    ]
  )
  for (const [args, environment] of [
    [argv, {}],
    [['--boot-only'], env],
    [[...argv, '--app', DEV_CLIENT_APP], env],
  ])
    assert.throws(
      () => probeAppPath(args, environment),
      /owned_latest_runtime_boot_only_required/
    )
})
test('startup-only probes always delete their device and never install or execute a native flow', async () => {
  const f = fixture(false)
  await finishOwnedStartup(f.input)
  assert.equal(
    f.events.some((e) => e.operation === 'install-client'),
    false
  )
  assert.equal(f.events.at(-1).operation, 'delete-device')
})

test('failed postboot diagnostics still reach the unchanged CPU gate and native-flow readiness', async () => {
  const f = fixture(true)
  f.input.sample = () => {
    throw Object.assign(new Error('ps failed'), {
      code: 'EACCES',
      stderr: 'exact ps stderr',
    })
  }
  await finishOwnedStartup(f.input)
  assert.equal(
    f.events.some((e) => e.operation === 'gate'),
    true
  )
  assert.equal(
    f.events.some((e) => e.operation === 'install-client'),
    true
  )
  assert.equal(
    f.events.some((e) => e.operation === 'delete-device'),
    false
  )
})

// Runs 28 to 33 installed this 140 MB client in 24 to 33 s. On a fresh shard host (load 312 to 516,
// 170 MB free) the same install passed the 60 s default and was killed: owned_simulator_command_failed:
// install-client:ETIMEDOUT. The install is one bounded attempt.
test('the client install has its own budget of at least five times the slowest measured install', async () => {
  const f = fixture(true)
  await finishOwnedStartup(f.input)
  const timeout = f.events.find((e) => e.operation === 'install-client').options?.timeout
  assert.equal(timeout, INSTALL_CLIENT_TIMEOUT_MS)
  assert.ok(INSTALL_CLIENT_TIMEOUT_MS >= 5 * 32_897)
})

// Nightly runs 50026240712 to 51566502136: 24 first boots of iOS 27.2 ended at the old 300 s
// budget and the slowest that finished took 301 s.
test('the first boot has at least twice the slowest finished boot', async () => {
  const f = fixture(true)
  await finishOwnedStartup(f.input)
  const { timeout } = f.events.find((e) => e.operation === 'bootstatus').options
  assert.equal(timeout, BOOT_TIMEOUT_MS)
  assert.ok(BOOT_TIMEOUT_MS >= 2 * 300_000)
})

const workflowSteps = () => {
  const { jobs } = parse(fs.readFileSync('.github/workflows/ios-native-jobs.yml', 'utf8'))
  return Object.values(jobs).flatMap(({ steps }) => steps ?? [])
}

// The commands around the budgeted phases (device create and boot, preference reads, host samples)
// have the 60 s command default each. Together they took at most 146 s in 62 of 63 boots of runs
// 50470142517 to 51739482628; the other spent 221 s in a sample inside the CPU gate's own budget.
const COMMAND_OVERHEAD_MS = 150_000

test('every boot step has a cap that holds the whole startup sequence', () => {
  const boots = workflowSteps().filter((step) =>
    String(step.run ?? '').includes('native-ios-startup-probe.mjs')
  )
  // These two run their flows in the boot step, so their job's limit bounds them.
  const uncapped = boots.filter((step) => !step['timeout-minutes'])
  assert.deepEqual(uncapped.map(({ name }) => name).sort(), [
    'Expo Go proof on a fresh simulator',
    'iOS shard flows',
  ])
  const capped = boots.filter((step) => step['timeout-minutes'])
  assert.equal(capped.length, 5)
  const budget =
    RUNTIME_QUERY_CAP_MS +
    COMMAND_OVERHEAD_MS +
    BOOT_TIMEOUT_MS +
    INSTALL_CLIENT_TIMEOUT_MS +
    QUIESCE_POLICY.maxSeconds * 1000 +
    2 * HOST_LOAD_POLICY.maxWaitSeconds * 1000
  for (const step of capped)
    assert.ok(step['timeout-minutes'] * 60_000 > budget, step.name)
})

test('the Story 6.5 simulator step has a cap that holds its boot and settle budgets', () => {
  const step = workflowSteps().find(
    ({ run }) => run === 'node scripts/ci/story65-native-journeys.mjs simulator'
  )
  const budget = BOOT_TIMEOUT_MS + HOST_LOAD_POLICY.maxWaitSeconds * 1000
  assert.ok(step['timeout-minutes'] * 60_000 > budget)
})

function loadClock(loads) {
  let t = 0
  const sleeps = []
  return {
    sleeps,
    loadavg: () => loads[Math.min(sleeps.length, loads.length - 1)],
    sleep: async (ms) => {
      sleeps.push(ms)
      t += ms
    },
    now: () => t,
  }
}

test('a quiet host starts the first flow after one confirming sample', async () => {
  const clock = loadClock([35, 36])
  const record = await settleHostLoad(clock)
  assert.equal(clock.sleeps.length, 1)
  assert.deepEqual(record, {
    maxLoad1: 80,
    startLoad1: 35,
    load1: 36,
    waitedSeconds: 5,
    outcome: 'settled',
  })
})

test('a single low reading between high ones does not count as settled', async () => {
  const clock = loadClock([136, 79, 130, 78, 70])
  const record = await settleHostLoad(clock)
  assert.equal(clock.sleeps.length, 4)
  assert.equal(record.load1, 70)
  assert.equal(record.outcome, 'settled')
})

test('a saturated host waits until load1 falls to the bound', async () => {
  // The decay a failed first flow saw: 136 at start, 59 two minutes later.
  const clock = loadClock([136, 120, 101, 88, 80, 74])
  const record = await settleHostLoad(clock)
  assert.equal(clock.sleeps.length, 5)
  assert.ok(clock.sleeps.every((ms) => ms === HOST_LOAD_POLICY.pollSeconds * 1000))
  assert.equal(record.outcome, 'settled')
  assert.equal(record.startLoad1, 136)
  assert.equal(record.load1, 74)
  assert.equal(record.waitedSeconds, 25)
})

test('a host that never settles starts after the cap and says so', async () => {
  const clock = loadClock([200])
  const record = await settleHostLoad(clock)
  assert.equal(record.outcome, 'cap')
  assert.equal(record.waitedSeconds, HOST_LOAD_POLICY.maxWaitSeconds)
})

test('startup-only probes never wait on host load', async () => {
  const f = fixture(false)
  await finishOwnedStartup(f.input)
  assert.equal(
    f.events.some((e) => e.operation === 'host-load'),
    false
  )
})

// Story 6.15 AC3: ios-live-font installs the Release app it built; the shards keep the client.
test('a native-flow probe installs the client unless --app names the Release app', () => {
  assert.equal(probeAppPath(['--for-native-flow']), DEV_CLIENT_APP)
  assert.equal(probeAppPath(['--for-native-flow', '--app', RELEASE_APP]), RELEASE_APP)
  assert.match(DEV_CLIENT_APP, /\/Debug-iphonesimulator\/CoutureCastStory68\.app$/)
  assert.match(RELEASE_APP, /\/Release-iphonesimulator\/CoutureCastStory68\.app$/)
  for (const argv of [
    ['--for-native-flow', '--app'],
    ['--for-native-flow', '--app', '/tmp/other.app'],
    ['--for-native-flow', '--app', `${RELEASE_APP}/../../Debug-iphonesimulator/x.app`],
  ])
    assert.throws(() => probeAppPath(argv), /owned_story68_app_path_required/)
})

// Story 6.15b: ios-upgrade boots on the previous step's Release app (run 46815842473 refused it).
test('a native-flow probe installs the upgrade base app the workflow names, and no other', () => {
  const env = { RUNNER_TEMP: '/runner/temp' }
  const base = '/runner/temp/upgrade/base-CoutureCastStory68.app'
  assert.equal(upgradeBaseApp(env), base)
  assert.equal(probeAppPath(['--for-native-flow', '--app', base], env), base)
  assert.throws(
    () =>
      probeAppPath(
        ['--for-native-flow', '--app', '/elsewhere/upgrade/base-CoutureCastStory68.app'],
        env
      ),
    /owned_story68_app_path_required/
  )
  const workflow = fs.readFileSync(
    new URL('../../.github/workflows/ios-native-jobs.yml', import.meta.url),
    'utf8'
  )
  assert.match(
    workflow,
    /native-ios-startup-probe\.mjs --for-native-flow --app "\$RUNNER_TEMP\/upgrade\/base-CoutureCastStory68\.app"/
  )
})

test('a native-flow probe accepts only the owned SDK 55 memory control path', () => {
  const env = { RUNNER_TEMP: '/runner/temp' }
  const control = '/runner/temp/upgrade/control-CoutureCastStory68.app'
  assert.equal(probeAppPath(['--for-native-flow', '--app', control], env), control)
  for (const unrelated of [
    '/elsewhere/upgrade/control-CoutureCastStory68.app',
    '/runner/temp/upgrade/../upgrade/control-CoutureCastStory68.app',
    `${control}.bak`,
  ]) {
    assert.throws(
      () => probeAppPath(['--for-native-flow', '--app', unrelated], env),
      /owned_story68_app_path_required/
    )
  }
})
