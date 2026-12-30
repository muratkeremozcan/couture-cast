#!/usr/bin/env node
/** One disposable hosted VM diagnoses startup tuning and the mandatory settle gate. */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BOOT_TIMEOUT_MS,
  HOST_LOAD_POLICY,
  INSTALL_CLIENT_TIMEOUT_MS,
  settleHostLoad,
} from './native-ios-host-load.mjs'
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

export { BOOT_TIMEOUT_MS, HOST_LOAD_POLICY, INSTALL_CLIENT_TIMEOUT_MS, settleHostLoad }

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
