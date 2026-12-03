#!/usr/bin/env node
// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// Story 6.15 live font-scale proof on a device (AC3). The journey itself lives in
// scripts/lib/live-font-journey.mjs; this file binds it to adb, simctl and Maestro, writes
// private evidence under --out, and exits nonzero unless every requested screen passed
// (Codex R4-03). The React Native version is the one the installed app reports through its
// test-build marker (R4 limits), never the host's node_modules.
//
//   node scripts/run-live-font-proof.mjs --platform android|ios --device <serial|udid> \
//     --build release|debug --screens home,community,settings,composer --out <dir> \
//     [--label sdk54-release] [--app-id com.couturecast.story68] [--scale-path settings|in-place]
//     [--timezone America/Chicago] [--harness _bmad-output/test-artifacts/story-6-8/runtime]
//   --timezone pins the Android device's timezone before the first capture (default: the one the
//   approved residual entries were captured in) and puts the previous one back at the end. An iOS
//   simulator follows the host, so the run records the host's and fails on any other.
//   --harness is the Story 6.8 harness dir (default: CC68_HARNESS_DIR, else the runtime dir
//   scripts/run-story68-native.mjs uses). Before the first capture the run ages the harness
//   location's weather snapshot past the hour through that harness's own local database, so the
//   Community screen shows the out-of-date forecast notice on every run (live-font-weather.mjs).
//   Every device change is put back however the run ends, SIGINT and SIGTERM included
//   (live-font-run-guard.mjs), and the report lists any restore that failed.
//   --scale-path settings (default) changes the live scale the way a user does: the app goes to
//   the background behind the system Settings screen, the scale changes, and the app returns.
//   React Native reads the new font scale on resume, so a foreground write (in-place) is a
//   narrower path that only an accessibility shortcut takes.
//   node scripts/run-live-font-proof.mjs ... --config-change theme|locale|density
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

import {
  activityConfiguration,
  activityToken,
  assertHierarchySource,
  readCheckedHierarchy,
  deviceFingerprint,
  countOnCreate,
  flattenHierarchy,
  readWithMounts,
  mountTracker,
  settleCapture,
  readEnvironment,
  restoreFailure,
  runTimezone,
  rootIdentity,
  sameLayout,
  sameLayoutShifted,
  windowBounds,
} from './lib/live-font-capture.mjs'
import {
  aggregateVerdict,
  numericScale,
  proofDirInRepo,
  proposedBaselines,
  runScreenJourney,
  SCALES,
  SCREENS,
  screenVolatileRegions,
  screenRunSteps,
} from './lib/live-font-journey.mjs'
import {
  attachPages,
  pageImage,
  scrollPages,
  stablePage,
  witnessHomeFigure,
} from './lib/live-font-pages.mjs'
import {
  captureWindowEvidence,
  confirmAndroidLiveFontRoute,
  installRestoreGuard,
} from './lib/live-font-run-guard.mjs'
import { requiredMounts, textProbeSummary } from './lib/live-font-scale-proof.mjs'
import { assertTextProbeLinked, createTextProbe } from './lib/live-font-text-probe.mjs'
import {
  CAPTURE_HASHES,
  captureHashes,
  createVolatileProofCheck,
} from './lib/live-font-volatile-proof.mjs'
import {
  scopeCommunityFeed,
  scopesCommunityFeed,
} from './lib/live-font-community-feed.mjs'
import { ageWeatherSnapshot, primeTodayWeather } from './lib/live-font-weather.mjs'
import { androidAdbBinary } from './lib/android-adb-binary.mjs'
import { screencapPng } from './lib/live-font-screencap.mjs'
import { lightStatusBar, statusBarBounds } from './lib/status-bar-appearance.mjs'
import { createSyncMaestro } from './lib/maestro-driver-sync.mjs'

