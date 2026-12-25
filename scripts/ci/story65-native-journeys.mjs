#!/usr/bin/env node
// Learning path Step 115: CI coverage gaps.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-115-ci-coverage-gaps
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
/**
 * Story 8.8 AC1: runs the Story 6.5 native notification journeys in CI, through
 * scripts/run-story65-native.mjs, on the owned runtime the Story 6.8 lanes already provision.
 *
 *   build-env                         turn the prepared runtime's public build environment into
 *                                     the Story 6.5 client's (com.couturecast.story65)
 *   worker                            run the community worker on the owned database, which
 *                                     publishes the comments `prepare` creates
 *   journeys --platform <p> --device <d> [--app <built client>]
 *                                     open, prepare, sign in, every permission and tap case
 *   evidence --platform <p> --out <dir>
 *                                     copy only the case results for upload (secret-scanned next)
 *   simulator | simulator-delete      create and boot, or delete, the iOS job's own simulator
 *
 * The runtime: scripts/e2e-share-card/prepare.mjs creates the isolated UUID database and the
 * owned environment in CC68_HARNESS_DIR, auth.mjs the OTP Auth proxy, and
 * `run-story68-native.mjs serve | metro | prebuild | build --harness <dir>` the API on 4088,
 * Metro on 8089 and the client. `build-env` runs between prepare and those, so Metro and the
 * client are the Story 6.5 build: its debug-only notification fixture
 * (apps/mobile/src/lib/native-notification-fixture.ts) answers only that application id.
 *
 * Every step runs in order and the first failure ends the run with that step named. The runner
 * keeps the local Auth Admin credential in its own process and each OTP out of the evidence.
 */
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { simulatorCommandRecorder } from './native-ios-command-evidence.mjs'
import { quietNotificationSimulator } from './native-ios-quiesce.mjs'
import { BOOT_TIMEOUT_MS, settleHostLoad } from './native-ios-startup-probe.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const STORY65_APP_ID = 'com.couturecast.story65'
/** Metro of `run-story68-native.mjs metro`, which the CI runtime starts. */
export const STORY65_CI_METRO_URL = 'http://127.0.0.1:8089'
export const RUNNER = 'scripts/run-story65-native.mjs'
export const DEFAULT_HARNESS = '_bmad-output/test-artifacts/story-6-5/runtime'

/**
 * The Story 6.5 client's public build environment, from the one prepare.mjs wrote for Story 6.8:
 * the same loopback API and Auth origins and anon key, with the isolated-build switch moved to
 * Story 6.5 (app.config.ts then builds com.couturecast.story65 with its notification fixture).
 */
export function story65PublicBuildEnv(story68Env) {
  const { STORY68_NATIVE_TEST_BUILD: story68, ...rest } = story68Env
  if (story68 !== '1' && rest.STORY65_NATIVE_TEST_BUILD !== '1')
    throw new Error('story65_build_env_source: not a prepared isolated build environment')
  for (const key of ['EXPO_PUBLIC_API_BASE_URL', 'EXPO_PUBLIC_SUPABASE_URL'])
    if (!['127.0.0.1', 'localhost'].includes(new URL(rest[key] ?? 'x:').hostname))
      throw new Error(`story65_build_env_source: ${key} must be a loopback origin`)
  if (!rest.EXPO_PUBLIC_SUPABASE_ANON_KEY)
    throw new Error('story65_build_env_source: the anon key is missing')
  return { ...rest, STORY65_NATIVE_TEST_BUILD: '1' }
}

const PERMISSION_CASES = {
  // Android scripts all three. iOS asks once per install and cannot revoke from a script, so its
  // denied and granted runs each start from a fresh install (scripts/run-story65-native.mjs).
  android: ['denied', 'granted', 'revoked'],
  ios: ['denied', 'granted'],
}
export const TAP_CASES = ['warm', 'background', 'cold', 'expired', 'unavailable']

/**
 * The ordered steps of one platform's journeys. `reinstall` steps reinstall the client (iOS
 * only), which also needs the session and the sign-in again.
 *
 * - open: point the fresh client at the owned Metro.
 * - prepare: provision the recipient, second and author accounts and the community targets.
 * - signin: the real sign-in UI as the recipient (permission and taps run as that member).
 * - permission: notification-permission.yaml, each OS answer.
 * - tap: community-notification-tap.yaml, which runs android-tap-shade-notification.yaml or
 *   ios-tap-notification.yaml, for each lifecycle and destination.
 */
