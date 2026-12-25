// CC-6.15e D14 and X-IPAD-ANCHOR. The existing iOS lane boots the owned iPad, installs
// the Debug Story68 client, starts Metro and signs the fixture member in before this proof.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { bundleUrlFromManifest, getWithin } from '../e2e-share-card/warm-metro.mjs'
import { createTextProbe, validateTextProbeAnswer } from '../lib/live-font-text-probe.mjs'
import { memoryBuildDigest } from '../lib/mobile-memory.mjs'
import { nativeDevClientPath } from '../lib/story68-native-build.mjs'
import { runShareSheetUITest } from '../lib/story69-share-sheet.mjs'
import { bootedDeviceEvidence, SDK27_IPAD_DEVICE_TYPE } from './ios-sdk27-environment.mjs'
import { readInfoPlist } from './ios-release-local-network.mjs'
import { requireOwnedStartupDevice } from './native-ios-device-cleanup.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const APP_ID = 'com.couturecast.story68'
const METRO = 'http://127.0.0.1:8089'
const TEST =
  'ShareCardShareSheetUITests/testIPadWindowResizeKeepsComposerAndAnchoredShare'
const MARKER = 'CC615E_IPAD_OBSERVATION'
const SIPS = '/usr/bin/sips'
const PNG = Buffer.from('89504e470d0a1a0a', 'hex')
const SHA = /^[a-f0-9]{40}$/
const SHA256 = /^[a-f0-9]{64}$/
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const abort = (code) => {
  throw new Error(`ios_ipad_${code}`)
}
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const run = (file, args) =>
  execFileSync(file, args, {
    cwd: root,
    encoding: 'utf8',
    timeout: 90_000,
    maxBuffer: 8 * 1024 * 1024,
  })
const writeJson = (file, record) =>
  fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n', {
    mode: 0o600,
    flag: 'wx',
  })

function verifyRunner(device, directory, out) {
  if (
    process.platform !== 'darwin' ||
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    process.env.GITHUB_JOB !== 'ios-build' ||
    !UUID.test(device ?? '') ||
    !path.isAbsolute(out ?? '')
  )
    abort('owned_hosted_runner_required')
  requireOwnedStartupDevice(device, directory)
  const evidence = json(path.join(out, 'ios-environment.json'))
  const current = bootedDeviceEvidence({
    device,
    run,
    deviceType: SDK27_IPAD_DEVICE_TYPE,
  })
  if (!isDeepStrictEqual(evidence, current)) abort('environment_mismatch')
  return current
}

function verifiedHead() {
  const candidate = run('git', ['rev-parse', 'HEAD']).trim()
  const { GITHUB_RUN_ID: runId, GITHUB_RUN_ATTEMPT: runAttempt } = process.env
  if (
    !SHA.test(candidate) ||
    candidate !== process.env.GITHUB_SHA ||
    !/^[1-9]\d*$/.test(runId ?? '') ||
    !/^[1-9]\d*$/.test(runAttempt ?? '')
  )
    abort('run_identity_required')
  if (
    run('git', [
      'status',
      '--porcelain',
      '--untracked-files=normal',
      '--',
      'apps/mobile',
      'packages',
      'package.json',
      'package-lock.json',
      'scripts',
      'maestro',
    ]).trim()
  )
    abort('dirty_build_inputs')
  return { candidate, runId, runAttempt }
}

