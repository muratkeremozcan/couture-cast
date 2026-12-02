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
// It writes <out>/memory-<platform>.json: each run's summary and samples, and the candidate
// build's SHA-256 (scripts/ci/memory-artifact.mjs joins both platforms into the hold's artifact).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFile, spawn, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { androidAdbBinary } from './lib/android-adb-binary.mjs'
import {
  JOURNEY_MS,
  SAMPLE_EVERY_MS,
  SETTLE_MS,
  androidPssMb,
  iosFootprintMb,
  summarizeRun,
} from './lib/mobile-memory.mjs'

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

const execFileAsync = promisify(execFile)
const adbBinary = androidAdbBinary()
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
      `memory_command_failed:${path.basename(binary)} ${args.slice(0, 3).join(' ')}:${result.status ?? result.error?.code}`
    )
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
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const digest = (file) => {
  const hash = createHash('sha256')
  const add = (entry) => {
    if (fs.statSync(entry).isDirectory())
      for (const name of fs.readdirSync(entry).sort()) add(path.join(entry, name))
    else hash.update(fs.readFileSync(entry))
  }
  add(file)
  return hash.digest('hex')
}

/** One journey pass; resolves with its exit status, never throws. */
function journeyPass(label) {
  return new Promise((resolve) => {
    const child = spawn(
      maestroBinary,
      [
        '--device',
        device,
        'test',
        '--debug-output',
        path.join(out, 'maestro', label),
        '-e',
        `MAESTRO_APP_ID=${appId}`,
        path.join(root, 'maestro/memory/journey.yaml'),
      ],
      { cwd: root, stdio: 'ignore' }
    )
    child.on('exit', (status) => resolve(status ?? 1))
    child.on('error', () => resolve(1))
  })
}

/** The app's memory now, in MB, or null when it is not running. */
async function sampleMb() {
  if (platform === 'android') {
    const { stdout } = await execFileAsync(
      adbBinary,
      ['-s', device, 'shell', 'dumpsys', 'meminfo', appId],
      {
        maxBuffer: 16 * 1024 * 1024,
      }
    ).catch(() => ({ stdout: '' }))
    return androidPssMb(stdout)
  }
  const { stdout: listed } = await execFileAsync('xcrun', [
    'simctl',
    'spawn',
    device,
    'launchctl',
    'list',
  ]).catch(() => ({ stdout: '' }))
  const pid = listed
    .split('\n')
    .find((line) => line.includes(`UIKitApplication:${appId}`))
    ?.trim()
    .split(/\s+/)[0]
  if (!pid || !/^\d+$/.test(pid)) return null
  // Simulator apps are host processes; footprint reads the app's own physical footprint.
  const { stdout } = await execFileAsync('footprint', ['-f', 'bytes', pid]).catch(() => ({
    stdout: '',
  }))
  return iosFootprintMb(stdout)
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

/** A cold start, the 30-minute journey and the settle, sampled; the run's summary and samples. */
async function measure(name) {
  coldStart()
  const started = Date.now()
  const samples = []
  let phase = 'journey'
  let sampling = true
  const sampler = (async () => {
    while (sampling) {
      samples.push({ phase, at: Date.now() - started, mb: await sampleMb() })
      await sleep(SAMPLE_EVERY_MS)
    }
  })()
  const failures = []
  let pass = 0
  while (Date.now() - started < JOURNEY_MS) {
    pass += 1
    const status = await journeyPass(`${name}-${pass}`)
    if (status !== 0) failures.push(pass)
    // Two failed passes in a row mean the app left the journey (a crash or a stuck screen).
    if (failures.length >= 2 && failures.at(-1) === pass && failures.at(-2) === pass - 1)
      break
  }
  phase = 'settle'
  await sleep(SETTLE_MS + SAMPLE_EVERY_MS)
  sampling = false
  await sampler
  const summary = summarizeRun(samples)
  return { name, passes: pass, failedPasses: failures, summary, samples }
}

async function main() {
  const report = {
    platform,
    device,
    appId,
    controlSha: process.env.MEMORY_CONTROL_SHA ?? null,
    candidateSha: process.env.MEMORY_CANDIDATE_SHA ?? null,
    journeyMs: JOURNEY_MS,
    settleMs: SETTLE_MS,
    sampleEveryMs: SAMPLE_EVERY_MS,
  }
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
  report.control = await measure('control')
  if (platform === 'android') {
    adb('shell', 'am', 'force-stop', appId)
    adb('install', '-r', candidate)
  } else {
    run('xcrun', ['simctl', 'terminate', device, appId], { tolerate: true })
    simctl('install', device, candidate)
  }
  report.candidate = await measure('candidate')
  report.candidateDigest = digest(candidate)
  report.controlDigest = digest(control)
  fs.writeFileSync(
    path.join(out, `memory-${platform}.json`),
    `${JSON.stringify(report, null, 2)}\n`,
    { mode: 0o600 }
  )
  const problems = ['control', 'candidate']
    .map(
      (name) => report[name].summary.problem && `${name}: ${report[name].summary.problem}`
    )
    .filter(Boolean)
  console.log(
    JSON.stringify({
      control: report.control.summary,
      candidate: report.candidate.summary,
      problems,
    })
  )
  process.exitCode = problems.length ? 1 : 0
}

await main()
