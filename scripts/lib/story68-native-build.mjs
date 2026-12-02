/**
 * The exact commands that build the Story 6.8 native development client. They live apart from
 * the harness so scripts/ci/native-build-cache.mjs can key a cached binary by them: a change to a
 * flag here changes the key, and the next run builds again.
 */
import { fileURLToPath } from 'node:url'

/** The ABI or architecture of this host, which the emulator and simulator also run. */
export const hostNativeArch = (platform, arch = process.arch) =>
  platform === 'ios'
    ? arch === 'arm64'
      ? 'arm64'
      : 'x86_64'
    : arch === 'arm64'
      ? 'arm64-v8a'
      : 'x86_64'

/** The Gradle retry an Android build runs through (nativeBuildCommand). */
const GRADLE_RESOLUTION_RETRY = fileURLToPath(
  new URL('../ci/gradle-resolution-retry.mjs', import.meta.url)
)

export const IOS_DERIVED_DATA = '/tmp/cc68-ios-build'
export const IOS_APP_NAME = 'CoutureCastStory68.app'

/**
 * The Xcode workspace and scheme of the isolated client a public build environment selects:
 * app.config.ts names the app `CoutureCast Story68` for a Story 6.8 build and `CoutureCast
 * Story65` for a Story 6.5 one (STORY65_NATIVE_TEST_BUILD, Story 8.8's notification journeys).
 */
export const isolatedNativeScheme = (publicBuildEnv = {}) =>
  publicBuildEnv.STORY68_NATIVE_TEST_BUILD !== '1' &&
  publicBuildEnv.STORY65_NATIVE_TEST_BUILD === '1'
    ? 'CoutureCastStory65'
    : 'CoutureCastStory68'

/** The development client a Debug build produces, where the lanes install it from. */
export function nativeDevClientPath(platform, root = '.') {
  if (platform === 'ios')
    return `${IOS_DERIVED_DATA}/Build/Products/Debug-iphonesimulator/${IOS_APP_NAME}`
  if (platform === 'android')
    return `${root}/apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`
  throw new Error('native_build_platform_required')
}

/**
 * The configuration and architecture a build uses: Debug and the host's own architecture unless
 * the harness names others. The lanes name neither, so the cached client is always this default.
 */
export function buildSelection({
  platform,
  configuration,
  arch,
  hostArch = process.arch,
}) {
  const selected = configuration ?? 'Debug'
  if (!['Debug', 'Release'].includes(selected))
    throw new Error('build_configuration_required')
  return { configuration: selected, arch: arch ?? hostNativeArch(platform, hostArch) }
}

/** `expo prebuild` arguments; iOS then runs IOS_POD_INSTALL in the generated project. */
export const prebuildArgs = (platform, { clean = false } = {}) => [
  'prebuild',
  ...(clean ? ['--clean'] : []),
  '--platform',
  platform,
  '--no-install',
]

/** Where prebuild runs, and the generated native project each platform builds in. */
export const MOBILE_DIRECTORY = 'apps/mobile'
export const nativeProjectDirectory = (platform) => {
  if (!['ios', 'android'].includes(platform))
    throw new Error('native_build_platform_required')
  return `${MOBILE_DIRECTORY}/${platform}`
}

/** The prebuild environment: the host's, then the public build environment app.config.ts reads. */
export const prebuildEnv = (hostEnv, publicBuildEnv) => ({
  ...hostEnv,
  ...publicBuildEnv,
})

/** The CocoaPods step of the iOS prebuild, run in apps/mobile/ios. */
export const IOS_POD_INSTALL = Object.freeze({
  binary: 'pod',
  args: Object.freeze(['install']),
})

/**
 * A `pod install` failure a retry can clear: a download the network cut, refused or rate limited.
 * CocoaPods fetches prebuilt tarballs with curl and reports a broken one as `[!] Error installing
 * <pod>`; Story 8.8's ios-story65 (run 46827958278) failed that way with the tarball 37% in,
 * while ios-build ran the same install in the same run. A Podfile or version error matches none.
 */
export const POD_INSTALL_TRANSIENT =
  /curl: \(\d+\)|Failed to connect|Could not resolve host|Connection reset|Operation timed out|timed out after|SSL connect error|SSL_ERROR|The requested URL returned error: (?:429|5\d\d)|\[!\] Error installing [\w.-]+/i