// Loaded by URL: the manifest module is a recorded input of the leg (evidence-manifest.mjs lists
// it as a path), and its own literals name every other leg's harness, which this leg does not read.
const { changedInputs, writeManifest } = await import(
  new URL('./lib/evidence-manifest.mjs', import.meta.url).href
)

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`)
  return at < 0 ? fallback : argv[at + 1]
}
const platform = option('platform')
const device = option('device')
const build = option('build', 'release')
const appId = option('app-id', 'com.couturecast.story68')
const screens = option('screens', 'home,community,settings,composer').split(',')
const configChange = option('config-change')
const runLabel = option('label', build)
const requestedTimezone = option('timezone')
const harness = path.resolve(
  option(
    'harness',
    process.env.CC68_HARNESS_DIR ?? '_bmad-output/test-artifacts/story-6-8/runtime'
  )
)
const scalePath = option('scale-path', 'settings')
if (!['settings', 'in-place'].includes(scalePath))
  throw new Error('scale_path_settings_or_in_place_required')
if (!['android', 'ios'].includes(platform) || !device || !option('out'))
  throw new Error('usage: --platform android|ios --device <id> --out <dir>')
if (!['release', 'debug'].includes(build))
  throw new Error('build_release_or_debug_required')
const out = path.resolve(option('out'))
fs.mkdirSync(out, { recursive: true, mode: 0o700 })

// Story 6.15b: ANDROID_HOME's adb first, so the android-live-font legs of android-native.yml run
// it on Linux (scripts/lib/android-adb-binary.mjs).
const adbBinary = androidAdbBinary()
const component = `${appId}/.MainActivity`
const className = `${appId}.MainActivity`

function run(binary, args, { timeout = 120_000 } = {}) {
  const result = spawnSync(binary, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout,
    killSignal: 'SIGKILL',
  })
  if (result.status !== 0 || result.error) {
    // Maestro reports a failed step on stdout, so keep the tail of both streams and the last
    // argument (the flow file) to make the failure readable from the report alone.
    const full = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim()
    const output = full.slice(-900)
    const error = new Error(
      `live_font_command_failed:${path.basename(binary)} ${args.slice(0, 4).join(' ')} ${path.basename(String(args.at(-1)))}:${result.status ?? result.error?.code}:${output}`
    )
    // The whole output, for a caller that matches a cause a long traceback pushed out of the
    // tail (maestro-driver-sync). Not enumerable, so no report serializes it.
    Object.defineProperty(error, 'output', { value: full })
    throw error
  }
  return result.stdout
}
const adb = (...args) => run(adbBinary, ['-s', device, ...args])
// Every Maestro invocation goes through the driver lifecycle (scripts/lib/maestro-driver-sync.mjs).
// On iOS that is one XCUITest runner per simulator for the whole run, on a port of its own, and
// hierarchy reads go through it too.
const maestroRun = createSyncMaestro({
  platform,
  device,
  adb: (args) => run(adbBinary, ['-s', device, ...args]),
  maestro: (args, options) => run('maestro', args, options),
})
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// F-00i: the text layout probe of the installed proof build, asked once per capture.
const textProbe = createTextProbe({ platform, device, appId, adbBinary })

// The development client link launch() opens. app.config.ts gives the isolated Story 6.8 build
// (com.couturecast.story68) the scheme couturecast-story68.
const DEV_CLIENT_LINK = `couturecast-story68://expo-development-client/?url=${encodeURIComponent('http://127.0.0.1:8089')}`
// What a retry reopens the app with (maestro/subflows/relaunch-app.yaml through open-app.yaml,
// which open-settings.yaml reaches): the development client link, or the release build's own
// scheme. Unset, the live font settings retry opened an empty VIEW intent (Story CC-8.15, Step 118;
// scripts/ci/dev-client-relaunch.test.mjs).
const APP_URL = build === 'release' ? 'couturecast-story68://' : DEV_CLIENT_LINK

function maestro(flow, timeout = 240_000) {
  maestroRun(
    [
      '--device',
      device,
      'test',
      '-e',
      `MAESTRO_APP_ID=${appId}`,
      '-e',
      `APP_URL=${APP_URL}`,
      '-e',
      'MAESTRO_BACK=Back',
      path.join(root, 'maestro/live-font', `${flow}.yaml`),
    ],
    { timeout }
  )
}
// iOS: the simulator under test wears a status bar derived from its UDID, and every hierarchy
// must show it (Maestro 2.8 can answer a read for one simulator with another's screen).
const fingerprint = platform === 'ios' ? deviceFingerprint(device) : undefined
// Read from the installed app on the first launch; every later hierarchy must agree with it.
let reactNativeVersion
function hierarchy() {
  // An Activity relaunch or a window change can leave one read between mounts with no marker; a
  // marker still missing after three reads, a wrong build or a wrong device fails at once
  // (readCheckedHierarchy).
  return readCheckedHierarchy({
    read: () => {
      const raw = maestroRun(['--device', device, 'hierarchy'])
      const start = raw.indexOf('{')
      if (start < 0) throw new Error('live_font_hierarchy_invalid')
      return JSON.parse(raw.slice(start))
    },
    check: (tree) =>
      assertHierarchySource(tree, { platform, fingerprint, reactNativeVersion }),
    onRetry: (error) =>
      console.error(JSON.stringify({ liveFontHierarchyReread: error.message })),
  })
}
function readScale() {
  return platform === 'android'
    ? adb('shell', 'settings', 'get', 'system', 'font_scale').trim()
    : run('xcrun', ['simctl', 'ui', device, 'content_size']).trim()
}
function setScale(scale) {
  if (platform === 'android')
    adb('shell', 'settings', 'put', 'system', 'font_scale', String(scale))
  else run('xcrun', ['simctl', 'ui', device, 'content_size', scale])
}
/** The live scale change, taken through the system Settings screen unless --scale-path in-place. */
async function changeLiveScale(scale) {
  if (scalePath === 'in-place') return setScale(scale)
  if (platform === 'android') {
    adb('shell', 'am', 'start', '-W', '-a', 'android.settings.DISPLAY_SETTINGS')
    await pause(1500)
    setScale(scale)
    await pause(1500)
    // MainActivity is singleTask, so this resumes the running task instead of a new launch.
    adb('shell', 'am', 'start', '-W', '-n', component)
  } else {
    run('xcrun', ['simctl', 'launch', device, 'com.apple.Preferences'])
    await pause(1500)
    setScale(scale)
    await pause(1500)
    // Without --terminate-running-process simctl brings the running app back to the front.
    run('xcrun', ['simctl', 'launch', device, appId])
  }
}

