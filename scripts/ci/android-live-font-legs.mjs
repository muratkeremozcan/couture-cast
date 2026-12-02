// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b AC3 on Android: android-native.yml's android-live-font job runs
// scripts/run-live-font-proof.mjs on an API 36 emulator, nightly and on a manual dispatch, one leg
// per build (the Story 6.8 Release proof build and its debug development client, both with the
// text layout probe linked) and screen. A screen is 19 captures, so one leg per screen keeps each
// leg to one build and one proof, the shape ios-live-font uses (ios-live-font-legs.mjs).
//
//   node scripts/ci/android-live-font-legs.mjs prebuild   the leg's native project
//   node scripts/ci/android-live-font-legs.mjs build      its x86_64 APK, through the harness
//   node scripts/ci/android-live-font-legs.mjs run        on the emulator: install, open, sign in
//                                                         and the proof of the leg's screen
//
// Each reads its leg from LIVE_FONT_BUILD and LIVE_FONT_SCREEN (the job's matrix). The proof
// writes into the repository (proofDir), so a residual baseline it proposes names the evidence
// directory the downloaded artifact restores. Its label carries the Expo SDK the app installs
// (sdk55-release), which residual entries record as their build.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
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

/** The repository-relative proof directory of a leg, which its artifact uploads. */
export const proofDir = (leg) =>
  `${LIVE_FONT_PROOF_ROOT}/android-${legOf(leg).build}-${leg.screen}/proof`

/** The run label: the Expo SDK major of the app's `expo` range, then the build. */
export function runLabel(build, expoRange) {
  const major = /^[~^]?(\d+)\.\d+/.exec(String(expoRange ?? ''))?.[1]
  if (!major) throw new Error(`live_font_expo_sdk_unreadable:${expoRange}`)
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

/** The harness arguments of the prebuild and of the build; the runner is Linux x86_64. */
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

/**
 * The emulator commands of a leg, in order; the first that fails ends the leg. The debug client
 * opens on the job's Metro; the Release build embeds its bundle and starts by its activity. Both
 * sign the owned account in through the product UI, as ios-live-font does on the Release app.
 */
export function deviceCommands({ build, screen, device, adb, label, out }) {
  legOf({ build, screen })
  const node = process.execPath
  const harness = (command) => ({
    binary: node,
    args: [HARNESS, command, '--platform', 'android', '--device', device],
  })
  return [
    { binary: adb, args: ['-s', device, 'install', '-r', APK[build]] },
    build === 'debug'
      ? harness('open')
      : {
          binary: adb,
          args: [
            '-s',
            device,
            'shell',
            'am',
            'start',
            '-n',
            `${LIVE_FONT_APP_ID}/.MainActivity`,
          ],
        },
    harness('signin'),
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

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function legFromEnv(env) {
  return legOf({ build: env.LIVE_FONT_BUILD, screen: env.LIVE_FONT_SCREEN })
}

/** Runs each command in the repository, output inherited, and returns the first failing status. */
export function runAll(commands, { env, spawn = spawnSync } = {}) {
  for (const { binary, args } of commands) {
    console.log(`::group::${path.basename(binary)} ${args.slice(0, 2).join(' ')}`)
    const result = spawn(binary, args, { cwd: root, env, stdio: 'inherit' })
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

function main(action) {
  const env = process.env
  const leg = legFromEnv(env)
  if (action === 'prebuild' || action === 'build')
    return runAll([{ binary: process.execPath, args: harnessArgs(action, leg.build) }], {
      env: { ...env, ...buildEnv(leg.build) },
    })
  if (action !== 'run') throw new Error(`live_font_action_required:${action}`)
  const device = env.ANDROID_SERIAL || DEFAULT_SERIAL
  const adb = androidAdbBinary()
  const api = spawnSync(adb, ['-s', device, 'shell', 'getprop', 'ro.build.version.sdk'], {
    encoding: 'utf8',
    timeout: 60_000,
  })
  assertLegApi(api.stdout)
  const label = runLabel(
    leg.build,
    JSON.parse(fs.readFileSync(path.join(root, MOBILE_PACKAGE), 'utf8')).dependencies
      ?.expo
  )
  return runAll(
    deviceCommands({ ...leg, device, adb, label, out: proofDir(leg) }),
    // The proof calls the pinned Maestro (scripts/maestro-install.mjs) by name.
    { env: { ...env, PATH: `${path.join(os.homedir(), '.maestro/bin')}:${env.PATH}` } }
  )
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  const [action] = process.argv.slice(2)
  process.exitCode = main(action)
}