function verifyApp(simctl, device, environment) {
  const app = nativeDevClientPath('ios')
  const installed = simctl('get_app_container', device, APP_ID, 'app').trim()
  if (
    !path.isAbsolute(installed) ||
    !installed.includes(`/Devices/${device}/data/Containers/Bundle/Application/`)
  )
    abort('installed_app_not_owned')
  const plist = readInfoPlist(app)
  if (
    plist?.CFBundleIdentifier !== APP_ID ||
    !plist.CFBundleSupportedPlatforms?.includes('iPhoneSimulator') ||
    plist.DTSDKName !== `iphonesimulator${environment.xcode.simulatorSdk}` ||
    plist.DTXcodeBuild !== environment.xcode.build ||
    fs.existsSync(path.join(app, 'main.jsbundle'))
  )
    abort('debug_sdk27_app_required')
  const artifactDigest = memoryBuildDigest(app)
  const installedDigest = memoryBuildDigest(installed)
  if (installedDigest !== artifactDigest) abort('installed_app_digest_mismatch')
  return {
    artifactDigest,
    installedDigest,
    orientationPolicy: {
      supportedPhoneOrientations: plist.UISupportedInterfaceOrientations ?? [],
      supportedIpadOrientations: plist['UISupportedInterfaceOrientations~ipad'] ?? [],
      requiresFullScreen: plist.UIRequiresFullScreen === true,
    },
  }
}

function managedMetroPid(directory) {
  const { harnessPid, metroPid } = json(path.join(directory, 'owned-metro-process.json'))
  if (![harnessPid, metroPid].every((pid) => Number.isSafeInteger(pid) && pid > 1))
    abort('metro_ownership_missing')
  const parent = run('ps', ['-p', String(metroPid), '-o', 'ppid=']).trim()
  const cwd = run('lsof', ['-a', '-p', String(metroPid), '-d', 'cwd', '-Fn'])
    .split('\n')
    .find((line) => line.startsWith('n'))
    ?.slice(1)
  const listeners = run('lsof', [
    '-nP',
    '-a',
    '-p',
    String(metroPid),
    '-iTCP:8089',
    '-sTCP:LISTEN',
    '-t',
  ])
    .trim()
    .split('\n')
  if (
    parent !== String(harnessPid) ||
    !cwd ||
    fs.realpathSync(cwd) !== fs.realpathSync(path.join(root, 'apps/mobile')) ||
    listeners.length !== 1 ||
    listeners[0] !== String(metroPid)
  )
    abort('metro_listener_not_owned')
  return metroPid
}

export async function metroProof(
  directory,
  { get = getWithin, ownedPid = managedMetroPid } = {}
) {
  const pid = ownedPid(directory)
  const manifest = await get(METRO, {
    headers: {
      'expo-platform': 'ios',
      accept: 'application/expo+json, application/json',
    },
    timeoutMs: 30_000,
  })
  const { url, source } = bundleUrlFromManifest(
    manifest.body.toString('utf8'),
    METRO,
    'ios'
  )
  const launch = new URL(url)
  if (
    !manifest.ok ||
    source !== 'manifest' ||
    launch.origin !== METRO ||
    launch.searchParams.get('platform') !== 'ios' ||
    launch.searchParams.get('dev') !== 'true' ||
    launch.searchParams.get('lazy') === 'true'
  )
    abort('metro_debug_manifest_required')
  const bundle = await get(url, { timeoutMs: 150_000 })
  if (!bundle.ok || !bundle.body.length || ownedPid(directory) !== pid)
    abort('metro_bundle_unavailable')
  return {
    origin: METRO,
    pid,
    sha256: hash(bundle.body),
    bytes: bundle.body.length,
    publicConfigSha256: hash(
      fs.readFileSync(path.join(directory, 'public-build-env.json'))
    ),
  }
}

function appPid(simctl, device) {
  const rows = simctl('spawn', device, 'launchctl', 'list')
    .split('\n')
    .map((row) => row.trim().split(/\s+/))
    .filter(([, , label]) => label?.startsWith(`UIKitApplication:${APP_ID}[`))
    .map(([pid]) => Number(pid))
  if (rows.length !== 1 || !Number.isSafeInteger(rows[0]) || rows[0] < 1)
    abort('app_pid_unavailable')
  return rows[0]
}

