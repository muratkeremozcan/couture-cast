// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b review finding 7 (spec-6-15 D13 and D15): the builds the upgrade legs install. The
// previous step's builds come from a worktree of the base commit (upgrade-base.mjs) with its own
// install, built by the base's own scripts, so the predecessor is what main shipped; this head's
// builds come from the checkout. Each APK or app is copied to the job's upgrade directory, since
// the next prebuild --clean deletes the native project it came from.
//
//   node scripts/ci/upgrade-builds.mjs base-checkout          worktree of UPGRADE_BASE_SHA, npm ci
//   node scripts/ci/upgrade-builds.mjs <plan>                 one plan below, by name
//
// The base worktree is $RUNNER_TEMP/upgrade-base and the outputs go to $RUNNER_TEMP/upgrade;
// UPGRADE_BASE_SHA names the base, CC68_HARNESS_DIR the head's Story 6.8 runtime. Plans:
//   test-store-base, test-store-minified-base  Paid Android predecessors for D15
//   ios-test-store-base, ios-test-store-candidate  Both iOS debug apps for the D15 legs
//   android-d13, ios-d13  Retention predecessor builds from its worktree
//   android-candidate, ios-candidate  Candidate Release builds for retention
//   android-memory-candidate, ios-memory-candidate  Fresh candidate Release builds for memory
//   android-memory-control, ios-memory-control  The pinned SDK 55 measurement control
// No plan reads a RevenueCat secret: the Test Store key reaches the app only through Metro, at run
// time (run-test-store-journey.mjs), and a Release build never sees it.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { command, runPlan } from '../lib/ci-command-plan.mjs'
import { assertNativeBuildFailure } from '../lib/native-build-failure.mjs'
import {
  IOS_POD_INSTALL,
  nativeBuildCommand,
  prebuildArgs,
} from '../lib/story68-native-build.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ANDROID_OUT = 'apps/mobile/android/app/build/outputs/apk'
export const ANDROID_APKS = Object.freeze({
  debug: `${ANDROID_OUT}/debug/app-debug.apk`,
  minifiedDebuggable: `${ANDROID_OUT}/minifiedDebuggable/app-minifiedDebuggable.apk`,
  release: `${ANDROID_OUT}/release/app-release.apk`,
})
export const IOS_DERIVED = Object.freeze({
  head: '/tmp/cc68-ios-build',
})
/**
 * minifiedDebuggable is a test-only build type this plugin adds; no member ever had it. The SDK 57
 * predecessor's copy leaves React Native's dev support off, so its app crashes at start with no
 * embedded bundle (loadJSBundleFromAssets) before the journey can buy on it. The head's copy lets
 * it load the predecessor's own bundle from Metro; everything else in that tree is untouched.
 */
export const MINIFIED_PLUGIN = 'apps/mobile/plugins/with-minified-debuggable.js'
export const MEMORY_CONTROL_SHA = '6c19b0f1cb308d6d325d4b8b8dfed4801c60d0fc'
export const IOS_APP = 'Build/Products/Release-iphonesimulator/CoutureCastStory68.app'
/** The head's Release test build stays where the harness builds it (ios-live-font's path). */
export const IOS_HEAD_APP = path.join(IOS_DERIVED.head, IOS_APP)
/** The outputs each plan leaves in UPGRADE_DIR, by role. */
export const OUTPUTS = Object.freeze({
  'test-store-base': { baseDebug: 'base-app-debug.apk' },
  'test-store-minified-base': { baseMinified: 'base-app-minifiedDebuggable.apk' },
  'ios-test-store-base': { baseDebug: 'base-CoutureCast.app' },
  'ios-test-store-candidate': { headDebug: 'head-CoutureCast.app' },
  'android-d13': {
    baseDebug: 'base-story68-debug.apk',
    baseRelease: 'base-story68-release.apk',
  },
  'android-candidate': { headRelease: 'head-story68-release.apk' },
  'android-memory-candidate': { headRelease: 'memory-head-story68-release.apk' },
  'ios-d13': { baseRelease: 'base-CoutureCastStory68.app' },
  'android-memory-control': {
    baseDebug: 'control-story68-debug.apk',
    baseRelease: 'control-story68-release.apk',
  },
  'ios-memory-control': { baseRelease: 'control-CoutureCastStory68.app' },
})
/** The isolated Story 6.8 build; the Android Release adds the loopback proof profile. */
const STORY68_ENV = Object.freeze({ STORY68_NATIVE_TEST_BUILD: '1' })
const STORY68_RELEASE_ENV = Object.freeze({
  STORY68_NATIVE_TEST_BUILD: '1',
  CC68_RELEASE_PROOF_LOOPBACK: '1',
  EAS_BUILD_PROFILE: 'cc68-release-proof',
})
const PREBUILD_ENV = Object.freeze({ CI: '1', EXPO_NO_GIT_STATUS: '1' })
const IOS_TEST_STORE_SCHEME = 'CoutureCast'
const IOS_TEST_STORE_ENV = Object.freeze({
  ...PREBUILD_ENV,
  COUTURE_CONFIG_NO_ENV_FILES: '1',
  EXPO_NO_DOTENV: '1',
  STORY65_NATIVE_TEST_BUILD: '0',
  STORY68_NATIVE_TEST_BUILD: '0',
  CC68_RELEASE_PROOF_LOOPBACK: '0',
})

