#!/usr/bin/env node
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15c AC4 (spec-6-15 D12, T11 in backlog-coord/6.15c-test-plan.md): Release memory of this
// head against the Step 1 (SDK 55) control on one device. The control's Release build is signed in
// (Android through its debug client under the pinned key, as scripts/run-upgrade-journey.mjs
// does; the iOS simulator directly) and measured; then this head's Release build goes over it
// (session kept) and is measured the same way. Each measurement is a cold start, the
// maestro/memory/journey.yaml pass repeated for 30 minutes, then two minutes idle on Home, with the
// app's memory sampled every 10 s (scripts/lib/mobile-memory.mjs). A run whose app was not running
// at a sample (a crash) or that ran short proves nothing and fails.
//
//   node scripts/run-memory-journey.mjs --platform android|ios --device <serial|udid> \
//     --control <apk|app> --candidate <apk|app> --out <dir> [--control-debug <apk>] \
//     [--harness <Story 6.8 runtime dir>]
//
// It writes <out>/memory-<platform>.json after every pass (review M1: a run cut short still leaves
// its evidence), with each run's summary and samples and the candidate build's SHA-256
// (scripts/ci/memory-artifact.mjs joins both platforms into the hold's artifact). The installed
// Release receipts compare the full APK or iOS app tree against those build digests. The passes go
// through the repository's synchronous Maestro driver (scripts/lib/maestro-driver-sync.mjs),
// each with its own limit; a separate process samples the memory meanwhile
// (scripts/lib/memory-sampler.mjs), retrying a failed reading so a tool error is never a crash.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { androidAdbBinary } from './lib/android-adb-binary.mjs'
import { createSyncMaestro } from './lib/maestro-driver-sync.mjs'
import { dumpsysDebuggable } from './lib/minified-debuggable-evidence.mjs'
import { localNetworkKeys, readInfoPlist } from './ci/ios-release-local-network.mjs'
import { growthProblem } from './ci/mobile-release-hold.mjs'
import { readSamples } from './lib/memory-sampler.mjs'
import {
  JOURNEY_MS,
  SAMPLE_EVERY_MS,
  SETTLE_MS,
  memoryBuildDigest,
  summarizeRun,
} from './lib/mobile-memory.mjs'