export function makeSceneRoute(probe, pid, witnesses) {
  return (request, response) => {
    if (request.method !== 'GET' || request.url !== '/ipad-scene') return false
    try {
      const answer = probe.read()
      const focus = answer.foreground
      const window = answer.windows.find(
        (entry) => entry.focused && entry.id === focus?.windowId
      )
      if (!focus || !window) abort('focused_scene_missing')
      const sample = {
        token: answer.token,
        scene: focus.scene,
        window: focus.window,
        pid: pid(),
        bounds: window.rect,
      }
      witnesses.set(sample.token, sample)
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify(sample))
    } catch {
      response.writeHead(503).end()
    }
    return true
  }
}

const near = (a, b, tolerance = 1) => Math.abs(a - b) <= tolerance
const frame = (value) =>
  value &&
  ['x', 'y', 'width', 'height'].every((key) => Number.isFinite(value[key])) &&
  value.width > 0 &&
  value.height > 0
const within = (inner, outer) =>
  frame(inner) &&
  frame(outer) &&
  inner.x >= outer.x - 1 &&
  inner.y >= outer.y - 1 &&
  inner.x + inner.width <= outer.x + outer.width + 1 &&
  inner.y + inner.height <= outer.y + outer.height + 1
const sameSize = (a, b, tolerance = 2) =>
  near(a.width, b.width, tolerance) && near(a.height, b.height, tolerance)
const widthChanged = (a, b) => Math.abs(a.width - b.width) >= 32

function assertStep(step, witnesses, reference) {
  const sample = step?.scene
  const witness = witnesses.get(sample?.token)
  if (!witness || !isDeepStrictEqual(sample, witness) || !frame(step.screenWindow))
    abort('scene_receipt_mismatch')
  const [left, top, right, bottom] = sample.bounds
  if (
    !sameSize(step.screenWindow, { width: right - left, height: bottom - top }) ||
    !UUID.test(sample.scene) ||
    !UUID.test(sample.window)
  )
    abort('window_snapshot_invalid')
  if (![1, 2, 3, 4].includes(step.deviceOrientation)) abort('device_orientation_unknown')
  if (
    reference &&
    (step.deviceOrientation !== reference.deviceOrientation ||
      sample.scene !== reference.scene.scene ||
      sample.window !== reference.scene.window ||
      sample.pid !== reference.scene.pid)
  )
    abort('scene_window_pid_or_orientation_changed')
}

function assertAnchor(anchor, win) {
  const native = anchor?.nativeAnchor
  const share = anchor?.share
  if (
    !frame(native) ||
    !within(share, win) ||
    !within(anchor.popup, win) ||
    !near(native.x + win.x, share.x) ||
    !near(native.y + win.y, share.y) ||
    !sameSize(native, share, 1)
  )
    abort('popover_anchor_mismatch')
  const popup = anchor.popup
  const xGap = Math.max(
    0,
    popup.x - (share.x + share.width),
    share.x - (popup.x + popup.width)
  )
  const yGap = Math.max(
    0,
    popup.y - (share.y + share.height),
    share.y - (popup.y + popup.height)
  )
  if (Math.hypot(xGap, yGap) > 56) abort('resized_popover_detached_from_share')
}

export function validateObservation(value, witnesses) {
  const { before, resized: smaller, resizedAgain, afterClose } = value ?? {}
  const steps = [before, smaller, resizedAgain, afterClose]
  for (const step of steps) assertStep(step, witnesses, before)
  if (new Set(steps.map((step) => step.scene.token)).size !== steps.length)
    abort('scene_receipts_not_fresh')
  if (
    !widthChanged(before.screenWindow, smaller.screenWindow) ||
    !widthChanged(smaller.screenWindow, resizedAgain.screenWindow) ||
    !sameSize(resizedAgain.screenWindow, afterClose.screenWindow)
  )
    abort('genuine_window_resize_required')
  assertAnchor(value.initialAnchor, smaller.screenWindow)
  assertAnchor(value.finalAnchor, resizedAgain.screenWindow)
  return value
}

