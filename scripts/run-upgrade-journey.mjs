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
// Home (the ritual cache) and the ritual task registers with WorkManager. The head Release build
// goes over it, and before it first runs the install times and the scheduled job are read.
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
import { androidAdbBinary } from './lib/android-adb-binary.mjs'
import { createSyncMaestro } from './lib/maestro-driver-sync.mjs'
import {
  androidUpdatedInPlace,
  backgroundTaskRetained,
  iosContainerRetained,
  iosPhotoAccess,
  retentionVerdict,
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
  maestro: (args, options) =>
    run(fs.existsSync(maestroBinary) ? maestroBinary : 'maestro', args, options),
})
const catalog = (name) =>
  JSON.parse(
    fs.readFileSync(path.join(root, `apps/mobile/assets/locales/${name}.json`), 'utf8')
  )
const flowEnv = upgradeFlowEnv({ locale, appId, platform, catalog })

/** One flow of maestro/upgrade/, its debug output kept in the evidence directory. */
function flow(name) {
  maestroRun(
    [
      '--device',
      device,
      'test',
      '--debug-output',
      path.join(out, 'maestro', `${Date.now()}-${name}`),
      ...Object.entries(flowEnv).flatMap(([key, value]) => ['-e', `${key}=${value}`]),
      path.join(root, 'maestro/upgrade', `${name}.yaml`),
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
  harness('snapshot')
  shareFlow('save')
  harness('extract')
  return { pass: true, detail: 'one new library PNG with the approved card digest' }
}

const pause = (ms) => spawnSync('sleep', [String(ms / 1000)])

/**
 * Pauses the owned API (scripts/run-story68-native.mjs serve records its pid), so the app's ritual
 * request gets no answer; the returned function resumes it, and so does the exit hook.
 */
function pauseApi() {
  const { apiPid } = JSON.parse(
    fs.readFileSync(path.join(harnessDir, 'owned-processes.json'), 'utf8')
  )
  if (!Number.isInteger(apiPid)) throw new Error('upgrade_api_pid_required')
  const resume = () => {
    try {
      process.kill(apiPid, 'SIGCONT')
    } catch {
      // Gone already: the exit check of the job's services reports it.
    }
  }
  process.once('exit', resume)
  process.kill(apiPid, 'SIGSTOP')
  return resume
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
const step = (name, fn) => {
  const started = Date.now()
  try {
    const value = fn()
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
const observe = (item, fn) => {
  try {
    const seen = fn()
    report.observations[item] = seen ?? { pass: true, detail: 'flow passed' }
  } catch (error) {
    report.observations[item] = { pass: false, detail: error.message.slice(0, 900) }
  }
}
const viaFlow = (name) => () => {
  flow(name)
  return { pass: true, detail: `maestro/upgrade/${name}.yaml passed` }
}

function ritualWithApiPaused(launch) {
  const resume = pauseApi()
  try {
    launch()
    flow('home-ritual')
    return { pass: true, detail: 'Home showed the ritual with the API paused' }
  } finally {
    resume()
  }
}

function android() {
  const jobs = () => adb('shell', 'dumpsys', 'jobscheduler')
  const packageDump = () => adb('shell', 'dumpsys', 'package', appId)
  const start = () => adb('shell', 'am', 'start', '-n', `${appId}/.MainActivity`)
  step('fresh-device', () =>
    run(adbBinary, ['-s', device, 'uninstall', appId], { tolerate: true })
  )
  step('base-debug-install', () => adb('install', baseDebug))
  step('base-debug-open', () => harness('open'))
  step('base-debug-signin', () => harness('signin'))
  step('base-release-install', () => adb('install', '-r', base))
  step('base-release-use', () => {
    start()
    flow('prepare')
  })
  const jobsBefore = step('base-task-registered', () => {
    for (let waited = 0; waited <= 180_000; waited += 5_000) {
      const listed = jobs()
      if (scheduledJobs(listed, appId) > 0) return listed
      pause(5_000)
    }
    throw new Error('upgrade_task_not_registered: no job for the app after 180 s')
  })
  const packageBefore = step('base-package', packageDump)
  step('head-release-install', () => {
    adb('shell', 'am', 'force-stop', appId)
    adb('install', '-r', head)
  })
  observe('install', () => androidUpdatedInPlace(packageBefore, packageDump()))
  observe('backgroundTask', () => backgroundTaskRetained(jobsBefore, jobs(), appId))
  observe('ritualCache', () =>
    ritualWithApiPaused(() => {
      adb('shell', 'am', 'force-stop', appId)
      start()
    })
  )
  observe('session', viaFlow('session'))
  observe('locale', viaFlow('locale'))
  observe('theme', viaFlow('theme'))
  observe('photoSave', realPngSave)
}

function ios() {
  const container = () => simctl('get_app_container', device, appId, 'data').trim()
  step('fresh-device', () =>
    run('xcrun', ['simctl', 'uninstall', device, appId], { tolerate: true })
  )
  step('base-release-install', () => simctl('install', device, base))
  step('base-release-signin', () => {
    simctl('launch', device, appId)
    harness('signin')
  })
  step('base-release-use', () => flow('prepare'))
  const photosBefore = step('base-photos-add-only', () => {
    run('xcrun', ['simctl', 'privacy', device, 'revoke', 'photos', appId], {
      tolerate: true,
    })
    simctl('privacy', device, 'grant', 'photos-add', appId)
    const grants = iosPhotoGrants()
    if (!grants.addOnly || grants.read)
      throw new Error(`upgrade_photos_setup: ${JSON.stringify(grants)}`)
    return grants
  })
  const containerBefore = step('base-container', container)
  step('head-release-install', () => {
    run('xcrun', ['simctl', 'terminate', device, appId], { tolerate: true })
    simctl('install', device, head)
  })
  observe('install', () => iosContainerRetained(containerBefore, container()))
  observe('ritualCache', () =>
    ritualWithApiPaused(() => {
      run('xcrun', ['simctl', 'terminate', device, appId], { tolerate: true })
      simctl('launch', device, appId)
    })
  )
  observe('session', viaFlow('session'))
  observe('scene', () => {
    simctl('launch', device, 'com.apple.Preferences')
    pause(3_000)
    simctl('launch', device, appId)
    flow('resume')
    return { pass: true, detail: 'back from the background to Home' }
  })
  observe('deepLink', () => {
    simctl('openurl', device, `${scheme}://settings-language`)
    flow('deep-link')
    return {
      pass: true,
      detail: `${scheme}://settings-language opened the language screen`,
    }
  })
  observe('locale', viaFlow('locale'))
  observe('theme', viaFlow('theme'))
  observe('photoGrant', () => {
    const after = iosPhotoGrants()
    const pass = after.addOnly && !after.read
    return {
      pass,
      detail: `before ${JSON.stringify(photosBefore)}, after ${JSON.stringify(after)}`,
    }
  })
  observe('photoSave', realPngSave)
  observe('photoDenied', () => {
    // Revoking a grant ends the app on iOS; it is opened again before the composer.
    simctl('privacy', device, 'revoke', 'photos-add', appId)
    run('xcrun', ['simctl', 'terminate', device, appId], { tolerate: true })
    simctl('launch', device, appId)
    const before = savedOriginals()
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
  if (platform === 'android') android()
  else ios()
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
