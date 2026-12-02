#!/usr/bin/env node
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC2 (spec-6-15 D4 "Minimum iOS 16.4", CX-08; decision 5; review H1): the two device
// proofs the iOS floor move needs, run in ios-native-jobs.yml's ios-upgrade job on this head's
// Release test build (scripts/ci/upgrade-builds.mjs ios-d13):
//
//   min-launch   in ios-app-build, on the production Release simulator app: installs the iOS
//                16.4 simulator runtime (xcodebuild -downloadPlatform) when the runner lacks it,
//                boots an iPhone on it, installs and launches the app, requires its first screen
//                (the tabs, sign-in or the guest preview) and the app still running after it.
//                When Xcode cannot install or boot a 16.4 runtime the step fails naming that cause
//                and the runtimes it has; a 26.x launch never stands in for it.
//   watch-sync   pairs a watchOS simulator with the job's iPhone, installs the Release app again
//                (which installs its embedded watch app on the paired watch), opens Home on the
//                phone, and requires the payload the phone sends over WatchConnectivity
//                (WidgetSharedModule.updateApplicationContext) in the watch app's App Group
//                defaults (WatchConnectivityManager persists it under widgetPayload).
//
//   node scripts/ci/ios-compat.mjs min-launch --app <Release .app> --app-id <bundle id> --out <dir>
//   node scripts/ci/ios-compat.mjs watch-sync --device <iPhone udid> --app <Release .app> --out <dir>
//
// Each writes <out>/ios-<command>.json and exits nonzero unless its proof passed.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL, fileURLToPath } from 'node:url'

export const MIN_IOS = '16.4'
export const APP_ID = 'com.couturecast.story68'
export const WATCH_APP_ID = `${APP_ID}.watchapp`
export const WATCH_GROUP = 'group.com.couturecast.app.watch'
export const PAYLOAD_KEY = 'widgetPayload'

/** The available iOS runtime of exactly `version` (16.4 matches 16.4 and 16.4.x), or null. */
export function runtimeFor(list, version, platform = 'iOS') {
  const runtimes = (list?.runtimes ?? []).filter(
    (runtime) =>
      runtime.isAvailable &&
      (runtime.platform === platform ||
        String(runtime.identifier).includes(`.${platform}-`)) &&
      (runtime.version === version || String(runtime.version).startsWith(`${version}.`))
  )
  return runtimes[0] ?? null
}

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
function run(binary, args, { timeout = 180_000, tolerate = false } = {}) {
  const result = spawnSync(binary, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout,
    killSignal: 'SIGKILL',
  })
  if (!tolerate && (result.status !== 0 || result.error))
    throw new Error(
      `ios_compat_command_failed:${path.basename(binary)} ${args.slice(0, 3).join(' ')}:${result.status ?? result.error?.code}:${`${result.stdout}\n${result.stderr}`.trim().slice(-400)}`
    )
  return result.stdout ?? ''
}
const simctl = (...args) => run('xcrun', ['simctl', ...args])
const runtimes = () => JSON.parse(simctl('list', 'runtimes', '--json'))
const pause = (ms) => spawnSync('sleep', [String(ms / 1000)])
const maestroBinary = fs.existsSync(path.join(os.homedir(), '.maestro/bin/maestro'))
  ? path.join(os.homedir(), '.maestro/bin/maestro')
  : 'maestro'
function flow(name, device, out, appId) {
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
    { timeout: 420_000 }
  )
}
const appRunning = (device, appId) =>
  run('xcrun', ['simctl', 'spawn', device, 'launchctl', 'list'], { tolerate: true })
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

function minLaunch({ app, appId, out, report }) {
  const xcode = run('xcodebuild', ['-version']).trim().split('\n').join(' ')
  report.xcode = xcode
  let runtime = runtimeFor(runtimes(), MIN_IOS)
  if (!runtime) {
    const download = spawnSync(
      'xcodebuild',
      ['-downloadPlatform', 'iOS', '-buildVersion', MIN_IOS],
      { encoding: 'utf8', timeout: 45 * 60 * 1000, killSignal: 'SIGKILL' }
    )
    report.download = {
      status: download.status,
      tail: `${download.stdout}\n${download.stderr}`.trim().slice(-600),
    }
    runtime = runtimeFor(runtimes(), MIN_IOS)
  }
  if (!runtime) {
    const have = (runtimes().runtimes ?? [])
      .filter((entry) => entry.isAvailable)
      .map((entry) => `${entry.platform ?? entry.identifier} ${entry.version}`)
    throw new Error(
      `ios_min_runtime_unavailable: ${xcode} could not install an iOS ${MIN_IOS} simulator runtime; available: ${have.join(', ')}`
    )
  }
  report.runtime = {
    identifier: runtime.identifier,
    version: runtime.version,
    build: runtime.buildversion,
  }
  const type = deviceTypeFor(runtime, 'iPhone')
  if (!type)
    throw new Error(
      `ios_min_device_type_missing: no iPhone type for ${runtime.identifier}`
    )
  const device = simctl(
    'create',
    `cc615c-ios-${MIN_IOS}`,
    type.identifier,
    runtime.identifier
  ).trim()
  report.device = { udid: device, type: type.name }
  try {
    simctl('boot', device)
    simctl('bootstatus', device, '-b')
    simctl('install', device, app)
    simctl('launch', device, appId)
    flow('first-screen', device, out, appId)
    pause(15_000)
    if (!appRunning(device, appId))
      throw new Error(
        `ios_min_app_exited: ${appId} stopped after its first screen on iOS ${MIN_IOS}`
      )
    report.firstScreen = true
  } finally {
    run('xcrun', ['simctl', 'shutdown', device], { tolerate: true })
    run('xcrun', ['simctl', 'delete', device], { tolerate: true })
  }
}

function watchSync({ app, out, device, report }) {
  const watchRuntime = newestWatchRuntime(runtimes())
  if (!watchRuntime)
    throw new Error('watch_runtime_unavailable: the runner has no watchOS runtime')
  const type = deviceTypeFor(watchRuntime, 'Apple Watch')
  if (!type) throw new Error(`watch_device_type_missing: ${watchRuntime.identifier}`)
  const watch = simctl(
    'create',
    'cc615c-watch',
    type.identifier,
    watchRuntime.identifier
  ).trim()
  report.watch = { udid: watch, type: type.name, runtime: watchRuntime.version }
  try {
    const pair = simctl('pair', watch, device).trim()
    simctl('boot', watch)
    simctl('pair_activate', pair)
    // Installing the iOS app installs its embedded watch app on the paired watch.
    simctl('install', device, app)
    let installed = false
    for (let waited = 0; waited <= 120_000 && !installed; waited += 5_000) {
      installed = simctl('listapps', watch).includes(WATCH_APP_ID)
      if (!installed) pause(5_000)
    }
    report.watchAppInstalled = installed
    if (!installed)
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
  if (!['min-launch', 'watch-sync'].includes(command) || !app || !out)
    throw new Error(
      'usage: min-launch|watch-sync --app <Release .app> --out <dir> [--device <udid>]'
    )
  fs.mkdirSync(out, { recursive: true, mode: 0o700 })
  const report = { command, minIos: MIN_IOS, pass: false }
  try {
    if (command === 'min-launch')
      minLaunch({ app, appId: option('app-id') ?? APP_ID, out, report })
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