export function closedObservation(log) {
  const reports = [
    ...log.matchAll(/\bCC615E_IPAD_OBSERVATION\|([A-Za-z0-9+/=]+)(?=\s|$)/g),
  ]
  if (reports.length !== 1 || reports[0][1].length > 16_384) abort('observation_missing')
  try {
    return JSON.parse(Buffer.from(reports[0][1], 'base64').toString('utf8'))
  } catch {
    return abort('observation_invalid')
  }
}

// The bundle holds this one test, so every attachment is exported and screenshotAttachment picks by
// identifier. `--test-id` finds the test only as `Class/method()` (Xcode 27.2), and the bare name
// ended run 51820056812 after the proof itself had passed.
export function exportedAttachments(execute, result, output) {
  execute('xcrun', [
    'xcresulttool',
    'export',
    'attachments',
    '--path',
    result,
    '--output-path',
    output,
  ])
  return json(path.join(output, 'manifest.json'))
}

export function screenshotAttachment(manifest, device, name) {
  const matching = Array.isArray(manifest)
    ? manifest.filter(
        ({ testIdentifier }) => testIdentifier === TEST || testIdentifier === `${TEST}()`
      )
    : []
  const shots = matching
    .flatMap(({ attachments }) => attachments ?? [])
    .filter((shot) => {
      const title = shot.suggestedHumanReadableName ?? ''
      return (
        shot.deviceId?.toLowerCase() === device.toLowerCase() &&
        shot.isAssociatedWithFailure === false &&
        (title === name ||
          title === `${name}.png` ||
          (title.startsWith(`${name}_`) && title.endsWith('.png'))) &&
        /^[a-zA-Z0-9._-]+\.png$/.test(shot.exportedFileName)
      )
    })
  if (shots.length !== 1) abort('popover_screenshot_missing')
  return shots[0].exportedFileName
}

// A metadata-only read succeeds even for a PNG with valid chunks but a corrupt IDAT.
function decodedScreenshotMetadata(file, inspect) {
  const directory = fs.mkdtempSync(path.join(path.dirname(file), '.ipad-raster-'))
  const raster = path.join(directory, 'decoded.tiff')
  try {
    // A different destination format obliges ImageIO to decode and write the pixels.
    inspect(SIPS, ['-s', 'format', 'tiff', file, '--out', raster])
    const info = fs.lstatSync(raster)
    if (!info.isFile() || !info.size) abort('popover_screenshot_decode_failed')
    return inspect(SIPS, [
      '-g',
      'format',
      '-g',
      'pixelWidth',
      '-g',
      'pixelHeight',
      raster,
    ])
  } catch {
    return abort('popover_screenshot_decode_failed')
  } finally {
    fs.rmSync(directory, { recursive: true, force: true })
  }
}

export function verifyScreenshot(file, observation, inspect = run) {
  if (!fs.lstatSync(file).isFile()) abort('popover_screenshot_missing')
  const bytes = fs.readFileSync(file)
  if (!bytes.subarray(0, 8).equals(PNG) || bytes.length < 1024)
    abort('popover_screenshot_invalid')
  const sha256 = hash(bytes)
  if (!SHA256.test(observation?.sha256 ?? '') || sha256 !== observation.sha256)
    abort('popover_screenshot_provenance_mismatch')
  const metadata = decodedScreenshotMetadata(file, inspect)
  const pixelWidth = Number(/^\s*pixelWidth: (\d+)$/m.exec(metadata)?.[1])
  const pixelHeight = Number(/^\s*pixelHeight: (\d+)$/m.exec(metadata)?.[1])
  if (
    !/^\s*format: tiff$/m.test(metadata) ||
    pixelWidth !== observation.pixelWidth ||
    pixelHeight !== observation.pixelHeight ||
    pixelWidth < 768 ||
    pixelHeight < 768
  )
    abort('popover_screenshot_provenance_mismatch')
  return { bytes, pixelWidth, pixelHeight, sha256 }
}

