// Story CC-6.15e AC3: verify every iOS Debug and Release live-font proof on one runtime.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  CAPTURE_DIGEST,
  CAPTURE_HASHES,
  GIT_SHA,
  captureDigest,
  parseCaptureName,
} from '../lib/live-font-capture-hashes.mjs'
import { assertLiveProvenance } from '../lib/live-font-capture.mjs'
import {
  SCALES,
  SCREENS,
  aggregateVerdict,
  numericScale,
} from '../lib/live-font-journey.mjs'
import { parseBounds, requiredMounts } from '../lib/live-font-scale-proof.mjs'
import { TEXT_PROBE_ASKS, validateTextProbeAnswer } from '../lib/live-font-text-probe.mjs'
import { SDK27_DEVICE_TYPE, SDK27_EVIDENCE } from './ios-sdk27-environment.mjs'
import { newestAttempt } from './run-attempts.mjs'

export const LIVE_FONT_BUILDS = Object.freeze(['debug', 'release'])
export const LIVE_FONT_SCREENS = Object.freeze([
  'home',
  'community',
  'settings',
  'composer',
])
export const LIVE_FONT_ARTIFACT_PREFIX = 'ios-live-font-proof-'
export const LIVE_FONT_REPORT = 'live-font-report.json'
const APP_ID = 'com.couturecast.story68'
const RN_VERSION = '0.88.1'
const ATTEMPT = /^[1-9]\d{0,19}$/
const IOS_SCALES = new Set([SCALES.ios.base, ...SCALES.ios.sequence])
const MAX_RAW_CAPTURE_BYTES = 128 * 1024 * 1024
const MAX_COORDINATE = 1_000_000
const MOUNT = /^live-font-mount-([a-z]+)-([a-z0-9]+)$/
const LIVE_STAGES = ['before', 'immediate', 'settled', 'updated']

const VERSION = /^27\.\d+(?:\.\d+)?$/
const BUILD = /^\d+[A-Za-z][0-9A-Za-z]+$/
const DEVICE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function environmentKey({ xcode, runtime, deviceType }) {
  return [
    xcode.version,
    xcode.build,
    xcode.simulatorSdk,
    runtime.identifier,
    runtime.version,
    runtime.build,
    deviceType,
  ].join('/')
}

function validEnvironment(evidence, device) {
  const { xcode, runtime, deviceType } = evidence ?? {}
  if (!xcode || !runtime || !DEVICE.test(device) || evidence.device !== device)
    return false
  return (
    VERSION.test(xcode.version) &&
    BUILD.test(xcode.build) &&
    VERSION.test(xcode.simulatorSdk) &&
    typeof runtime.version === 'string' &&
    VERSION.test(runtime.version) &&
    BUILD.test(runtime.build) &&
    runtime.identifier ===
      `com.apple.CoreSimulator.SimRuntime.iOS-${runtime.version.replaceAll('.', '-')}` &&
    deviceType === SDK27_DEVICE_TYPE
  )
}

function readJson(text) {
  if (text === null) return null
  try {
    return JSON.parse(text.toString('utf8'))
  } catch {
    return null
  }
}

function failedVerdictReasons(verdict) {
  if (verdict?.pass === true) return []
  const stated = Array.isArray(verdict?.reasons) ? verdict.reasons.map(String) : []
  return stated.length ? stated : ['no passing verdict']
}

function readRegular(file, maxBytes = Infinity) {
  try {
    const stat = fs.lstatSync(file)
    return stat.isFile() && stat.size <= maxBytes ? fs.readFileSync(file) : null
  } catch {
    return null
  }
}

function captureFiles(directory) {
  // Only raw captures are covered here. Scroll records are embedded in the raw captures;
  // screenshots and diagnostic sidecars are separate evidence.
  try {
    return fs.readdirSync(directory).flatMap((file) => {
      const name = file.endsWith('.json') ? file.slice(0, -5) : ''
      return parseCaptureName(name) ? [name] : []
    })
  } catch {
    return null
  }
}

