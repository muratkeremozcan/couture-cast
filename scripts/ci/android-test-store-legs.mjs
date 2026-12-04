// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b review finding 7 (spec-6-15 D15): android-native.yml's android-test-store job runs
// the RevenueCat Test Store journey (scripts/run-test-store-journey.mjs) with --server local on an
// API 36 emulator, nightly and on a manual dispatch, one leg each:
//
//   debug-purchase        debug build: offerings, cancel, failure, success, paid controls,
//                         reinstall with the entitlement
//   debug-restore         debug build: a purchase the server never hears of, reinstall, restore
//                         refused, then restored
//   minified-purchase     the TEA-17 minifiedDebuggable type, the purchase scenario, plus its
//                         debuggable and R8 proof
//   minified-restore      minifiedDebuggable, the restore scenario
//   debug-upgrade         the previous step's debug build (upgrade-base.mjs: the base commit,
//                         built from its own worktree) bought on, then this head's debug build
//                         installed over the paid install under the pinned test key, the
//                         entitlement checked again (TEA-19)
//   minified-upgrade      the same paid over-install with minifiedDebuggable at both revisions
//
//   node scripts/ci/android-test-store-legs.mjs build   this head's debuggable build of the leg
//   node scripts/ci/android-test-store-legs.mjs build-base  the paid predecessor of an upgrade
//   node scripts/ci/android-test-store-legs.mjs run     on the emulator: the journey
//
// The leg comes from TEST_STORE_LEG. The local API runs with TEST_ENV=local and the Test Store
// project's secret key only; the journey reads both keys from $RUNNER_TEMP/test-store.env
// (test-store-ci-keys.mjs), never from its environment, and writes its redacted evidence under
// $RUNNER_TEMP/android-test-store/evidence, its raw logs beside it in evidence.private, which
// never uploads.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { command, runPlan } from '../lib/ci-command-plan.mjs'
import {
  ANDROID_APKS,
  OUTPUTS,
  androidTestStoreBuild,
  planInputs,
} from './upgrade-builds.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const TEST_STORE_LEGS = Object.freeze({
  'debug-purchase': { build: 'debug', scenario: 'purchase' },
  'debug-restore': { build: 'debug', scenario: 'restore' },
  'minified-purchase': { build: 'minifiedDebuggable', scenario: 'purchase' },
  'minified-restore': { build: 'minifiedDebuggable', scenario: 'restore' },
  'debug-upgrade': { build: 'debug', scenario: 'purchase', overInstall: true },
  'minified-upgrade': {
    build: 'minifiedDebuggable',
    scenario: 'purchase',
    overInstall: true,
  },
})
export const TEST_STORE_API = 'http://127.0.0.1:4000'
const BASES = {
  debug: { plan: 'test-store-base', apk: OUTPUTS['test-store-base'].baseDebug },
  minifiedDebuggable: {
    plan: 'test-store-minified-base',
    apk: OUTPUTS['test-store-minified-base'].baseMinified,
  },
}
const SHA = /^[0-9a-f]{40}$/

/** The leg a job runs, or why it names none. */
export function legOf(name) {
  const leg = TEST_STORE_LEGS[name]
  if (!leg) throw new Error(`test_store_leg_required:${name}`)
  return { name, ...leg }
}

/** The head's debuggable APK of a build. */
export const headApk = (build) => ANDROID_APKS[build]

/** The Gradle build of this head's debuggable APK, through the Worklets staging. */
export function buildCommand(name, evidence) {
  return androidTestStoreBuild(legOf(name).build, evidence)
}

/**
 * An over-install buys on the predecessor with matching Metro, then replaces it with the head
 * of the same variant. The initial R8 proof reads the predecessor's own Gradle mapping and usage.
 */
export function journeyCommand(
  name,
  { device, out, secretsEnv, upgradeDir, baseDir, base, head, startupOnly = false }
) {
  const leg = legOf(name)
  if (startupOnly && name !== 'minified-purchase')
    throw new Error('test_store_startup_leg_invalid')
  const args = [
    'scripts/run-test-store-journey.mjs',
    '--platform',
    'android',
    '--device',
    device,
    '--build',
    leg.build,
    '--server',
    'local',
    '--scenario',
    leg.scenario,
    '--api-url',
    TEST_STORE_API,
    '--secrets-env',
    secretsEnv,
    '--out',
    out,
    ...(startupOnly ? ['--startup-only'] : []),
  ]
  if (!leg.overInstall)
    return command(process.execPath, [...args, '--artifact', headApk(leg.build)])
  for (const [key, value] of Object.entries({ base, head }))
    if (!SHA.test(String(value)))
      throw new Error(`test_store_upgrade_${key}_invalid:${value}`)
  if (base === head) throw new Error('test_store_upgrade_distinct_revisions_required')
  if (!path.isAbsolute(String(baseDir)))
    throw new Error('test_store_base_metro_root_required')
  return command(process.execPath, [
    ...args,
    '--artifact',
    path.join(upgradeDir, BASES[leg.build].apk),
    '--base-metro-root',
    baseDir,
    '--build-sha',
    base,
    '--over-install',
    headApk(leg.build),
    '--over-install-build',
    leg.build,
    '--over-install-sha',
    head,
    ...(leg.build === 'minifiedDebuggable'
      ? ['--android-root', path.join(baseDir, 'apps/mobile/android')]
      : []),
  ])
}

/** Where a leg's evidence, the journey's key file and the upgrade outputs live on the runner. */
export function legPaths(env) {
  const temp = env.RUNNER_TEMP || os.tmpdir()
  return {
    out: path.join(temp, 'android-test-store', 'evidence'),
    secretsEnv: path.join(temp, 'test-store.env'),
    upgradeDir: path.join(temp, 'upgrade'),
    baseDir: planInputs(env).baseDir,
    worklets: path.join(temp, 'worklets'),
  }
}

export function runTestStoreLeg(action, { env = process.env, execute = runPlan } = {}) {
  const name = env.TEST_STORE_LEG
  const leg = legOf(name)
  const startup = env.TEST_STORE_STARTUP_ONLY
  if (startup && (startup !== '1' || name !== 'minified-purchase'))
    throw new Error('test_store_startup_leg_invalid')
  const paths = legPaths(env)
  if (action === 'build')
    return execute([buildCommand(name, paths.worklets)], { cwd: root })
  if (action === 'build-base') {
    if (!leg.overInstall) throw new Error('test_store_base_build_needs_upgrade')
    const build = command(process.execPath, [
      'scripts/ci/upgrade-builds.mjs',
      BASES[leg.build].plan,
    ])
    return execute([build], { cwd: root, env })
  }
  if (action !== 'run') throw new Error(`test_store_action_required:${action}`)
  const journey = journeyCommand(name, {
    ...paths,
    startupOnly: startup === '1',
    device: env.ANDROID_SERIAL || 'emulator-5554',
    base: env.UPGRADE_BASE_SHA,
    head: env.UPGRADE_HEAD_SHA,
  })
  // The journey calls the pinned Maestro (scripts/maestro-install.mjs) by name.
  return execute([journey], {
    cwd: root,
    env: { ...env, PATH: `${path.join(os.homedir(), '.maestro/bin')}:${env.PATH}` },
  })
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  try {
    process.exitCode = runTestStoreLeg(process.argv[2])
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exitCode = 1
  }
}