// A UIKit popover can contain UILabels unknown to the strict text-layout oracle. This
// witness needs only the checked token, foreground identity and window geometry.
export function validateSceneAnswer(answer, options) {
  return validateTextProbeAnswer(
    answer?.error ? answer : { ...answer, records: [], elements: [] },
    options
  )
}

async function runProof(device, out) {
  const harness = path.resolve(
    process.env.CC68_HARNESS_DIR ?? '_bmad-output/test-artifacts/story-6-8/runtime'
  )
  const environment = verifyRunner(device, harness, out)
  const identity = verifiedHead()
  const simctl = (...args) => run('xcrun', ['simctl', ...args])
  const app = verifyApp(simctl, device, environment)
  const metro = await metroProof(harness)
  const probe = createTextProbe({
    platform: 'ios',
    device,
    appId: APP_ID,
    answerMs: 4_000,
    validate: validateSceneAnswer,
  })
  const witnesses = new Map()
  const directory = fs.mkdtempSync(path.join(harness, 'ipad-xctest-'))
  const ipad = {
    source: 'ShareCardIPadWindowUITests.swift',
    testIdentifier: TEST,
    marker: MARKER,
  }
  const test = await runShareSheetUITest(
    {
      root,
      directory,
      device,
      appId: APP_ID,
      run,
      catalog: json(path.join(root, 'apps/mobile/assets/locales/en-US.json')),
      read: (name) => json(path.join(harness, name)),
      openUrl: (url) => simctl('openurl', device, url),
      additionalFixtureRoutes: [
        makeSceneRoute(probe, () => appPid(simctl, device), witnesses),
      ],
    },
    { ipad }
  )
  if (test.tests !== 1) abort('unexpected_test_count')
  const observed = validateObservation(closedObservation(test.log), witnesses)
  if (
    appPid(simctl, device) !== observed.afterClose.scene.pid ||
    managedMetroPid(harness) !== metro.pid
  )
    abort('owned_process_changed')
  const attachments = path.join(directory, 'attachments')
  const manifest = exportedAttachments(run, test.result, attachments)
  const screenshot = 'ipad-anchor-proof.png'
  const resizedScreenshot = 'ipad-resized-popover-proof.png'
  const anchorFile = screenshotAttachment(manifest, device, 'cc615e-ipad-anchor')
  const dragFile = screenshotAttachment(
    manifest,
    device,
    'cc615e-ipad-popover-after-drag'
  )
  if (anchorFile === dragFile) abort('popover_screenshot_provenance_mismatch')
  const { bytes: anchor, ...anchorImage } = verifyScreenshot(
    path.join(attachments, anchorFile),
    observed.anchorScreenshot
  )
  const { bytes: resizedPopover, ...resizedImage } = verifyScreenshot(
    path.join(attachments, dragFile),
    observed.resizedPopoverScreenshot
  )
  // The device proof observes orientation during the drags. It does not test a lock.
  fs.writeFileSync(path.join(out, screenshot), anchor, { mode: 0o600, flag: 'wx' })
  fs.writeFileSync(path.join(out, resizedScreenshot), resizedPopover, {
    mode: 0o600,
    flag: 'wx',
  })
  writeJson(path.join(out, 'ios-ipad-report.json'), {
    version: 1,
    ...identity,
    device,
    environment,
    app,
    metro,
    observed,
    cases: {
      sceneResize: 'passed',
      anchoredShare: 'passed',
      orientationLock: 'unobserved',
    },
    anchor: {
      ...anchorImage,
      testIdentifier: TEST,
      xcresultAttachment: anchorFile,
    },
    resizedPopover: {
      screenshot: resizedScreenshot,
      ...resizedImage,
      testIdentifier: TEST,
      xcresultAttachment: dragFile,
    },
  })
}

if (
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [, , device, out] = process.argv
  try {
    await runProof(device, out)
  } catch (error) {
    const message = String(error?.message)
    console.error(
      `::error::${/^ios_ipad_[a-z_]+$/.test(message) ? message : 'ios_ipad_proof_failed'}`
    )
    process.exitCode = 1
  }
}
