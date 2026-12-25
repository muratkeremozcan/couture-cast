#!/usr/bin/env node
// Learning path Step 121: Expo SDK 57 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-121-expo-sdk-57-upgrade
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
import { spawn, spawnSync } from 'node:child_process'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { readInfoPlist } from './ios-release-local-network.mjs'
import {
  bootedDeviceEvidence,
  latestIos27,
  SDK27_DEVICE_TYPE,
} from './ios-sdk27-environment.mjs'

export const MIN_IOS = '16.4'
export const APP_ID = 'com.couturecast.story68'
export const WATCH_APP_ID = `${APP_ID}.watchapp`
export const WATCH_GROUP = 'group.com.couturecast.app.watch'
export const PAYLOAD_KEY = 'widgetPayload'
const DOWNLOAD_TIMEOUT = 55 * 60 * 1000
const DOWNLOAD_STALL_MS = 7 * 60 * 1000
const DOWNLOAD_ATTEMPTS = 3
const IMPORT_TIMEOUT = 10 * 60 * 1000
// The CI step has 80 minutes. Leave 20 minutes for the simulator proof and two
// further minutes for exact-device cleanup and the final JSON report.
const MIN_LAUNCH_TIMEOUT = 78 * 60 * 1000
const LAUNCH_RESERVED = 20 * 60 * 1000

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

// Xcode 26 delivers 16.4 as a universal disk image. Exporting separately keeps
// download diagnostics separate from CoreSimulator import and avoids a subprocess
// buffer limit while xcodebuild emits progress for the 6.18 GB download.
export function minRuntimeDownloadArgs(directory) {
  return [
    '-downloadPlatform',
    'iOS',
    '-buildVersion',
    MIN_IOS,
    '-architectureVariant',
    'universal',
    '-exportPath',
    directory,
  ]
}

export function exportedRuntime(directory) {
  const matches = fs
    .readdirSync(directory, { withFileTypes: true })
    .filter(
      (entry) =>
        (entry.isFile() && entry.name.endsWith('.dmg')) ||
        (entry.isDirectory() && entry.name.endsWith('.exportedBundle'))
    )
  if (matches.length !== 1)
    throw new Error(`ios_min_runtime_image_count:${matches.length}`)
  return path.join(directory, matches[0].name)
}