function validCaptureManifest(manifest, sha) {
  return (
    manifest?.version === 1 &&
    manifest?.leg === 'live-font' &&
    manifest?.sha === sha &&
    manifest.captures !== null &&
    typeof manifest.captures === 'object' &&
    !Array.isArray(manifest.captures)
  )
}

function mountIds(root) {
  if (typeof root !== 'string') return null
  const scopes = new Map()
  for (const marker of root.split(',')) {
    const match = MOUNT.exec(marker)
    if (!match) return null
    const [, scope, id] = match
    if (scopes.has(scope) && scopes.get(scope) !== id) return null
    scopes.set(scope, id)
  }
  return scopes
}

function boundedRect(rect) {
  return rect.every((edge) => Number.isFinite(edge) && Math.abs(edge) <= MAX_COORDINATE)
}

function validHierarchy(capture) {
  const box = (bounds) => typeof bounds === 'string' && boundedRect(parseBounds(bounds))
  const isNode = (node) =>
    typeof node?.text === 'string' &&
    node.text !== '' &&
    typeof node.id === 'string' &&
    box(node.bounds) &&
    (node.parent === undefined || box(node.parent))
  if (
    !Array.isArray(capture.nodes) ||
    !capture.nodes.length ||
    !capture.nodes.every(isNode) ||
    !capture.nodes.some((node) => node.text.trim() !== '')
  )
    return false
  if (
    !Array.isArray(capture.controls) ||
    !capture.controls.every(
      (control) =>
        typeof control?.id === 'string' && control.id !== '' && box(control.bounds)
    )
  )
    return false
  if (!box(capture.window)) return false
  const [left, top, right, bottom] = parseBounds(capture.window)
  return right > left && bottom > top
}

function checkedProbe(capture) {
  const { asks, ...answer } = capture.textProbe ?? {}
  const { token, foreground } = answer
  if (typeof token !== 'string' || !/^t[a-z0-9]{1,64}$/.test(token)) return false
  const lastAsk = Array.isArray(asks) && asks.length <= TEXT_PROBE_ASKS && asks.at(-1)
  if (lastAsk?.token !== token || lastAsk?.status !== 'complete') return false
  validateTextProbeAnswer(answer, { platform: 'ios', token })
  if (
    !foreground ||
    foreground.scene !== capture.identity.scene ||
    foreground.window !== capture.identity.window
  )
    return false
  const focused = answer.windows.find((window) => window.id === foreground.windowId)
  const [left, top, right, bottom] = focused.rect
  return (
    boundedRect(focused.rect) &&
    right > left &&
    bottom > top &&
    answer.records.some((record) => record.text.trim() !== '')
  )
}

function checkedRawCapture(capture, screen) {
  if (
    typeof capture.pid !== 'string' ||
    !/^[1-9]\d*$/.test(capture.pid) ||
    !Number.isSafeInteger(Number(capture.pid)) ||
    typeof capture.launch !== 'string' ||
    !/^launch-[1-9]\d*$/.test(capture.launch) ||
    capture.environment?.reactNativeVersion !== RN_VERSION
  )
    return null
  const mounts = mountIds(capture.identity?.root)
  if (
    !mounts ||
    !requiredMounts(SCREENS[screen].mount).every((scope) => mounts.has(scope))
  )
    return null
  try {
    return validHierarchy(capture) && checkedProbe(capture) ? mounts : null
  } catch {
    return null
  }
}