const SHA = /^[0-9a-f]{40}$/
/**
 * The base's install runs outside .github/actions/node-dependencies, so it carries that action's
 * onnxruntime setting itself: onnxruntime-node fetches CUDA binaries from a GitHub release that
 * returns 404, and its install script failed the base's npm ci (run 46815846004). No runner has a
 * GPU; the package's CPU binaries suffice.
 */
export const BASE_INSTALL_ENV = Object.freeze({ ONNXRUNTIME_NODE_INSTALL_CUDA: 'skip' })

/** The base worktree: the base commit, checked out beside this one, with its own install. */
export function baseCheckoutPlan({ sha, dir }) {
  if (!SHA.test(String(sha))) throw new Error(`upgrade_base_sha_invalid:${sha}`)
  if (!path.isAbsolute(String(dir))) throw new Error(`upgrade_base_dir_invalid:${dir}`)
  return [
    command('git', ['worktree', 'add', '--detach', dir, sha]),
    command('npm', ['ci'], { cwd: dir, env: BASE_INSTALL_ENV }),
    command('npm', ['run', 'db:generate'], { cwd: dir }),
    command('npm', ['run', 'build:packages'], { cwd: dir }),
  ]
}

/** The Story 6.8 harness of the tree at `cwd`, on the head's runtime. */
const harness = (cwd, harnessDir, args, env) =>
  command(
    process.execPath,
    ['scripts/run-story68-native.mjs', ...args, '--harness', harnessDir],
    {
      cwd,
      env,
    }
  )

const story68Android = (cwd, harnessDir, configuration) => {
  const env = configuration === 'Release' ? STORY68_RELEASE_ENV : STORY68_ENV
  return [
    harness(
      cwd,
      harnessDir,
      ['prebuild', '--platform', 'android', '--clean', 'yes'],
      env
    ),
    command('bash', ['scripts/ci/fetch-gradle-wrapper.sh', 'apps/mobile/android'], {
      cwd,
    }),
    harness(
      cwd,
      harnessDir,
      [
        'build',
        '--platform',
        'android',
        '--configuration',
        configuration,
        '--arch',
        'x86_64',
      ],
      env
    ),
  ]
}

const keep = (from, to) => command('cp', ['-R', from, to])

/** The head and predecessor must assemble the same debuggable variant for the same ABI. */
export function androidTestStoreBuild(build, evidenceDir, cwd) {
  const debug = build === 'debug'
  return command(
    process.execPath,
    [
      'scripts/ci/worklets-staged-gradle.mjs',
      '--project',
      'apps/mobile/android',
      '--configuration',
      // minifiedDebuggable links the release variant of every library.
      debug ? 'Debug' : 'Release',
      '--abis',
      'x86_64',
      '--evidence',
      evidenceDir,
      '--',
      debug ? ':app:assembleDebug' : ':app:assembleMinifiedDebuggable',
      '-PreactNativeArchitectures=x86_64',
      '--console=plain',
    ],
    { cwd }
  )
}

