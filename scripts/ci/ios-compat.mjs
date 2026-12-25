#!/usr/bin/env node
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
//
// The two Release app proofs of ios-native-jobs.yml:
//
//   latest-launch  in ios-app-build, on the production Release simulator app: boots an iPhone on
//                the selected iOS 27 runtime, installs and launches the app, requires its first
//                screen (the tabs, sign-in or the guest preview) and the app still running after
//                it. No device proof covers the iOS 16.4 floor: Apple no longer offers that
//                simulator (run 51720795552), so on 2026-12-25 the owner chose the latest iOS
//                alone. scripts/lib/ios-deployment-floor.mjs still checks the declared floor.
//   watch-sync   pairs a watchOS simulator with the job's iPhone, installs the Release app again
//                and its embedded watch app on the paired watch, opens Home on the
//                phone, and requires the payload the phone sends over WatchConnectivity
//                (WidgetSharedModule.updateApplicationContext) in the watch app's App Group
//                defaults (WatchConnectivityManager persists it under widgetPayload).
//
//   node scripts/ci/ios-compat.mjs latest-launch --app <Release .app> --app-id <bundle id> --out <dir>
//   node scripts/ci/ios-compat.mjs watch-sync --device <iPhone udid> --app <Release .app> --out <dir>
//
// Each writes <out>/ios-<command>.json and exits nonzero unless its proof passed.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { readInfoPlist } from './ios-release-local-network.mjs'
import { simulatorCommandRecorder } from './native-ios-command-evidence.mjs'
import {
  BOOT_TIMEOUT_MS,
  HOST_LOAD_POLICY,
  settleHostLoad,
} from './native-ios-startup-probe.mjs'
import { settleSimulator } from './story65-native-journeys.mjs'
import {
  bootedDeviceEvidence,
  latestIos27,
  SDK27_DEVICE_TYPE,
} from './ios-sdk27-environment.mjs'

export const APP_ID = 'com.couturecast.story68'
export const WATCH_APP_ID = `${APP_ID}.watchapp`
export const WATCH_GROUP = 'group.com.couturecast.app.watch'
export const PAYLOAD_KEY = 'widgetPayload'
// A first iOS 27 boot (10 minutes), the host settling after it (5) and the launch itself, whose
// slowest passing run took 14 minutes in all. The CI step keeps two more minutes for the exact
// device's cleanup and the JSON report.
export const LAUNCH_TIMEOUT = 33 * 60 * 1000

/** The newest available watchOS runtime, or null. */
export function newestWatchRuntime(list) {
  const watch = (list?.runtimes ?? []).filter(
    (runtime) =>
      runtime.isAvailable &&
      (runtime.platform === 'watchOS' || String(runtime.identifier).includes('.watchOS-'))
  )
  const key = (runtime) => String(runtime.version).split('.').map(Number)
  watch.sort((a, b) => {
    const [x, y] = [key(a), key(b)]
    for (let i = 0; i < Math.max(x.length, y.length); i += 1)
      if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0)
    return 0
  })
  return watch[0] ?? null
}

/** The first device type a runtime supports whose product family is `family`. */
export function deviceTypeFor(runtime, family) {
  return (
    (runtime?.supportedDeviceTypes ?? []).find(
      (type) => type.productFamily === family || String(type.name).startsWith(family)
    ) ?? null
  )
}

/** Whether a synced widget payload is a non-empty JSON object. */
export function syncedPayload(text) {
  try {
    const value = JSON.parse(String(text ?? '').trim())
    return (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).length > 0
    )
  } catch {
    return false
  }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
