#!/usr/bin/env node
// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15b review finding 7 (spec-6-15 D13, CX-09): the installed-predecessor upgrade on one
// device. The previous step's Release build (from the base commit, scripts/ci/upgrade-base.mjs)
// is installed and used, then this head's Release build is installed over it under the same
// certificate, with no uninstall and no data clear, and what the member had must still be there
// (scripts/lib/upgrade-retention.mjs decides). The steps follow the Story 6.8 harness
// (scripts/run-story68-native.mjs, whose open and signin commands this calls) and the share-card
// Release font lane:
//
//   node scripts/run-upgrade-journey.mjs --platform android|ios --device <serial|udid> \
//     --base <apk|app> --head <apk|app> --out <dir> [--base-debug <apk>] [--locale fr-FR] \
//     [--harness <Story 6.8 runtime dir>]
//
// Android: the base debug client (pinned test key) signs in on the base Metro, the base Release
// build goes over it and keeps the session (a fresh Release sign-in timed out in two of three
// runs), then on that Release build the member picks a language and the dark appearance, opens
// Home (the ritual cache). Reopen the base with the API paused to prove the cache persisted, then
// sample its WorkManager registration. Install the head in place and compare the package times
// and the job identities before launching it.
// iOS simulator: the base Release build is installed, launched and signed in directly, as
// ios-live-font does; the simulator registers no background task (R2-01), so it checks the scene
// (back from the background) and a deep link instead.
// Both then check, on the head build: Home with the API paused (only the cache can answer), the
// member's notification controls (the session), the selected language and the dark appearance.
// From SDK 56 (Story 6.15c T10, spec-6-15 D13 Step 2) both also save a real share card on the head
// build: the outfit composer saves its PNG, and exactly one new library image must hash to the
// approved card (the Story 6.8 harness snapshot and extract commands). On the iOS simulator the
// base build holds the add-only Photos grant with read access denied; the grant must survive the
// update, the save must land with no prompt, and once add-only access is revoked the next Save
// must show the permanent-denial message and add nothing. Android 13 and later save to MediaStore
// with no permission at all, so the Android leg has no denied state to carry.
// The report goes to <out>/upgrade-report.json; the run exits nonzero unless every item passed.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setImmediate as yieldToSignals } from 'node:timers/promises'
import { androidAdbBinary } from './lib/android-adb-binary.mjs'
import { markIosContainer } from './lib/ios-container-marker.mjs'
import { DRIVER_HOST_PORT_ARG } from './lib/maestro-android-driver-session.mjs'
import { createSyncMaestro } from './lib/maestro-driver-sync.mjs'
import { createIosDriverPortIo } from './lib/maestro-ios-driver-port.mjs'
import {
  HOLD_FILE,
  HOLD_SIGNAL,
  RELEASE_SIGNAL,
  holdConfirmed,
} from './lib/story68-api-hold.mjs'
import { upgradeFailureScreen } from './lib/upgrade-failure-screen.mjs'
import {
  androidBroadcastClock,
  androidRitualCachePublication,
  androidUpdatedInPlace,
  backgroundTaskRetained,
  iosContainerRetained,
  iosDiagnosticListenerOwned,
  iosDarkRadioContextVerified,
  iosPhotoAccess,
  iosUpgradeDisplayWitness,
  retentionVerdict,
  scheduledJobEntries,
  scheduledJobs,
  upgradeFlowEnv,
} from './lib/upgrade-retention.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`)
  return at < 0 ? fallback : argv[at + 1]
}
const platform = option('platform')
const device = option('device')
const locale = option('locale', 'fr-FR')
const appId = 'com.couturecast.story68'
const scheme = 'couturecast-story68'
const harnessDir = path.resolve(
  option(
    'harness',
    process.env.CC68_HARNESS_DIR ?? '_bmad-output/test-artifacts/story-6-8/runtime'
  )
)
const artifact = (name) => option(name) && path.resolve(option(name))
const base = artifact('base')
const head = artifact('head')
const baseDebug = artifact('base-debug')
if (!['android', 'ios'].includes(platform) || !device || !base || !head || !option('out'))
  throw new Error(
    'usage: --platform android|ios --device <id> --base <apk|app> --head <apk|app> --out <dir>'
  )