function pid() {
  if (platform === 'android') return adb('shell', 'pidof', appId).trim() || undefined
  const line = run('xcrun', ['simctl', 'spawn', device, 'launchctl', 'list'])
    .split('\n')
    .find((entry) => entry.includes(`UIKitApplication:${appId}`))
  return line?.trim().split(/\s+/)[0]
}
function nativeIdentity() {
  if (platform !== 'android') return {}
  let onCreate
  try {
    onCreate = countOnCreate(
      adb('logcat', '-b', 'events', '-d'),
      className,
      adb('logcat', '-b', 'events', '-g')
    )
  } catch {
    onCreate = undefined
  }
  return {
    activity: activityToken(adb('shell', 'dumpsys', 'activity', 'top', '-a'), component),
    onCreate,
  }
}

// The screen whose journey is running sets the regions every capture leaves out; screens run
// one after another, so one module-level value is enough.
let activeVolatile = []
// The marker scopes every capture of the active screen must carry (requiredMounts: the root and
// the screen's own, the modal alone for the composer), widened after each before capture by every
// scope it showed, until the next launch.
let mounts = mountTracker(['root'])
let launchCount = 0
let launchId
let sequence = 0
/** Saves the screen as `name` (a file name such as pageImage gives) in the proof dir. */
function screenshot(name) {
  const file = path.join(out, name)
  if (platform === 'android') {
    const shot = spawnSync(adbBinary, ['-s', device, 'exec-out', 'screencap', '-p'], {
      maxBuffer: 64 * 1024 * 1024,
      timeout: 60_000,
      killSignal: 'SIGKILL',
    })
    // Story 6.15b: only a screencap that exited 0 with a whole PNG is written; anything else
    // fails the capture (scripts/lib/live-font-screencap.mjs).
    fs.writeFileSync(file, screencapPng(shot, name), { mode: 0o600 })
  } else run('xcrun', ['simctl', 'io', device, 'screenshot', file])
}
function persist(capture) {
  fs.writeFileSync(
    path.join(out, `${capture.file}.json`),
    JSON.stringify(capture, null, 2),
    {
      mode: 0o600,
    }
  )
}

async function makeCapture(screenName, stage, scale) {
  // iOS drops a 1x1 marker view from a dump now and then. A marker still missing after three
  // reads stays missing in the capture, and the identity check fails the leg on it.
  const readScreen = () => {
    const read = readWithMounts(() => {
      const raw = hierarchy()
      const flattened = flattenHierarchy(raw, { platform, volatile: activeVolatile })
      return { tree: raw, flat: flattened, markers: flattened.markers }
    }, mounts.scopes())
    return { ...read, nodes: read.flat.nodes }
  }
  // F-00i: the laid-out text of the screen the hierarchy just showed, read again after the
  // probe's answer (stablePage's sandwich read), so a screen that moved meanwhile is read and
  // asked again. Three asks without a whole answer, or an answer that breaks the wire
  // contract, fail the run with the probe's code.
  const {
    tree,
    flat,
    textProbe: answer,
  } = await stablePage({
    first: readScreen(),
    read: readScreen,
    probe: () => textProbe.read(),
    pause,
  })
  mounts.captured(stage, flat.markers)
  sequence += 1
  const capture = {
    stage,
    launch: launchId,
    fontScale: numericScale(platform, scale),
    osScale: readScale(),
    jsFontScale: flat.jsFontScale,
    environment: flat.environment,
    volatileDropped: flat.volatileDropped,
    pid: pid(),
    identity: { root: rootIdentity(flat.markers), ...nativeIdentity() },
    nodes: flat.nodes,
    controls: flat.controls,
    window: windowBounds(tree),
    volatileRegions: flat.volatileRegions,
    volatileRegionIds: flat.volatileRegionIds,
    textProbe: answer,
  }
  // How the answer paired with the hierarchy, kept with the capture for review; the oracle
  // pairs it again from the records when it judges.
  capture.textProbeMatch = textProbeSummary(capture, platform)
  Object.defineProperty(capture, 'file', {
    value: `${screenName}-${String(sequence).padStart(3, '0')}-${stage}-${scale}`,
    enumerable: false,
  })
  persist(capture)
  const windows = captureWindowEvidence({
    screenshot: () => screenshot(pageImage(capture.file, 0)),
    readWindow: () => readCaptureWindow(capture),
  })
  checkStatusBar(screenName, capture, tree, windows)
  return capture
}

// Story CC-8.15 carry 7: the Expo Go 55 shell baselines paint the status bar black, so this lane
// checks the light status bar the product draws: in every light Android capture the bar is light
// with dark icons (scripts/lib/status-bar-appearance.mjs), read from the capture's own
// screenshot and hierarchy. A dark-scheme capture is not judged here.
const statusBarChecks = []
function readCaptureWindow(capture) {
  if (
    platform !== 'android' ||
    androidApi !== 36 ||
    capture.environment?.scheme !== 'light'
  )
    return null
  try {
    return run(adbBinary, ['-s', device, 'shell', 'dumpsys', 'window'], {
      timeout: 5_000,
    })
  } catch {
    // Native evidence is optional for the unchanged strict brightness path.
    return null
  }
}