function verifiedCaptures(directory, screen, manifest, reasons) {
  const captures = new Map()
  const files = captureFiles(directory)
  if (!files) reasons.push('raw capture directory unreadable')
  else if (files.some((name) => !Object.hasOwn(manifest.captures, name)))
    reasons.push('unlisted raw capture files')
  for (const [name, digest] of Object.entries(manifest.captures)) {
    const identity = parseCaptureName(name)
    if (
      identity?.screen !== screen ||
      !IOS_SCALES.has(identity.scale) ||
      typeof digest !== 'string' ||
      !CAPTURE_DIGEST.test(digest)
    ) {
      reasons.push('invalid raw capture manifest entry')
      continue
    }
    const bytes = readRegular(path.join(directory, `${name}.json`), MAX_RAW_CAPTURE_BYTES)
    if (!bytes || captureDigest(bytes) !== digest) {
      reasons.push(`raw capture missing or hash differs: ${name}`)
      continue
    }
    const capture = readJson(bytes)
    if (
      capture?.stage !== identity.stage ||
      capture?.fontScale !== numericScale('ios', identity.scale)
    ) {
      reasons.push(`raw capture stage or scale differs: ${name}`)
      continue
    }
    const mounts = checkedRawCapture(capture, screen)
    if (!mounts) {
      reasons.push(`invalid raw capture evidence: ${name}`)
      continue
    }
    captures.set(name, { ...identity, capture, mounts })
  }
  return captures
}

function replayTransition(captures, transition, reasons) {
  const { from, to, evidence } = transition ?? {}
  const stages = [
    ['before', 'before', from],
    ['immediate', 'immediate', to],
    ['settled', 'settled', to],
    ['updated', 'updated', to],
    ['coldBefore', 'cold', from],
    ['coldBeforeUpdated', 'cold', from],
    ['cold', 'cold', to],
    ['coldUpdated', 'cold', to],
  ]
  const selected = Object.fromEntries(
    stages.map(([field]) => [field, captures.get(evidence?.[field])])
  )
  const missing = stages.filter(([field, stage, scale]) => {
    const capture = selected[field]
    return capture?.stage !== stage || capture?.scale !== scale
  })
  const caption = `transition ${from}->${to}`
  if (missing.length) {
    reasons.push(
      `${caption} missing verified captures: ${missing.map(([field]) => field).join(', ')}`
    )
    return []
  }
  if (new Set(Object.values(selected)).size !== stages.length) {
    reasons.push(`${caption} reuses a capture within the transition`)
    return []
  }
  const raw = Object.fromEntries(
    Object.entries(selected).map(([field, record]) => [field, record.capture])
  )
  try {
    assertLiveProvenance({ ...raw, platform: 'ios' })
  } catch (error) {
    reasons.push(`${caption} raw provenance failed: ${error.message}`)
  }
  return LIVE_STAGES.map((stage) => selected[stage])
}

function liveContinuityProblems(records) {
  if (!records.length) return []
  const { capture: first } = records[0]
  const problems = []
  if (
    records.some(
      ({ capture }) =>
        capture.pid !== first.pid ||
        capture.launch !== first.launch ||
        capture.identity.scene !== first.identity.scene ||
        capture.identity.window !== first.identity.window
    )
  )
    problems.push('raw live captures changed process, launch, scene or window')
  const scopes = new Map()
  for (const { mounts } of records)
    for (const [scope, id] of mounts) {
      if (scopes.has(scope) && scopes.get(scope) !== id)
        return [...problems, 'raw live captures changed a React mount']
      scopes.set(scope, id)
    }
  return problems
}

function captureProblems(directory, screen, sha, transitions) {
  const manifest = readJson(readRegular(path.join(directory, CAPTURE_HASHES)))
  if (!validCaptureManifest(manifest, sha))
    return ['missing or invalid capture hashes for the expected candidate']
  const reasons = []
  const captures = verifiedCaptures(directory, screen, manifest, reasons)
  if (!captures.size) reasons.push('no verified raw captures')
  const live = transitions.flatMap((transition) =>
    replayTransition(captures, transition, reasons)
  )
  return reasons.concat(liveContinuityProblems(live))
}

function reportIdentityProblems(report, { build, sha, runAttempt }) {
  const expected = {
    platform: 'ios',
    build,
    label: build,
    appId: APP_ID,
    reactNativeVersion: RN_VERSION,
    sha,
    runAttempt,
  }
  return Object.entries(expected).flatMap(([field, value]) =>
    report[field] === value ? [] : [`report ${field} differs; expected ${value}`]
  )
}