if (platform === 'android' && !baseDebug)
  throw new Error('upgrade_base_debug_required: --base-debug <apk>')
const out = path.resolve(option('out'))
fs.mkdirSync(out, { recursive: true, mode: 0o700 })

const adbBinary = androidAdbBinary()
function run(binary, args, { timeout = 180_000, tolerate = false } = {}) {
  const result = spawnSync(binary, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout,
    killSignal: 'SIGKILL',
  })
  if (!tolerate && (result.status !== 0 || result.error)) {
    const tail = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim().slice(-600)
    const error = new Error(
      `upgrade_command_failed:${path.basename(binary)} ${args.slice(0, 3).join(' ')}:${result.status ?? result.error?.code}:${tail}`
    )
    Object.defineProperty(error, 'output', {
      value: `${result.stdout}\n${result.stderr}`,
    })
    throw error
  }
  return result.stdout ?? ''
}
const adb = (...args) => run(adbBinary, ['-s', device, ...args])
const simctl = (...args) => run('xcrun', ['simctl', ...args])
const maestroBinary = path.join(os.homedir(), '.maestro/bin/maestro')
const maestroRun = createSyncMaestro({
  platform,
  device,
  adb: (args) => run(adbBinary, ['-s', device, ...args]),
  maestro: (args, options) => {
    const output = run(
      fs.existsSync(maestroBinary) ? maestroBinary : 'maestro',
      args,
      options
    )
    options?.onDriverReady?.(args)
    return output
  },
})
const catalog = (name) =>
  JSON.parse(
    fs.readFileSync(path.join(root, `apps/mobile/assets/locales/${name}.json`), 'utf8')
  )
const flowEnv = upgradeFlowEnv({ locale, appId, platform, catalog })

/**
 * One Maestro flow. Its output shows a signed-in member, so it stays in the private harness
 * directory; the report takes only closed values from it (failedScreen).
 */
function flow(name, suite = 'upgrade') {
  const output = path.join(harnessDir, 'upgrade-maestro', `${Date.now()}-${name}`)
  fs.mkdirSync(output, { recursive: true, mode: 0o700 })
  maestroRun(
    [
      '--device',
      device,
      'test',
      '--test-output-dir',
      output,
      '--debug-output',
      output,
      '--flatten-debug-output',
      ...Object.entries(flowEnv).flatMap(([key, value]) => ['-e', `${key}=${value}`]),
      path.join(root, 'maestro', suite, `${name}.yaml`),
    ],
    { timeout: 420_000 }
  )
}

/** A Story 6.8 harness command (open, signin, flow, snapshot, extract) on this device and runtime. */
const harness = (command, ...extra) =>
  run(
    process.execPath,
    [
      'scripts/run-story68-native.mjs',
      command,
      '--platform',
      platform,
      '--device',
      device,
      '--harness',
      harnessDir,
      ...extra,
    ],
    { timeout: 900_000 }
  )
/** A Story 6.8 share-card flow, with the strings of the language the member picked. */
const shareFlow = (name) => harness('flow', '--flow', name, '--locale', locale)

/** The iOS simulator's Photos grants for the app, from its TCC database. */
function iosPhotoGrants() {
  const devices = JSON.parse(simctl('list', 'devices', '--json'))
  const selected = Object.values(devices.devices)
    .flat()
    .find((entry) => entry.udid === device)
  if (!selected) throw new Error('upgrade_simulator_not_found')
  return iosPhotoAccess(
    run('python3', [
      '-c',
      'import sqlite3,json,sys; c=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True); r=dict(c.execute("select service,auth_value from access where client=? and service in (\'kTCCServicePhotos\',\'kTCCServicePhotosAdd\')",(sys.argv[2],))); c.close(); print(json.dumps({"read":r.get("kTCCServicePhotos"),"addOnly":r.get("kTCCServicePhotosAdd")}))',
      path.join(selected.dataPath, 'Library/TCC/TCC.db'),
      appId,
    ])
  )
}