/** D15 uses the ordinary app id and development client, with the native harness's simulator signing. */
function iosTestStoreBuild(cwd, output) {
  const ios = path.join(cwd, 'apps/mobile/ios')
  const derivedData = path.join(cwd, 'apps/mobile/ios/build-test-store')
  const env = IOS_TEST_STORE_ENV
  const { binary, args } = nativeBuildCommand({
    platform: 'ios',
    configuration: 'Debug',
    scheme: IOS_TEST_STORE_SCHEME,
    derivedData,
  })
  const app = path.join(
    derivedData,
    'Build/Products/Debug-iphonesimulator',
    `${IOS_TEST_STORE_SCHEME}.app`
  )
  return [
    command('npx', ['--no-install', 'expo', ...prebuildArgs('ios', { clean: true })], {
      cwd: path.join(cwd, 'apps/mobile'),
      env,
    }),
    command(IOS_POD_INSTALL.binary, IOS_POD_INSTALL.args, { cwd: ios, env }),
    command(binary, args, { cwd: ios, env }),
    // The path is owned by this build. Avoid leaving old resources inside a replaced bundle.
    command('rm', ['-rf', '--', output]),
    command('ditto', [app, output]),
  ]
}

function androidTestStoreBasePlan({ name, baseDir, evidenceDir, out }) {
  const debug = name === 'test-store-base'
  const build = debug ? 'debug' : 'minifiedDebuggable'
  return [
    command('bash', ['scripts/ci/android-sdk-install.sh', '--gradle'], {
      cwd: baseDir,
    }),
    ...(debug
      ? []
      : [keep(path.join(root, MINIFIED_PLUGIN), path.join(baseDir, MINIFIED_PLUGIN))]),
    command('npx', ['expo', 'prebuild', '--platform', 'android', '--no-install'], {
      cwd: path.join(baseDir, 'apps/mobile'),
      env: PREBUILD_ENV,
    }),
    // Only the generated project needs it: the journey serves the bundle from this tree and refuses
    // one that differs from its commit (test_store_base_metro_dirty).
    // It goes back after a failed prebuild too, or a later debug plan would inherit it.
    ...(debug
      ? []
      : [command('git', ['restore', MINIFIED_PLUGIN], { cwd: baseDir, always: true })]),
    command('bash', ['scripts/ci/fetch-gradle-wrapper.sh', 'apps/mobile/android'], {
      cwd: baseDir,
    }),
    androidTestStoreBuild(build, evidenceDir, baseDir),
    keep(
      path.join(baseDir, ANDROID_APKS[build]),
      out(debug ? 'baseDebug' : 'baseMinified')
    ),
  ]
}

/** The commands of one plan. */
export function buildPlan(name, { baseDir, harnessDir, upgradeDir, evidenceDir }) {
  for (const [key, value] of Object.entries({ baseDir, upgradeDir }))
    if (!path.isAbsolute(String(value)))
      throw new Error(`upgrade_${key}_invalid:${value}`)
  const out = (role) => path.join(upgradeDir, OUTPUTS[name][role])
  if (name === 'test-store-base' || name === 'test-store-minified-base')
    return androidTestStoreBasePlan({ name, baseDir, evidenceDir, out })
  if (name === 'ios-test-store-base') return iosTestStoreBuild(baseDir, out('baseDebug'))
  if (name === 'ios-test-store-candidate')
    return iosTestStoreBuild(root, out('headDebug'))
  if (!path.isAbsolute(String(harnessDir)))
    throw new Error(`upgrade_harnessDir_invalid:${harnessDir}`)
  if (name === 'android-memory-control' || name === 'android-d13')
    return [
      // Each pinned tree installs the SDK from its own React Native and native modules.
      command('bash', ['scripts/ci/android-sdk-install.sh', '--gradle'], {
        cwd: baseDir,
      }),
      ...story68Android(baseDir, harnessDir, 'Debug'),
      keep(path.join(baseDir, ANDROID_APKS.debug), out('baseDebug')),
      ...story68Android(baseDir, harnessDir, 'Release'),
      keep(path.join(baseDir, ANDROID_APKS.release), out('baseRelease')),
    ]
  if (name === 'android-candidate' || name === 'android-memory-candidate')
    return [
      ...story68Android(root, harnessDir, 'Release'),
      keep(path.join(root, ANDROID_APKS.release), out('headRelease')),
    ]
  if (
    ['ios-d13', 'ios-memory-control', 'ios-candidate', 'ios-memory-candidate'].includes(
      name
    )
  ) {
    const ios = (cwd, derived, clean = false) => [
      harness(
        cwd,
        harnessDir,
        ['prebuild', '--platform', 'ios', ...(clean ? ['--clean', 'yes'] : [])],
        STORY68_ENV
      ),
      harness(
        cwd,
        harnessDir,
        [
          'build',
          '--platform',
          'ios',
          '--configuration',
          'Release',
          '--derived-data',
          derived,
        ],
        STORY68_ENV
      ),
    ]
    if (name === 'ios-candidate') return ios(root, IOS_DERIVED.head)
    if (name === 'ios-memory-candidate') {
      const derived = path.join(upgradeDir, 'memory-ios-derived')
      return [command('mkdir', [derived]), ...ios(root, derived, true)]
    }
    // The base worktree's DerivedData is reclaimed together with its Pods.
    const derived = path.join(baseDir, 'ios-derived')
    return [
      ...ios(baseDir, derived),
      keep(path.join(derived, IOS_APP), out('baseRelease')),
    ]
  }
  throw new Error(`upgrade_build_plan_unknown:${name}`)
}