// One pass takes one to three minutes; a pass past this limit is killed and counted as failed.
const PASS_TIMEOUT_MS = 5 * 60 * 1000

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`)
  return at < 0 ? fallback : argv[at + 1]
}
const platform = option('platform')
const device = option('device')
const appId = 'com.couturecast.story68'
const harnessDir = path.resolve(
  option(
    'harness',
    process.env.CC68_HARNESS_DIR ?? '_bmad-output/test-artifacts/story-6-8/runtime'
  )
)
const artifact = (name) => option(name) && path.resolve(option(name))
const control = artifact('control')
const candidate = artifact('candidate')
const controlDebug = artifact('control-debug')
if (
  !['android', 'ios'].includes(platform) ||
  !device ||
  !control ||
  !candidate ||
  !option('out')
)
  throw new Error(
    'usage: --platform android|ios --device <id> --control <apk|app> --candidate <apk|app> --out <dir>'
  )
if (platform === 'android' && !controlDebug)
  throw new Error('memory_control_debug_required: --control-debug <apk>')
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
    const error = new Error(
      `memory_command_failed:${path.basename(binary)} ${args.slice(0, 3).join(' ')}:${result.status ?? result.error?.code}`
    )
    // The Maestro driver reads a failed command's whole output to tell a dead driver apart.
    Object.defineProperty(error, 'output', {
      value: `${result.stdout}\n${result.stderr}`,
    })
    throw error
  }
  return result.stdout ?? ''
}
const adb = (...args) => run(adbBinary, ['-s', device, ...args])
const simctl = (...args) => run('xcrun', ['simctl', ...args])
const harness = (command) =>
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
    ],
    { timeout: 900_000 }
  )
const maestroBinary = fs.existsSync(path.join(os.homedir(), '.maestro/bin/maestro'))
  ? path.join(os.homedir(), '.maestro/bin/maestro')
  : 'maestro'
const maestroRun = createSyncMaestro({
  platform,
  device,
  adb: (args) => run(adbBinary, ['-s', device, ...args]),
  maestro: (args, options) => run(maestroBinary, args, options),
})
const pause = (ms) => spawnSync('sleep', [String(ms / 1000)])

/** One journey pass through the driver, killed past its limit; true when it passed. */
function journeyPass(label, flow = 'maestro/memory/journey.yaml') {
  try {
    maestroRun(
      [
        '--device',
        device,
        'test',
        '--debug-output',
        path.join(out, 'maestro', label),
        '-e',
        `MAESTRO_APP_ID=${appId}`,
        path.join(root, flow),
      ],
      { timeout: PASS_TIMEOUT_MS }
    )
    return true
  } catch {
    return false
  }
}

function coldStart() {
  if (platform === 'android') {
    adb('shell', 'am', 'force-stop', appId)
    adb('shell', 'am', 'start', '-W', '-n', `${appId}/.MainActivity`)
  } else {
    run('xcrun', ['simctl', 'terminate', device, appId], { tolerate: true })
    simctl('launch', device, appId)
  }
}

const report = {
  platform,
  device,
  appId,
  controlSha: process.env.MEMORY_CONTROL_SHA ?? null,
  candidateSha: process.env.MEMORY_CANDIDATE_SHA ?? null,
  journeyMs: JOURNEY_MS,
  settleMs: SETTLE_MS,
  sampleEveryMs: SAMPLE_EVERY_MS,
  passTimeoutMs: PASS_TIMEOUT_MS,
}
const writeReport = () =>
  fs.writeFileSync(
    path.join(out, `memory-${platform}.json`),
    `${JSON.stringify(report, null, 2)}\n`,
    { mode: 0o600 }
  )

/** A cold start, the 30-minute journey and the settle, sampled; the run's summary and samples. */
function measure(name) {
  coldStart()
  const samplesFile = path.join(out, `samples-${name}.jsonl`)
  fs.writeFileSync(samplesFile, '', { mode: 0o600 })
  const startedAt = Date.now()
  const sampler = spawn(
    process.execPath,
    [
      path.join(root, 'scripts/lib/memory-sampler.mjs'),
      '--platform',
      platform,
      '--device',
      device,
      '--app-id',
      appId,
      '--adb',
      adbBinary,
      '--every',
      String(SAMPLE_EVERY_MS),
      '--out',
      samplesFile,
    ],
    { cwd: root, stdio: 'ignore' }
  )
  const progress = { name, passes: 0, failedPasses: [] }
  report[name] = progress
  try {
    while (Date.now() - startedAt < JOURNEY_MS) {
      progress.passes += 1
      if (!journeyPass(`${name}-${progress.passes}`))
        progress.failedPasses.push(progress.passes)
      progress.elapsedMs = Date.now() - startedAt
      writeReport()
      // Two failed passes in a row mean the app left the journey (a crash or a stuck screen).
      const [last, before] = progress.failedPasses.slice(-2).reverse()
      if (last === progress.passes && before === progress.passes - 1) break
    }
    // CodeRabbit (PR 350): the settle is measured on Home. The last pass can end elsewhere when
    // its own Home tap failed, so Home is shown and checked before the settle begins.
    progress.homeBeforeSettle = journeyPass(`${name}-home`, 'maestro/memory/home.yaml')
    const journeyEndAt = Date.now()
    pause(SETTLE_MS + SAMPLE_EVERY_MS)
    const samples = readSamples(fs.readFileSync(samplesFile, 'utf8'), {
      startedAt,
      journeyEndAt,
    })
    const summary = progress.homeBeforeSettle
      ? summarizeRun(samples, { journeyRanMs: journeyEndAt - startedAt })
      : { problem: 'Home was not showing when the settle began' }
    Object.assign(progress, { summary, samples })
  } finally {
    sampler.kill('SIGKILL')
    writeReport()
  }
  return progress
}

function iosAppIdentity(file) {
  const plist = readInfoPlist(file)
  const executable = plist.CFBundleExecutable
  const localKeys = localNetworkKeys(plist)
  if (
    plist.CFBundleIdentifier !== appId ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(executable ?? '') ||
    localKeys.length
  )
    throw new Error('memory_embedded_release_bundle_required')
  const files = [path.join(file, executable), path.join(file, 'main.jsbundle')]
  if (
    !files.every(
      (entry) =>
        fs.existsSync(entry) && fs.statSync(entry).isFile() && fs.statSync(entry).size > 0
    )
  )
    throw new Error('memory_embedded_release_bundle_required')
  return {
    executableDigest: memoryBuildDigest(files[0]),
    bundleDigest: memoryBuildDigest(files[1]),
  }
}

function proveRelease(name, file) {
  const artifactDigest = report[`${name}Digest`]
  if (platform === 'android') {
    if (dumpsysDebuggable(adb('shell', 'dumpsys', 'package', appId), appId))
      throw new Error(`memory_non_debuggable_release_required:${name}`)
    const installed = adb('shell', 'pm', 'path', appId).trim()
    const apk = /^package:(\/data\/app\/[A-Za-z0-9_~+=./-]+\/base\.apk)$/.exec(
      installed
    )?.[1]
    const installedDigest =
      apk && adb('shell', 'toybox', 'sha256sum', apk).trim().split(/\s+/)[0]
    if (installedDigest !== artifactDigest)
      throw new Error(`memory_installed_release_digest_mismatch:${name}`)
    return { artifactDigest, debuggable: false, installedDigest }
  }
  const expected = iosAppIdentity(file)
  const installedApp = simctl('get_app_container', device, appId, 'app').trim()
  const installed = iosAppIdentity(installedApp)
  const installedDigest = memoryBuildDigest(installedApp)
  if (
    installedDigest !== artifactDigest ||
    installed.executableDigest !== expected.executableDigest ||
    installed.bundleDigest !== expected.bundleDigest
  )
    throw new Error(`memory_installed_release_digest_mismatch:${name}`)
  return {
    artifactDigest,
    installedDigest,
    localNetworkKeys: [],
    ...expected,
    installedExecutableDigest: installed.executableDigest,
    installedBundleDigest: installed.bundleDigest,
  }
}

function main() {
  report.controlDigest = memoryBuildDigest(control)
  report.candidateDigest = memoryBuildDigest(candidate)
  if (platform === 'ios')
    report.xcode = run('xcodebuild', ['-version']).trim().split('\n').join(' ')
  report.release = {}
  writeReport()
  if (platform === 'android') {
    run(adbBinary, ['-s', device, 'uninstall', appId], { tolerate: true })
    adb('install', controlDebug)
    harness('open')
    harness('signin')
    adb('install', '-r', control)
  } else {
    run('xcrun', ['simctl', 'uninstall', device, appId], { tolerate: true })
    simctl('install', device, control)
    simctl('launch', device, appId)
    harness('signin')
  }
  report.release.control = proveRelease('control', control)
  writeReport()
  measure('control')
  if (platform === 'android') {
    adb('shell', 'am', 'force-stop', appId)
    adb('install', '-r', candidate)
  } else {
    run('xcrun', ['simctl', 'terminate', device, appId], { tolerate: true })
    simctl('install', device, candidate)
  }
  report.release.candidate = proveRelease('candidate', candidate)
  writeReport()
  measure('candidate')
  const problems = ['control', 'candidate']
    .map(
      (name) =>
        report[name].summary?.problem && `${name}: ${report[name].summary.problem}`
    )
    .filter(Boolean)
  // A release relies on the last lift, so growth in the app since then has to fail here.
  const growth =
    problems.length === 0 &&
    growthProblem(platform, {
      control: report.control.summary,
      candidate: report.candidate.summary,
    })
  if (growth) problems.push(growth)
  console.log(
    JSON.stringify({
      control: report.control.summary,
      candidate: report.candidate.summary,
      problems,
    })
  )
  process.exitCode = problems.length ? 1 : 0
}

main()