function checkStatusBar(screen, capture, tree, windows) {
  if (platform !== 'android' || capture.environment?.scheme !== 'light') return
  const image = pageImage(capture.file, 0)
  let result
  try {
    result = lightStatusBar(
      fs.readFileSync(path.join(out, image)),
      statusBarBounds(tree),
      {
        androidApi,
        appId,
        screen,
        readWindow: () => windows,
      }
    )
  } catch (error) {
    result = { light: false, reason: String(error.message).split(':')[0] }
  }
  statusBarChecks.push({ image, ...result })
}

/**
 * Two identical reads half a second apart, volatile text left out. A scroll page (stablePage)
 * keeps volatile text, flagged, so stitchPages can line pages up through a feed of volatile
 * cards.
 */
async function stableNodes() {
  const read = () =>
    flattenHierarchy(hierarchy(), {
      platform,
      volatile: activeVolatile,
    }).nodes
  let previous = read()
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await pause(500)
    const current = read()
    if (sameLayout(current, previous)) return current
    previous = current
  }
  throw new Error('live_font_scroll_page_unstable')
}

function windowSize(capture) {
  const match = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(capture.window ?? '')
  return match ? { width: Number(match[3]), height: Number(match[4]) } : undefined
}
const [DRAG_FROM, DRAG_TO] = [0.7, 0.35]
function drag(size, up) {
  const x = String(Math.round(size.width / 2))
  const [from, to] = up ? [DRAG_FROM, DRAG_TO] : [DRAG_TO, DRAG_FROM]
  if (platform === 'android')
    // A slow drag stops where the finger lifts; a fast one flings on after the capture.
    adb(
      'shell',
      'input',
      'swipe',
      x,
      String(Math.round(size.height * from)),
      x,
      String(Math.round(size.height * to)),
      '1500'
    )
  else
    maestroRun([
      '--device',
      device,
      'test',
      '-e',
      `MAESTRO_APP_ID=${appId}`,
      path.join(root, `maestro/live-font/swipe-${up ? 'up' : 'down'}.yaml`),
    ])
}

/** Adds the scrolled-through text to a capture, then scrolls back and checks the top. */
/**
 * One read of a scroll page as F-00i judges it: its nodes (volatile text kept, flagged), the
 * bounds of its volatile regions and its window. stablePage (live-font-pages.mjs) reads it until
 * it holds still on both sides of the probe's answer, so a clip below the fold is judged like
 * one above it.
 */
function readPage() {
  const tree = hierarchy()
  const flat = flattenHierarchy(tree, {
    platform,
    volatile: activeVolatile,
    markVolatile: true,
  })
  return {
    nodes: flat.nodes,
    volatileRegions: flat.volatileRegions,
    volatileRegionIds: flat.volatileRegionIds,
    window: windowBounds(tree),
  }
}
/**
 * Page `index` of `capture`'s scroll-through, settled around one probe answer. A later page is
 * shot inside the settled read; page 0 keeps the screenshot makeCapture took with its answer.
 */
const settledPage = (capture, index) =>
  stablePage({
    read: readPage,
    probe: () => textProbe.read(),
    pause,
    ...(index > 0
      ? {
          shoot: () => {
            const name = pageImage(capture.file, index)
            screenshot(name)
            return name
          },
        }
      : {}),
  })

async function fullText(capture) {
  const size = windowSize(capture)
  if (!size) throw new Error('live_font_window_bounds_required')
  const { pages, drags, reachedBottom } = await scrollPages({
    page: (index) => settledPage(capture, index),
    dragUp: () => drag(size, true),
  })
  for (let back = 0; back <= drags + 1; back += 1) drag(size, false)
  let top = await stableNodes()
  for (let extra = 0; extra < 3 && !sameLayout(top, capture.nodes); extra += 1) {
    drag(size, false)
    top = await stableNodes()
  }
  if (!sameLayout(top, capture.nodes) && !sameLayoutShifted(capture.nodes, top)) {
    fs.writeFileSync(
      path.join(out, `${capture.file}-not-restored.json`),
      JSON.stringify(top),
      {
        mode: 0o600,
      }
    )
    // A stale settled screen that relays out on the first scroll is a failure of the fix
    // itself; a lost scroll position is a failure of the run.
    throw new Error(restoreFailure(capture.nodes, top))
  }
  fs.writeFileSync(
    path.join(out, `${capture.file}-pages.json`),
    JSON.stringify(pages.map((each) => each.nodes)),
    { mode: 0o600 }
  )
  // A page of only a tall image shares no text with its neighbors; the stitch then steps by
  // the drag's length. F-00i: every page keeps its probe answer, judged page by page.
  pages[0].image = pageImage(capture.file, 0)
  attachPages(capture, pages, Math.round(size.height * (DRAG_FROM - DRAG_TO)), {
    reachedBottom,
  })
  persist(capture)
  return capture
}

/**
 * Drags a scrolling screen to its true top. A flow's scrollUntilVisible stops as soon as the
 * anchor shows, a few dozen pixels short of the top, and fullText's scroll-back then lands on
 * the real top and reads as a moved page. The composer is a modal and is left alone.
 */