/** Waits before the second and third `pod install` attempts. */
export const POD_INSTALL_RETRY_DELAYS_MS = Object.freeze([20000, 60000])

/** The last `limit` characters of a run's stdout and stderr, where CocoaPods prints its reason. */
export const commandOutputTail = (result, limit = 1500) =>
  `${String(result.stdout ?? '')}\n${String(result.stderr ?? '')}`.trim().slice(-limit)

/**
 * Runs `pod install` through `run` (spawnSync-like: { status, signal, stdout, stderr }) and
 * retries it after a transient download failure, waiting `delaysMs` between attempts. Any other
 * failure, or a transient one that outlasts the attempts, throws `owned_command_failed:pod`
 * with the output tail, stdout included.
 */
export function runPodInstallWithRetry(
  run,
  { wait, log = () => undefined, delaysMs = POD_INSTALL_RETRY_DELAYS_MS } = {}
) {
  const attempts = delaysMs.length + 1
  for (let attempt = 1; ; attempt++) {
    const result = run()
    if (result.status === 0 && !result.signal) return result
    const tail = commandOutputTail(result)
    const transient = !result.signal && POD_INSTALL_TRANSIENT.test(tail)
    if (!transient || attempt === attempts)
      throw new Error(
        `owned_command_failed:pod:${result.status}:${transient ? `transient download error after ${attempts} attempts: ` : ''}${tail}`
      )
    const delay = delaysMs[attempt - 1]
    log(
      `pod install attempt ${attempt}/${attempts} hit a transient download error; retrying in ${delay / 1000} s.`
    )
    wait(delay)
  }
}

/**
 * The environment of the native build: the host's, then the public build environment, then the
 * Android SDK the harness found when the host names none.
 */
export const nativeBuildEnv = (hostEnv, publicBuildEnv, androidHome) => ({
  ...hostEnv,
  ...publicBuildEnv,
  ANDROID_HOME: hostEnv.ANDROID_HOME ?? androidHome,
})

/**
 * The build binary and arguments. Android appends the Worklets staging arguments the harness
 * prepares for the configuration.
 */
export function nativeBuildCommand({
  platform,
  configuration = 'Debug',
  arch,
  derivedData = IOS_DERIVED_DATA,
  workletsArgs = [],
  buildEnv = {},
}) {
  // The build environment selects the isolated client, and so its Xcode workspace and scheme.
  const scheme = isolatedNativeScheme(buildEnv)
  if (!['Debug', 'Release'].includes(configuration))
    throw new Error('build_configuration_required')
  if (platform === 'ios')
    return {
      binary: 'xcodebuild',
      args: [
        '-workspace',
        `${scheme}.xcworkspace`,
        '-scheme',
        scheme,
        '-configuration',
        configuration,
        '-destination',
        'generic/platform=iOS Simulator',
        '-derivedDataPath',
        derivedData,
        '-jobs',
        '2',
        `ARCHS=${arch ?? hostNativeArch('ios')}`,
        'ONLY_ACTIVE_ARCH=YES',
        'CODE_SIGN_IDENTITY=-',
        'CODE_SIGN_LOCAL_EXECUTION_IDENTITY=Ad Hoc',
        'CODE_SIGNING_ALLOWED=YES',
        'CODE_SIGNING_REQUIRED=NO',
        'build',
      ],
    }
  // The Gradle build runs through the shared resolution retry: PR 256 dispatch 44523804534
  // (matrix-2) and run 44117971285 (controls) failed within 25 s with no failed task and no named
  // cause, and a 429 or an artifact miss is retried only there (scripts/lib/
  // transient-resolution-retry.cjs). Any other failure still fails at once.
  if (platform === 'android')
    return {
      binary: process.execPath,
      args: [
        GRADLE_RESOLUTION_RETRY,
        '--',
        './gradlew',
        `assemble${configuration}`,
        ...workletsArgs,
        '--no-daemon',
        '--max-workers=2',
        `-PreactNativeArchitectures=${arch ?? hostNativeArch('android')}`,
      ],
    }
  throw new Error('native_build_platform_required')
}