export function journeyPlan(platform) {
  if (!PERMISSION_CASES[platform]) throw new Error('--platform must be android or ios')
  const steps = []
  if (platform === 'android') {
    steps.push(['open'], ['prepare'], ['signin', '--account', 'recipient'])
    for (const name of PERMISSION_CASES.android)
      steps.push(['permission', '--case', name])
  } else {
    steps.push(['prepare'])
    for (const name of PERMISSION_CASES.ios) {
      steps.push({ reinstall: true }, ['open'], ['signin', '--account', 'recipient'])
      steps.push(['permission', '--case', name])
    }
  }
  for (const name of TAP_CASES) steps.push(['tap', '--case', name])
  return steps
}

function option(argv, name) {
  const at = argv.indexOf(`--${name}`)
  return at < 0 ? undefined : argv[at + 1]
}

function requireOption(argv, name) {
  const value = option(argv, name)
  if (!value) throw new Error(`--${name} is required`)
  return value
}

function run(binary, args, label) {
  const result = spawnSync(binary, args, { cwd: root, stdio: 'inherit' })
  if (result.status !== 0)
    throw new Error(
      `${label} failed (status ${result.status}${result.signal ? `, ${result.signal}` : ''})`
    )
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const privateJson = (file, value) =>
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })

function buildEnv(harness) {
  const file = path.join(harness, 'public-build-env.json')
  privateJson(file, story65PublicBuildEnv(readJson(file)))
  console.log('Story 6.5 public build environment written.')
}

/** The community worker on the owned database; it exits when the job stops it. */
function worker(harness) {
  const owned = readJson(path.join(harness, 'owned-env.json'))
  if (!/^\/tea_community_[a-f0-9]{32}$/.test(new URL(owned.DATABASE_URL).pathname))
    throw new Error('owned_database_required')
  const entry = path.join(root, 'apps/api/dist/src/workers/community.bootstrap.js')
  if (!fs.existsSync(entry))
    throw new Error('api_build_missing: run npm run build --workspace api first')
  const log = fs.openSync(path.join(harness, 'community-worker.log'), 'a', 0o600)
  const child = spawn(process.execPath, [entry], {
    cwd: root,
    env: {
      ...process.env,
      ...owned,
      E2E_CALLER_OWNED_ENV_KEYS: Object.keys(owned).sort().join(','),
    },
    stdio: ['ignore', log, log],
  })
  fs.closeSync(log)
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => child.kill(signal))
  child.once('exit', (code) => process.exit(code ?? 1))
  console.log('Owned community worker started. See private community-worker.log.')
}

function reinstallIos(device, app) {
  if (!app || !fs.existsSync(app)) throw new Error('--app must name the built client')
  // simctl uninstall exits non-zero when the app is not installed yet.
  spawnSync('xcrun', ['simctl', 'uninstall', device, STORY65_APP_ID], {
    stdio: 'inherit',
  })
  // The keychain outlives an uninstall on a simulator; a kept session would skip the sign-in.
  run('xcrun', ['simctl', 'keychain', device, 'reset'], 'simctl keychain reset')
  run('xcrun', ['simctl', 'install', device, app], 'simctl install')
}

/** Where the CI simulator's UDID is kept between steps. */
export const SIMULATOR_FILE = '/tmp/cc65-simulator'

const SIMULATOR_TYPE = 'com.apple.CoreSimulator.SimDeviceType.iPhone-16-Pro'

/**
 * The newest available iOS runtime of this host that runs the job's iPhone, from
 * `simctl list runtimes --json`. Xcode 27.2 lists a second 27.2 runtime for the iPhone Duo alone;
 * picking it by version made `simctl create` fail with "Incompatible device" (run 50783339175).
 */
export function newestIosRuntime(listing) {
  const runtimes = (listing.runtimes ?? []).filter(
    (runtime) =>
      runtime.isAvailable &&
      runtime.supportedDeviceTypes?.some(
        ({ identifier }) => identifier === SIMULATOR_TYPE
      ) &&
      /^com\.apple\.CoreSimulator\.SimRuntime\.iOS-/.test(runtime.identifier)
  )
  const version = (runtime) => runtime.version.split('.').map(Number)
  runtimes.sort((a, b) => {
    const [x, y] = [version(a), version(b)]
    for (let i = 0; i < Math.max(x.length, y.length); i++)
      if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
    return 0
  })
  const newest = runtimes.at(-1)
  if (!newest) throw new Error('ios_runtime_required: no available iOS simulator runtime')
  return newest.identifier
}

/**
 * Lets a freshly booted simulator settle before the first flow, as the other iOS lanes do. This
 * lane opened the app a minute after boot: in runs 48861496422 to 51730259885 all five failed
 * opens left the host at a 1-minute load of 573 to 729, with widget extensions among the busiest
 * processes, while the lanes that settle start at 24 to 73. What cannot be stopped is only
 * logged, and the wait for the load has its own cap.
 */
