#!/usr/bin/env node
/** One disposable hosted VM diagnoses startup tuning and the mandatory settle gate. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { simulatorCommandRecorder } from './native-ios-command-evidence.mjs'
import {
  quiesceOwnedSimulator,
  quietNotificationSimulator,
} from './native-ios-quiesce.mjs'
import { preflightObserver, observedRuntimeQuery } from './native-ios-preflight.mjs'
import { seedOwnedSiriPreferences } from './native-ios-siri-preferences.mjs'
import { cleanupOwnedDevice } from './native-ios-device-cleanup.mjs'
import { OUTPUTS, planInputs } from './upgrade-builds.mjs'
import {
  bootedDeviceEvidence,
  selectedIos27Runtime,
  SDK27_DEVICE_TYPE,
  SDK27_IPAD_DEVICE_TYPE,
} from './ios-sdk27-environment.mjs'

/**
 * A fresh iOS 27.2 simulator's first boot on the 3-CPU hosted runner. Over the eight nightly runs
 * of 2026-12-17 to 2026-12-24 the old 300 s budget ended 24 boots, while the 77 that finished
 * took 47 to 301 s with 11 of them past 200 s, on hosts whose load before the boot was 3 to 4. The
 * budget cut off the slow end of one distribution, so it is now twice the slowest finished boot.
 * One bounded attempt; no retry.
 */
export const BOOT_TIMEOUT_MS = 600000

/**
 * Runs 28 to 33 installed this 140 MB client in 24 to 33 s under host load 70 to 100. A fresh shard
 * host (load 312 to 516, 170 MB free) took longer than the 60 s command default and the install
 * was killed. One bounded attempt; no retry.
 */
export const INSTALL_CLIENT_TIMEOUT_MS = 300000

/**
 * The first native flow opens the app on a fixed deadline (IOS_FIRST_FLOW_TIMEOUT_MS in
 * native-ios-flow-budget.mjs, 120 s until story 6.15), so it must not start while the host is
 * saturated. The CPU gate above settles three named simulator daemons, yet the hosted VM can still
 * carry a 1-minute load of 130 or more from boot, install and Metro work: every failed first flow
 * on record started at load1 136 to 156 (runs 41297785476 and 41352898854, burn-in 41426869137),
 * the app never fetched its bundle and logged nothing, and load1 fell to 33 to 59 within two
 * minutes. First flows that started at 35 to 113 passed. So the flow waits until two load1
 * readings in a row are at most 80, and starts anyway after five minutes so a host that never
 * settles fails on its own evidence.
 */
export const HOST_LOAD_POLICY = Object.freeze({
  maxLoad1: 80,
  // load1 is a smoothed average, so one low reading can be a dip: two in a row, 5 s apart.
  settledSamples: 2,
  pollSeconds: 5,
  maxWaitSeconds: 300,
})
export async function settleHostLoad({
  loadavg = () => os.loadavg()[0],
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
  policy = HOST_LOAD_POLICY,
} = {}) {
  const started = now()
  const startLoad1 = loadavg()
  let load1 = startLoad1
  let below = load1 <= policy.maxLoad1 ? 1 : 0
  while (
    below < policy.settledSamples &&
    now() - started < policy.maxWaitSeconds * 1000
  ) {
    await sleep(policy.pollSeconds * 1000)
    load1 = loadavg()
    below = load1 <= policy.maxLoad1 ? below + 1 : 0
  }
  const record = {
    maxLoad1: policy.maxLoad1,
    startLoad1: Math.round(startLoad1),
    load1: Math.round(load1),
    waitedSeconds: Math.round((now() - started) / 1000),
    outcome: below >= policy.settledSamples ? 'settled' : 'cap',
  }
  console.log(JSON.stringify({ hostLoadGate: record }))
  return record
}

/** The development client ios-build builds and the shards install. */
export const DEV_CLIENT_APP =
  '/tmp/cc68-ios-build/Build/Products/Debug-iphonesimulator/CoutureCastStory68.app'
/** The Story 6.8 Release simulator app ios-live-font builds with the same derived data path. */
export const RELEASE_APP =
  '/tmp/cc68-ios-build/Build/Products/Release-iphonesimulator/CoutureCastStory68.app'