/** The plan's inputs from the job: the base sha and the directories it builds in and into. */
export function planInputs(env, { memoryControl = false } = {}) {
  const temp = env.RUNNER_TEMP || os.tmpdir()
  const upgradeDir = path.join(temp, 'upgrade')
  return {
    sha: memoryControl ? MEMORY_CONTROL_SHA : env.UPGRADE_BASE_SHA,
    baseDir: path.join(temp, memoryControl ? 'memory-control' : 'upgrade-base'),
    upgradeDir,
    harnessDir: env.CC68_HARNESS_DIR && path.resolve(root, env.CC68_HARNESS_DIR),
    evidenceDir: path.join(upgradeDir, 'worklets'),
  }
}

function main(name, env = process.env) {
  const memoryControl = [
    'memory-control-checkout',
    'android-memory-control',
    'ios-memory-control',
  ].includes(name)
  const inputs = planInputs(env, { memoryControl })
  if (name === 'memory-control-sha') {
    console.log(`sha=${MEMORY_CONTROL_SHA}`)
    return 0
  }
  if (name === 'base-checkout' || name === 'memory-control-checkout')
    return runPlan(baseCheckoutPlan({ sha: inputs.sha, dir: inputs.baseDir }), {
      cwd: root,
    })
  fs.mkdirSync(inputs.upgradeDir, { recursive: true })
  fs.mkdirSync(inputs.evidenceDir, { recursive: true })
  forgetBuildFailure(inputs.harnessDir)
  const status = runPlan(buildPlan(name, inputs), { cwd: root })
  if (status !== 0) reportBuildFailure(inputs.harnessDir)
  return status
}

const failureRecords = (harnessDir) =>
  ['android', 'ios'].map((platform) =>
    path.join(String(harnessDir), `native-build-failure-${platform}.json`)
  )

/** Removes an earlier build's record, so a plan that fails before its build never prints it. */
export function forgetBuildFailure(harnessDir) {
  for (const file of failureRecords(harnessDir)) fs.rmSync(file, { force: true })
}

/**
 * Prints the closed record of a failed Story 6.8 build: the failed tasks and the cause. The next
 * build of the job deletes the record, so run 51819626042 ended without a reason.
 */
export function reportBuildFailure(harnessDir, log = console.error) {
  for (const file of failureRecords(harnessDir)) {
    if (!fs.existsSync(file)) continue
    const record = JSON.parse(fs.readFileSync(file, 'utf8'))
    assertNativeBuildFailure(record)
    log(JSON.stringify({ nativeBuildFailure: record }))
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
) {
  try {
    process.exitCode = main(process.argv[2])
  } catch (error) {
    console.error(`::error::${error.message}`)
    process.exitCode = 1
  }
}