export async function settleSimulator(
  device,
  { execute, quiet = quietNotificationSimulator, settle = settleHostLoad }
) {
  try {
    console.log(JSON.stringify({ notificationQuiet: quiet(device, execute) }))
  } catch (error) {
    console.log(JSON.stringify({ notificationQuietFailure: error.message }))
  }
  return settle()
}

/** Boots the simulator within the first-boot budget; the recorder throws on a failed command. */
export function bootSimulator(device, execute) {
  execute('boot-device', 'xcrun', ['simctl', 'boot', device])
  execute('bootstatus', 'xcrun', ['simctl', 'bootstatus', device, '-b'], {
    timeout: BOOT_TIMEOUT_MS,
  })
}

/** A fresh simulator this job owns, booted and settled; its UDID goes to SIMULATOR_FILE. */
async function createSimulator(harness) {
  const listing = spawnSync('xcrun', ['simctl', 'list', 'runtimes', '--json'], {
    encoding: 'utf8',
  })
  if (listing.status !== 0) throw new Error('simctl list runtimes failed')
  const created = spawnSync(
    'xcrun',
    [
      'simctl',
      'create',
      `cc65-${process.pid}`,
      SIMULATOR_TYPE,
      newestIosRuntime(JSON.parse(listing.stdout)),
    ],
    { encoding: 'utf8' }
  )
  const device = created.stdout.trim()
  if (created.status !== 0 || !/^[A-Fa-f0-9-]{36}$/.test(device))
    throw new Error(`simctl create failed: ${created.stderr}`)
  fs.writeFileSync(SIMULATOR_FILE, `${device}\n`, { mode: 0o600 })
  const execute = simulatorCommandRecorder(harness)
  bootSimulator(device, execute)
  console.log(`Owned simulator ${device} booted.`)
  await settleSimulator(device, { execute })
}

/** Deletes only the simulator this job created. */
function deleteSimulator() {
  if (!fs.existsSync(SIMULATOR_FILE)) return console.log('No owned simulator to delete.')
  const device = fs.readFileSync(SIMULATOR_FILE, 'utf8').trim()
  if (!/^[A-Fa-f0-9-]{36}$/.test(device))
    throw new Error('owned simulator UDID unreadable')
  spawnSync('xcrun', ['simctl', 'shutdown', device], { stdio: 'inherit' })
  run('xcrun', ['simctl', 'delete', device], 'simctl delete')
  fs.rmSync(SIMULATOR_FILE)
}

function journeys(argv, harness) {
  const platform = requireOption(argv, 'platform')
  const device = requireOption(argv, 'device')
  const app = option(argv, 'app')
  if (platform === 'ios')
    privateJson(path.join(harness, 'ios-simulator.json'), { udid: device })
  const common = [
    '--harness',
    harness,
    '--platform',
    platform,
    '--metro',
    STORY65_CI_METRO_URL,
  ]
  if (platform === 'android') common.push('--device', device)
  for (const step of journeyPlan(platform)) {
    if (!Array.isArray(step)) {
      reinstallIos(device, app)
      continue
    }
    const label = `${RUNNER} ${step.join(' ')}`
    console.log(`::group::${label}`)
    try {
      run(process.execPath, [RUNNER, ...step, ...common], label)
    } finally {
      console.log('::endgroup::')
    }
  }
  console.log(`Story 6.5 ${platform} notification journeys passed.`)
}

/**
 * The runner's case results, the only evidence a job publishes: each tap and permission case's
 * JSON (case, locale, claims, payload, destination, binding rows), and a failed private flow's
 * closed command trace (failed-private-flow.json, scripts/lib/maestro-closed-trace.mjs: command
 * types, statuses and targeted testIDs, no values), and the signup finishes retried after a 503
 * (signup-retries.json, scripts/lib/story65-signup-retry.mjs: account label and statuses only,
 * Story CC-8.15), and what a failed open left on screen (failed-open.json,
 * scripts/lib/story65-open-failure.mjs: known ids and controls only), and each tap's API requests
 * (api-requests-<case>.json, scripts/lib/story65-tap-requests.mjs: method, route template, status
 * and duration only). Maestro's raw diagnostics, hierarchies, logs and the account state stay in the
 * private harness directory.
 */
export const STORY65_EVIDENCE_FILE =
  /^(?:(?:tap|permission|api-requests)-[\w.-]+|failed-private-flow|failed-open|signup-retries)\.json$/

/**
 * Maestro labels of the tap and permission cases and their setup flows (`expired-en-US`,
 * `ready-expired-en-US`, `permission-denied-en-US`). Their logs and screenshots say why a case
 * failed (Story 8.8: an expired tap failed in CI with nothing published to read). These flows get
 * no secret; the sign-in, session and open flows, which can, never match.
 */