/**
 * Story 6.15b (spec-6-15 D13): ios-upgrade boots on the previous step's Release test build, which
 * upgrade-builds.mjs keeps under $RUNNER_TEMP/upgrade (ios-native run 46815842473 refused it).
 */
export const upgradeBaseApp = (env = process.env) =>
  path.join(planInputs(env).upgradeDir, OUTPUTS['ios-d13'].baseRelease)

const memoryControlApp = (env) =>
  path.join(planInputs(env).upgradeDir, OUTPUTS['ios-memory-control'].baseRelease)

export function startupDeviceType(argv, env = process.env) {
  if (!argv.includes('--ipad-evidence')) return SDK27_DEVICE_TYPE
  if (
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    env.GITHUB_JOB !== 'ios-build' ||
    !env.CC68_IOS_RUNTIME?.startsWith('com.apple.CoreSimulator.SimRuntime.iOS-27-') ||
    !argv.includes('--for-native-flow') ||
    argv.includes('--boot-only') ||
    argv.includes('--app')
  )
    throw new Error('owned_latest_runtime_ipad_evidence_required')
  return SDK27_IPAD_DEVICE_TYPE
}

/**
 * The default is the development client. With `--app`, accept only the exact artifacts
 * produced by the iOS jobs, including the retention base and SDK 55 memory control.
 */
export function probeAppPath(argv, env = process.env) {
  const at = argv.indexOf('--app')
  if (argv.includes('--boot-only')) {
    if (at >= 0 || !argv.includes('--for-native-flow') || !env.CC68_IOS_RUNTIME)
      throw new Error('owned_latest_runtime_boot_only_required')
    return null
  }
  if (at < 0) return DEV_CLIENT_APP
  const app = argv[at + 1]
  if (
    ![DEV_CLIENT_APP, RELEASE_APP, upgradeBaseApp(env), memoryControlApp(env)].includes(
      app
    )
  )
    throw new Error('owned_story68_app_path_required')
  return app
}

export async function finishOwnedStartup({
  device,
  command,
  sample,
  quiet = quietNotificationSimulator,
  quiesce = quiesceOwnedSimulator,
  settleHost = settleHostLoad,
  prepareForFlow = false,
  appPath,
  afterBoot = () => undefined,
  cleanup = () =>
    command('delete-device', 'xcrun', ['simctl', 'delete', device], { fatal: false }),
}) {
  let ready = false
  const snapshot = (label, operation = () => sample(label)) => {
    try {
      operation()
    } catch (error) {
      console.log(
        JSON.stringify({
          startupSnapshotFailure: {
            label,
            errorName: error.name,
            errorCode: error.code ?? null,
            errorMessage: error.message,
            stderr: error.stderr ?? '',
          },
        })
      )
    }
  }
  try {
    command('boot-device', 'xcrun', ['simctl', 'boot', device])
    command('bootstatus', 'xcrun', ['simctl', 'bootstatus', device, '-b'], {
      timeout: BOOT_TIMEOUT_MS,
    })
    snapshot('siri-preference-readback', afterBoot)
    snapshot('after-simulator-boot')
    // The widgets and background services keep the load up, so they stop before the wait. In run
    // 51819629173 they ran through it: the load went from 282 to 315 in five minutes, and the
    // quiesce below could then not even list them. Stopped first, it fell from 505 to 72.
    if (prepareForFlow) snapshot('quiet-services', () => quiet(device, command))
    if (prepareForFlow && appPath !== null) {
      // Run 51734273391: right after the boot even ps timed out, and the install spent its whole
      // budget starved. The install waits for the host too.
      await settleHost()
      command('install-client', 'xcrun', ['simctl', 'install', device, appPath], {
        timeout: INSTALL_CLIENT_TIMEOUT_MS,
      })
    }
    await quiesce(device, command)
    if (prepareForFlow) await settleHost()
    snapshot('before-first-flow')
    ready = true
  } finally {
    if (!prepareForFlow || !ready) snapshot('device-cleanup', cleanup)
  }
}