/** The library images the app saved (cc68-*.png), for the denied check: none may appear. */
function savedOriginals() {
  if (platform === 'android')
    return [
      ...adb(
        'shell',
        'content',
        'query',
        '--uri',
        'content://media/external/images/media',
        '--projection',
        '_data'
      ).matchAll(/_data=([^,\r\n]+cc68-[a-f0-9-]+\.png)/g),
    ].map((match) => match[1])
  const devices = JSON.parse(simctl('list', 'devices', '--json'))
  const selected = Object.values(devices.devices)
    .flat()
    .find((entry) => entry.udid === device)
  const dcim = path.join(selected.dataPath, 'Media/DCIM')
  const visit = (directory) =>
    fs.existsSync(directory)
      ? fs
          .readdirSync(directory, { withFileTypes: true })
          .flatMap((entry) =>
            entry.isDirectory()
              ? visit(path.join(directory, entry.name))
              : [path.join(directory, entry.name)]
          )
      : []
  return visit(dcim).sort()
}

/** A real share-card save on the head build: one new library PNG, the approved card's bytes. */
function realPngSave() {
  shareFlow('release-open-outfit')
  // The head is a Release build, whose preview does not name its card; the Save does.
  harness('snapshot', '--build', 'release')
  shareFlow('save')
  harness('extract', '--build', 'release')
  return { pass: true, detail: 'one new library PNG with the approved card digest' }
}

const pause = (ms) => spawnSync('sleep', [String(ms / 1000)])

// Answers already under way get 30 seconds to leave, twice the app's own request limit.
const HOLD_CHECKS = 150
const HOLD_CHECK_MS = 200

/**
 * Holds the owned API (scripts/run-story68-native.mjs serve records its pid), so the app's ritual
 * request gets no answer while the cold start can still verify the stored session
 * (scripts/lib/story68-api-hold.mjs). Returns once the API confirms the hold and has nothing else
 * under way. The returned function and shutdown hooks release it.
 */
function pauseApi() {
  const { apiPid, harnessPid } = JSON.parse(
    fs.readFileSync(path.join(harnessDir, 'owned-processes.json'), 'utf8')
  )
  if (
    !Number.isSafeInteger(apiPid) ||
    apiPid <= 1 ||
    apiPid === process.pid ||
    !Number.isSafeInteger(harnessPid) ||
    harnessPid <= 1 ||
    apiPid === harnessPid
  )
    throw new Error('upgrade_api_pid_required')
  const command = run('ps', ['-ww', '-p', String(apiPid), '-o', 'ppid=', '-o', 'args='], {
    timeout: 2_000,
    tolerate: true,
  }).trim()
  const owner = /^(\d+)[ \t]+(.+)$/.exec(command)
  if (
    Number(owner?.[1]) !== harnessPid ||
    owner?.[2] !== `${process.execPath} scripts/lib/story68-api-entry.mjs`
  )
    throw new Error('upgrade_api_process_not_owned')
  let paused = false
  const removeHooks = () => {
    process.removeListener('exit', resume)
    process.removeListener('SIGINT', onInterrupt)
    process.removeListener('SIGTERM', onTerminate)
  }
  const resume = () => {
    removeHooks()
    if (!paused) return
    paused = false
    try {
      process.kill(apiPid, RELEASE_SIGNAL)
    } catch {
      // Gone already: the exit check of the job's services reports it.
    }
  }
  const onInterrupt = () => {
    resume()
    process.exit(130)
  }
  const onTerminate = () => {
    resume()
    process.exit(143)
  }
  process.once('exit', resume)
  process.once('SIGINT', onInterrupt)
  process.once('SIGTERM', onTerminate)
  const confirmation = path.join(harnessDir, HOLD_FILE)
  // An earlier hold's confirmation must not answer for this one.
  fs.rmSync(confirmation, { force: true })
  try {
    process.kill(apiPid, HOLD_SIGNAL)
    paused = true
  } catch (error) {
    removeHooks()
    throw error
  }
  for (let check = 0; check < HOLD_CHECKS; check += 1) {
    if (holdConfirmed(confirmation)) return resume
    pause(HOLD_CHECK_MS)
  }
  resume()
  throw new Error('upgrade_api_hold_unconfirmed')
}

