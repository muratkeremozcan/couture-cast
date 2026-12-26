// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b AC3 on Android: android-native.yml's android-live-font job runs
// scripts/run-live-font-proof.mjs on an API 36 emulator, nightly and on a manual dispatch, one leg
// per build (the Story 6.8 Release proof build and its debug development client, both with the
// text layout probe linked) and screen. A screen is 19 captures, so one leg per screen keeps each
// leg to one proof, the shape ios-live-font uses (ios-live-font-legs.mjs).
//
//   node scripts/ci/android-live-font-legs.mjs prebuild   the debug client's native project
//   node scripts/ci/android-live-font-legs.mjs build      the leg's x86_64 APKs, through the harness
//   node scripts/ci/android-live-font-legs.mjs run        on the emulator: install, open, sign in,
//                                                         the proof of the leg's screen, then the
//                                                         report checked against the leg
//
// Review finding 2: a fresh sign-in on the Release build timed out in two of three attempts
// (plugins/with-minified-debuggable.js), so a Release leg signs in on the debug client and
// installs the Release proof build over it, which keeps the session because both carry the same
// pinned test key: the flow share-card-android-release-font.sh proved. Both builds finish before
// the emulator boots, so the leg needs none of that script's swap, which covers a Release build
// beside a live emulator; the harness keeps its 15 GiB disk guard on every prebuild and build.
//
// Each command reads its leg from LIVE_FONT_BUILD and LIVE_FONT_SCREEN (the job's matrix). The
// proof writes into the repository under a run-specific directory (proofDir, review finding 5),
// so a residual baseline it proposes names the directory the downloaded artifact restores and two
// runs never share one. Its label carries the Expo SDK installed (sdk55-release), which residual
// entries record as their build. Review finding 4: the leg passes only when the report names the
// leg's build, label and only screen, and the React Native version installed.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { androidAdbBinary } from '../lib/android-adb-binary.mjs'
import { LIVE_FONT_SCREENS } from './ios-live-font-legs.mjs'

export { LIVE_FONT_SCREENS }
export const LIVE_FONT_BUILDS = Object.freeze(['release', 'debug'])
export const LIVE_FONT_API = 36
export const LIVE_FONT_APP_ID = 'com.couturecast.story68'
export const LIVE_FONT_PROOF_ROOT =
  '_bmad-output/test-artifacts/story-6-15/runs/live-font-ci'
export const MOBILE_PACKAGE = 'apps/mobile/package.json'
export const LIVE_FONT_REPORT = 'live-font-report.json'
export const DEFAULT_SERIAL = 'emulator-5554'
const HARNESS = 'scripts/run-story68-native.mjs'
const CONFIGURATION = { release: 'Release', debug: 'Debug' }
const APK = {
  release: 'apps/mobile/android/app/build/outputs/apk/release/app-release.apk',
  debug: 'apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk',
}

/** A build of the legs, or why it is none. */
export function buildOf(build) {
  if (!LIVE_FONT_BUILDS.includes(build))
    throw new Error(`live_font_leg_build_required:${build}`)
  return build
}

/** The leg a job runs, or why it names none. */
export function legOf({ build, screen } = {}) {
  buildOf(build)
  if (!LIVE_FONT_SCREENS.includes(screen))
    throw new Error(`live_font_leg_screen_required:${screen}`)
  return { build, screen }
}

/** Every leg, build-major in matrix order. */
export const LIVE_FONT_LEGS = Object.freeze(
  LIVE_FONT_BUILDS.flatMap((build) =>
    LIVE_FONT_SCREENS.map((screen) => Object.freeze({ build, screen }))
  )
)

/** The run a leg belongs to: GitHub's run id and attempt, or `local` outside Actions. */
export function runOf(env = {}) {
  if (!env.GITHUB_RUN_ID) return 'local'
  const run = `${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}`
  if (!/^\d+-\d+$/.test(run)) throw new Error(`live_font_run_id_invalid:${run}`)
  return run
}

/**
 * The repository-relative proof directory of a leg in `run`, which its artifact uploads. The run
 * keeps every archived capture and report path unique.
 */
export function proofDir(leg, run) {
  const { build, screen } = legOf(leg)
  if (!/^(?:local|\d+-\d+)$/.test(String(run)))
    throw new Error(`live_font_run_id_invalid:${run}`)
  return `${LIVE_FONT_PROOF_ROOT}/android-${build}-${screen}-${run}/proof`
}