async function main() {
  if (
    process.platform !== 'darwin' ||
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted'
  )
    throw new Error('startup_probe_requires_disposable_macos')
  const directory = path.resolve(
    process.env.CC68_HARNESS_DIR ?? '_bmad-output/test-artifacts/story-6-8/runtime'
  )
  const argv = process.argv.slice(2)
  const appPath = probeAppPath(argv)
  const deviceType = startupDeviceType(argv)
  const command = simulatorCommandRecorder(directory)
  const sample = (label) =>
    command(
      `host-${label}`,
      process.execPath,
      ['scripts/ci/native-host-evidence.mjs', 'sample', label, '--platform', 'ios'],
      { fatal: false }
    )
  command('indexing-off', 'sudo', ['mdutil', '-a', '-i', 'off'])
  sample('before-simulator-boot')
  const sdk = command('sdk-version', 'xcrun', [
    '--sdk',
    'iphonesimulator',
    '--show-sdk-version',
  ]).stdout.trim()
  let queried
  try {
    queried = await observedRuntimeQuery({
      directory,
      command,
      observe: preflightObserver(directory),
    })
  } finally {
    command('runtime-image-list', 'xcrun', ['simctl', 'runtime', 'list', '--json'], {
      timeout: 10000,
      fatal: false,
    })
  }
  const available = JSON.parse(queried.stdout).runtimes
  const selectedRuntime = process.env.CC68_IOS_RUNTIME
  const runtime =
    deviceType === SDK27_IPAD_DEVICE_TYPE
      ? selectedIos27Runtime({ runtimes: available })
      : available.findLast(
          (r) =>
            r.platform === 'iOS' &&
            r.isAvailable &&
            (selectedRuntime
              ? r.identifier === selectedRuntime &&
                r.version === process.env.CC68_IOS_RUNTIME_VERSION &&
                r.buildversion === process.env.CC68_IOS_RUNTIME_BUILD
              : r.version === sdk || r.version.startsWith(sdk + '.'))
        )
  if (!runtime) throw new Error('matching_simulator_runtime_required')
  const device = command('create-device', 'xcrun', [
    'simctl',
    'create',
    'cc68-startup-probe',
    deviceType,
    runtime.identifier,
  ]).stdout.trim()
  if (!/^[A-Fa-f0-9-]{36}$/.test(device))
    throw new Error('created_device_identifier_required')
  fs.writeFileSync(path.join(directory, 'owned-startup-device.txt'), device + '\n', {
    mode: 0o600,
  })
  const prepareForFlow = process.argv.includes('--for-native-flow')
  if (prepareForFlow)
    fs.writeFileSync('/tmp/cc68-simulator', device + '\n', { mode: 0o600 })
  fs.writeFileSync(
    path.join(directory, 'native-ios-device.json'),
    JSON.stringify(
      {
        version: 1,
        device,
        deviceType,
        runtime: {
          identifier: runtime.identifier,
          version: runtime.version,
          build: runtime.buildversion,
        },
      },
      null,
      2
    ) + '\n',
    { mode: 0o600 }
  )
  let afterBoot = () => undefined
  try {
    afterBoot = seedOwnedSiriPreferences({
      device,
      deviceType,
      directory,
      runtime,
      command,
    })
  } catch (error) {
    console.log(
      JSON.stringify({
        siriPreferenceFailure: {
          errorCode: error.code ?? null,
          errorMessage: error.message,
        },
      })
    )
  }
  await finishOwnedStartup({
    device,
    command,
    sample,
    prepareForFlow,
    afterBoot,
    cleanup: () => cleanupOwnedDevice(device, directory, command),
    appPath,
  })
  if (selectedRuntime && prepareForFlow) {
    try {
      const evidence = bootedDeviceEvidence({
        device,
        deviceType,
        run: (binary, args) => command('verify-sdk27-environment', binary, args).stdout,
      })
      console.log(JSON.stringify({ iosEnvironment: evidence }))
    } catch (error) {
      cleanupOwnedDevice(device, directory, command)
      throw error
    }
  }
  console.log(
    JSON.stringify({
      startupProbe: 'settled',
      firstFlow: prepareForFlow
        ? 'ready_for_native_first_flow'
        : 'not_started_startup_only_probe',
    })
  )
}
if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
)
  // An uncaught rejection ends the process before the queued command rows reach the log's pipe, so
  // the failed boot's own record was missing from every timed out job.
  await main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