const report = {
  platform,
  device,
  locale,
  appId,
  baseSha: process.env.UPGRADE_BASE_SHA ?? null,
  headSha: process.env.UPGRADE_HEAD_SHA ?? null,
  artifacts: {
    base: path.basename(base),
    head: path.basename(head),
    ...(baseDebug ? { baseDebug: path.basename(baseDebug) } : {}),
  },
  steps: [],
  observations: {},
}
const step = async (name, fn) => {
  const started = Date.now()
  try {
    const value = await fn()
    report.steps.push({
      name,
      pass: true,
      seconds: Math.round((Date.now() - started) / 1000),
    })
    return value
  } catch (error) {
    report.steps.push({ name, pass: false, error: error.message.slice(0, 900) })
    throw error
  }
}
/** One retained item, observed; a failure is recorded, never thrown. */
const observe = async (item, fn) => {
  const started = Date.now()
  try {
    const seen = await fn()
    report.observations[item] = seen ?? { pass: true, detail: 'flow passed' }
  } catch (error) {
    report.observations[item] = { pass: false, detail: error.message.slice(0, 900) }
    if (platform === 'ios') report.observations[item].screen = failedScreen(started)
  }
}
/** What a failed iOS observation left on screen; its own failure never replaces the item's. */
function failedScreen(since) {
  try {
    const processes = run('xcrun', ['simctl', 'spawn', device, 'launchctl', 'list'], {
      timeout: 20_000,
      tolerate: true,
    })
    return upgradeFailureScreen({
      directories: [harnessDir],
      since,
      appRunning: processes.includes(`UIKitApplication:${appId}`),
      load1: os.loadavg()[0],
    })
  } catch (error) {
    return { unavailable: error.code ?? error.name }
  }
}
const fromTabs = (observeItem) => () => {
  flow('open-app', 'story65')
  return observeItem()
}
const viaFlow = (name) => () => {
  flow(name)
  return { pass: true, detail: `maestro/upgrade/${name}.yaml passed` }
}

async function withPausedApi(action) {
  const resume = pauseApi()
  try {
    return await action()
  } finally {
    // A signal during spawnSync can only run its listener once control returns to the loop.
    await yieldToSignals()
    resume()
  }
}

function ritualWithApiPaused(launch) {
  return withPausedApi(async () => {
    launch()
    await yieldToSignals()
    // The weather header alone proves nothing here: signed-in Home draws it with no cache too.
    flow('cached-ritual')
    return {
      pass: true,
      detail: 'Home showed the signed-in member’s outfit with the API paused',
    }
  })
}