async function scrollToTop(screenName) {
  if (SCREENS[screenName].composer) return
  const size = windowSize({ window: windowBounds(hierarchy()) })
  if (!size) throw new Error('live_font_window_bounds_required')
  let top = await stableNodes()
  for (let drags = 0; drags < 4; drags += 1) {
    drag(size, false)
    const page = await stableNodes()
    if (sameLayout(page, top) || sameLayoutShifted(top, page)) return
    top = page
  }
  throw new Error('live_font_scroll_top_unreached')
}

async function settle(screenName, stage, scale) {
  // Two identical hierarchies at least a second apart, within 60 seconds: a cold Debug launch
  // keeps loading the teaser and the outfit images for a while after the anchors appear.
  // Every read of a before settle widens the mount tracker (settleCapture).
  return settleCapture({
    read: () => flattenHierarchy(hierarchy(), { platform, volatile: activeVolatile }),
    capture: () => makeCapture(screenName, stage, scale),
    mounts,
    stage,
    pause,
    now: () => Date.now(),
    deadlineError: `live_font_stable_state_deadline:${screenName}:${stage}`,
  })
}

function startLaunchRecord() {
  launchCount += 1
  mounts.launched()
  launchId = `launch-${launchCount}`
}

function coldStartAndroid() {
  startLaunchRecord()
  adb('shell', 'am', 'force-stop', appId)
  // Each launch starts the onCreate count from an empty event log. Android keeps the Activity
  // token across a configuration relaunch, so the event count catches recreations it misses.
  adb('logcat', '-b', 'events', '-c')
  const start = ['shell', 'am', 'start', '-W', '-n', component]
  if (build === 'debug')
    start.push(
      '-a',
      'android.intent.action.VIEW',
      '-d',
      DEV_CLIENT_LINK,
      '--ez',
      'EXDevMenuDisableAutoLaunch',
      'true'
    )
  adb(...start)
}

function waitForTabs() {
  maestroRun(
    [
      '--device',
      device,
      'test',
      '-e',
      `MAESTRO_APP_ID=${appId}`,
      '-e',
      'MAESTRO_BACK=Back',
      path.join(root, 'maestro/story65/open-app.yaml'),
    ],
    { timeout: 240_000 }
  )
}

const androidRouteRecoveries = []
function launch() {
  if (platform === 'android') {
    coldStartAndroid()
    let initialPid
    try {
      initialPid = pid()
    } catch {
      // The regular route check reports a failed startup. Recovery requires a proven live PID.
    }
    return confirmAndroidLiveFontRoute({
      waitForTabs,
      readWindow: () => adb('shell', 'dumpsys', 'window'),
      readPid: pid,
      initialPid,
      observe: (error) => {
        const firstFailure = {
          launchId,
          message: error.message,
          witness: witnessFailure(`${launchId}-initial-route`),
        }
        androidRouteRecoveries.push(firstFailure)
        console.log(JSON.stringify({ liveFontAndroidRouteRecovery: { launchId } }))
      },
      relaunch: coldStartAndroid,
    })
  }
  startLaunchRecord()
  // simctl terminate exits nonzero when there is no running app.
  spawnSync('xcrun', ['simctl', 'terminate', device, appId], {
    timeout: 60_000,
    killSignal: 'SIGKILL',
  })
  run('xcrun', ['simctl', 'launch', device, appId])
  return waitForTabs()
}

function deviceIo(name) {
  const flow = SCREENS[name].flow
  const captureFullText = async (capture) => {
    await fullText(capture)
    if (name === 'home' && platform === 'ios') {
      capture.homeFigure = await witnessHomeFigure(capture, {
        revealAndCloseDetails: () => maestro('compact-home-figure', 60_000),
        restoredTop: async () => {
          await scrollToTop('home')
          return stableNodes()
        },
      })
      persist(capture)
    }
    return capture
  }
  return {
    cold: async (scale) => {
      setScale(scale)
      launch()
      maestro(flow)
      await scrollToTop(name)
      return captureFullText(await settle(name, 'cold', scale))
    },
    launch: async () => launch(),
    setScale: async (scale) => changeLiveScale(scale),
    navigate: async () => {
      maestro(flow)
      await scrollToTop(name)
    },
    capture: async (stage, scale) => makeCapture(name, stage, scale),
    settle: async (stage, scale) => settle(name, stage, scale),
    fullText: captureFullText,
    // An update flow scrolls to its control (Settings' locale buttons sit mid-page), so the
    // screen goes back to its top before the next capture starts the scroll-through there.
    update: async () => {
      maestro(`update-${name}`)
      await scrollToTop(name)
    },
    revert: async () => {
      maestro(`revert-${name}`)
      await scrollToTop(name)
    },
    witness: async () => witnessFailure(name),
  }
}

/**
 * CC-6.15b: what the device shows when a screen's journey stops on an error (failureWitness in
 * live-font-journey.mjs): a screenshot, the app's text nodes from an unchecked hierarchy read (a
 * crashed app or a system alert has none of the build's markers, which a checked read refuses),
 * and whether the app still runs. Each part is read on its own, so one that fails leaves the rest.
 */