/** The run label: the Expo SDK major of the installed `expo` version, then the build. */
export function runLabel(build, expoVersion) {
  const major = /^[~^]?(\d+)\.\d+/.exec(String(expoVersion ?? ''))?.[1]
  if (!major) throw new Error(`live_font_expo_sdk_unreadable:${expoVersion}`)
  return `sdk${major}-${buildOf(build)}`
}

/**
 * The build environment beside the host's: the isolated Story 6.8 identity with the text layout
 * probe (plugins/with-text-layout-probe.js), and for the Release build the loopback network policy
 * of the local proof profile (plugins/with-story68-release-network.js), as
 * share-card-android-release-font.sh builds it.
 */
export function buildEnv(build) {
  const env = { STORY68_NATIVE_TEST_BUILD: '1', COUTURE_TEXT_LAYOUT_PROBE: '1' }
  if (buildOf(build) === 'release')
    Object.assign(env, {
      CC68_RELEASE_PROOF_LOOPBACK: '1',
      EAS_BUILD_PROFILE: 'cc68-release-proof',
    })
  return env
}

/** The harness arguments of a prebuild or a build of `build`; the runner is Linux x86_64. */
export function harnessArgs(action, build) {
  buildOf(build)
  if (action === 'prebuild')
    return [HARNESS, 'prebuild', '--platform', 'android', '--clean', 'yes']
  if (action === 'build')
    return [
      HARNESS,
      'build',
      '--platform',
      'android',
      '--configuration',
      CONFIGURATION[build],
      '--arch',
      'x86_64',
    ]
  throw new Error(`live_font_harness_action_required:${action}`)
}

/** Where a Release leg keeps the debug client while the Release prebuild cleans the project. */
export const keptDebugApk = (env = {}) =>
  path.join(env.RUNNER_TEMP || os.tmpdir(), 'android-live-font-debug-client.apk')

/**
 * The commands of `prebuild` and `build`, in order, each with the build environment it runs
 * under. Every leg prebuilds and builds the debug client; a Release leg then keeps that APK,
 * prebuilds the Release proof build clean and builds it.
 */
export function nativePlan(action, build, { kept } = {}) {
  buildOf(build)
  const node = process.execPath
  const step = (what, as) => ({
    binary: node,
    args: harnessArgs(what, as),
    env: buildEnv(as),
  })
  if (action === 'prebuild') return [step('prebuild', 'debug')]
  if (action !== 'build') throw new Error(`live_font_action_required:${action}`)
  if (build === 'debug') return [step('build', 'debug')]
  if (!kept) throw new Error('live_font_kept_debug_apk_required')
  return [
    step('build', 'debug'),
    { binary: 'cp', args: [APK.debug, kept], env: {} },
    step('prebuild', 'release'),
    step('build', 'release'),
  ]
}

/**
 * The emulator commands of a leg, in order; the first that fails ends the leg. The debug client
 * opens on the job's Metro and signs the owned account in through the product UI. A Release leg
 * then installs the Release proof build over it (review finding 2); the proof starts it by its
 * activity.
 */
export function deviceCommands({ build, screen, device, adb, label, out, kept }) {
  legOf({ build, screen })
  if (build === 'release' && !kept) throw new Error('live_font_kept_debug_apk_required')
  const node = process.execPath
  const harness = (command) => ({
    binary: node,
    args: [HARNESS, command, '--platform', 'android', '--device', device],
  })
  const install = (apk) => ({ binary: adb, args: ['-s', device, 'install', '-r', apk] })
  return [
    install(build === 'release' ? kept : APK.debug),
    harness('open'),
    harness('signin'),
    ...(build === 'release' ? [install(APK.release)] : []),
    {
      binary: node,
      args: [
        'scripts/run-live-font-proof.mjs',
        '--platform',
        'android',
        '--device',
        device,
        '--build',
        build,
        '--screens',
        screen,
        '--out',
        out,
        '--label',
        label,
        '--app-id',
        LIVE_FONT_APP_ID,
      ],
    },
  ]
}

/**
 * Story 8.17 AC17: the debug Settings leg, signed in as its owned account, then deletes that
 * account and signs its address up again (scripts/lib/native-account-deletion.mjs). It runs last,
 * because the proof needs the account. The other legs run nothing here.
 */
export function accountDeletionCommands({ build, screen, device }) {
  legOf({ build, screen })
  if (build !== 'debug' || screen !== 'settings') return []
  return ['open', 'delete-account'].map((command) => ({
    binary: process.execPath,
    args: [HARNESS, command, '--platform', 'android', '--device', device],
  }))
}

/**
 * Why a leg's report cannot stand for that leg (review finding 4): the driver's exit says whether
 * the screen passed, this says the run was the leg's own build of the installed React Native, on
 * Android, of exactly the leg's screen.
 */