async function android() {
  const jobs = () => adb('shell', 'dumpsys', 'jobscheduler')
  const packageDump = () => adb('shell', 'dumpsys', 'package', appId)
  const start = () => adb('shell', 'am', 'start', '-W', '-n', `${appId}/.MainActivity`)
  const cachedRitual = async () => {
    start()
    await yieldToSignals()
    flow('cached-ritual')
    return {
      pass: true,
      detail: 'Home showed the signed-in member’s outfit with the API paused',
    }
  }
  await step('fresh-device', () =>
    run(adbBinary, ['-s', device, 'uninstall', appId], { tolerate: true })
  )
  await step('base-debug-install', () => adb('install', baseDebug))
  await step('base-debug-open', () => harness('open'))
  await step('base-debug-signin', () => harness('signin'))
  await step('base-release-install', () => adb('install', '-r', base))
  await step('base-release-use', () => {
    start()
    flow('prepare')
  })
  report.baselineCachePublication = await step('base-online-cache-ready', () => {
    // The live member card and the Home locale bind the refresh to this journey. The
    // predecessor's ritual writer completes both file writes before publishing the widget.
    flow('cached-ritual')
    const shell = (...args) =>
      run(adbBinary, ['-s', device, 'shell', ...args], { timeout: 5000 })
    const list = shell('pm', 'list', 'packages', '-U', '--user', '0', appId)
    const [entry] = list
      .trim()
      .split('\n')
      .filter((line) => line.startsWith(`package:${appId} uid:`))
    const uid = Number(entry?.slice(`package:${appId} uid:`.length))
    const appPid = () => Number(shell('pidof', appId).trim())
    const pid = appPid()
    if (
      !Number.isSafeInteger(uid) ||
      uid < 10000 ||
      !Number.isSafeInteger(pid) ||
      pid <= 1
    )
      throw new Error('upgrade_cache_publisher_identity_required')
    const boundary = shell('date', '+%Y-%m-%dT%H:%M:%S.%3N').trim()
    if (!Number.isFinite(androidBroadcastClock(boundary)))
      throw new Error('upgrade_cache_publication_clock_invalid')
    flow('refresh-ritual')
    const deadline = Date.now() + 20_000
    for (let attempt = 0; attempt < 10 && Date.now() < deadline; attempt++) {
      const publication = androidRitualCachePublication(
        shell('dumpsys', 'activity', 'broadcasts', appId),
        { appId, pid, uid, boundary }
      )
      if (publication) {
        if (appPid() !== pid) throw new Error('upgrade_cache_publisher_changed')
        return { pass: true, locale, pid, uid, boundary, ...publication }
      }
      const delay = Math.min(2000, deadline - Date.now())
      if (attempt < 9 && delay > 0) pause(delay)
    }
    throw new Error('upgrade_cache_publication_missing')
  })
  report.baselineRitualCache = await step('base-offline-ritual-cache', () =>
    withPausedApi(async () => {
      // Prove a cold read from disk. Any jobs this stop clears are sampled after reopening.
      adb('shell', 'am', 'force-stop', appId)
      await yieldToSignals()
      return cachedRitual()
    })
  )
  await step('base-task-registered', () => {
    for (let waited = 0; waited <= 180_000; waited += 5_000) {
      const listed = jobs()
      if (scheduledJobs(listed, appId) > 0) return
      pause(5_000)
    }
    throw new Error('upgrade_task_not_registered: no job for the app after 180 s')
  })
  const packageBefore = await step('base-package', packageDump)
  await withPausedApi(async () => {
    // The package replacement itself restarts the app. Force-stop would erase scheduled jobs.
    // Keep the API paused from before replacement until the candidate proves the offline read.
    let jobsBefore
    await step('head-release-install', () => {
      jobsBefore = jobs()
      if (scheduledJobs(jobsBefore, appId) === 0)
        throw new Error('upgrade_task_missing_at_replacement')
      adb('install', '-r', head)
    })
    await yieldToSignals()
    await observe('install', () => androidUpdatedInPlace(packageBefore, packageDump()))
    await observe('backgroundTask', () => {
      const jobsAfter = jobs()
      report.backgroundTaskJobs = {
        before: scheduledJobEntries(jobsBefore, appId),
        after: scheduledJobEntries(jobsAfter, appId),
      }
      return backgroundTaskRetained(jobsBefore, jobsAfter, appId)
    })
    await observe('ritualCache', cachedRitual)
  })
  await observe('session', viaFlow('session'))
  await observe('locale', fromTabs(viaFlow('locale')))
  await observe('theme', fromTabs(viaFlow('theme')))
  await observe('photoSave', fromTabs(realPngSave))
}