function witnessFailure(name) {
  const witness = {}
  const part = (key, read) => {
    try {
      witness[key] = read()
    } catch (error) {
      witness[`${key}Error`] = error.message.slice(0, 300)
    }
  }
  part('image', () => {
    const image = `${name}-failure.png`
    screenshot(image)
    return image
  })
  part('hierarchy', () => {
    const raw = maestroRun(['--device', device, 'hierarchy'])
    const start = raw.indexOf('{')
    if (start < 0) throw new Error('live_font_hierarchy_invalid')
    const flat = flattenHierarchy(JSON.parse(raw.slice(start)), {
      platform,
      volatile: activeVolatile,
      markVolatile: true,
    })
    const file = `${name}-failure-hierarchy.json`
    fs.writeFileSync(
      path.join(out, file),
      JSON.stringify({
        nodes: flat.nodes,
        controls: flat.controls,
        markers: flat.markers,
      }),
      { mode: 0o600 }
    )
    return file
  })
  part('appRunning', () => pid() !== undefined)
  return witness
}

function androidDensity() {
  const output = adb('shell', 'wm', 'density')
  const override = /Override density: (\d+)/.exec(output)
  const physical = /Physical density: (\d+)/.exec(output)
  return Number((override ?? physical)?.[1])
}

/**
 * R2-03: a theme change Android handles in place, a locale change the manifest also handles
 * in place (expo-localization declares locale|layoutDirection), and a density change that
 * recreates the Activity. Each reads the prior setting, applies, checks the app saw the new
 * configuration and kept its route and text, and restores what it read.
 */
const CONFIG_CHANGES = {
  theme: {
    read: () => adb('shell', 'cmd', 'uimode', 'night').trim(),
    apply: () => adb('shell', 'cmd', 'uimode', 'night', 'yes'),
    restore: (prior) =>
      adb(
        'shell',
        'cmd',
        'uimode',
        'night',
        /yes/.test(prior) ? 'yes' : /auto/.test(prior) ? 'auto' : 'no'
      ),
    expect: (after) => after.environment?.scheme === 'dark',
    inPlace: true,
  },
  locale: {
    read: () => adb('shell', 'cmd', 'locale', 'get-app-locales', appId).trim(),
    apply: () =>
      adb('shell', 'cmd', 'locale', 'set-app-locales', appId, '--locales', 'ar-EG'),
    restore: (prior) => {
      const locales = /\[([^\]]*)\]/.exec(prior)?.[1] ?? ''
      adb('shell', 'cmd', 'locale', 'set-app-locales', appId, '--locales', locales)
    },
    // The app keeps its own language and React Native fixes the layout direction at startup,
    // so the JavaScript markers cannot show this change; the Activity's own configuration can.
    expect: () => {
      const reported = activityConfiguration(
        adb('shell', 'dumpsys', 'activity', 'activities'),
        component
      )
      return reported?.locales[0] === 'ar_EG' && reported.rtl
    },
    inPlace: true,
  },
  density: {
    read: () => adb('shell', 'wm', 'density'),
    apply: () => adb('shell', 'wm', 'density', '480'),
    restore: (prior) => {
      const override = /Override density: (\d+)/.exec(prior)?.[1]
      if (override) adb('shell', 'wm', 'density', override)
      else adb('shell', 'wm', 'density', 'reset')
    },
    expect: (after) => Math.abs(Number(after.environment?.density) - 3) < 0.01,
    inPlace: false,
  },
}

async function proveConfigChange(name, kind) {
  const change = CONFIG_CHANGES[kind]
  if (!change) throw new Error(`live_font_unknown_config_change:${kind}`)
  const prior = change.read()
  setScale(SCALES[platform].base)
  launch()
  maestro(SCREENS[name].flow)
  const before = await settle(name, 'before', SCALES[platform].base)
  try {
    change.apply()
    const after = await settle(name, 'settled', SCALES[platform].base)
    const ids = new Set(after.nodes.map((node) => node.id).filter(Boolean))
    // Android keeps the ActivityRecord token across a configuration relaunch, so a relaunch
    // shows as a rise in MainActivity onCreate calls; an unknown count proves nothing either way.
    const counted =
      Number.isInteger(before.identity.onCreate) &&
      Number.isInteger(after.identity.onCreate)
    const recreated =
      before.identity.activity !== after.identity.activity ||
      (counted && after.identity.onCreate > before.identity.onCreate)
    const checks = {
      applied: change.expect(after),
      routeKept: SCREENS[name].anchors.every((anchor) => ids.has(anchor)),
      processKept: before.pid === after.pid,
      activity: counted && (change.inPlace ? !recreated : recreated),
    }
    return {
      screen: name,
      configChange: kind,
      pass: Object.values(checks).every(Boolean),
      checks,
      environment: [before.environment, after.environment],
      activities: [before.identity.activity, after.identity.activity],
      onCreate: [before.identity.onCreate, after.identity.onCreate],
      roots: [before.identity.root, after.identity.root],
      textNodes: [before.nodes.length, after.nodes.length],
    }
  } finally {
    change.restore(prior)
  }
}