export const STORY65_CASE_LABEL =
  /^(?:(?:ready|locale)-)?(?:permission-(?:denied|granted|revoked)|warm|background|cold|expired|unavailable)-[a-z]{2}-[A-Za-z0-9]{2,3}(?:-[\w-]+)?$/

/**
 * Story 6.15c: the launch logs a job publishes, filtered to the launch-path tags
 * (scripts/lib/story65-launch-log.mjs): each tap or permission case's, and a failed plain open's
 * of the dev client (`open-<ms>`, `open-dev-client-<ms>`): since SDK 55 a fresh open can land on
 * the dev launcher home. The open flows' own Maestro output stays private.
 */
export const STORY65_LAUNCH_LOG_LABEL = new RegExp(
  `(?:${STORY65_CASE_LABEL.source})|^open(?:-dev-client)?-\\d+$`
)

/**
 * Copies the selected case files of `source` (the runner's native/<platform> directory) into
 * `out` with a summary of which ran. The summary is always written, so the secret scan that
 * runs before the upload never scans an empty directory. Returns the summary.
 */
export function selectStory65Evidence(source, out, platform) {
  fs.mkdirSync(out, { recursive: true, mode: 0o700 })
  const cases = fs.existsSync(source)
    ? fs
        .readdirSync(source)
        .filter((name) => STORY65_EVIDENCE_FILE.test(name))
        .sort()
    : []
  for (const name of cases) fs.copyFileSync(path.join(source, name), path.join(out, name))
  const logs = fs.existsSync(source)
    ? fs
        .readdirSync(source)
        .filter((name) => /^maestro-.+\.log$/.test(name))
        .filter((name) =>
          STORY65_CASE_LABEL.test(name.slice('maestro-'.length, -'.log'.length))
        )
        .sort()
    : []
  for (const name of logs) fs.copyFileSync(path.join(source, name), path.join(out, name))
  // Story 6.15c (learning path Step 119): each Android tap case's and failed plain open's launch
  // log (STORY65_LAUNCH_LOG_LABEL), filtered in run-story65-native.mjs saveLaunchLog to the
  // launch path, without app JavaScript output. The secret scan still reads it before the upload.
  const launchLogs = fs.existsSync(source)
    ? fs
        .readdirSync(source)
        .filter((name) => /^logcat-.+\.txt$/.test(name))
        .filter((name) =>
          STORY65_LAUNCH_LOG_LABEL.test(name.slice('logcat-'.length, -'.txt'.length))
        )
        .sort()
    : []
  for (const name of launchLogs)
    fs.copyFileSync(path.join(source, name), path.join(out, name))
  const outputs = path.join(source, 'maestro')
  const flowOutputs = fs.existsSync(outputs)
    ? fs
        .readdirSync(outputs, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && STORY65_CASE_LABEL.test(entry.name))
        .map((entry) => entry.name)
        .sort()
    : []
  for (const name of flowOutputs)
    fs.cpSync(path.join(outputs, name), path.join(out, 'maestro', name), {
      recursive: true,
    })
  const summary = {
    platform,
    expected: journeyPlan(platform)
      .filter((step) => Array.isArray(step) && ['permission', 'tap'].includes(step[0]))
      .map((step) => `${step[0]} ${step.at(-1)}`),
    published: cases,
    maestroLogs: logs,
    launchLogs,
    maestroOutputs: flowOutputs,
  }
  fs.writeFileSync(
    path.join(out, 'story65-journeys.json'),
    `${JSON.stringify(summary, null, 2)}\n`
  )
  return summary
}

export async function main(argv = process.argv.slice(2)) {
  const harness = path.resolve(
    root,
    option(argv, 'harness') ?? process.env.CC68_HARNESS_DIR ?? DEFAULT_HARNESS
  )
  const command = argv[0]
  if (command === 'build-env') buildEnv(harness)
  else if (command === 'worker') worker(harness)
  else if (command === 'journeys') journeys(argv, harness)
  else if (command === 'evidence') {
    const platform = requireOption(argv, 'platform')
    if (!PERMISSION_CASES[platform]) throw new Error('--platform must be android or ios')
    const summary = selectStory65Evidence(
      path.join(harness, 'native', platform),
      path.resolve(root, requireOption(argv, 'out')),
      platform
    )
    console.log(`Selected ${summary.published.length} Story 6.5 case results.`)
  } else if (command === 'simulator') await createSimulator(harness)
  else if (command === 'simulator-delete') deleteSimulator()
  else
    throw new Error(
      'Command must be build-env, worker, journeys, evidence, simulator or simulator-delete'
    )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
)
  await main()