function downloadRuntime(
  directory,
  deadline,
  { spawnDownload = spawn, stallMs = DOWNLOAD_STALL_MS, pollMs = 5000 } = {}
) {
  return new Promise((resolve) => {
    const child = spawnDownload('xcodebuild', minRuntimeDownloadArgs(directory), {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let tail = ''
    let greatestPercent = -1
    let lastProgress = Date.now()
    let error
    for (const stream of [child.stdout, child.stderr]) {
      let pending = ''
      stream.setEncoding('utf8')
      stream.on('data', (chunk) => {
        tail = (tail + chunk).slice(-600)
        const lines = (pending + chunk).split(/[\r\n]/)
        pending = lines.pop().slice(-600)
        for (const line of lines) {
          const percent = /Downloading.*?(\d+(?:\.\d+)?)%/.exec(line)
          if (percent && Number(percent[1]) > greatestPercent) {
            greatestPercent = Number(percent[1])
            lastProgress = Date.now()
          }
        }
      })
    }
    const monitor = setInterval(() => {
      const now = Date.now()
      if (error || (now < deadline && now - lastProgress < stallMs)) return
      error = now >= deadline ? 'download_deadline' : 'download_stalled'
      child.kill('SIGKILL')
      child.stdout.destroy()
      child.stderr.destroy()
    }, pollMs)
    child.once('error', (failure) => {
      error = failure.code
    })
    child.once('close', (status) => {
      clearInterval(monitor)
      resolve({ status, error, tail: tail.trim() })
    })
  })
}

export async function installMinRuntime(
  report,
  setupDeadline,
  { runImport = runResult, ...downloadOptions } = {}
) {
  const deadline = Math.min(Date.now() + DOWNLOAD_TIMEOUT, setupDeadline)
  report.download = []
  for (
    let attempt = 0;
    attempt < DOWNLOAD_ATTEMPTS && Date.now() < deadline;
    attempt += 1
  ) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ios-16-4-'))
    try {
      const result = await downloadRuntime(directory, deadline, downloadOptions)
      report.download.push(result)
      if (result.status !== 0 || result.error) continue
      const timeout = Math.min(IMPORT_TIMEOUT, setupDeadline - Date.now())
      if (timeout <= 0) throw new Error('ios_min_runtime_setup_deadline')
      const args = ['-importPlatform', exportedRuntime(directory)]
      const imported = runImport('xcodebuild', args, { timeout })
      report.import = {
        status: imported.status,
        error: imported.error?.code,
        tail: `${imported.stdout ?? ''}\n${imported.stderr ?? ''}`.trim().slice(-600),
      }
      assertSuccess('xcodebuild', args, imported)
      return
    } finally {
      fs.rmSync(directory, { recursive: true, force: true })
    }
  }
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

async function launchRelease({ app, appId, out, report, latest }) {
  const deadline = Date.now() + MIN_LAUNCH_TIMEOUT
  const remaining = (limit) => {
    const budget = deadline - Date.now()
    if (budget <= 0) throw new Error('ios_min_launch_deadline')
    return Math.min(limit, budget)
  }
  const sim = (...args) =>
    run('xcrun', ['simctl', ...args], { timeout: remaining(180_000) })
  const xcode = run('xcodebuild', ['-version']).trim().split('\n').join(' ')
  report.xcode = xcode
  if (!latest && !/^Xcode 26\./.test(xcode))
    throw new Error(`ios_compat_xcode_26_required:${xcode}`)
  report.sceneDelegate = sceneDelegateOf(readInfoPlist(app))
  let runtime = latest ? latestIos27(runtimes()) : runtimeFor(runtimes(), MIN_IOS)
  if (latest && runtime.identifier !== process.env.CC68_IOS_RUNTIME)
    throw new Error('ios_sdk27_selected_environment_changed')
  if (!runtime) {
    await installMinRuntime(report, deadline - LAUNCH_RESERVED)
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
  const type = latest
    ? { name: SDK27_DEVICE_TYPE, identifier: SDK27_DEVICE_TYPE }
    : deviceTypeFor(runtime, 'iPhone')
  if (!type)
    throw new Error(
      `ios_min_device_type_missing: no iPhone type for ${runtime.identifier}`
    )
  const device = sim(
    'create',
    `cc615-ios-${runtime.version}`,
    type.identifier,
    runtime.identifier
  ).trim()
  report.device = { udid: device, type: type.name }
  try {
    sim('boot', device)
    sim('bootstatus', device, '-b')
    if (latest) report.environment = bootedDeviceEvidence({ device, run })
    sim('install', device, app)
    sim('launch', device, appId)
    flow('first-screen', device, out, appId, remaining(420_000))
    if (remaining(15_000) < 15_000) throw new Error('ios_min_launch_deadline')
    pause(15_000)
    if (!appRunning(sim('spawn', device, 'launchctl', 'list'), appId))
      throw new Error(
        `ios_min_app_exited: ${appId} stopped after its first screen on iOS ${runtime.version}`
      )
    report.firstScreen = true
  } finally {
    run('xcrun', ['simctl', 'shutdown', device], { tolerate: true, timeout: 10_000 })
    run('xcrun', ['simctl', 'delete', device], { tolerate: true, timeout: 10_000 })
  }
}

function activatePair(pair) {
  const args = ['simctl', 'pair_activate', pair]
  const activation = runResult('xcrun', args)
  if (!pairAlreadyActive(activation)) assertSuccess('xcrun', args, activation)
  return { id: pair, activated: true }
}

function watchSync({ app, out, device, report }) {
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
  if (!['min-launch', 'latest-launch', 'watch-sync'].includes(command) || !app || !out)
    throw new Error(
      'usage: min-launch|latest-launch|watch-sync --app <Release .app> --out <dir> [--device <udid>]'
    )
  fs.mkdirSync(out, { recursive: true, mode: 0o700 })
  const report = { command, minIos: MIN_IOS, pass: false }
  try {
    if (command !== 'watch-sync')
      await launchRelease({
        app,
        appId: option('app-id') ?? APP_ID,
        out,
        report,
        latest: command === 'latest-launch',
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