const residualBaselineFile = JSON.parse(
  fs.readFileSync(
    path.join(root, 'scripts/lib/fixtures/live-font-residual-baselines.json'),
    'utf8'
  )
)
const residualBaselines = residualBaselineFile.entries

/** One statement against the harness database, bounded, resolving to its row count. */
async function harnessQuery(url, sql, params) {
  return (await harnessStatement(url, sql, params)).rowCount
}

/** One statement against the harness database, bounded, resolving to its rows and row count. */
async function harnessStatement(url, sql, params) {
  const client = new pg.Client({
    connectionString: url,
    connectionTimeoutMillis: 15_000,
    query_timeout: 15_000,
    statement_timeout: 15_000,
  })
  await client.connect()
  try {
    const { rows, rowCount } = await client.query(sql, params)
    return { rows, rowCount }
  } finally {
    await client.end()
  }
}

// Every device change below has a restore step, added before the change is made. The steps run
// once, each on its own, at the end of the run or on SIGINT or SIGTERM.
const guard = installRestoreGuard()
const androidApi =
  platform === 'android'
    ? Number(adb('shell', 'getprop', 'ro.build.version.sdk').trim())
    : undefined
// A 4 MiB event buffer holds a whole journey's wm_on_create_called entries.
if (platform === 'android') adb('logcat', '-b', 'events', '-G', '4M')
// The probe answers in the main buffer; 4 MiB keeps one answer whole however much the app logs.
if (platform === 'android') adb('logcat', '-b', 'main', '-G', '4M')
const previousScale = readScale()
guard.step('font-scale', () => {
  if (platform === 'android' && previousScale === 'null')
    adb('shell', 'settings', 'delete', 'system', 'font_scale')
  else setScale(previousScale)
})
// The device timezone every capture is taken in, set before the first one (runTimezone).
let pinned
// The timezone to put back, known as soon as runTimezone reads it, even if the pin then fails.
let previousTimezone
guard.step('timezone', () => {
  if (previousTimezone && previousTimezone !== pinned?.timezone)
    adb('shell', 'cmd', 'alarm', 'set-timezone', previousTimezone)
})
// The weather banner state the run sets up, and how (ageWeatherSnapshot).
let weather
let runError
const started = Date.now()
const results = []
try {
  if (fingerprint) {
    guard.step('status-bar', () =>
      run('xcrun', ['simctl', 'status_bar', device, 'clear'], { timeout: 60_000 })
    )
    run('xcrun', [
      'simctl',
      'status_bar',
      device,
      'override',
      '--batteryLevel',
      String(fingerprint.battery),
      '--cellularMode',
      'active',
      '--cellularBars',
      String(fingerprint.cellular),
      '--wifiBars',
      String(fingerprint.wifi),
    ])
  }
  if (platform === 'android' && build === 'release') {
    const flags = adb('shell', 'dumpsys', 'package', appId)
    if (/pkgFlags=\[[^\]]*DEBUGGABLE/.test(flags))
      throw new Error('non_debuggable_release_required')
  }
  const ownedEnvFile = path.join(harness, 'owned-env.json')
  if (!fs.existsSync(ownedEnvFile))
    throw new Error(`live_font_harness_required:${ownedEnvFile} is missing`)
  weather = await ageWeatherSnapshot({
    ownedEnv: JSON.parse(fs.readFileSync(ownedEnvFile, 'utf8')),
    query: harnessQuery,
  })
  pinned = runTimezone({
    platform,
    requested: requestedTimezone,
    hostTimezone: process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone,
    adb,
    onPrevious: (previous) => {
      previousTimezone = previous
    },
  })
  // CC-6.15b: Today shows the aged weather from the first capture on (primeTodayWeather).
  await primeTodayWeather({
    screens,
    launch: async () => launch(),
    runFlow: async (flow) => maestro(flow),
  })
  // F-00i (nightly run 43707223465): a build without the probe would fail every capture after
  // three asks each, screen after screen, so the run checks once, before its first screen, and
  // stops with live_font_probe_not_linked. Before the loop (PR 237 review P1), so no screen's own
  // catch, a failed read-version included, can skip it; the outer catch writes the report. The
  // Android receiver registers only in a running app, so that check launches it first.
  if (platform === 'android') launch()
  assertTextProbeLinked({ platform, device, appId, adbBinary, androidApi })
  for (const name of screens) {
    activeVolatile = screenVolatileRegions(name, platform)
    mounts = mountTracker(requiredMounts(SCREENS[name]?.mount))
    const steps = screenRunSteps({
      configChange,
      versionKnown: Boolean(reactNativeVersion),
    })
    // The installed app reports its React Native version; read it once, on the screen the app
    // opens to, before any screen's flow (a modal can hide the root's markers).
    if (steps.includes('read-version')) {
      try {
        launch()
        reactNativeVersion = readEnvironment(
          flattenHierarchy(hierarchy(), { platform, volatile: activeVolatile })
        ).reactNativeVersion
        if (!reactNativeVersion)
          throw new Error('live_font_installed_rn_version_unreadable')
      } catch (error) {
        // A failure before the journey still writes the report and fails the exit code.
        results.push({
          screen: name,
          ...(configChange ? { configChange, pass: false } : {}),
          error: { error: error.message.split(':')[0], message: error.message },
        })
        continue
      }
    }
    if (steps.includes('config-change')) {
      try {
        results.push(await proveConfigChange(name, configChange))
      } catch (error) {
        results.push({
          screen: name,
          configChange,
          pass: false,
          error: { error: error.message },
        })
      }
      continue
    }
    // TEA ruling 3: the iOS Community leg runs on a feed of known length
    // (live-font-community-feed.mjs), published again after the screen however it ends. A signal
    // mid-screen leaves it scoped in the harness's own database, which the next prepare seeds
    // afresh.
    const feed = scopesCommunityFeed({ platform, screen: name })
      ? await scopeCommunityFeed({
          ownedEnv: JSON.parse(fs.readFileSync(ownedEnvFile, 'utf8')),
          query: harnessStatement,
        })
      : null
    let report
    try {
      report = await runScreenJourney({
        io: deviceIo(name),
        platform,
        androidApi,
        name,
        reactNativeVersion,
        residualBaselines,
        label: runLabel,
        timezone: pinned.timezone,
        weatherBanner: weather.weatherBanner,
        androidDensity,
        // The inputs at a proof run's manifest sha, recomputed from git, against HEAD's.
        volatileProofCheck: createVolatileProofCheck({
          platform,
          repoRoot: root,
          changed: (sha) =>
            changedInputs(
              writeManifest({
                leg: 'live-font',
                rev: sha,
                cwd: root,
                requireClean: false,
              }),
              { cwd: root, requireClean: false }
            ),
        }),
      })
    } finally {
      await feed?.restore()
    }
    if (feed) report.communityFeed = { kept: feed.kept, withdrawn: feed.withdrawn.length }
    for (const leg of report.legs) {
      for (const [stage, capture] of Object.entries(leg.evidence))
        leg.evidence[stage] = capture.file
    }
    results.push(report)
  }
} catch (error) {
  // A run that stops early still restores the device and writes its report.
  runError = { error: error.code ?? error.message.split(':')[0], message: error.message }
}
let verdict
guard.finish((restoreErrors) => {
  verdict = configChange
    ? {
        pass: results.length > 0 && results.every((result) => result.pass),
        reasons: results.filter((result) => !result.pass).map((result) => result.screen),
      }
    : aggregateVerdict(results, platform)
  if (runError) verdict = { pass: false, reasons: [runError.error, ...verdict.reasons] }
  const darkBars = statusBarChecks.filter((check) => !check.light)
  if (darkBars.length)
    verdict = {
      pass: false,
      reasons: [
        ...verdict.reasons,
        ...darkBars.map((check) => `status bar: ${check.reason} in ${check.image}`),
      ],
    }
  // A device left changed fails the run, whatever the screens showed.
  if (restoreErrors.length)
    verdict = {
      pass: false,
      reasons: [
        ...verdict.reasons,
        ...restoreErrors.map(({ step, error }) => `restore ${step}: ${error}`),
      ],
    }
  const report = {
    platform,
    device,
    build,
    timezone: pinned?.timezone ?? null,
    weatherBanner: weather?.weatherBanner ?? null,
    weatherAging: weather?.weatherAging ?? null,
    label: runLabel,
    appId,
    reactNativeVersion: reactNativeVersion ?? null,
    androidApi: androidApi ?? null,
    configChange: configChange ?? null,
    scalePath,
    wallSeconds: Math.round((Date.now() - started) / 1000),
    verdict,
    statusBar: statusBarChecks,
    androidRouteRecoveries,
    ...(runError ? { error: runError } : {}),
    restoreErrors,
    results,
  }
  // TEA ruling r48: every capture of the run bound by its sha256 under the run's HEAD, so a later
  // volatile proof can name this run (live-font-volatile-proof.mjs).
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' })
  if (head.status === 0)
    fs.writeFileSync(
      path.join(out, CAPTURE_HASHES),
      JSON.stringify(captureHashes({ dir: out, sha: head.stdout.trim(), fs }), null, 2),
      { mode: 0o600 }
    )
  fs.writeFileSync(
    path.join(out, 'live-font-report.json'),
    JSON.stringify(report, null, 2),
    {
      mode: 0o600,
    }
  )
  // Approval of a known residual is a reviewed diff: diff this file against
  // scripts/lib/fixtures/live-font-residual-baselines.json and commit only entries that meet the
  // six approval rules. Each proposed entry carries the run's timezone, its weather banner and its
  // exact stale keys, and names its proof dir relative to the repository, so the captures can be
  // found; a proof dir outside the repository (symlinks resolved) names none.
  const proposed = proposedBaselines(residualBaselineFile, results, {
    dir: proofDirInRepo(root, out),
    weatherAging: weather?.weatherAging,
  })
  if (proposed)
    fs.writeFileSync(
      path.join(out, 'live-font-residual-baselines.proposed.json'),
      `${JSON.stringify(proposed, null, 2)}\n`,
      { mode: 0o600 }
    )
  console.log(JSON.stringify({ verdict, wallSeconds: report.wallSeconds }))
})
if (runError) console.error(runError.message)
process.exitCode = verdict.pass ? 0 : 1