function runResult(binary, args, { timeout = 180_000 } = {}) {
  return spawnSync(binary, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout,
    killSignal: 'SIGKILL',
  })
}
function assertSuccess(binary, args, result) {
  if (result.status !== 0 || result.error)
    throw new Error(
      `ios_compat_command_failed:${path.basename(binary)} ${args.slice(0, 3).join(' ')}:${result.status ?? result.error?.code}:${`${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim().slice(-400)}`
    )
}
function run(binary, args, { timeout, tolerate = false } = {}) {
  const result = runResult(binary, args, { timeout })
  if (!tolerate) assertSuccess(binary, args, result)
  return result.stdout ?? ''
}
const simctl = (...args) => run('xcrun', ['simctl', ...args])
const runtimes = () => JSON.parse(simctl('list', 'runtimes', '--json'))
const pause = (ms) => spawnSync('sleep', [String(ms / 1000)])
const maestroBinary = fs.existsSync(path.join(os.homedir(), '.maestro/bin/maestro'))
  ? path.join(os.homedir(), '.maestro/bin/maestro')
  : 'maestro'
function flow(name, device, out, appId, timeout) {
  run(
    maestroBinary,
    [
      '--device',
      device,
      'test',
      '--debug-output',
      path.join(out, 'maestro', `${name}-${device}`),
      '-e',
      `MAESTRO_APP_ID=${appId}`,
      path.join(root, `maestro/ios-compat/${name}.yaml`),
    ],
    { timeout }
  )
}
const appRunning = (listing, appId) =>
  listing
    .split('\n')
    .some(
      (line) => line.includes(`UIKitApplication:${appId}`) && /^\d+\s/.test(line.trim())
    )

function home(device, out) {
  run(
    maestroBinary,
    [
      '--device',
      device,
      'test',
      '--debug-output',
      path.join(out, 'maestro', `home-${device}`),
      '-e',
      `MAESTRO_APP_ID=${APP_ID}`,
      path.join(root, 'maestro/ios-compat/home.yaml'),
    ],
    { timeout: 420_000 }
  )
}

export function pairAlreadyActive(result) {
  return (
    result.status === 37 &&
    /(^|\n)This pair is already active\.($|\r?\n)/.test(
      `${result.stdout ?? ''}\n${result.stderr ?? ''}`
    )
  )
}

/**
 * The class iOS starts the app's window scene with. The Expo SDK 58 template declares
 * `$(PRODUCT_MODULE_NAME).SceneDelegate`, a subclass of ExpoAppSceneDelegate, which the build
 * resolves to the app's own module; any other name is a scene the app does not implement.
 */
export function sceneDelegateOf(plist) {
  const module = plist?.CFBundleExecutable
  const name = `${module}.SceneDelegate`
  const scenes =
    plist?.UIApplicationSceneManifest?.UISceneConfigurations
      ?.UIWindowSceneSessionRoleApplication
  if (
    !module ||
    !scenes?.some(({ UISceneDelegateClassName }) => UISceneDelegateClassName === name)
  )
    throw new Error('ios_compat_scene_support_required')
  return name
}

/**
 * Stops the booted simulator's widgets and background services, then waits for the host load. Without
 * the first part the load rose through the whole wait (proof run 51795789064). The raw command
 * output stays in a private directory, outside the uploaded evidence. `remaining` caps every command
 * and the wait at the time left before the launch deadline.
 */
export function quietAndSettle(
  device,
  {
    remaining = (limit) => limit,
    recorder = simulatorCommandRecorder,
    settle = settleHostLoad,
    ...options
  } = {}
) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ios-launch-'))
  const record = recorder(directory)
  return settleSimulator(device, {
    execute: (operation, binary, args, { timeout = 60_000, ...rest } = {}) =>
      record(operation, binary, args, { ...rest, timeout: remaining(timeout) }),
    settle: () =>
      settle({
        policy: {
          ...HOST_LOAD_POLICY,
          maxWaitSeconds: remaining(HOST_LOAD_POLICY.maxWaitSeconds * 1000) / 1000,
        },
      }),
    ...options,
  })
}

/**
 * `io` replaces the commands and the host wait in tests. The host settles before anything is asked
 * of the booted simulator: right after a boot, `xcodebuild -version` itself passed its three
 * minutes and failed the nightlies 49672624197 and 51772314302.
 */
export async function launchRelease(
  { app, appId, out, report },
  {
    run: execute = run,
    settle = quietAndSettle,
    evidence = bootedDeviceEvidence,
    openFirstScreen = flow,
    wait = pause,
    listRuntimes = runtimes,
    plist = readInfoPlist,
  } = {}
) {
  const deadline = Date.now() + LAUNCH_TIMEOUT
  const remaining = (limit) => {
    const budget = deadline - Date.now()
    if (budget <= 0) throw new Error('ios_launch_deadline')
    return Math.min(limit, budget)
  }
  const sim = (args, limit = 180_000) =>
    execute('xcrun', ['simctl', ...args], { timeout: remaining(limit) })
  report.xcode = execute('xcodebuild', ['-version']).trim().split('\n').join(' ')
  report.sceneDelegate = sceneDelegateOf(plist(app))
  const runtime = latestIos27(listRuntimes())
  if (runtime.identifier !== process.env.CC68_IOS_RUNTIME)
    throw new Error('ios_sdk27_selected_environment_changed')
  report.runtime = {
    identifier: runtime.identifier,
    version: runtime.version,
    build: runtime.buildversion,
  }
  const device = sim([
    'create',
    `cc615-ios-${runtime.version}`,
    SDK27_DEVICE_TYPE,
    runtime.identifier,
  ]).trim()
  report.device = { udid: device, type: SDK27_DEVICE_TYPE }
  try {
    sim(['boot', device])
    sim(['bootstatus', device, '-b'], BOOT_TIMEOUT_MS)
    report.hostLoad = await settle(device, { remaining })
    report.environment = evidence({
      device,
      run: (binary, args) => execute(binary, args, { timeout: remaining(180_000) }),
    })
    sim(['install', device, app])
    sim(['launch', device, appId])
    openFirstScreen('first-screen', device, out, appId, remaining(420_000))
    if (remaining(15_000) < 15_000) throw new Error('ios_launch_deadline')
    wait(15_000)
    if (!appRunning(sim(['spawn', device, 'launchctl', 'list']), appId))
      throw new Error(
        `ios_app_exited: ${appId} stopped after its first screen on iOS ${runtime.version}`
      )
    report.firstScreen = true
  } finally {
    execute('xcrun', ['simctl', 'shutdown', device], {
      tolerate: true,
      timeout: 10_000,
    })
    execute('xcrun', ['simctl', 'delete', device], { tolerate: true, timeout: 10_000 })
  }
}

function activatePair(pair) {
  const args = ['simctl', 'pair_activate', pair]
  const activation = runResult('xcrun', args)
  if (!pairAlreadyActive(activation)) assertSuccess('xcrun', args, activation)
  return { id: pair, activated: true }
}

/** The watch app the build embedded in the iPhone app, in the folder an iPhone delivers it from. */
export function embeddedWatchApp(app) {
  const directory = path.join(app, 'Watch')
  const found = fs.existsSync(directory)
    ? fs.readdirSync(directory).filter((name) => name.endsWith('.app'))
    : []
  if (found.length !== 1)
    throw new Error(
      `watch_app_not_embedded: ${found.length} watch apps in the iPhone app`
    )
  return path.join(directory, found[0])
}

function watchSync({ app, out, device, report }) {
  const watchApp = embeddedWatchApp(app)
  const watchRuntime = newestWatchRuntime(runtimes())
  if (!watchRuntime)
    throw new Error('watch_runtime_unavailable: the runner has no watchOS runtime')
  const type = deviceTypeFor(watchRuntime, 'Apple Watch')
  if (!type) throw new Error(`watch_device_type_missing: ${watchRuntime.identifier}`)
  const watch = simctl(
    'create',
    'cc615d-watch',
    type.identifier,
    watchRuntime.identifier
  ).trim()
  report.watch = { udid: watch, type: type.name, runtime: watchRuntime.version }
  let pair
  try {
    pair = simctl('pair', watch, device).trim()
    simctl('boot', watch)
    simctl('bootstatus', watch, '-b')
    report.pair = activatePair(pair)
    // An iPhone hands its embedded watch app to the paired watch. Simulators do not: the watch app
    // was still missing after two minutes in every run up to 51797135958. Xcode installs it on the
    // watch itself, and so does this.
    simctl('install', device, app)
    simctl('install', watch, watchApp)
    report.watchAppInstalled = simctl('listapps', watch).includes(WATCH_APP_ID)
    if (!report.watchAppInstalled)
      throw new Error(`watch_app_not_installed: ${WATCH_APP_ID} not on the paired watch`)
    simctl('launch', watch, WATCH_APP_ID)
    run('xcrun', ['simctl', 'terminate', device, APP_ID], { tolerate: true })
    simctl('launch', device, APP_ID)
    home(device, out)
    let synced = false
    for (let waited = 0; waited <= 180_000 && !synced; waited += 5_000) {
      const group = run(
        'xcrun',
        ['simctl', 'get_app_container', watch, WATCH_APP_ID, WATCH_GROUP],
        {
          tolerate: true,
        }
      ).trim()
      const plist =
        group && path.join(group, 'Library/Preferences', `${WATCH_GROUP}.plist`)
      if (plist && fs.existsSync(plist))
        synced = syncedPayload(
          run('plutil', ['-extract', PAYLOAD_KEY, 'raw', '-o', '-', plist], {
            tolerate: true,
          })
        )
      if (!synced) pause(5_000)
    }
    report.synced = synced
    if (!synced)
      throw new Error(
        `watch_sync_missing: no ${PAYLOAD_KEY} in ${WATCH_GROUP} after 180 s`
      )
  } finally {
    if (pair) run('xcrun', ['simctl', 'unpair', pair], { tolerate: true })
    run('xcrun', ['simctl', 'shutdown', watch], { tolerate: true })
    run('xcrun', ['simctl', 'delete', watch], { tolerate: true })
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const argv = process.argv.slice(2)
  const option = (name) => {
    const at = argv.indexOf(`--${name}`)
    return at < 0 ? undefined : argv[at + 1]
  }
  const command = argv[0]
  const app = option('app') && path.resolve(option('app'))
  const out = option('out') && path.resolve(option('out'))
  if (!['latest-launch', 'watch-sync'].includes(command) || !app || !out)
    throw new Error(
      'usage: latest-launch|watch-sync --app <Release .app> --out <dir> [--device <udid>]'
    )
  fs.mkdirSync(out, { recursive: true, mode: 0o700 })
  const report = { command, pass: false }
  try {
    if (command !== 'watch-sync')
      await launchRelease({
        app,
        appId: option('app-id') ?? APP_ID,
        out,
        report,
      })
    else {
      const device = option('device')
      if (!device) throw new Error('watch-sync needs --device <iPhone udid>')
      watchSync({ app, out, device, report })
    }
    report.pass = true
  } catch (error) {
    report.error = error.message.slice(0, 900)
    process.exitCode = 1
  } finally {
    fs.writeFileSync(
      path.join(out, `ios-${command}.json`),
      `${JSON.stringify(report, null, 2)}\n`,
      {
        mode: 0o600,
      }
    )
    console.log(JSON.stringify(report))
  }
}