async function ios() {
  const container = () => simctl('get_app_container', device, appId, 'data').trim()
  const captureDisplayWitness = (waitForDark) => {
    let captureFailure = 'driver-command-failed'
    const unavailable = () => ({
      captureValid: false,
      windowVerified: false,
      route: 'unavailable',
      captureFailure,
    })
    try {
      let port
      // The CLI projection omits native window and radio state. Start its owned simulator
      // driver and check the live listener immediately before each bounded raw request.
      maestroRun(['--device', device, 'hierarchy'], {
        timeout: 20_000,
        onDriverReady: (args) => {
          const at = args.indexOf(DRIVER_HOST_PORT_ARG)
          if (at >= 0) port = Number(args[at + 1])
        },
      })
      captureFailure = 'driver-port-unavailable'
      if (!Number.isInteger(port) || port < 1 || port > 65_535) return unavailable()
      const deadline = performance.now() + 15_000
      const remainingMs = () => Math.max(0, Math.floor(deadline - performance.now()))
      let ownerTimedOut = false
      const owner = createIosDriverPortIo({
        spawn(command, args) {
          const timeout = remainingMs()
          if (timeout === 0) {
            ownerTimedOut = true
            return { stdout: '', status: null }
          }
          const result = spawnSync(command, args, {
            encoding: 'utf8',
            timeout,
            killSignal: 'SIGKILL',
          })
          if (result.error?.code === 'ETIMEDOUT') ownerTimedOut = true
          return result.status === 0 ? result : { ...result, stdout: '' }
        },
      })
      let witness
      do {
        captureFailure = 'driver-listener-unowned'
        const listeners = owner.listeners(port)
        const remaining = remainingMs()
        if (ownerTimedOut || remaining === 0) {
          captureFailure = 'poll-deadline-expired'
          return unavailable()
        }
        if (!iosDiagnosticListenerOwned(listeners, device, port)) return unavailable()
        captureFailure = 'request-failed'
        const nativeSnapshot = run(
          'curl',
          [
            '--disable',
            '--noproxy',
            '*',
            '--silent',
            '--show-error',
            '--fail',
            '--max-time',
            String(remaining / 1000),
            '--max-filesize',
            '4194304',
            '--header',
            'Content-Type: application/json',
            '--data-binary',
            JSON.stringify({ appIds: [appId], excludeKeyboardElements: false }),
            `http://127.0.0.1:${port}/viewHierarchy`,
          ],
          { timeout: remaining }
        )
        captureFailure = 'response-json-invalid'
        const snapshot = JSON.parse(nativeSnapshot)
        captureFailure = 'response-shape-invalid'
        const locales = fs
          .readdirSync(path.join(root, 'apps/mobile/assets/locales'))
          .filter((name) => /^[a-z]{2}-(?:[A-Z]{2}|\d{3})\.json$/.test(name))
          .map((name) => path.basename(name, '.json'))
        witness = iosUpgradeDisplayWitness(snapshot, {
          locale,
          dark: flowEnv.UPGRADE_DARK,
          expectedTitle: catalog(locale).display.title,
          englishTitle: catalog('en-US').display.title,
          locales,
        })
        if (!witness.captureValid) return unavailable()
        if (
          !waitForDark ||
          !iosDarkRadioContextVerified(witness) ||
          witness.darkRadio !== 'unchecked'
        )
          return witness
        const delay = Math.min(1000, remainingMs())
        if (delay > 0) pause(delay)
      } while (remainingMs() > 0)
      return witness
    } catch {
      // Persist only the closed stage and witness values. Raw snapshots and tool errors are private.
      return unavailable()
    }
  }
  const displayWitness = (stage, waitForDark = false) => {
    const witness = captureDisplayWitness(waitForDark)
    report.iosDisplay ??= {}
    report.iosDisplay[stage] = witness
    return witness
  }
  const requireDark = (stage) => {
    const witness = displayWitness(stage, true)
    if (!iosDarkRadioContextVerified(witness) || witness.darkRadio !== 'checked')
      throw new Error('upgrade_ios_dark_radio_unverified')
    return {
      pass: true,
      detail: 'the visible Dark radio is checked in the configured locale',
    }
  }
  await step('fresh-device', () =>
    run('xcrun', ['simctl', 'uninstall', device, appId], { tolerate: true })
  )
  await step('base-release-install', () => simctl('install', device, base))
  await step('base-release-signin', () => {
    simctl('launch', device, appId)
    harness('signin')
  })
  await step('base-release-use', () => {
    try {
      flow('prepare-ios')
    } catch (error) {
      displayWitness('predecessorPrepareFailure')
      throw error
    }
    requireDark('predecessorTheme')
    flow('cached-ritual')
  })
  const photosBefore = await step('base-photos-add-only', () => {
    run('xcrun', ['simctl', 'privacy', device, 'revoke', 'photos', appId], {
      tolerate: true,
    })
    simctl('privacy', device, 'grant', 'photos-add', appId)
    const grants = iosPhotoGrants()
    if (!grants.addOnly || grants.read)
      throw new Error(`upgrade_photos_setup: ${JSON.stringify(grants)}`)
    return grants
  })
  const containerBefore = await step('base-container', () =>
    markIosContainer(container())
  )
  await step('head-release-install', () => {
    run('xcrun', ['simctl', 'terminate', device, appId], { tolerate: true })
    simctl('install', device, head)
  })
  await observe('install', () => iosContainerRetained(containerBefore, container()))
  await observe('ritualCache', () =>
    ritualWithApiPaused(() => {
      run('xcrun', ['simctl', 'terminate', device, appId], { tolerate: true })
      simctl('launch', device, appId)
    })
  )
  await observe('session', viaFlow('session'))
  // The session check ends on the notification settings, a stack screen with no tab bar. An app
  // sent to the background there returns there, so it is sent from the tabs (run 51749104521).
  await observe(
    'scene',
    fromTabs(() => {
      simctl('launch', device, 'com.apple.Preferences')
      pause(3_000)
      simctl('launch', device, appId)
      flow('resume')
      return { pass: true, detail: 'back from the background to Home' }
    })
  )
  await observe('deepLink', () => {
    simctl('openurl', device, `${scheme}://settings-language`)
    flow('deep-link')
    return {
      pass: true,
      detail: `${scheme}://settings-language opened the language screen`,
    }
  })
  await observe('locale', fromTabs(viaFlow('locale')))
  await observe('theme', () => {
    try {
      fromTabs(viaFlow('theme-ios'))()
    } catch (error) {
      displayWitness('candidateTheme')
      throw error
    }
    return requireDark('candidateTheme')
  })
  await observe('photoGrant', () => {
    const after = iosPhotoGrants()
    const pass = after.addOnly && !after.read
    return {
      pass,
      detail: `before ${JSON.stringify(photosBefore)}, after ${JSON.stringify(after)}`,
    }
  })
  // The theme check ends on the language screen, which has no tab bar either.
  await observe('photoSave', fromTabs(realPngSave))
  await observe('photoDenied', () => {
    // Revoking a grant ends the app on iOS; it is opened again before the composer.
    simctl('privacy', device, 'revoke', 'photos-add', appId)
    run('xcrun', ['simctl', 'terminate', device, appId], { tolerate: true })
    simctl('launch', device, appId)
    const before = savedOriginals()
    flow('open-app', 'story65')
    shareFlow('release-open-outfit')
    shareFlow('permanent')
    const added = savedOriginals().filter((file) => !before.includes(file))
    return {
      pass: added.length === 0,
      detail: added.length
        ? `a denied save added ${added.length} image(s)`
        : 'Save showed the permanent denial and added nothing',
    }
  })
}

const started = Date.now()
let error
try {
  if (platform === 'android') await android()
  else await ios()
} catch (caught) {
  // A step before the update failed: nothing after it was observed, and the verdict says so.
  error = caught.message.split(':')[0]
}
report.wallSeconds = Math.round((Date.now() - started) / 1000)
report.verdict = retentionVerdict(platform, report.observations)
if (error) report.verdict = { pass: false, reasons: [error, ...report.verdict.reasons] }
fs.writeFileSync(
  path.join(out, 'upgrade-report.json'),
  `${JSON.stringify(report, null, 2)}\n`,
  { mode: 0o600 }
)
console.log(JSON.stringify({ verdict: report.verdict, wallSeconds: report.wallSeconds }))
process.exitCode = report.verdict.pass ? 0 : 1