export function reportProblems(text, { build, screen, label, reactNativeVersion }) {
  if (text === null || text === undefined) return ['no live font report']
  let report
  try {
    report = JSON.parse(text)
  } catch {
    return ['the live font report is no JSON']
  }
  const problems = []
  const expect = (field, actual, wanted) => {
    if (actual !== wanted)
      problems.push(
        `${field} ${JSON.stringify(actual)}, expected ${JSON.stringify(wanted)}`
      )
  }
  expect('platform', report?.platform, 'android')
  expect('build', report?.build, build)
  expect('label', report?.label, label)
  expect('appId', report?.appId, LIVE_FONT_APP_ID)
  expect('reactNativeVersion', report?.reactNativeVersion, reactNativeVersion)
  const screens = Array.isArray(report?.results)
    ? report.results.map((result) => result?.screen)
    : []
  expect('screens', screens.join(','), screen)
  expect('verdict.pass', report?.verdict?.pass, true)
  return problems
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function legFromEnv(env) {
  return legOf({ build: env.LIVE_FONT_BUILD, screen: env.LIVE_FONT_SCREEN })
}

/** The version of `name` the app resolves: apps/mobile's own copy, else the root's. */
export function installedVersion(name, from = path.join(root, MOBILE_PACKAGE)) {
  const file = createRequire(from).resolve(`${name}/package.json`)
  return JSON.parse(fs.readFileSync(file, 'utf8')).version
}

/**
 * Runs each command in the repository, output inherited, under `env` and the command's own env,
 * and returns the first failing status.
 */
export function runAll(commands, { env, spawn = spawnSync } = {}) {
  for (const { binary, args, env: own } of commands) {
    console.log(`::group::${path.basename(binary)} ${args.slice(0, 2).join(' ')}`)
    const result = spawn(binary, args, {
      cwd: root,
      env: { ...env, ...own },
      stdio: 'inherit',
    })
    console.log('::endgroup::')
    if (result.error) throw result.error
    if (result.status !== 0) {
      console.error(
        `::error::${path.basename(binary)} ${args.slice(0, 2).join(' ')} exited ${result.status ?? result.signal}`
      )
      return result.status || 1
    }
  }
  return 0
}

/** The emulator's API level must be the leg's, before anything is installed. */
export function assertLegApi(reported) {
  const api = Number(String(reported).trim())
  if (api !== LIVE_FONT_API)
    throw new Error(`live_font_emulator_api_required:${reported}`)
}

/**
 * The leg's exit status: the first failing command's, else 1 when the report does not stand for
 * the leg. A run that stopped before the proof wrote no report and keeps its own status.
 */
export function legStatus(status, text, expected) {
  if (status !== 0 && (text === null || text === undefined)) return status
  const problems = reportProblems(text, expected)
  for (const problem of problems) console.error(`::error::live font report: ${problem}`)
  return status || (problems.length ? 1 : 0)
}

function main(action) {
  const env = process.env
  const leg = legFromEnv(env)
  const kept = keptDebugApk(env)
  if (action === 'prebuild' || action === 'build')
    return runAll(nativePlan(action, leg.build, { kept }), { env })
  if (action !== 'run') throw new Error(`live_font_action_required:${action}`)
  const device = env.ANDROID_SERIAL || DEFAULT_SERIAL
  const adb = androidAdbBinary()
  const api = spawnSync(adb, ['-s', device, 'shell', 'getprop', 'ro.build.version.sdk'], {
    encoding: 'utf8',
    timeout: 60_000,
  })
  assertLegApi(api.stdout)
  const label = runLabel(leg.build, installedVersion('expo'))
  const out = proofDir(leg, runOf(env))
  // The proof calls the pinned Maestro (scripts/maestro-install.mjs) by name.
  const deviceEnv = {
    ...env,
    PATH: `${path.join(os.homedir(), '.maestro/bin')}:${env.PATH}`,
  }
  const status = runAll(deviceCommands({ ...leg, device, adb, label, out, kept }), {
    env: deviceEnv,
  })
  // Whatever the proof found: this leg is the nightly home of the deletion journey too.
  const deletion = runAll(accountDeletionCommands({ ...leg, device }), { env: deviceEnv })
  const report = path.join(root, out, LIVE_FONT_REPORT)
  const proof = legStatus(
    status,
    fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : null,
    {
      ...leg,
      label,
      reactNativeVersion: installedVersion('react-native'),
    }
  )
  return proof || deletion
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const [action] = process.argv.slice(2)
  process.exitCode = main(action)
}