/** A uniquely labeled report for one build and screen, with its simulator and captures. */
function legVerdict(directory, { build, screen, sha, runAttempt }) {
  const missing = { build, screen, pass: false, reasons: ['no live font report'] }
  try {
    if (!fs.lstatSync(directory).isDirectory()) return missing
  } catch {
    return missing
  }
  const text = readRegular(path.join(directory, LIVE_FONT_REPORT))
  if (text === null) return missing
  const report = readJson(text)
  if (!report) return { ...missing, reasons: ['report is no JSON'] }
  const reasons = reportIdentityProblems(report, { build, sha, runAttempt })
  const screens = Array.isArray(report.results)
    ? report.results.map((result) => result?.screen)
    : []
  const expectedScreen = screens.length === 1 && screens[0] === screen
  if (expectedScreen)
    reasons.push(...failedVerdictReasons(aggregateVerdict(report.results, 'ios')))
  else reasons.push(`screens ${screens.join(',') || 'none'}`)
  const transitions = expectedScreen ? report.results[0].legs : null
  reasons.push(
    ...captureProblems(
      directory,
      screen,
      sha,
      Array.isArray(transitions) ? transitions : []
    )
  )
  reasons.push(...failedVerdictReasons(report.verdict))
  const environment = readJson(readRegular(path.join(directory, SDK27_EVIDENCE)))
  if (!validEnvironment(environment, report.device))
    reasons.push('missing or invalid iOS 27 environment')
  return {
    build,
    screen,
    pass: reasons.length === 0,
    wallSeconds: Number.isFinite(report.wallSeconds) ? report.wallSeconds : null,
    environment,
    reasons,
  }
}

/**
 * Every matrix leg must pass on the same toolchain, runtime and device model. Each leg's newest
 * attempt up to this one counts, and its report must name that attempt.
 */
export function mergeLiveFontLegs(directory, { sha, runAttempt } = {}) {
  if (!GIT_SHA.test(sha ?? '') || !ATTEMPT.test(runAttempt ?? ''))
    throw new Error('ios_live_font_candidate_and_attempt_required')
  const legs = LIVE_FONT_BUILDS.flatMap((build) =>
    LIVE_FONT_SCREENS.map((screen) => {
      const name = `${LIVE_FONT_ARTIFACT_PREFIX}${build}-${screen}`
      const newest = newestAttempt(directory, name, runAttempt)
      return legVerdict(newest?.path ?? path.join(directory, name), {
        build,
        screen,
        sha,
        runAttempt: newest?.attempt,
      })
    })
  )
  const passed = legs.filter((leg) => leg.pass)
  if (new Set(passed.map((leg) => environmentKey(leg.environment))).size > 1)
    for (const leg of passed) {
      leg.pass = false
      leg.reasons.push('Xcode, simulator runtime, or model differs between matrix legs')
    }
  return { pass: legs.every((leg) => leg.pass), legs }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const [action, directory, sha, runAttempt, ...extra] = process.argv.slice(2)
  if (
    action !== 'merge' ||
    !directory ||
    !GIT_SHA.test(sha ?? '') ||
    !ATTEMPT.test(runAttempt ?? '') ||
    extra.length
  ) {
    console.error(
      'usage: ios-live-font-legs.mjs merge <directory> <candidate-sha> <run-attempt>'
    )
    process.exit(2)
  }
  const merged = mergeLiveFontLegs(directory, { sha, runAttempt })
  console.log(JSON.stringify({ iosLiveFontLegs: merged }))
  for (const leg of merged.legs)
    if (!leg.pass)
      console.error(
        `::error::live font ${leg.build}/${leg.screen}: ${leg.reasons.join('; ')}`
      )
  process.exitCode = merged.pass ? 0 : 1
}
