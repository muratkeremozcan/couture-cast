#!/usr/bin/env node
import { assertTestDiskSpace } from './lib/test-disk-space.mjs'
// Step 12 step 4 owner: searchable owner anchor

/**
 * Mobile E2E bootstrap for Maestro.
 *
 * Purpose:
 * - Use the explicitly requested mobile platform.
 * - Start or reuse a healthy Expo/Metro session.
 * - Wait until Expo Go is actually available before running Maestro.
 * - Execute Maestro flows with the resolved app id and app URL.
 *
 * Why this script exists:
 * - `maestro test ...` alone is not enough in this repo because the app under test
 *   depends on Expo Go, Metro, and sometimes simulator boot/install work.
 * - We keep that orchestration here so the npm scripts stay small and the flow is
 *   readable in one place.
 */
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import net from 'node:net'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import os from 'node:os'
import { fileURLToPath, URL } from 'node:url'
import path from 'node:path'
import { MAESTRO_BIN, MAESTRO_PINNED_VERSION } from './maestro-version.mjs'
import {
  localDatabaseUrl,
  localMailpitUrl,
  localSupabasePorts,
} from './lib/local-supabase-ports.mjs'
import {
  assertGenericMaestroFlows,
  discoverRunnableMaestroFlows,
  isVisualMaestroFlow,
  maestroFlowTimeoutMs,
} from './lib/native-maestro-flows.mjs'
import {
  iosDriverPidfile,
  reclaimIosDriverPort,
  trackOwnedIosDrivers,
} from './lib/maestro-ios-driver-ownership.mjs'
import {
  canonicalFlowPath,
  closetImportSourceCause,
  COMMUNITY_COMMENTS_FLOW,
  COMMUNITY_COMMENTS_LONG_ROOT,
  GARMENT_CAPTURE_FLOW,
  GARMENT_DELETE_FLOW,
  LOCATION_CAPTURE_FLOW,
  locationCaptureWeatherDoubleCause,
  mobileE2EBaselineLocationRequestBody,
  mobileE2EFlowStateHooks,
  FLOW_STATE_HOOKED_FLOWS,
  partitionParallelSuiteFlows,
  removeMobileE2EPremiumRows,
  resetMobileE2EFlowState,
  settleMobileE2EFlowState,
  USE_MY_LOCATION_DEVICE,
  USE_MY_LOCATION_FLOW,
  useMyLocationWeatherDoubleCause,
} from './lib/mobile-e2e-flow-state.mjs'
import {
  coordinateKeySuffix,
  fold,
  SENTINEL_TEMPERATURE_C,
  sentinelPlace,
} from './lib/weather-provider-double-data.mjs'
import { startExpoGoLinkEndpoint } from './lib/expo-go-link-endpoint.mjs'
import { expoServerReusePolicy } from './lib/expo-server-reuse.mjs'
import { startDeviceAppearanceEndpoint } from './lib/device-appearance-endpoint.mjs'
import { startTodayVisualFixtures } from './lib/today-visual-fixtures.mjs'
import {
  ANDROID_LOG_BUFFER,
  androidFailureCaptures,
  createLineLog,
  metroOutputSince,
} from './lib/android-flow-diagnostics.mjs'
import {
  addFlowFailureCause,
  decodeXmlText,
  describeMissingReport,
  lastStartedMaestroCommand,
  maestroFlowTitle,
  newestFlowDebugLog,
  removeReportEverywhere,
  reportWithFailure,
} from './lib/maestro-flow-outcome.mjs'
import { runMobileE2EFlow } from './lib/mobile-e2e-flow-retry.mjs'
import { pinnedCenterScrollCauses } from './lib/maestro-pinned-center.mjs'
import {
  createMaestroDriverReuse,
  launchShardedSuite,
  withTestOptions,
} from './lib/maestro-driver-reuse.mjs'
import {
  adbDeviceStates,
  captureSlowProbeState,
  resolveProbeSerials,
  runAdb,
  saveDiagnostic,
  waitForPackageManagerReady,
} from './lib/package-manager-readiness.mjs'
import { buildMobileE2EAccessToken } from './lib/mobile-e2e-token.mjs'
import {
  preparedFlowPath,
  prepareAndroidFlowTree,
  requestedPermissionsFromDumpsys,
} from './lib/maestro-android-permissions.mjs'
import {
  waitForDevicePortFree,
  waitForStaleMaestroSessions,
} from './lib/maestro-android-driver-session.mjs'
import {
  createLaunchStallCheck,
  launchStallError,
} from './lib/maestro-launch-watchdog.mjs'
import { runAndroidDeviceShards } from './lib/maestro-android-shards.mjs'
import { waitForExpoStatus } from './lib/expo-dev-server.mjs'
import {
  assertAuthModePlatform,
  assertFirstLaunchFlows,
  metroEnvForAuthMode,
  resolveMaestroAuthMode,
  selectMaestroFlows,
} from './lib/maestro-auth-mode.mjs'
import {
  GUEST_CONVERSION_FLOW,
  GUEST_CONVERSION_VERIFY_FLOW,
  cleanupGuestAccounts,
  comfortMismatch,
  deviceSupabaseUrl,
  guestConversionEmail,
  nextGuestConversionAttempt,
  localGuestAuthAdmin,
  publishRedacted,
  publishRedactedTree,
  verifyScreenshotsArePublishable,
  readMailpitCode,
  recordGuestAccount,
  recordIssuedCode,
  resolveGuestStateDir,
  resolveLocalSupabase,
  runGuestConversionLeg,
  runPrivateMaestro,
  startIssuedCodeFile,
} from './lib/guest-preview-conversion.mjs'
import { deleteAuthUser, signUpVerifiedMember } from './lib/verified-signup.mjs'
import {
  EXPO_GO_FACE_COVER_FLOW,
  expoGoFaceCoverFixture,
} from './lib/story101-expo-go-fixture.mjs'
import { EXPO_GO_SDK_VERSION, EXPO_GO_VERSION } from './lib/expo-go-version.mjs'
import { syntheticEmail } from './lib/synthetic-account.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDir, '..')
const require = createRequire(import.meta.url)
// Local CLI entrypoints reach these imports before API/Expo build hooks. The
// shard launcher uses one runner for every device, so prepare shared outputs once.
const sharedPreparation = spawnSync(
  'npm',
  ['run', 'prepare:shared-deps', '--workspace', 'packages/db'],
  { cwd: projectRoot, stdio: 'inherit' }
)
if (sharedPreparation.error || sharedPreparation.status !== 0) {
  throw new Error('Mobile E2E shared dependency preparation failed.', {
    cause: sharedPreparation.error,
  })
}
const { PrismaClient } = require('@prisma/client')
const { cleanupCommunityCommentFixtures } = require('@couture/testing')
const mobilePackageJson = JSON.parse(
  fs.readFileSync(path.join(projectRoot, 'apps/mobile/package.json'), 'utf8')
)
const expoSdkMajor = String(mobilePackageJson.dependencies?.expo ?? '').match(/\d+/)?.[0]
const EXPO_SDK_VERSION =
  process.env.MOBILE_E2E_EXPO_SDK_VERSION ||
  (expoSdkMajor ? `${expoSdkMajor}.0.0` : EXPO_GO_SDK_VERSION)
const cliArgs = process.argv.slice(2)
let cliPlatform
const FLOW_PATHS = []
for (let index = 0; index < cliArgs.length; index += 1) {
  const arg = cliArgs[index]
  if (arg === '--platform') {
    cliPlatform = cliArgs[index + 1]
    index += 1
  } else if (arg.startsWith('--platform=')) {
    cliPlatform = arg.slice('--platform='.length)
  } else if (!arg.startsWith('--')) {
    // Story 8.8: every flow is named by its repository-relative path, so `./maestro/x.yaml`
    // and an absolute path find the same state hooks and serial list as `maestro/x.yaml`.
    FLOW_PATHS.push(canonicalFlowPath(arg))
  }
}
/**
 * Every flow in `maestro/`, discovered rather than listed, so a new flow is
 * covered the moment it is written instead of when someone remembers to add it
 * here. `subflows/` is excluded because those are fragments, not runnable flows.
 *
 * The default used to be just `sanity` and `analytics`, which meant
 * `npm run test:mobile:e2e:ios` reported success having exercised two of
 * eighteen flows. That is how a suite goes quietly stale.
 *
 * Order is alphabetical and therefore stable. The suite shares one fixture user
 * across all flows, so any flow that changes durable state (locale is the one
 * that bites) is responsible for restoring it before it ends; nothing here may
 * depend on running before or after a particular sibling.
 */
const discoverFlows = () => discoverRunnableMaestroFlows(projectRoot)

/**
 * Story 6.16 (TEA-8): `--signed-out` runs the guest preview flows against a
 * Metro bundle with no baked member token. See scripts/lib/maestro-auth-mode.mjs.
 */
const AUTH_MODE = resolveMaestroAuthMode(cliArgs)
const SIGNED_OUT = AUTH_MODE === 'signed-out'

const flowsToRun = selectMaestroFlows({
  mode: AUTH_MODE,
  requested: FLOW_PATHS,
  discovered: discoverFlows(),
})
assertGenericMaestroFlows(flowsToRun)
if (SIGNED_OUT)
  assertFirstLaunchFlows(flowsToRun, (flow) =>
    fs.readFileSync(path.resolve(projectRoot, flow), 'utf8')
  )

/**
 * Story 6.16 E-CONV-REAL-STACK: the guest conversion leg's run state. The write-ahead
 * account record outlives the run (a killed run's accounts are cleaned by the next), and
 * CI scans the artifacts for every code listed in the issued-code file.
 */
const guestConversion = {
  stateDir: resolveGuestStateDir(process.env, projectRoot),
  otpFile: process.env.MOBILE_E2E_ISSUED_OTP_FILE?.trim() || undefined,
  /** @type {{ url: string, anonKey: string, serviceRoleKey: string } | undefined} */
  supabase: undefined,
}
const WRITE_ARTIFACTS =
  process.argv.includes('--ci') ||
  process.argv.includes('--artifacts') ||
  process.env.MOBILE_E2E_ARTIFACTS === '1'
const MAESTRO_ARTIFACT_DIR = process.env.MAESTRO_ARTIFACT_DIR || 'maestro/artifacts'
/** Metro's output by line with its arrival time, saved for a failed Android flow. */
const metroLog = createLineLog()

/**
 * The ceiling one flow gets on the single-device serial path before it is
 * killed and reported as a failure, in milliseconds.
 *
 * Applies locally as well as in CI. A stalled flow is not a debugging
 * breakpoint a developer is waiting on; Maestro runs a flow as a black box
 * either way, so there is no legitimate local reason for one to hang longer
 * than CI would tolerate, and an unbounded local run is worse than a bounded
 * CI job: CI at least has the job's own ceiling as a backstop,
 * where a local run has none. Local and CI stay one experience by default;
 * override with `MOBILE_E2E_CI_FLOW_TIMEOUT_MS` for the rare case (a flow
 * genuinely growing past this) rather than special-casing either environment.
 *
 * Each cap includes time for the flow's expected work and stays below the
 * CI job's 20-minute ceiling.
 *
 * This exists because a flow can silently stall rather than fail. Observed on
 * three different flows across three different runs on 2026-08-20, always the
 * same shape: "Waiting for flows to complete" followed by total silence, the
 * device's manifest fetch or Metro connection simply never resolving. Maestro's
 * own step timeouts (15-30s, inside the flow) never fired, because the flow
 * was not mid-assertion; it never got the chance to start one. The first
 * occurrence still passed 24 minutes later, so nothing about it failed loudly;
 * only the shard's total wall clock said anything was wrong, and nobody is
 * watching that number on every run. A hard ceiling turns a silent, wall-
 * clock-consuming stall into a fast, named failure instead.
 *
 * That alone would turn a transient runner hiccup into a red gate, though,
 * which is worse than the slow pass it replaces for a flow that was never
 * really broken. `runMaestroCommandWithWatchdogRetry` below is the other half:
 * one retry, specifically for a `timedOut` failure, before it counts.
 * Later relaunches can also stall after writes. Authenticated serial flows
 * reset their member-owned fixture state before that retry.
 */
const flowTimeoutMs = (flowPath) =>
  maestroFlowTimeoutMs(flowPath, process.env.MOBILE_E2E_CI_FLOW_TIMEOUT_MS)

const START_SERVER = process.env.MOBILE_E2E_SKIP_SERVER !== '1'
// The run signs up its own member unless an external API and identity are named.
const PROVISIONS_MOBILE_IDENTITY = process.env.MOBILE_E2E_SKIP_API !== '1'
const AUTO_BOOT_ANDROID = process.env.MOBILE_E2E_AUTO_BOOT_ANDROID !== '0'
// How Android addresses Metro and the API on the host. `127.0.0.1` is the
// starting guess because `adb reverse` maps it and that works on a developer
// machine; the run replaces it with `10.0.2.2` when the device turns out to be
// unable to open the reversed port, which is what happens on a GitHub runner.
// MOBILE_E2E_ANDROID_HOST pins it and skips the probe entirely.
let androidHost = process.env.MOBILE_E2E_ANDROID_HOST || '127.0.0.1'
const REQUESTED_PLATFORM = process.env.MOBILE_E2E_PLATFORM || cliPlatform
const EXPECTED_EXPO_GO_VERSION = process.env.MOBILE_E2E_EXPO_GO_VERSION || EXPO_GO_VERSION

/**
 * The simulators this run drives.
 *
 * One entry is a normal serial run. Several entries put the run in parallel
 * mode: Maestro splits the flow list across the devices inside a single
 * process, and each device signs in as its own fixture user.
 *
 * It has to be one Maestro process. Maestro pins its iOS driver to a fixed host
 * port and assigns per-device ports itself from the device list it was given,
 * so two `maestro` processes on one machine drive the same XCUITest runner and
 * fail with `only one gesture can be performed at a time` or
 * `Failed to connect to /127.0.0.1:7001`.
 */
const IOS_UDIDS = (
  process.env.MOBILE_E2E_IOS_UDIDS ||
  process.env.MOBILE_E2E_IOS_UDID ||
  ''
)
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)

/**
 * The Android emulators this run drives, as adb serials (`emulator-5554`, …).
 *
 * The Android equivalent of IOS_UDIDS above, and it feeds the same single
 * Maestro process through `--udid`, which takes a comma separated list on both
 * platforms.
 *
 * Serials rather than AVD names because adb addresses devices by serial, and
 * because the AVD name is NOT what the app matches on. `expo-device`'s
 * `deviceName` reads `Settings.Global.DEVICE_NAME` (API 32+) or the
 * `bluetooth_name` secure setting below that, and on every emulator image both
 * default to the product model — `sdk_gphone64_arm64` on all of them, whatever
 * their AVDs are called. `assignAndroidDeviceName` writes a distinct value per
 * device so the token map has distinct keys to be keyed by.
 */
const ANDROID_SERIALS = (
  process.env.MOBILE_E2E_ANDROID_SERIALS ||
  process.env.MOBILE_E2E_ANDROID_SERIAL ||
  ''
)
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean)

/**
 * The devices this run shards across, whichever platform they are.
 *
 * Exactly one of the two lists is populated: the shard runner picks a platform
 * and creates devices for it.
 */
const SHARD_DEVICE_IDS = IOS_UDIDS.length > 0 ? IOS_UDIDS : ANDROID_SERIALS

/**
 * Which platform the shard devices belong to.
 *
 * Derived once from the same expression that picks `SHARD_DEVICE_IDS`, rather
 * than re-tested at each use. Asking `ANDROID_SERIALS.length > 0` separately
 * would disagree with it if both variables were somehow set, and the two would
 * then drive the run at cross purposes: iOS UDIDs handed to Maestro while the
 * Android naming path wrote settings to an emulator nobody was driving.
 */
const SHARD_PLATFORM = IOS_UDIDS.length > 0 ? 'ios' : 'android'

/**
 * The device name each Android shard is given, suffixed with its position.
 *
 * This runner owns the names because it owns the token map they key. The shard
 * launcher only has to hand over serials.
 */
const ANDROID_SHARD_NAME_PREFIX =
  process.env.MOBILE_E2E_ANDROID_DEVICE_PREFIX || 'couture-e2e'

const PARALLEL_DEVICES = SHARD_DEVICE_IDS.length > 1

/**
 * Which simulator single-device operations act on.
 *
 * `booted` is `simctl`'s own alias for "the one booted device", which is
 * ambiguous the moment a second simulator boots. In parallel mode this is
 * pointed at each device in turn while Expo Go is installed and device state is
 * cleared.
 */
let iosSimulatorUdid = IOS_UDIDS[0] || 'booted'

/**
 * Which emulator single-device operations act on, as an adb serial.
 *
 * The Android counterpart of `iosSimulatorUdid`. Empty on a serial run, where
 * adb's own single-device default is correct.
 */
let androidSerial = ANDROID_SERIALS[0] || ''

/**
 * Point every `adb` call in this process at one emulator.
 *
 * `adb` resolves its target from `$ANDROID_SERIAL` when no `-s` is given, and
 * that includes the `adb` calls made by child processes such as
 * `scripts/install-expo-go.mjs`. Setting the variable is therefore the whole
 * mechanism, rather than threading a `-s` flag through sixteen call sites.
 *
 * With several emulators attached and no serial pinned, an un-flagged `adb`
 * fails with `more than one device/emulator`, which at least fails loudly. The
 * quieter fault this prevents is a run that installs Expo Go onto whichever
 * emulator adb happened to list first and then drives a different one.
 *
 * @param {string} serial
 * @returns {void}
 */
const useAndroidDevice = (serial) => {
  if (!serial) return
  androidSerial = serial
  process.env.ANDROID_SERIAL = serial
}

useAndroidDevice(androidSerial)

/**
 * Prefix every line of this runner's output with its label, so a parallel run
 * stays readable.
 */
const SHARD_LABEL = process.env.MOBILE_E2E_SHARD_LABEL || ''

/**
 * Skip starting a wardrobe worker when reusing an already-running API.
 *
 * Sharded runs share one API that already owns its workers. Without this, each
 * shard would start another worker against the same BullMQ queues.
 */
const SKIP_WORKER = process.env.MOBILE_E2E_SKIP_WORKER === '1'

/**
 * The one database this runner talks to directly.
 *
 * It must be the same database the API child process is given further down, or
 * the runner and the app under test are looking at different data. Deliberately
 * NOT falling back to `process.env.DATABASE_URL`: importing `@prisma/client`
 * loads `packages/db/.env`, which on a developer machine points at their own
 * working database (`postgresql://<user>@localhost:5432/couture_cast`) rather
 * than the local Supabase test instance.
 *
 * That fallback was live in `cleanupMobileE2EIdentity`, so the post-run cleanup
 * was issuing its deletes against the developer's own database while the suite
 * ran against local Supabase. The deletes matched nothing, the transaction committed,
 * and the runner logged success — so every run silently leaked its signed-up
 * fixture user, its location, and its ritual into the test database, and every
 * run pointed a `deleteMany` at a database it was never meant to write to.
 */
// Resolved on use: the platform check and other early exits never need a database.
const mobileE2eDatabaseUrl = () =>
  process.env.MOBILE_E2E_DATABASE_URL || localDatabaseUrl()

const log = (msg) =>
  console.log(`[maestro:runner]${SHARD_LABEL ? ` [${SHARD_LABEL}]` : ''} ${msg}`)
const isMac = os.platform() === 'darwin'

const toPosixPath = (filePath) => filePath.split(path.sep).join('/')

const getFlowName = (flowPath) =>
  path.basename(flowPath, path.extname(flowPath)) || 'maestro'

const getFlowReportPath = (flowPath) => {
  const flowName = getFlowName(flowPath)
  return toPosixPath(path.join(MAESTRO_ARTIFACT_DIR, `${flowName}-report.xml`))
}

const getFlowLogPath = (flowPath) => {
  const flowName = getFlowName(flowPath)
  return path.resolve(projectRoot, MAESTRO_ARTIFACT_DIR, `${flowName}-maestro.log`)
}

// Story 6.15c (learning path Step 119): Expo Go 56 shows LogBox warning toasts over the bottom of
// the screen, and a tap that lands on one opens the full-screen warning inspector. The app's
// development bundle hides LogBox when this is off (apps/mobile/src/lib/e2e-logbox.ts); the warnings
// still reach the Metro log.
process.env.EXPO_PUBLIC_E2E_LOGBOX = 'off'

if (flowsToRun.some((flowPath) => getFlowName(flowPath) === 'analytics')) {
  process.env.MOBILE_ANALYTICS_DIAGNOSTICS = '1'
  process.env.EXPO_PUBLIC_MOBILE_ANALYTICS_DIAGNOSTICS = '1'
}

/**
 * Maestro 2.0.10 still queries local iOS simulators while preparing an Android
 * run. On developer machines with a broken CoreSimulator install, that can hang
 * before the Android flow starts. This PATH shim only answers the simulator
 * inventory query with an empty list and delegates every other xcrun invocation.
 *
 * @returns {string}
 */
const createAndroidXcrunShim = () => {
  const shimDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maestro-xcrun-'))
  const shimPath = path.join(shimDir, 'xcrun')
  fs.writeFileSync(
    shimPath,
    `#!/usr/bin/env bash
set -euo pipefail

if [[ "\${1:-}" == "simctl" && "\${2:-}" == "list" ]]; then
  for arg in "$@"; do
    if [[ "$arg" == "-j" ]]; then
      printf '%s\\n' '{"devicetypes":[],"runtimes":[],"devices":{},"pairs":{}}'
      exit 0
    fi
  done
fi

exec /usr/bin/xcrun "$@"
`
  )
  fs.chmodSync(shimPath, 0o755)
  return shimDir
}

/**
 * Check whether a local TCP port is currently free.
 *
 * We do this before picking a Metro port so the smoke runner avoids colliding
 * with an already running Expo session.
 *
 * @param {number} port
 * @returns {Promise<boolean>}
 */
const isPortFree = (port) =>
  new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', () => {
      resolve(false)
    })
    server.once('listening', () => {
      server.close(() => resolve(true))
    })
    server.listen(port, '127.0.0.1')
  })

/**
 * Pick the first usable Metro port from the explicit env override or the repo's
 * fallback list.
 *
 * Order matters here:
 * 1) respect a caller-provided port,
 * 2) otherwise try the common local Expo ports,
 * 3) if all are busy, return the last candidate and let downstream health checks
 *    explain what is already running there.
 *
 * @returns {Promise<number>}
 */
const chooseMetroPort = async () => {
  const preferred = process.env.MOBILE_E2E_METRO_PORT
    ? [Number(process.env.MOBILE_E2E_METRO_PORT)]
    : [8081, 8082, 8083]
  for (const port of preferred) {
    if (await isPortFree(port)) return port
  }
  return preferred[preferred.length - 1]
}

/**
 * Resolve the adb binary the same way everywhere in this script.
 *
 * @returns {string}
 */
const resolveAdbBinary = () => {
  const sdkRoot =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    path.join(process.env.HOME ?? '', 'Library', 'Android', 'sdk')
  if (
    process.env.ADB_PATH ||
    (sdkRoot && fs.existsSync(path.join(sdkRoot, 'platform-tools', 'adb')))
  ) {
    return process.env.ADB_PATH || path.join(sdkRoot, 'platform-tools', 'adb')
  }
  return 'adb'
}

/**
 * Map host ports into the Android device's own loopback with `adb reverse`.
 *
 * The device has to reach two servers on the machine running this script: Metro
 * and the local API. Addressing them as `10.0.2.2` works only because that is
 * QEMU's alias for the host loopback, which makes it emulator-only and, more
 * to the point, dependent on the guest being able to route there at all. On a
 * GitHub runner it could not: Expo Go failed the manifest fetch outright and
 * showed its own error screen, with `expo-updates` logging
 *
 *   Remote update request not successful   code=UpdateFailedToLoad
 *   Failed to launch embedded or launchable update
 *
 * which surfaced to the suite as every flow failing on `tab-home` never
 * appearing. `adb reverse` is the mechanism React Native and Expo CLI use for
 * exactly this, it works for physical devices as well as emulators, and it lets
 * the device address both servers as plain `127.0.0.1`.
 *
 * Failures here are logged rather than thrown: the `10.0.2.2` route still works
 * on a developer machine, so a device that refuses the reverse mapping should
 * degrade to the old behaviour instead of failing the run outright.
 *
 * @param {number[]} ports
 * @returns {Promise<void>}
 */
/**
 * Stop Android putting a system crash dialog in front of the app under test.
 *
 * This is what the CI job failed on once the manifest was fixed. The app
 * launched, Metro bundled for it, and its own logs show a ritual being cached —
 * and every flow still failed on `tab-home is visible`, because the hierarchy at
 * the moment of the assertion was
 *
 *   android:id/alertTitle   Pixel Launcher isn't responding
 *   android:id/aerr_wait    Wait
 *
 * An ANR dialog takes window focus, so an out-of-process UI driver sees the
 * dialog and not the app behind it. All three shards showed the identical
 * dialog. The workflow already carried a comment about the sibling SystemUI
 * variant of this on API 30 (android-emulator-runner#140); it is not specific to
 * that level, and a runner under four parallel emulators is exactly where an
 * unrelated process gets starved enough to trigger it.
 *
 * `hide_error_dialogs` suppresses the whole class rather than teaching the flows
 * to dismiss one dialog by id, which would leave every other crash dialog free
 * to do the same thing. The setting is read back, because a `settings put` that
 * silently did nothing would leave the run exposed while reporting it protected.
 *
 * @returns {Promise<void>}
 */
const suppressAndroidErrorDialogs = async () => {
  const adbBinary = resolveAdbBinary()
  try {
    await captureProcess(
      adbBinary,
      ['shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1'],
      { timeoutMs: 15_000 }
    )
    const readBack = await captureProcess(
      adbBinary,
      ['shell', 'settings', 'get', 'global', 'hide_error_dialogs'],
      { timeoutMs: 15_000 }
    )
    if (readBack.stdout.trim() === '1') {
      // Deliberately narrow wording. This establishes that the setting is
      // written, and NOT that no dialog will appear: `hide_error_dialogs` is
      // latched into ActivityManager's `mShowDialogs` at boot and on
      // configuration change, so setting it on a running device does not
      // necessarily take effect, and a CI run with it set to 1 still met a
      // `Pixel Launcher isn't responding` dialog. An earlier version of this
      // line said "suppressed", which claimed the outcome rather than the act.
      log(`hide_error_dialogs=1 set on ${androidSerial || 'the attached device'}`)
    } else {
      log(
        `Could not suppress system crash dialogs: hide_error_dialogs reads "${readBack.stdout.trim()}". ` +
          'An ANR dialog will take focus from the app under test.'
      )
    }
  } catch (error) {
    log(`Could not set hide_error_dialogs: ${error.message}`)
  }
}

/**
 * Grow every device log buffer, so a failed flow's log from its start is still on the device
 * (ANDROID_LOG_BUFFER; CI run 43919975098 kept about 36 s). A refusal is logged, never thrown:
 * the flows run with the default buffers.
 *
 * @returns {Promise<void>}
 */
const growAndroidLogBuffers = async () => {
  try {
    await captureProcess(resolveAdbBinary(), ANDROID_LOG_BUFFER, { timeoutMs: 15_000 })
    log(`Device log buffers set to 16M on ${androidSerial || 'the attached device'}`)
  } catch (error) {
    log(`Could not grow the device log buffers: ${error.message}`)
  }
}

/**
 * Bring a Play image's Gboard closer to CI's keyboard-less google_apis image.
 *
 * On the local API 36 AVD every text-field tap Maestro makes reaches Gboard as a
 * stylus tool event, and Gboard answers with a full-screen "Try out your stylus"
 * sheet over the app: location capture, capsule create and screened comments
 * failed on a field the sheet hid. With stylus handwriting off it schedules no
 * education. Gboard's spell checking also janks every keystroke of a long
 * `inputText` (frames of 0.7 to 1.3 s, 76 s for a 273-character comment), long
 * enough for the community socket to drop mid-comment; it is turned off too.
 * Each setting is read back like `hide_error_dialogs`, so a write that did
 * nothing is reported. CI's image has no Gboard, so there this is a no-op.
 *
 * @returns {Promise<void>}
 */
const quietAndroidKeyboard = async () => {
  const adbBinary = resolveAdbBinary()
  const settings = [
    [
      'stylus_handwriting_enabled',
      'Gboard may cover text fields with its stylus education sheet.',
    ],
    ['spell_checker_enabled', 'Gboard spell checking may slow long text input.'],
  ]
  for (const [name, consequence] of settings) {
    try {
      await captureProcess(adbBinary, ['shell', 'settings', 'put', 'secure', name, '0'], {
        timeoutMs: 15_000,
      })
      const readBack = await captureProcess(
        adbBinary,
        ['shell', 'settings', 'get', 'secure', name],
        { timeoutMs: 15_000 }
      )
      if (readBack.stdout.trim() === '0') {
        log(`${name}=0 set on ${androidSerial || 'the attached device'}`)
      } else {
        log(
          `Could not turn off ${name}: it reads "${readBack.stdout.trim()}". ${consequence}`
        )
      }
    } catch (error) {
      log(`Could not set ${name}: ${error.message}`)
    }
  }
}

/**
 * Turn Android's window, transition and animator animations off, as CI's
 * emulator runs them (`disable-animations: true` in pr-mobile-e2e.yml).
 *
 * A local AVD keeps every scale at 1, so each tap, sheet, scroll and keyboard
 * waits out its animation before Maestro sees the screen settle, and local flow
 * timings drift from the ones CI records. Each scale is read back like `hide_error_dialogs`, so a write that did nothing
 * is reported. On CI's emulator the scales are already 0 and this changes nothing.
 *
 * @returns {Promise<void>}
 */
const disableAndroidAnimations = async () => {
  const adbBinary = resolveAdbBinary()
  const scales = [
    'window_animation_scale',
    'transition_animation_scale',
    'animator_duration_scale',
  ]
  for (const name of scales) {
    try {
      await captureProcess(adbBinary, ['shell', 'settings', 'put', 'global', name, '0'], {
        timeoutMs: 15_000,
      })
      const readBack = await captureProcess(
        adbBinary,
        ['shell', 'settings', 'get', 'global', name],
        { timeoutMs: 15_000 }
      )
      // `settings get` prints a float scale as written; both spellings mean off.
      if (['0', '0.0'].includes(readBack.stdout.trim())) {
        log(`${name}=0 set on ${androidSerial || 'the attached device'}`)
      } else {
        log(
          `Could not turn off ${name}: it reads "${readBack.stdout.trim()}". ` +
            'Animations will slow every flow on this device.'
        )
      }
    } catch (error) {
      log(`Could not set ${name}: ${error.message}`)
    }
  }
}

/**
 * The host ports an Android device needs a route to: Metro (the chosen port and the
 * 8081 fallback), the local API, and local Supabase.
 *
 * Supabase is on the list because the API signs community and wardrobe image URLs
 * against SUPABASE_URL, which on a local stack is `127.0.0.1` on the API port. Without a route
 * there every signed image fails on the device. community-feed.yaml used to pass
 * anyway: the community card never reached its unavailable state and kept a blank
 * placeholder that still carried the `community-card-image-*` id. Once the card was
 * fixed to settle on "Image unavailable", the flow failed exactly as it should have.
 * A SUPABASE_URL that points off this machine (a hosted project) needs no mapping.
 *
 * @param {number} metroPort
 * @returns {number[]}
 */
const androidHostPorts = (metroPort) => {
  let supabasePort = localSupabasePorts().api
  const supabaseUrl = process.env.SUPABASE_URL?.trim()
  if (supabaseUrl) {
    const url = new URL(supabaseUrl)
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    supabasePort = loopback
      ? Number(url.port || (url.protocol === 'https:' ? 443 : 80))
      : 0
  }
  return [...new Set([metroPort, 8081, 4000, supabasePort].filter(Boolean))]
}

const reverseAndroidPorts = async (ports) => {
  const adbBinary = resolveAdbBinary()
  for (const port of ports) {
    try {
      await captureProcess(adbBinary, ['reverse', `tcp:${port}`, `tcp:${port}`], {
        timeoutMs: 15_000,
      })
      log(`Reversed Android port ${port} to the host`)
    } catch (error) {
      log(`Could not reverse Android port ${port}: ${error.message}`)
    }
  }
}

/**
 * Whether `nc -z` actually works on the attached device, checked once.
 *
 * `command -v nc` only proves the binary exists. On the GitHub runner's system
 * image it exists and `nc -z` does not work, and a probe that cannot tell those
 * apart reports a healthy route as dead. The check establishes ground truth by
 * reverse-mapping a throwaway port: with the mapping in place the device is
 * listening on that port locally, so a connect MUST succeed regardless of what
 * is on the host side. If it does not, netcat is unusable here.
 *
 * @param {string} adbBinary
 * @returns {Promise<boolean>}
 */
const checkDeviceNetcat = async (adbBinary) => {
  try {
    const present = await captureProcess(
      adbBinary,
      ['shell', 'command -v nc >/dev/null 2>&1 && echo __HAS_NC__ || echo __NO_NC__'],
      { timeoutMs: 15_000 }
    )
    if (!`${present.stdout ?? ''}`.includes('__HAS_NC__')) return false
  } catch {
    return false
  }

  return await new Promise((resolve) => {
    const server = net.createServer()
    server.on('connection', (socket) => socket.destroy())
    server.on('error', () => resolve(false))
    server.listen(0, '0.0.0.0', async () => {
      const port = server.address().port
      let works = false
      try {
        await captureProcess(adbBinary, ['reverse', `tcp:${port}`, `tcp:${port}`], {
          timeoutMs: 15_000,
        })
        const result = await captureProcess(
          adbBinary,
          [
            'shell',
            `nc -z -w 3 127.0.0.1 ${port} && echo __NC_WORKS__ || echo __NC_BROKEN__`,
          ],
          { timeoutMs: 20_000 }
        )
        works = `${result.stdout ?? ''}`.includes('__NC_WORKS__')
      } catch {
        works = false
      }
      await captureProcess(adbBinary, ['reverse', '--remove', `tcp:${port}`], {
        timeoutMs: 10_000,
      }).catch(() => {
        /* best-effort: failures here are not fatal to the run */
      })
      server.close(() => resolve(works))
    })
  })
}

/** Memoized result of checkDeviceNetcat; null until measured. */
let ncUsable = null

/**
 * Ask the device itself whether it can reach Metro, and say so plainly.
 *
 * The runner's own health check proves only that Metro answers on the *host*.
 * The device is a separate network namespace, and when it cannot get through,
 * Expo Go fails the manifest fetch and shows its own "Something went wrong."
 * screen. Maestro then reports every flow as `tab-home` never appearing, which
 * reads as the app being broken and sends the investigation to the wrong place
 * entirely. A GitHub runner did exactly this, failing 0.7 seconds after the
 * deep link, far too fast to be a timeout.
 *
 * The result selects the host the run uses, so this is not diagnostic-only.
 *
 * @param {string} host - candidate host as the DEVICE would address it
 * @param {number} port - only used for the log line's context
 * @returns {Promise<boolean | null>} true/false for a verdict, null if the
 *   probe could not run at all
 */
const probeAndroidMetroReachability = async (host, port) => {
  const adbBinary = resolveAdbBinary()
  const url = `http://${host}:${port}/status`

  // The verdict is taken on this side of the connection, not the device's.
  //
  // Asking the device to open Metro's own port and calling a successful connect
  // "reachable" does not work: with `adb reverse` in place the device always has
  // something listening on that port locally, so the connect succeeds whether or
  // not anything on the host is behind it. That reports a healthy route over a
  // dead one, which is the failure mode this probe exists to catch.
  //
  // So a throwaway listener is opened here, on a port nobody else is using, and
  // the device is asked to connect to it by the route under test. If the
  // connection lands, the route works, and there is nothing to misread: this
  // process saw the socket. `nc` is the only client available, since Android
  // system images ship no curl and no wget (`toybox wget` is absent on API 30
  // and API 36 alike).
  // Establish that the client WORKS before reading anything into its silence.
  //
  // `command -v nc` only proves a binary is present. On the CI system image the
  // binary exists and `nc -z` does not work, which produced a confident "route
  // dead" for a host that had never been tested. The control below settles that
  // once, for both candidate hosts, rather than only for the reverse-mapped one.
  if (ncUsable === null) {
    ncUsable = await checkDeviceNetcat(adbBinary)
  }
  if (ncUsable === false) {
    log(`netcat is unusable on this device image, so ${host} cannot be probed`)
    return null
  }

  // Establish that the client exists before reading anything into its silence.
  // Without this, an image with no netcat is indistinguishable from a dead
  // route: the connect attempt throws, no connection arrives, and the route
  // gets convicted on the strength of a missing binary. That false negative has
  // already been reported twice by earlier versions of this probe.
  try {
    const ncCheck = await captureProcess(
      adbBinary,
      ['shell', 'command -v nc >/dev/null 2>&1 && echo __HAS_NC__ || echo __NO_NC__'],
      { timeoutMs: 15_000 }
    )
    if (!`${ncCheck.stdout ?? ''}`.includes('__HAS_NC__')) {
      log(
        `Device has no netcat, so ${host} cannot be probed; not treating that as unreachable`
      )
      return null
    }
  } catch {
    log(`Could not check for netcat on the device; not treating ${host} as unreachable`)
    return null
  }

  const routeWorks = await new Promise((resolve) => {
    const server = net.createServer()
    let sawConnection = false
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      server.close(() => resolve(value))
    }

    server.on('connection', (socket) => {
      sawConnection = true
      socket.destroy()
    })
    server.on('error', () => finish(null))

    // Loopback is right for both routes: `10.0.2.2` is QEMU's alias for exactly
    // this interface, and the reverse mapping forwards here too.
    // Bound on every interface, not just loopback: `10.0.2.2` is documented as
    // an alias for the host loopback, but binding narrowly makes a probe
    // failure and a routing failure look identical, and this probe has already
    // produced three false negatives from exactly that kind of ambiguity.
    server.listen(0, '0.0.0.0', async () => {
      const probePort = server.address().port
      let removeReverse = false
      try {
        if (host === '127.0.0.1') {
          await captureProcess(
            adbBinary,
            ['reverse', `tcp:${probePort}`, `tcp:${probePort}`],
            { timeoutMs: 15_000 }
          )
          removeReverse = true

          // Control: with the reverse mapping in place the DEVICE is listening
          // on this port locally, so a connect must succeed at TCP level even
          // if nothing on the host answers. If it does not, `nc -z` itself does
          // not work on this image and a negative result would say nothing
          // about the network. Verifying the instrument before trusting a
          // reading it produces.
          const control = await captureProcess(
            adbBinary,
            [
              'shell',
              `nc -z -w 3 127.0.0.1 ${probePort} && echo __NC_WORKS__ || echo __NC_BROKEN__`,
            ],
            { timeoutMs: 20_000 }
          ).catch(() => ({ stdout: '' }))
          if (!`${control.stdout ?? ''}`.includes('__NC_WORKS__')) {
            log(
              `nc -z does not work on this device image, so ${host} cannot be probed; ` +
                'not treating that as unreachable'
            )
            await captureProcess(adbBinary, ['reverse', '--remove', `tcp:${probePort}`], {
              timeoutMs: 10_000,
            }).catch(() => {
              /* best-effort: failures here are not fatal to the run */
            })
            finish(null)
            return
          }
        }
        await captureProcess(adbBinary, ['shell', `nc -z -w 3 ${host} ${probePort}`], {
          timeoutMs: 20_000,
        })
      } catch {
        // A refused connect lands here; `sawConnection` stays false and the
        // route is reported dead, which is the honest read now that the
        // instrument itself has been checked.
      }
      if (removeReverse) {
        await captureProcess(adbBinary, ['reverse', '--remove', `tcp:${probePort}`], {
          timeoutMs: 10_000,
        }).catch(() => {
          /* best-effort: failures here are not fatal to the run */
        })
      }
      finish(sawConnection)
    })
  })

  if (routeWorks === true) {
    log(`Device reached this machine at ${host}, so Metro on ${url} is routable`)
    return true
  }
  if (routeWorks === false) {
    log(
      `Device could NOT reach this machine at ${host}. Expo Go cannot load the ` +
        'project over that route; flows would report tab-home missing.'
    )
    return false
  }
  log(`Device reachability probe could not run for ${host}`)
  return null
}

const getLocalAppUrl = (platform, port) => {
  const host =
    platform === 'android' ? androidHost : process.env.MOBILE_E2E_IOS_HOST || '127.0.0.1'
  return `exp://${host}:${port}/--/`
}

const getLocalApiUrl = (platform) => {
  const host = platform === 'android' ? androidHost : '127.0.0.1'
  return `http://${host}:4000`
}

const managedProcesses = new Map()

/**
 * Signal a managed process and every descendant it spawned.
 *
 * npm scripts add multiple wrapper processes around the actual Expo and API
 * servers. Starting each managed process in its own process group lets teardown
 * stop the entire tree instead of leaving a nested Node server alive.
 *
 * @param {import('node:child_process').ChildProcess} child
 * @param {NodeJS.Signals} signal
 */
const signalManagedProcess = (child, signal) => {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return

  try {
    if (process.platform === 'win32') {
      child.kill(signal)
    } else {
      process.kill(-child.pid, signal)
    }
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error
  }
}

/**
 * Wait briefly for a managed process to exit.
 *
 * @param {import('node:child_process').ChildProcess} child
 * @param {number} timeoutMs
 * @returns {Promise<boolean>}
 */
const waitForManagedProcessExit = (child, timeoutMs) =>
  new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve(true)
      return
    }

    const timeout = setTimeout(() => {
      child.removeListener('exit', onExit)
      resolve(false)
    }, timeoutMs)
    const onExit = () => {
      clearTimeout(timeout)
      resolve(true)
    }
    child.once('exit', onExit)
  })

/**
 * Stop a managed process tree with bounded, escalating signals.
 *
 * @param {import('node:child_process').ChildProcess | undefined} child
 * @param {string} label
 * @returns {Promise<void>}
 */
const stopManagedProcess = async (child, label) => {
  if (!child) return
  if (child.exitCode !== null || child.signalCode !== null) {
    managedProcesses.delete(child)
    return
  }

  try {
    for (const [signal, timeoutMs] of [
      ['SIGINT', 5_000],
      ['SIGTERM', 3_000],
      ['SIGKILL', 2_000],
    ]) {
      signalManagedProcess(child, signal)
      if (await waitForManagedProcessExit(child, timeoutMs)) return
    }

    throw new Error(`${label} process tree did not exit after SIGKILL`)
  } finally {
    managedProcesses.delete(child)
  }
}

let interruptCleanup
const handleTerminationSignal = (signal) => {
  if (interruptCleanup) return

  interruptCleanup = (async () => {
    log(`Received ${signal}; stopping managed process trees`)
    const results = await Promise.allSettled(
      [...managedProcesses].map(([child, label]) => stopManagedProcess(child, label))
    )
    const failures = results.filter((result) => result.status === 'rejected')
    for (const failure of failures) {
      console.error('[maestro:runner] Failed during interrupted cleanup', failure.reason)
    }
    process.exit(signal === 'SIGINT' ? 130 : 143)
  })()
}

process.once('SIGINT', () => handleTerminationSignal('SIGINT'))
process.once('SIGTERM', () => handleTerminationSignal('SIGTERM'))

/**
 * Poll an HTTP(S) endpoint until it stops returning a server error.
 *
 * In this script, "healthy enough" means the HTTP server is listening and able
 * to answer requests, not that a downstream client has loaded yet.
 *
 * @param {string} url
 * @param {number} [timeoutMs=120000]
 * @param {number} [intervalMs=2000]
 * @returns {Promise<void>}
 */
/**
 * Fetch the dev server's manifest the way Expo Go actually asks for it, and
 * report the status and body.
 *
 * The plain health check below is not a proxy for this. A bare GET on `/`
 * returns 200 with the browser interstitial HTML, because the middleware falls
 * back to a browser response when the Expo Go headers are absent. So the run
 * could log "Expo dev server reachable" while every request Expo Go makes was
 * failing, which is exactly what happened on CI: Expo Go showed its own
 * "Something went wrong." screen and expo-updates logged
 *
 *   Remote update request not successful   code=UpdateFailedToLoad
 *
 * That message is emitted at one place in expo-updates, behind
 * `if (!response.isSuccessful)`, so it means the server answered with a
 * non-2xx. The body carries the reason and is worth having in the log: every
 * throw in the manifest path is serialized by Expo CLI as
 * `{"error": "..."}` with status 500.
 *
 * @param {string} baseUrl
 * @param {'android' | 'ios'} platform
 * @returns {Promise<{ok: boolean, statusCode: number, body: string}>}
 */
const fetchExpoGoManifest = (baseUrl, platform) =>
  new Promise((resolve) => {
    const urlObj = new URL(baseUrl)
    const requester = urlObj.protocol === 'https:' ? httpsRequest : httpRequest
    const req = requester(
      urlObj,
      {
        headers: {
          // The header set Expo Go actually sends. A partial set gets answered
          // by the browser interstitial instead of the manifest, which is a 200
          // that proves nothing.
          'expo-platform': platform,
          'expo-protocol-version': '1',
          'expo-api-version': '1',
          'expo-updates-environment': 'EXPO_GO',
          // The header that made this check miss the CI blocker for five runs.
          //
          // Expo Go asks for a SIGNED manifest, and the signing branch of
          // `@expo/cli` is where the CI failure lived: with an `extra.eas.projectId`
          // in the app config the server fetches a development certificate from
          // Expo's API, which needs an account, which a runner does not have. A
          // probe that omitted this header took a different branch through the
          // middleware than the app under test, so it reported a served manifest
          // while every request Expo Go made was failing.
          //
          // `keyid="expo-root"` is what selects that branch
          // (`getCodeSigningInfoAsync` in @expo/cli). The check does not verify
          // the signature it gets back; it only has to ask the same question.
          'expo-expect-signature': 'sig, keyid="expo-root", alg="rsa-v1_5-sha256"',
          accept: 'multipart/mixed, application/expo+json, application/json',
        },
      },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          // The manifest itself is large and uninteresting when it works; only
          // an error body needs keeping.
          if (body.length < 2000) body += chunk
        })
        res.on('end', () => {
          const statusCode = res.statusCode ?? 0
          const contentType = String(res.headers['content-type'] ?? '')
          // A 2xx is not enough, and this is the second time that has mattered.
          // With the wrong headers the dev server answers `/` with the browser
          // interstitial HTML and a 200, so a status-only check reports a
          // healthy manifest endpoint while every Expo Go request is being
          // served a web page. The response has to actually BE a manifest.
          const looksLikeManifest =
            /multipart\/mixed|application\/expo\+json|application\/json/.test(contentType)
          resolve({
            ok: statusCode >= 200 && statusCode < 300 && looksLikeManifest,
            statusCode,
            contentType,
            body,
          })
        })
      }
    )
    req.on('error', (err) => resolve({ ok: false, statusCode: 0, body: err.message }))
    req.setTimeout(20000, () => {
      req.destroy()
      resolve({ ok: false, statusCode: 0, body: 'manifest request timed out' })
    })
    req.end()
  })

const waitForHealth = (url, timeoutMs = 120000, intervalMs = 2000) =>
  new Promise((resolve, reject) => {
    const urlObj = new URL(url)
    const deadline = Date.now() + timeoutMs

    const attempt = () => {
      const requester = urlObj.protocol === 'https:' ? httpsRequest : httpRequest
      const req = requester(urlObj, (res) => {
        res.resume()
        if ((res.statusCode ?? 500) < 500) {
          log(`Detected HTTP server at ${urlObj.href}`)
          resolve()
        } else if (Date.now() > deadline) {
          reject(new Error(`HTTP server not ready before timeout (${timeoutMs}ms)`))
        } else {
          setTimeout(attempt, intervalMs)
        }
      })

      req.on('error', (err) => {
        if (Date.now() > deadline) {
          reject(new Error(`Failed to reach HTTP server: ${err.message}`))
        } else {
          setTimeout(attempt, intervalMs)
        }
      })

      req.end()
    }

    attempt()
  })

const waitForProcessOutput = (child, expectedText, timeoutMs = 180000) =>
  new Promise((resolve, reject) => {
    let output = ''
    const timer = setTimeout(
      () => reject(new Error(`Process did not report readiness: ${expectedText}`)),
      timeoutMs
    )
    const inspect = (chunk, destination) => {
      destination.write(chunk)
      output = `${output}${chunk.toString()}`.slice(-4096)
      if (output.includes(expectedText)) {
        clearTimeout(timer)
        resolve()
      }
    }
    child.stdout?.on('data', (chunk) => inspect(chunk, process.stdout))
    child.stderr?.on('data', (chunk) => inspect(chunk, process.stderr))
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('exit', (code) => {
      if (!output.includes(expectedText)) {
        clearTimeout(timer)
        reject(new Error(`Process exited before readiness with code ${code}`))
      }
    })
  })

const requestJson = async (url, init) => {
  const response = await fetch(url, init)
  const body = await response.json().catch(() => undefined)

  if (!response.ok) {
    throw new Error(
      `Mobile E2E setup request failed (${response.status} ${url}): ${JSON.stringify(body)}`
    )
  }

  return body
}

/**
 * Seed the one event `deep-link-handling.yaml` needs.
 *
 * That flow opens `?source=notification&type=severe_weather&alertId=alert-777`
 * and expects the Home screen to focus the matching alert. The app resolves the
 * target from `GET /api/v1/events/poll`, matching on the event id, so an
 * `alert:weather` envelope with exactly that id has to exist for the fixture
 * user. Nothing produced one: real envelopes come from the weather-alert fanout
 * worker, which needs a live alert to process, and `alert-777` was only ever a
 * fixture id in the mobile unit tests. The flow was asserting against data that
 * has never existed on a real server.
 *
 * Seeding it here rather than in `packages/db/prisma/seeds` keeps it attached to
 * the fixture user the runner creates and tears down, so it cannot leak into
 * another flow or outlive the run. The payload matches `alertWeatherEventSchema`
 * in `packages/api-client`; if that contract changes, `safeParse` in
 * `resolveWeatherAlertDeepLinkTarget` drops the event and this flow fails loudly.
 */
/**
 * The envelope id is per user, not a fixed literal.
 *
 * `alert-777` was a single hardcoded primary key, so two runners seeding at the
 * same time would `upsert` the same row and the second would re-own the first
 * shard's alert. `deep-link-handling.yaml` reads the id from `WEATHER_ALERT_ID`
 * rather than hardcoding it, for the same reason the capsule id became
 * per-user.
 *
 * @param {string} userId
 * @returns {string}
 */
const mobileE2EWeatherAlertId = (userId) => `alert-777-${userId}`

const seedMobileE2EWeatherAlert = async (identity) => {
  const prisma = new PrismaClient({ datasourceUrl: mobileE2eDatabaseUrl() })
  try {
    const payload = {
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      userId: identity.userId,
      data: {
        alertType: 'severe',
        location: 'Chicago',
        message: 'Severe winter storm warning for the Chicago area.',
        severity: 'critical',
      },
    }

    await prisma.eventEnvelope.upsert({
      where: { id: mobileE2EWeatherAlertId(identity.userId) },
      update: { channel: 'alert:weather', payload, user_id: identity.userId },
      create: {
        id: mobileE2EWeatherAlertId(identity.userId),
        channel: 'alert:weather',
        payload,
        user_id: identity.userId,
      },
    })
  } finally {
    await prisma.$disconnect()
  }
}

/**
 * Give the fixture user a small wardrobe, through the real upload path.
 *
 * The capsule flows need garments to select and the fixture user owns none.
 * Garments only ever appeared because `garment-capture-flow` and
 * `garment-smart-tagging-flow` create them, and both sort AFTER
 * `garment-capsule-*` alphabetically, so in the suite's own stable order the
 * capsule builder always opened on "Garments (0 of 10 selected)" and reported
 * `garment-checkbox-.*` "not found" on a screen that was working perfectly.
 * That is exactly the sibling-ordering dependency this runner's flow-discovery
 * comment forbids.
 *
 * This deliberately drives the same three public endpoints the app itself uses
 * -- declare, upload bytes, commit -- rather than inserting `GarmentItem` rows
 * with Prisma. Inserting rows directly produced garments whose `object_path`
 * pointed at storage objects that did not exist, and `toResponse` in
 * `wardrobe.service.ts` signs a read URL for every garment with no fallback, so
 * `GET /api/v1/wardrobe/garments` answered 503 STORAGE_PERMISSION_DENIED for
 * the whole list. A fixture that cannot survive the app's own read path is not
 * a fixture, and weakening that signing behaviour to accommodate one would have
 * hidden a genuine failure mode.
 *
 * The bundled silhouette fixture is reused as the image: it is a real PNG and
 * clears the contract's 256px minimum.
 */
const MOBILE_E2E_GARMENT_COUNT = 4
// Members of the `GarmentCategory` enum in packages/db/prisma/schema.prisma.
const MOBILE_E2E_GARMENT_CATEGORIES = ['top', 'bottom', 'outerwear', 'shoes']
const MOBILE_E2E_GARMENT_FIXTURE =
  'apps/mobile/assets/images/silhouette-my-form-fixture.png'

const readPngDimensions = (bytes) => {
  if (bytes.length < 24 || bytes.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('Mobile E2E garment fixture is not a PNG')
  }
  return { widthPx: bytes.readUInt32BE(16), heightPx: bytes.readUInt32BE(20) }
}

/**
 * Poll the wardrobe list until a garment has left analysis.
 *
 * `awaiting_tags` means the worker has produced suggestions and the tags PATCH
 * will be accepted; `ready` means someone already confirmed them. Anything else
 * is still in flight.
 */
const waitForGarmentAnalysis = async (apiBaseUrl, authorization, garmentId) => {
  const deadline = Date.now() + 60_000
  let lastStatus = 'unknown'
  while (Date.now() < deadline) {
    const listed = await requestJson(`${apiBaseUrl}/api/v1/wardrobe/garments`, {
      headers: { authorization },
    })
    const garment = (listed?.data ?? []).find((item) => item?.id === garmentId)
    lastStatus = garment?.status ?? 'missing'
    if (lastStatus === 'awaiting_tags' || lastStatus === 'ready') {
      return lastStatus
    }
    if (lastStatus === 'failed') {
      throw new Error(`Mobile E2E garment ${garmentId} failed analysis`)
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(
    `Mobile E2E garment ${garmentId} never left analysis (last status: ${lastStatus})`
  )
}

const seedMobileE2EGarments = async (apiBaseUrl, identity) => {
  const createdGarmentIds = []
  const bytes = fs.readFileSync(path.join(projectRoot, MOBILE_E2E_GARMENT_FIXTURE))
  const { widthPx, heightPx } = readPngDimensions(bytes)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const authorization = `Bearer ${identity.accessToken}`

  for (let index = 0; index < MOBILE_E2E_GARMENT_COUNT; index += 1) {
    const session = await requestJson(`${apiBaseUrl}/api/v1/wardrobe/upload-url`, {
      method: 'POST',
      headers: {
        authorization,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      body: JSON.stringify({
        fileSizeBytes: bytes.length,
        mimeType: 'image/png',
        sha256,
        widthPx,
        heightPx,
      }),
    })

    const { garmentId, uploadSessionId, uploadUrl, uploadToken } = session?.data ?? {}
    if (!garmentId || !uploadSessionId || !uploadUrl || !uploadToken) {
      throw new Error('Mobile E2E upload session response was missing fields')
    }

    // The storage signed upload URL, used as given, with the headers the apps send.
    const uploadResponse = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        authorization,
        'content-type': 'image/png',
        'x-upload-token': uploadToken,
      },
      body: bytes,
    })
    if (!uploadResponse.ok) {
      throw new Error(
        `Mobile E2E garment upload failed (${uploadResponse.status} ${await uploadResponse.text()})`
      )
    }

    await requestJson(`${apiBaseUrl}/api/v1/wardrobe/garments`, {
      method: 'POST',
      headers: {
        authorization,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      body: JSON.stringify({
        garmentId,
        uploadSessionId,
        hasCropping: false,
        hasBgCleanup: false,
      }),
    })

    // Wait for analysis to finish before confirming tags.
    //
    // The commit kicks off the tagging worker, and `PATCH .../tags` answers 409
    // GARMENT_ANALYSIS_PENDING until it has produced suggestions. The mobile app
    // polls for exactly this (`pollGarmentUntilSettled`), so the seed does too
    // rather than sleeping a hopeful fixed interval.
    await waitForGarmentAnalysis(apiBaseUrl, authorization, garmentId)

    // Confirm tags, which is what moves a garment to `ready`.
    //
    // A committed-but-untagged garment is not "available": the capsule builder
    // treats it as removed and blocks the save with "N garments are no longer
    // available and have been removed. Choose replacements before saving."
    // Committing alone therefore produced a seeded capsule that could never be
    // saved. This is the same PATCH the tagging modal issues when a user
    // confirms the suggestions.
    await requestJson(`${apiBaseUrl}/api/v1/wardrobe/garments/${garmentId}/tags`, {
      method: 'PATCH',
      headers: { authorization, 'content-type': 'application/json' },
      body: JSON.stringify({
        category:
          MOBILE_E2E_GARMENT_CATEGORIES[index % MOBILE_E2E_GARMENT_CATEGORIES.length],
        material: 'cotton',
        comfortRange: 'mild',
      }),
    })

    createdGarmentIds.push(garmentId)
  }

  return createdGarmentIds
}

/**
 * Give the fixture user one saved capsule.
 *
 * `garment-capsule-repair-flow` opens the capsule library and edits the first
 * capsule it finds. The fixture user has none: `garment-capsule-create-flow` is
 * the only flow that makes one, and it deletes it again through the UI as its
 * own cleanup, so the repair flow found an empty library and reported
 * `edit-capsule-button-.*` "not found" no matter which order the two ran in.
 *
 * Two garments, matching the flow's premise that a capsule holds a set it can
 * repair. Deleted with the user: `OutfitCapsule` and `OutfitCapsuleGarment`
 * both cascade from `User`, and the runner's teardown removes the user.
 */
/**
 * Namespaced per user, never a fixed constant.
 *
 * A shared id meant each run's upsert re-pointed the SAME capsule row at the new
 * fixture user while its existing `OutfitCapsuleGarment` rows still referenced
 * the previous user's garments. That join's foreign key is composite on
 * (garment_id, user_id), so re-owning the capsule orphaned them and the upsert
 * died on `OutfitCapsuleGarment_garment_id_user_id_fkey`. Per-user ids cannot
 * collide, and they are removed with the user by the existing cascade.
 */
const mobileE2ECapsuleId = (userId) => `mobile-e2e-capsule-${userId}`

/**
 * The seeded capsule's saved date, fixed. Looks shows it as "Saved <month> <day>" (no year,
 * `useLooksTileStateText`), so a run-day date moved the CC-7.9 Looks baselines every day
 * (PR 347: Saved Nov 26 against Saved Dec 2). Noon UTC keeps the same day in every zone a
 * device runs in. The 2026-12-02 baselines show this date.
 */
const MOBILE_E2E_CAPSULE_CREATED_AT = new Date('2026-12-02T12:00:00.000Z')

const seedMobileE2ECapsule = async (identity, garmentIds) => {
  const capsuleId = mobileE2ECapsuleId(identity.userId)
  const prisma = new PrismaClient({ datasourceUrl: mobileE2eDatabaseUrl() })
  try {
    await prisma.outfitCapsule.upsert({
      where: { id: capsuleId },
      update: {
        name: 'Maestro seeded capsule',
        user_id: identity.userId,
        occasions: ['casual'],
        created_at: MOBILE_E2E_CAPSULE_CREATED_AT,
      },
      create: {
        id: capsuleId,
        user_id: identity.userId,
        created_at: MOBILE_E2E_CAPSULE_CREATED_AT,
        name: 'Maestro seeded capsule',
        description: 'Seeded so the repair flow has a capsule to open.',
        // Required: `occasions` is a non-nullable `CapsuleOccasion[]`, so
        // omitting it is a null-constraint violation rather than an empty list.
        occasions: ['casual'],
      },
    })

    // Garments are read back from the database rather than taken from the API
    // responses. The join's foreign key is on (garment_id, user_id), so it can
    // only be satisfied by rows this connection can actually see -- reading them
    // back proves that, and fails loudly here rather than as an opaque FK
    // violation if the API ever wrote somewhere else.
    const ownedGarments = await prisma.garmentItem.findMany({
      where: { user_id: identity.userId, retention_status: 'active' },
      select: { id: true },
      orderBy: { created_at: 'asc' },
      take: 2,
    })
    if (ownedGarments.length < 2) {
      throw new Error(
        `Mobile E2E capsule seed expected 2 garments for ${identity.userId}, found ${ownedGarments.length}` +
          ` (seeded ids: ${garmentIds.join(', ') || 'none'})`
      )
    }

    for (const [index, garment] of ownedGarments.entries()) {
      const garmentId = garment.id
      await prisma.outfitCapsuleGarment.upsert({
        where: {
          capsule_id_garment_id: {
            capsule_id: capsuleId,
            garment_id: garmentId,
          },
        },
        update: { garment_order: index },
        create: {
          capsule_id: capsuleId,
          user_id: identity.userId,
          garment_id: garmentId,
          garment_order: index,
        },
      })
    }
  } finally {
    await prisma.$disconnect()
  }
}

/**
 * Return the fixture user to a known state before each flow.
 *
 * The suite runs eighteen flows sequentially against ONE signed-up user,
 * because `EXPO_PUBLIC_E2E_ACCESS_TOKEN` is baked into the Metro bundle at
 * startup. `clearState: true` in a flow clears the *device*, so anything the
 * app persisted server-side survives into the next flow, and the suite grows
 * hidden ordering dependencies that only bite when someone adds or reorders a
 * flow.
 *
 * The leak this closes: `WardrobeOnboardingState` advances as garments are
 * captured, and the onboarding screen reads `current_step` from the server to
 * decide which step to resume at. A flow that captured a garment therefore left
 * the next run of `wardrobe-onboarding-flow.yaml` opening past its own first
 * step, where it reported `onboarding-permission-step` "not found" — a stale
 * server row presenting as a missing element, which is why it read as a
 * selector bug for so long.
 *
 * Deliberately narrow. Garments are NOT reset here: `DELETE
 * /api/v1/wardrobe/garments/:id` is a retention request rather than a hard
 * delete, and `GarmentItem` has relations without `onDelete: Cascade`, so
 * clearing them between flows means either an asynchronous retention worker or
 * a hand-ordered cascade — neither of which belongs in a reset that runs
 * eighteen times per suite on an unproven hunch. Add to this only with a
 * failure that demonstrates the need.
 */
/**
 * Delete the app's persisted settings file from the iOS simulator.
 *
 * The chosen locale is written to `couture-cast-settings.json` in the
 * experience's document directory (`src/lib/settings-storage.ts`), and Maestro's
 * `clearState: true` does not remove it. So a flow that switches the app to
 * Turkish and then fails before its restore step leaves that file behind -- not
 * just for the next flow, but for every LATER RUN on the machine. It is why a
 * fresh run with a brand-new fixture user could open on a fully Turkish
 * settings screen and fail `sanity` on the word "Language".
 *
 * The user profile is not the culprit here: each run signs up a new user whose
 * profile locale is already the default. This file is device state, and it has
 * to be cleared device-side.
 *
 * iOS only, and deliberately best-effort: if the container cannot be resolved
 * there is nothing to clear and the run should continue rather than abort.
 */
const clearMobileE2EDeviceSettings = async () => {
  if (!isMac) return
  try {
    const dataContainer = await captureProcess(
      'xcrun',
      ['simctl', 'get_app_container', iosSimulatorUdid, 'host.exp.Exponent', 'data'],
      { timeoutMs: 5000 }
    )
    const root = dataContainer.stdout.trim()
    if (!root || !fs.existsSync(root)) return

    let removed = 0
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          walk(full)
        } else if (entry.name === 'couture-cast-settings.json') {
          fs.rmSync(full, { force: true })
          removed += 1
        }
      }
    }
    walk(root)
    if (removed > 0) {
      log(`Cleared ${removed} persisted device settings file(s) before the suite`)
    }
  } catch {
    // Best effort: a missing container just means there is nothing to clear.
  }
}

/**
 * Story 1.2b: one sentinel place per run. `Sentinel <nonce>` geocodes, on the
 * weather provider double the E2E API reaches, to coordinates no run has saved,
 * so the location capture flow always saves a key with no prior snapshot.
 */
const LOCATION_SENTINEL_NONCE = randomUUID().replace(/-/g, '').slice(0, 10)
const LOCATION_SENTINEL_QUERY = `Sentinel ${LOCATION_SENTINEL_NONCE}`
const LOCATION_SENTINEL_PLACE = sentinelPlace(LOCATION_SENTINEL_NONCE)
const LOCATION_SENTINEL_KEY_SUFFIX = coordinateKeySuffix(
  LOCATION_SENTINEL_PLACE.lat,
  LOCATION_SENTINEL_PLACE.lon
)
/** The saved row's place line starts with this: `Sentinelville, Sentinel County`. */
const LOCATION_SENTINEL_PLACE_TEXT = `${LOCATION_SENTINEL_PLACE.name}, ${LOCATION_SENTINEL_PLACE.state}`
/**
 * The hero's current temperature for the sentinel forecast, in the Fahrenheit
 * the en-US devices show, rounded as `formatTemperature` rounds it
 * (apps/mobile/src/lib/formatters.ts). 31 C is 88 F.
 */
const LOCATION_SENTINEL_TEMP_F = String(Math.round((SENTINEL_TEMPERATURE_C * 9) / 5 + 32))

/**
 * The weather provider double the E2E API's providers point at. The API
 * launcher (scripts/start-api-e2e-with-workers.mjs) keeps a caller's own pair of
 * loopback origins, and otherwise starts the double on E2E_WEATHER_DOUBLE_PORT
 * (4010 by default); this reads the same inputs.
 */
const WEATHER_DOUBLE_ORIGIN =
  process.env.OPENWEATHER_API_ORIGIN && process.env.WEATHERAPI_API_ORIGIN
    ? process.env.OPENWEATHER_API_ORIGIN.replace(/\/+$/, '')
    : `http://127.0.0.1:${process.env.E2E_WEATHER_DOUBLE_PORT || '4010'}`

/**
 * State a flow needs beyond the shared per-flow reset: the location capture
 * flow's empty member, and the long root `community-comments.yaml` replies to.
 * See `mobileE2EFlowStateHooks` for when each hook runs.
 */
const FLOW_STATE_HOOKS = {
  ...mobileE2EFlowStateHooks({
    locationSentinelKeySuffix: LOCATION_SENTINEL_KEY_SUFFIX,
    cleanupComments: cleanupCommunityCommentFixtures,
  }),
  [EXPO_GO_FACE_COVER_FLOW]: expoGoFaceCoverFixture(() => {
    const { url, serviceRoleKey } = resolveLocalSupabase(process.env, readSupabaseStatus)
    const { createClient } = require('@supabase/supabase-js')
    return createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    }).storage.from('community-images')
  }),
}

const withMobileE2EPrisma = async (work) => {
  const prisma = new PrismaClient({ datasourceUrl: mobileE2eDatabaseUrl() })
  try {
    await work(prisma)
  } finally {
    await prisma.$disconnect()
  }
}

/** The flow's state hooks, looked up by its canonical path (none for a suite-wide reset). */
const flowStateHook = (flowPath) =>
  flowPath === undefined ? undefined : FLOW_STATE_HOOKS[canonicalFlowPath(flowPath)]

const resetMobileE2EPerFlowState = async (identity, flowPath) =>
  withMobileE2EPrisma(async (prisma) => {
    await resetMobileE2EFlowState(prisma, identity.userId)
    await flowStateHook(flowPath)?.before(prisma, identity.userId)
  })

const restoreMobileE2EStateAfterFlow = async (identity, flowPath, passed) => {
  const hook = flowStateHook(flowPath)
  if (!identity || !hook) return
  await withMobileE2EPrisma((prisma) =>
    settleMobileE2EFlowState(hook, prisma, identity.userId, { passed })
  )
}

/**
 * Runs the flow's verify hook (passing flows only) and after hook, and turns
 * an error into the cause the flow is failed with. A throw here used to replace the flow's own outcome and escape the
 * suite loop, so every later flow went unrun and the summary never printed.
 * The later flows still run: each one gets its own per-flow reset, and the
 * summary names this failure next to whatever they report.
 *
 * @returns {Promise<string | undefined>}
 */
const restoreMobileE2EStateOrCause = async (identity, flowPath, { passed }) => {
  try {
    await restoreMobileE2EStateAfterFlow(identity, flowPath, passed)
    return undefined
  } catch (error) {
    return `state restore failed: ${error instanceof Error ? error.message : String(error)}`
  }
}

/**
 * Story 1.2b: `location-capture.yaml` searches and saves through the API's
 * weather providers, so it runs only against an API shown to reach the local
 * double, and is judged on what the double saw. Flows the suite refuses before
 * running are kept here with their cause.
 *
 * @type {Map<string, string>}
 */
const flowRefusals = new Map()

/**
 * @param {string} resource `stats` or `requests`
 * @returns {Promise<any>}
 */
const readWeatherDouble = async (resource) => {
  const response = await fetch(`${WEATHER_DOUBLE_ORIGIN}/__double/${resource}`, {
    signal: AbortSignal.timeout(5_000),
  })
  if (!response.ok) {
    throw new Error(`/__double/${resource} answered ${response.status}`)
  }
  return response.json()
}

const weatherDoubleUnreachable = (error) =>
  `weather provider double unreachable at ${WEATHER_DOUBLE_ORIGIN} (${error instanceof Error ? error.message : String(error)}); refusing a run that could reach a live provider`

/**
 * Proves, before the flow runs, that the API the device talks to sends its
 * searches to the double. The runner may be reusing an API on :4000 that a
 * developer started with live provider keys, or (MOBILE_E2E_SKIP_API=1) one it
 * did not start at all, and either would send the flow's search and save-time
 * forecast to OpenWeather or WeatherAPI. One search for a per-run probe query
 * goes through the API; the double must log it. That probe is the only request
 * a misconfigured API can forward anywhere, and it carries no member data.
 *
 * @param {string} apiBaseUrl reachable from this machine
 * @param {string | undefined} accessToken the member the probe searches as
 * @returns {Promise<string | undefined>} the cause that refuses the flow
 */
const proveApiReachesWeatherDouble = async (apiBaseUrl, accessToken) => {
  let before
  try {
    before = await readWeatherDouble('stats')
  } catch (error) {
    return weatherDoubleUnreachable(error)
  }
  if (!accessToken) {
    return `no member access token to probe ${apiBaseUrl} with, so it cannot be shown to use the weather provider double at ${WEATHER_DOUBLE_ORIGIN}`
  }
  const probe = `Sentinel probe-${LOCATION_SENTINEL_NONCE}`
  let status
  try {
    const response = await fetch(
      `${apiBaseUrl}/api/v1/locations/search?${new URLSearchParams({ q: probe, locale: 'en-US' })}`,
      {
        headers: {
          authorization: `Bearer ${accessToken}`,
          // Search requires the caller's client kind; the app sends `mobile`.
          'x-couture-platform': 'mobile',
        },
        signal: AbortSignal.timeout(15_000),
      }
    )
    status = response.status
  } catch (error) {
    return `location search probe through ${apiBaseUrl} failed (${error instanceof Error ? error.message : String(error)})`
  }
  let requests
  try {
    requests = await readWeatherDouble('requests')
  } catch (error) {
    return weatherDoubleUnreachable(error)
  }
  const reached = requests.geocoding.some(
    (entry) => entry.seq > before.geocoding && fold(entry.query) === fold(probe)
  )
  if (!reached) {
    return `the API at ${apiBaseUrl} did not send the search probe "${probe}" to the weather provider double at ${WEATHER_DOUBLE_ORIGIN} (search answered ${status}); it is not using the double, so the flow is refused`
  }
  if (status !== 200) {
    return `location search probe through ${apiBaseUrl} reached the double but answered ${status}`
  }
  return undefined
}

/**
 * Refuses the flows that need the double (`location-capture.yaml` and
 * `location-use-my-location.yaml`) up front when the API cannot be shown to use
 * the double. Every other flow is unaffected.
 *
 * @param {string} apiBaseUrl
 * @param {string | undefined} accessToken
 * @returns {Promise<void>}
 */
const WEATHER_DOUBLE_FLOWS = [LOCATION_CAPTURE_FLOW, USE_MY_LOCATION_FLOW]

const guardWeatherDoubleFlows = async (apiBaseUrl, accessToken) => {
  const guarded = WEATHER_DOUBLE_FLOWS.filter((flow) => flowsToRun.includes(flow))
  if (guarded.length === 0) return
  const cause = await proveApiReachesWeatherDouble(apiBaseUrl, accessToken)
  if (cause) {
    for (const flow of guarded) {
      flowRefusals.set(flow, cause)
      log(`REFUSE ${flow} (${cause})`)
    }
  } else {
    log(
      `The API at ${apiBaseUrl} reaches the weather provider double at ${WEATHER_DOUBLE_ORIGIN}`
    )
  }
}

/**
 * Story CC-9.2: refuses the capture flow when the API it would run against has no fixture import
 * source. This run's own API always has one; a reused or external API may not.
 *
 * @param {string} apiBaseUrl reachable from this machine
 * @param {string | undefined} accessToken
 * @returns {Promise<void>}
 */
const guardClosetImportFlow = async (apiBaseUrl, accessToken) => {
  const flow = flowsToRun.find((path) => canonicalFlowPath(path) === GARMENT_CAPTURE_FLOW)
  if (!flow) return
  const cause = await closetImportSourceCause(apiBaseUrl, accessToken)
  if (!cause) return
  flowRefusals.set(flow, cause)
  log(`REFUSE ${flow} (${cause})`)
}

/**
 * Notes the double's counts before a flow that must run on it, and returns the
 * check that judges what the double saw afterwards.
 *
 * @param {string} flowPath
 * @returns {Promise<{ cause?: string, verify?: () => Promise<string | undefined> } | undefined>}
 */
const watchWeatherDouble = async (flowPath) => {
  if (!WEATHER_DOUBLE_FLOWS.includes(flowPath)) return undefined
  let before
  try {
    before = await readWeatherDouble('stats')
  } catch (error) {
    return { cause: weatherDoubleUnreachable(error) }
  }
  return {
    verify: async () => {
      try {
        if (flowPath === USE_MY_LOCATION_FLOW)
          return useMyLocationWeatherDoubleCause({
            before,
            requests: await readWeatherDouble('requests'),
          })
        return locationCaptureWeatherDoubleCause({
          before,
          requests: await readWeatherDouble('requests'),
          query: LOCATION_SENTINEL_QUERY,
          place: LOCATION_SENTINEL_PLACE,
        })
      } catch (error) {
        return weatherDoubleUnreachable(error)
      }
    },
  }
}

/**
 * Fails a flow with a named cause on top of whatever Maestro reported: a pass
 * becomes a failure, and an existing failure entry gains the cause, so the
 * flow is still counted once (scripts/lib/maestro-flow-outcome.mjs).
 *
 * @param {string} flowPath
 * @param {string} cause
 * @param {string[]} flowFailures collected in place
 * @param {{ reportedAs?: string, startedAtMs?: number }} [options] the title the iOS sharded report
 *   used, and when this run of the flow began, which puts the cause in the report it wrote
 * @returns {void}
 */
const failFlowWithCause = (flowPath, cause, flowFailures, options) => {
  log(`FAIL ${flowPath} (${cause})`)
  addFlowFailureCause(flowFailures, flowPasses, flowPath, cause, options)
  if (!WRITE_ARTIFACTS || options?.startedAtMs === undefined) return
  // The failure is already recorded; a report that cannot be rewritten must not end the suite.
  try {
    const report = resolveReportPath(getFlowReportPath(flowPath))
    if (!report) return
    const file = path.resolve(projectRoot, report)
    // An earlier run's report describes a flow this run may never have started.
    if (fs.statSync(file).mtimeMs < options.startedAtMs) return
    fs.writeFileSync(file, reportWithFailure(fs.readFileSync(file, 'utf8'), cause))
  } catch (error) {
    log(`Could not add the cause to the report of ${flowPath}: ${error.message}`)
  }
}

/**
 * The title Maestro files a flow's debug output and report entry under.
 *
 * @param {string} flowPath
 * @returns {string}
 */
const flowTitleFor = (flowPath) =>
  maestroFlowTitle(flowPath, fs.readFileSync(flowPath, 'utf8'))

/** The device a serial run drives when no serial is pinned: adb's own default. */
const DEFAULT_ADB_DEVICE = 'the default adb device'

/**
 * Story 6.7 R62: Maestro's Android driver is installed once per device per run. Its
 * first flow starts from a removed driver, later flows reuse it once the device
 * shows it complete (scripts/lib/maestro-driver-reuse.mjs).
 */
const maestroDriverReuse = createMaestroDriverReuse({
  inspect: async (device) => {
    const adbBinary = resolveAdbBinary()
    const target = device === DEFAULT_ADB_DEVICE ? [] : ['-s', device]
    const [packages, instrumentation] = await Promise.all([
      captureProcess(
        adbBinary,
        [...target, 'shell', 'pm', 'list', 'packages', 'dev.mobile.maestro'],
        {
          timeoutMs: 15_000,
        }
      ),
      captureProcess(adbBinary, [...target, 'shell', 'pm', 'list', 'instrumentation'], {
        timeoutMs: 15_000,
      }),
    ])
    return {
      packagesOutput: packages.stdout,
      instrumentationOutput: instrumentation.stdout,
    }
  },
  uninstall: (device, packageName) =>
    captureProcess(
      resolveAdbBinary(),
      [
        ...(device === DEFAULT_ADB_DEVICE ? [] : ['-s', device]),
        'shell',
        'pm',
        'uninstall',
        packageName,
      ],
      { timeoutMs: 30_000 }
    ),
  settle: (device, driverPort) => settleAndroidDriver(device, driverPort),
})

/**
 * Story 6.7b R18: the copy of `maestro/` that Android flows run from, with every
 * permission-less `launchApp` naming Expo Go's requested permissions. Unset until
 * the devices are probed, and on iOS. It sits under the artifact directory, which
 * git ignores and CI uploads, so a report's `file=` stays a short relative path
 * and the exact flows Maestro ran are kept with its output.
 *
 * @type {{ sourceDir: string, targetDir: string } | undefined}
 */
let androidFlowTree

/**
 * Reads Expo Go's requested permissions from every device (they must agree) and
 * writes the Android copy of the flow tree, replacing any copy an earlier run left.
 *
 * @param {string} appId
 * @param {readonly string[]} devices
 * @returns {Promise<{ sourceDir: string, targetDir: string }>}
 */
/**
 * Story CC-7.9: the Android appearance endpoint (scripts/lib/device-appearance-endpoint.mjs),
 * started only for a run that includes a visual flow. Elsewhere the URL is empty, so a flow that
 * needs it fails by name.
 */
const startAppearanceEndpoint = async (platform, devices) =>
  platform === 'android' && flowsToRun.some((flow) => isVisualMaestroFlow(flow))
    ? startDeviceAppearanceEndpoint({ adbBinary: resolveAdbBinary(), devices })
    : { url: '', close: async () => undefined }

async function prepareTodayVisualFixtures({
  platform,
  mobileIdentity,
  apiSetupBaseUrl,
  startServer,
}) {
  if (platform !== 'android' || !flowsToRun.every(isVisualMaestroFlow))
    return { close: () => Promise.resolve() }
  if (!startServer)
    throw new Error(
      'Today visual fixtures require the runner to start a fresh Metro server'
    )
  const garmentId = mobileIdentity?.garmentIds?.[0]
  if (!mobileIdentity || !garmentId)
    throw new Error('Today visual fixtures require the seeded Android wardrobe')
  const fixtures = await startTodayVisualFixtures({
    apiOrigin: apiSetupBaseUrl,
    mobileHost: androidHost,
    accessToken: mobileIdentity.accessToken,
    garmentId,
  })
  await forEachAndroidDevice(() => reverseAndroidPorts([fixtures.port]))
  process.env.EXPO_PUBLIC_API_BASE_URL = fixtures.mobileOrigin
  process.env.MAESTRO_TODAY_FIXTURE_URL = fixtures.controlUrl
  return fixtures
}

const prepareAndroidFlows = async (appId, devices) => {
  /** @type {string[] | undefined} */
  let permissions
  for (const serial of devices.length > 0 ? devices : [DEFAULT_ADB_DEVICE]) {
    const target = serial === DEFAULT_ADB_DEVICE ? [] : ['-s', serial]
    // eslint-disable-next-line no-await-in-loop -- one device at a time
    const { stdout } = await captureProcess(
      resolveAdbBinary(),
      [...target, 'shell', 'dumpsys', 'package', appId],
      { timeoutMs: 30_000 }
    )
    const found = requestedPermissionsFromDumpsys(stdout, appId)
    if (permissions && found.join('\n') !== permissions.join('\n')) {
      throw new Error(
        `${serial} requests other permissions for ${appId} than ${devices[0]}`
      )
    }
    permissions = found
  }
  const sourceDir = path.resolve(projectRoot, 'maestro')
  const targetDir = path.resolve(projectRoot, MAESTRO_ARTIFACT_DIR, 'android-flows')
  assertTestDiskSpace(projectRoot)
  const { files, rewritten } = prepareAndroidFlowTree({
    sourceDir,
    targetDir,
    permissions: permissions ?? [],
    skip: [path.basename(MAESTRO_ARTIFACT_DIR)],
  })
  log(
    `Android flows name ${appId}'s ${permissions?.length ?? 0} requested permissions in ` +
      `${rewritten} launchApp commands across ${files} files, so Maestro pulls no APK ` +
      `(flows run from ${path.relative(process.cwd(), targetDir)})`
  )
  return { sourceDir, targetDir }
}

/**
 * The flow file Maestro is handed: the Android copy once it exists, else `flowPath`.
 *
 * @param {string} flowPath
 * @param {'android' | 'ios'} platform
 * @returns {string}
 */
const maestroFlowPath = (flowPath, platform) =>
  platform === 'android' && androidFlowTree
    ? path.relative(
        process.cwd(),
        preparedFlowPath(flowPath, androidFlowTree.sourceDir, androidFlowTree.targetDir)
      )
    : flowPath

/**
 * Story 6.7b R18: what every Android flow's driver needs from the device before
 * Maestro starts. See scripts/lib/maestro-android-driver-session.mjs.
 *
 * The driver an earlier flow started stays alive after its Maestro exits
 * (`--no-reinstall-driver` keeps the app, and nothing stops the instrumentation),
 * listening on the pinned port until the next `am instrument` kills it. Stopping
 * it here first means the port check sees only what would really block the new
 * driver. Then a session record left by an invocation whose driver never started
 * is waited out, so this flow's Maestro starts its own driver.
 *
 * @param {string} device
 * @param {number | null} driverPort the pinned port to check, `null` when Maestro picks one
 * @returns {Promise<void>}
 */
const settleAndroidDriver = async (device, driverPort) => {
  const adbBinary = resolveAdbBinary()
  const target = device === DEFAULT_ADB_DEVICE ? [] : ['-s', device]
  await captureProcess(
    adbBinary,
    [...target, 'shell', 'am', 'force-stop', 'dev.mobile.maestro'],
    {
      timeoutMs: 15_000,
    }
  )
  await waitForStaleMaestroSessions({
    device: device === DEFAULT_ADB_DEVICE ? undefined : device,
    log,
  })
  if (driverPort === null) return
  await waitForDevicePortFree({
    readProcNet: async () => {
      try {
        const { stdout } = await captureProcess(
          adbBinary,
          [...target, 'shell', 'cat', '/proc/net/tcp', '/proc/net/tcp6'],
          { timeoutMs: 15_000 }
        )
        return stdout
      } catch (error) {
        // An image that hides its socket table cannot be checked; the flow still runs.
        log(
          `Could not read the TCP socket table on ${device} (${error.message}), ` +
            `so driver port ${driverPort} is not checked`
        )
        return ''
      }
    },
    port: driverPort,
    device,
  })
}

/**
 * The community beta arm, as `community-analytics.ts` assigns it:
 * `sha256('community-experiment:' + userId)[0] % 2`, even is `auto`.
 *
 * @param {string} userId
 * @returns {'auto' | 'all'}
 */
const communityExperimentArm = (userId) =>
  createHash('sha256').update(`community-experiment:${userId}`).digest().readUInt8(0) %
    2 ===
  0
    ? 'auto'
    : 'all'

/**
 * Story 1.2b: the run's member is always on the `auto` arm. Only `auto` serves
 * the viewer's band, so only there can `location-capture.yaml` read the band a
 * saved location resolves, and only there is the no-location notice reachable.
 * A random signup lands on `all` half the time, which made that proof a coin
 * flip (run 39881035993 shard 1). Signing up again until the arm is `auto` is
 * bounded: twelve independent fair draws all landing on `all` is 1 in 4096.
 *
 * Story 8.1: a signup is a verified Supabase identity on the local Auth the API
 * verifies against, then the finish step (`scripts/lib/verified-signup.mjs`).
 * An `all`-arm draw's Auth user is deleted at once; the Auth Admin key stays in
 * this process.
 *
 * @param {string} apiBaseUrl
 * @returns {Promise<{ userId: string, authUserId: string }>}
 */
const signUpAutoArmMobileE2EMember = async (apiBaseUrl) => {
  const auth = mobileE2EAuthConfig()
  for (let attempt = 0; attempt < 12; attempt += 1) {
    // eslint-disable-next-line no-await-in-loop -- one draw at a time
    const member = await signUpVerifiedMember({
      apiBaseUrl,
      email: syntheticEmail('mobile-e2e-'),
      birthdate: '2000-01-15',
      config: auth,
    })
    if (communityExperimentArm(member.userId) === 'auto')
      return { userId: member.userId, authUserId: member.authUserId }
    // eslint-disable-next-line no-await-in-loop -- one draw at a time
    await deleteAuthUser(auth, member.authUserId)
  }
  throw new Error('No auto-arm mobile E2E member after 12 signups; the arm hash changed.')
}

/** @type {{ url: string, anonKey: string, serviceRoleKey: string } | undefined} */
let mobileE2EAuth

/**
 * The local Supabase the local API verifies bearers against: CI's export, else
 * `supabase status` (read once per run).
 *
 * @returns {{ url: string, anonKey: string, serviceRoleKey: string }}
 */
const mobileE2EAuthConfig = () => {
  if (!mobileE2EAuth) {
    const { url, anonKey, serviceRoleKey } = resolveLocalSupabase(
      process.env,
      readSupabaseStatus
    )
    mobileE2EAuth = { url: url.replace(/\/+$/, ''), anonKey, serviceRoleKey }
  }
  return mobileE2EAuth
}

const setupMobileE2EIdentity = async (apiBaseUrl) => {
  const { userId, authUserId } = await signUpAutoArmMobileE2EMember(apiBaseUrl)

  const accessToken = buildMobileE2EAccessToken(userId)
  const authorization = `Bearer ${accessToken}`
  const identity = { accessToken, userId, authUserId }

  try {
    // The same place `restoreMobileE2EBaselineLocation` puts back after a flow
    // that changes it, so every flow reads one baseline whatever ran before it.
    await requestJson(`${apiBaseUrl}/api/v1/locations`, {
      method: 'POST',
      headers: {
        authorization,
        'content-type': 'application/json',
      },
      body: JSON.stringify(mobileE2EBaselineLocationRequestBody()),
    })

    await requestJson(`${apiBaseUrl}/api/v1/ritual?locale=en-US`, {
      headers: { authorization },
    })

    await seedMobileE2EWeatherAlert(identity)
    const garmentIds = await seedMobileE2EGarments(apiBaseUrl, identity)
    await seedMobileE2ECapsule(identity, garmentIds)

    // Hand two specific garment ids to the flows, the same way WEATHER_ALERT_ID
    // is handed over. Flows that need "two different garments" were selecting
    // `garment-checkbox-.*` by `index: 0` and `index: 1`, and `index` resolves
    // against what is CURRENTLY RENDERED: with ten seeded garments the list is
    // virtualized, so the second tap was landing somewhere other than the second
    // garment. Nothing caught it, because the flow asserted no count -- the
    // builder sat on `Garments (1 of 10 selected)` while the flow believed it
    // had selected two, and every later step still passed.
    identity.garmentIds = garmentIds

    return identity
  } catch (error) {
    try {
      await cleanupMobileE2EIdentity(apiBaseUrl, identity)
    } catch (cleanupError) {
      console.error('[maestro:runner] Failed to clean partial mobile E2E identity')
      console.error(cleanupError)
    }
    throw error
  }
}

const cleanupMobileE2EIdentity = async (apiBaseUrl, identity) => {
  if (!identity) return

  const authorization = `Bearer ${identity.accessToken}`
  const wardrobeResponse = await fetch(`${apiBaseUrl}/api/v1/wardrobe/garments`, {
    headers: { authorization },
  })
  if (wardrobeResponse.ok) {
    const wardrobe = await wardrobeResponse.json()
    const garments = Array.isArray(wardrobe?.data) ? wardrobe.data : []
    for (const garment of garments) {
      if (typeof garment?.id !== 'string') continue
      const deletionResponse = await fetch(
        `${apiBaseUrl}/api/v1/wardrobe/garments/${garment.id}`,
        { method: 'DELETE', headers: { authorization } }
      )
      if (deletionResponse.status !== 204) {
        throw new Error(
          `Mobile E2E garment cleanup failed (${deletionResponse.status} ${garment.id})`
        )
      }
    }
  }

  const prisma = new PrismaClient({ datasourceUrl: mobileE2eDatabaseUrl() })

  try {
    await prisma.$transaction(async (tx) => {
      const garments = await tx.garmentItem.findMany({
        where: { user_id: identity.userId },
        select: { id: true },
      })
      const garmentIds = garments.map((garment) => garment.id)
      const posts = await tx.lookbookPost.findMany({
        where: { user_id: identity.userId },
        select: { id: true },
      })
      const postIds = posts.map((post) => post.id)

      const comments = await tx.communityComment.findMany({
        where: { user_id: identity.userId },
        select: { id: true },
      })
      await cleanupCommunityCommentFixtures(
        tx,
        comments.map((row) => row.id)
      )
      // Replica-mode identity cleanup bypasses FK cascades; remove owned comment identities first.
      await tx.communityCommentAnalyticsSubject.deleteMany({
        where: { user_id: identity.userId },
      })
      await tx.communityCommentReceipt.deleteMany({ where: { user_id: identity.userId } })
      await tx.communityCommentReport.updateMany({
        where: { reporter_id: identity.userId },
        data: { reporter_id: null },
      })
      await tx.moderationEvent.deleteMany({
        where: {
          OR: [
            { flagged_by_id: identity.userId },
            { reviewed_by_id: identity.userId },
            { garment_item_id: { in: garmentIds } },
            { post_id: { in: postIds } },
          ],
        },
      })
      await tx.eventEnvelope.deleteMany({ where: { user_id: identity.userId } })
      await tx.telemetryEvent.deleteMany({
        where: {
          OR: [
            { user_id: identity.userId },
            ...garmentIds.map((garmentId) => ({
              properties: { path: ['garment_id'], equals: garmentId },
            })),
          ],
        },
      })
      await tx.engagementEvent.deleteMany({ where: { user_id: identity.userId } })
      await tx.lookbookPost.deleteMany({ where: { user_id: identity.userId } })
      await tx.pushToken.deleteMany({ where: { user_id: identity.userId } })
      await tx.alertRule.deleteMany({ where: { user_id: identity.userId } })
      await tx.notificationPreference.deleteMany({
        where: { user_id: identity.userId },
      })
      await tx.savedLocation.deleteMany({ where: { user_id: identity.userId } })
      await tx.outfitRecommendation.deleteMany({ where: { user_id: identity.userId } })
      await tx.paletteInsights.deleteMany({ where: { user_id: identity.userId } })
      await tx.garmentItem.deleteMany({ where: { user_id: identity.userId } })
      await tx.comfortPreferences.deleteMany({ where: { user_id: identity.userId } })
      await tx.userProfile.deleteMany({ where: { user_id: identity.userId } })
      // Story 8.8: a run that aborted inside a premium theme flow leaves these; replica-mode
      // identity cleanup below would not cascade to them.
      await removeMobileE2EPremiumRows(tx, identity.userId)

      await tx.$executeRawUnsafe('SAVEPOINT maestro_audit_cleanup')
      let canDeleteImmutableAuditRows = false
      try {
        await tx.$executeRaw`SET LOCAL session_replication_role = 'replica'`
        await tx.$executeRawUnsafe('RELEASE SAVEPOINT maestro_audit_cleanup')
        canDeleteImmutableAuditRows = true
      } catch {
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT maestro_audit_cleanup')
        await tx.$executeRawUnsafe('RELEASE SAVEPOINT maestro_audit_cleanup')
        console.warn(
          '[maestro:runner] Database role cannot disable audit triggers; immutable audit rows and the linked user were retained'
        )
      }
      if (canDeleteImmutableAuditRows) {
        await tx.auditLog.deleteMany({ where: { user_id: identity.userId } })
        await tx.user.deleteMany({ where: { id: identity.userId } })
      }
    })
  } finally {
    await prisma.$disconnect()
  }
  // Story 8.1: the verified Auth user the fixture member was minted with. A guest account's
  // Auth user is deleted by its own cleanup, which passes no authUserId.
  if (identity.authUserId)
    await deleteAuthUser(mobileE2EAuthConfig(), identity.authUserId)
}

/**
 * Poll an async condition until it returns true or the timeout expires.
 *
 * We use this after Metro is up because Expo Go installation/launch can lag
 * behind server readiness, especially on iOS simulator fallback.
 *
 * @param {() => Promise<boolean>} condition
 * @param {number} [timeoutMs=60000]
 * @param {number} [intervalMs=2000]
 * @returns {Promise<boolean>}
 */
const waitForCondition = async (condition, timeoutMs = 60000, intervalMs = 2000) => {
  const deadline = Date.now() + timeoutMs

  while (Date.now() <= deadline) {
    if (await condition()) {
      return true
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }

  return false
}

/**
 * @typedef {object} SpawnProcessOptions
 * @property {number} [timeoutMs]
 * @property {AbortSignal} [signal]
 * @property {NodeJS.ProcessEnv} [env]
 * @property {string} [cwd]
 * @property {string} [logFile]
 * @property {{ intervalMs: number, check: () => Promise<string | undefined> }} [stallCheck]
 *   polled while the child runs; a message stops the child and fails it with
 *   that message, which the flow does not retry (Story 6.7b R18)
 * @property {(child: import('node:child_process').ChildProcess) => (() => void) | undefined} [onSpawn]
 *   called once the child has a PID; the function it returns runs when the child exits
 */

/**
 * Spawn a child process and stream its stdio to the current terminal.
 *
 * This is used for commands where the live output is part of the debugging
 * story, such as Expo startup and Maestro execution.
 *
 * @param {string} command
 * @param {string[]} args
 * @param {SpawnProcessOptions} [options]
 * @returns {Promise<void>}
 */
const spawnProcess = (command, args, options = {}) =>
  new Promise((resolve, reject) => {
    const { timeoutMs, signal, logFile, stallCheck, onSpawn, ...spawnOptions } = options
    let logStream
    if (logFile) {
      fs.mkdirSync(path.dirname(logFile), { recursive: true })
      logStream = fs.createWriteStream(logFile, { flags: 'w' })
      logStream.write(`\n$ ${command} ${args.join(' ')}\n`)
    }
    const child = spawn(command, args, {
      stdio: logFile ? ['inherit', 'pipe', 'pipe'] : 'inherit',
      ...spawnOptions,
    })
    const afterExit = child.pid ? onSpawn?.(child) : undefined
    let timedOut = false
    const timeout =
      typeof timeoutMs === 'number'
        ? setTimeout(() => {
            timedOut = true
            child.kill('SIGINT')
          }, timeoutMs)
        : null
    /** @type {string | undefined} */
    let stalled
    let checking = false
    const stallTimer = stallCheck
      ? setInterval(() => {
          if (checking || stalled || timedOut) return
          checking = true
          stallCheck
            .check()
            .then((message) => {
              if (message && !stalled && !timedOut) {
                stalled = message
                child.kill('SIGINT')
              }
            })
            // A check that cannot read its evidence leaves the flow to its own timeout.
            .catch(() => undefined)
            .finally(() => {
              checking = false
            })
        }, stallCheck.intervalMs)
      : null

    if (logFile && child.stdout && child.stderr && logStream) {
      child.stdout.on('data', (data) => {
        process.stdout.write(data)
        logStream.write(data)
      })
      child.stderr.on('data', (data) => {
        process.stderr.write(data)
        logStream.write(data)
      })
    }

    const finish = (callback) => {
      if (logStream) {
        logStream.end(callback)
        return
      }
      callback()
    }

    child.on('exit', (code) => {
      if (timeout) clearTimeout(timeout)
      if (stallTimer) clearInterval(stallTimer)
      afterExit?.()
      if (stalled) {
        finish(() => reject(launchStallError(stalled)))
        return
      }
      if (timedOut) {
        const error = new Error(`${command} timed out after ${timeoutMs}ms`)
        error.timedOut = true
        finish(() => reject(error))
        return
      }
      if (code === 0) {
        finish(resolve)
      } else {
        const error = new Error(`${command} exited with code ${code}`)
        error.code = code
        finish(() => reject(error))
      }
    })
    child.on('error', (err) => {
      if (timeout) clearTimeout(timeout)
      if (stallTimer) clearInterval(stallTimer)
      finish(() => reject(err))
    })
    if (signal) {
      signal.addEventListener('abort', () => child.kill('SIGINT'))
    }
  })

/**
 * Spawn a child process and capture stdout/stderr instead of inheriting it.
 *
 * This is useful for small system checks where we need to inspect the answer in
 * code, such as `adb devices` or `xcrun simctl list`.
 *
 * @param {string} command
 * @param {string[]} args
 * @param {SpawnProcessOptions} [options]
 * @returns {Promise<{ stdout: string, stderr: string }>}
 */
const captureProcess = (command, args, options = {}) =>
  new Promise((resolve, reject) => {
    const { timeoutMs, ...spawnOptions } = options
    const child = spawn(command, args, {
      ...spawnOptions,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    const timeout =
      typeof timeoutMs === 'number'
        ? setTimeout(() => {
            timedOut = true
            child.kill('SIGINT')
          }, timeoutMs)
        : null
    child.stdout.on('data', (data) => {
      stdout += data.toString()
    })
    child.stderr.on('data', (data) => {
      stderr += data.toString()
    })
    child.on('exit', (code) => {
      if (timeout) clearTimeout(timeout)
      if (timedOut) {
        reject(new Error(`${command} timed out after ${timeoutMs}ms`))
        return
      }
      if (code === 0) {
        resolve({ stdout, stderr })
      } else {
        const err = new Error(`${command} exited with code ${code}`)
        err.stdout = stdout
        err.stderr = stderr
        reject(err)
      }
    })
    child.on('error', (err) => {
      if (timeout) clearTimeout(timeout)
      reject(err)
    })
  })

/**
 * Locate the Android SDK, derive the adb binary from it, and put its tools on
 * PATH for this process and everything it spawns.
 *
 * @returns {string} the adb binary every Android call in this script should use
 */
const prepareAndroidSdkTooling = () => {
  const sdkRoot =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    path.join(process.env.HOME ?? '', 'Library', 'Android', 'sdk')
  const adbBinary =
    process.env.ADB_PATH ||
    (sdkRoot && fs.existsSync(path.join(sdkRoot, 'platform-tools', 'adb'))
      ? path.join(sdkRoot, 'platform-tools', 'adb')
      : 'adb')

  if (sdkRoot && fs.existsSync(sdkRoot)) {
    process.env.PATH = `${path.join(sdkRoot, 'platform-tools')}:${path.join(sdkRoot, 'emulator')}:${process.env.PATH}`
  }

  return adbBinary
}

/**
 * Whether adb can see a usable Android target right now.
 *
 * Says why it could not on the way out, because "no device" and "no adb" send
 * an investigation to different places.
 *
 * @param {string} adbBinary
 * @returns {Promise<boolean>}
 */
const hasAttachedAndroidDevice = async (adbBinary) => {
  try {
    const devices = await captureProcess(adbBinary, ['devices'])
    if (!/device\s*$/m.test(devices.stdout.trim())) {
      log('No Android device detected for Expo Go install')
      return false
    }
  } catch {
    log('adb not available; skipping Expo Go install check')
    return false
  }

  return true
}

/**
 * Ask the attached Android target which Expo Go it carries, if any.
 *
 * @param {string} adbBinary
 * @returns {Promise<{ present: boolean, version: string | undefined }>}
 */
const readAndroidExpoGoVersion = async (adbBinary) => {
  const packages = await captureProcess(adbBinary, [
    'shell',
    'pm',
    'list',
    'packages',
    'host.exp.exponent',
  ])
  if (packages.stdout.includes('host.exp.exponent')) {
    const packageInfo = await captureProcess(adbBinary, [
      'shell',
      'dumpsys',
      'package',
      'host.exp.exponent',
    ])
    return {
      present: true,
      version: packageInfo.stdout.match(/versionName=([^\s]+)/)?.[1],
    }
  }

  return { present: false, version: undefined }
}

/**
 * Whether the attached Android target already carries the expected Expo Go.
 *
 * A device that cannot be interrogated reports `false` rather than throwing, so
 * the install attempt still gets its turn.
 *
 * @param {string} adbBinary
 * @returns {Promise<boolean>}
 */
const hasExpectedExpoGoOnAndroid = async (adbBinary) => {
  try {
    const { present, version } = await readAndroidExpoGoVersion(adbBinary)
    if (present) {
      if (version === EXPECTED_EXPO_GO_VERSION) {
        log(`Expo Go ${version} already installed on Android emulator/device`)
        return true
      }

      log(`Expo Go ${version ?? 'unknown'} found; expected ${EXPECTED_EXPO_GO_VERSION}`)
    } else {
      log('Expo Go not found on Android emulator/device')
    }
  } catch {
    log('Unable to verify Expo Go version on Android emulator/device')
  }

  return false
}

/**
 * Install Expo Go on the attached Android target and verify what landed.
 *
 * @param {string} adbBinary
 * @returns {Promise<boolean>} true only when the expected version is confirmed present
 */
const installExpoGoOnAndroid = async (adbBinary) => {
  log('Attempting to install Expo Go on the connected Android target')
  await spawnProcess('node', ['./scripts/install-expo-go.mjs'], {
    cwd: projectRoot,
    // A cold first device pays a ~180MB download and a streamed install of it,
    // and 180 seconds was not enough for both. The installer caches the APK
    // now, so later devices in a sharded run only pay the install.
    timeoutMs: 480_000,
  })

  try {
    const { present, version } = await readAndroidExpoGoVersion(adbBinary)
    if (present) {
      if (version === EXPECTED_EXPO_GO_VERSION) {
        log(`Expo Go ${version} installed on Android emulator/device`)
        return true
      }
      log(
        `Expo Go install finished, but version is ${version ?? 'unknown'}; expected ${EXPECTED_EXPO_GO_VERSION}`
      )
    }
  } catch {
    // fall through to the explicit missing state
  }

  return false
}

/**
 * Check whether an attached Android device/emulator is ready for Expo Go.
 *
 * Return value meaning:
 * - `installed`: Android target exists and Expo Go is already present.
 * - `missing`: Android target exists but Expo Go must be installed first.
 * - `no-device`: no usable Android target was detected, so iOS fallback may run.
 *
 * @returns {Promise<'installed' | 'missing' | 'no-device'>}
 */
const ensureExpoGoOnAndroid = async () => {
  const adbBinary = prepareAndroidSdkTooling()

  if (!(await hasAttachedAndroidDevice(adbBinary))) {
    return 'no-device'
  }

  if (await hasExpectedExpoGoOnAndroid(adbBinary)) {
    return 'installed'
  }

  if (process.env.MOBILE_E2E_AUTO_INSTALL_EXPO_GO !== '0') {
    if (await installExpoGoOnAndroid(adbBinary)) {
      return 'installed'
    }
  }

  return 'missing'
}

const bootAndroidTarget = async () => {
  if (!AUTO_BOOT_ANDROID) {
    return
  }

  log('No Android target detected. Attempting to boot an Android emulator.')
  await spawnProcess('bash', ['./scripts/start-android-emulator.sh'], {
    cwd: projectRoot,
    timeoutMs: 180_000,
  })
}

/**
 * Detect whether any iOS simulator is already booted.
 *
 * @returns {Promise<boolean>}
 */
const hasBootedIosSimulator = async () => {
  if (!isMac) return false

  try {
    const result = await captureProcess(
      'xcrun',
      ['simctl', 'list', 'devices', 'booted'],
      {
        timeoutMs: 5000,
      }
    )
    // A shard is pinned to one simulator, and "some device is booted" is not
    // the question it needs answered: three sibling shards each boot their own.
    if (iosSimulatorUdid !== 'booted') {
      return result.stdout.includes(iosSimulatorUdid)
    }
    return /\(Booted\)/.test(result.stdout)
  } catch {
    return false
  }
}

const ensureIosSimulatorTooling = async () => {
  if (!isMac) {
    throw new Error('iOS Maestro runs require macOS with Xcode Simulator installed.')
  }

  let runtimes
  try {
    runtimes = await captureProcess('xcrun', ['simctl', 'list', 'runtimes', '-j'], {
      timeoutMs: 5_000,
    })
  } catch {
    throw new Error(
      'Xcode Simulator is not responding to `xcrun simctl list runtimes -j`. Install/repair an iOS Simulator runtime in Xcode before running `npm run test:mobile:e2e:ios`.'
    )
  }

  try {
    const parsed = JSON.parse(runtimes.stdout)
    const availableRuntimes = Array.isArray(parsed.runtimes)
      ? parsed.runtimes.filter((runtime) => runtime?.isAvailable !== false)
      : []
    if (availableRuntimes.length === 0) {
      throw new Error('missing runtimes')
    }
  } catch {
    throw new Error(
      'No available iOS Simulator runtime was found. Install one in Xcode Settings > Platforms before running `npm run test:mobile:e2e:ios`.'
    )
  }
}

/**
 * Read the Expo Go version installed on the booted iOS simulator.
 *
 * @returns {Promise<string | null>}
 */
const getInstalledExpoGoVersionOnIos = async () => {
  if (!isMac) return null

  try {
    const appContainer = await captureProcess(
      'xcrun',
      ['simctl', 'get_app_container', iosSimulatorUdid, 'host.exp.Exponent', 'app'],
      { timeoutMs: 5000 }
    )
    const version = await captureProcess(
      '/usr/libexec/PlistBuddy',
      [
        '-c',
        'Print :CFBundleShortVersionString',
        path.join(appContainer.stdout.trim(), 'Info.plist'),
      ],
      { timeoutMs: 5000 }
    )
    return version.stdout.trim() || null
  } catch {
    return null
  }
}

/**
 * Install the SDK-compatible Expo Go build on the booted iOS simulator.
 *
 * Expo CLI normally prompts before replacing an old simulator build. Local E2E
 * runs are non-interactive, so resolve the same release metadata Expo uses,
 * download its simulator app, and install it before Metro starts.
 *
 * @returns {Promise<boolean>}
 */
const ensureExpoGoOnIos = async () => {
  if (!isMac) return false

  const expoGoUtilsPath = path.join(
    projectRoot,
    'node_modules/@expo/cli/build/src/utils/downloadExpoGoAsync.js'
  )
  let expoGoUtils
  try {
    // Expo CLI does not currently export a supported simulator-download API.
    // Keep this dependency guarded so an Expo upgrade fails with an actionable
    // message instead of a bare MODULE_NOT_FOUND or response-shape error.
    expoGoUtils = require(expoGoUtilsPath)
  } catch (cause) {
    throw new Error(
      `Expo SDK ${EXPO_SDK_VERSION} no longer exposes the iOS Expo Go installer used by local E2E. Update ensureExpoGoOnIos in scripts/run-maestro.mjs for the installed @expo/cli version.`,
      { cause }
    )
  }
  const { downloadExpoGoAsync, getExpoGoVersionEntryAsync } = expoGoUtils
  if (
    typeof downloadExpoGoAsync !== 'function' ||
    typeof getExpoGoVersionEntryAsync !== 'function'
  ) {
    throw new Error(
      `The installed @expo/cli does not provide the expected Expo Go download functions for SDK ${EXPO_SDK_VERSION}. Update ensureExpoGoOnIos in scripts/run-maestro.mjs.`
    )
  }
  const release = await getExpoGoVersionEntryAsync(EXPO_SDK_VERSION)
  if (
    !release ||
    typeof release.iosClientUrl !== 'string' ||
    typeof release.iosClientVersion !== 'string'
  ) {
    throw new Error(
      `Expo returned incomplete iOS Expo Go metadata for SDK ${EXPO_SDK_VERSION}. Set MOBILE_E2E_IOS_EXPO_GO_VERSION after updating the local installer integration.`
    )
  }
  const expectedVersion =
    process.env.MOBILE_E2E_IOS_EXPO_GO_VERSION || release.iosClientVersion
  const installedVersion = await getInstalledExpoGoVersionOnIos()

  if (installedVersion === expectedVersion) {
    log(`Expo Go ${installedVersion} already installed on the iOS simulator`)
    return true
  }

  log(
    installedVersion
      ? `Expo Go ${installedVersion} found on iOS; expected ${expectedVersion}`
      : 'Expo Go not found on the booted iOS simulator'
  )
  const binaryPath = await downloadExpoGoAsync('ios', {
    sdkVersion: EXPO_SDK_VERSION,
    url: release.iosClientUrl,
  })
  log(`Installing Expo Go ${expectedVersion} on the booted iOS simulator`)
  await spawnProcess('xcrun', ['simctl', 'install', iosSimulatorUdid, binaryPath], {
    timeoutMs: 120_000,
  })

  const verifiedVersion = await getInstalledExpoGoVersionOnIos()
  if (verifiedVersion !== expectedVersion) {
    throw new Error(
      `Expo Go install finished, but iOS reports ${verifiedVersion ?? 'no version'}; expected ${expectedVersion}.`
    )
  }

  log(`Expo Go ${verifiedVersion} installed on the iOS simulator`)
  return true
}

/**
 * Resolve the Android target Maestro should drive, booting and installing as
 * needed.
 *
 * @returns {Promise<{ platform: 'android', appId: string, expoGoReady: boolean }>}
 */
const resolveAndroidTarget = async () => {
  if (PARALLEL_DEVICES) {
    // Maestro is handed the whole device list at once, so every emulator has
    // to be booted and carrying Expo Go before it starts. Booting is the shard
    // launcher's job; this checks and installs.
    for (const serial of ANDROID_SERIALS) {
      useAndroidDevice(serial)
      // eslint-disable-next-line no-await-in-loop -- adb is not concurrency safe
      const status = await ensureExpoGoOnAndroid()
      if (status !== 'installed') {
        throw new Error(
          `Expo Go is not usable on ${serial} (${status}). Every shard device needs it ` +
            'before Maestro starts, because Maestro is given the whole device list at once.'
        )
      }
    }
    useAndroidDevice(ANDROID_SERIALS[0])
    log(`Using ${ANDROID_SERIALS.length} Android emulators for a parallel Maestro run`)
    return { platform: 'android', appId: 'host.exp.exponent', expoGoReady: true }
  }

  let expoGoStatus = await ensureExpoGoOnAndroid()
  if (expoGoStatus === 'no-device') {
    await bootAndroidTarget()
    expoGoStatus = await ensureExpoGoOnAndroid()
  }

  if (expoGoStatus === 'installed') {
    return { platform: 'android', appId: 'host.exp.exponent', expoGoReady: true }
  }

  if (expoGoStatus === 'missing') {
    throw new Error(
      'Expo Go is not installed on the Android emulator/device and automatic install failed. Boot the emulator and run `npm run mobile:expo-go`, then rerun `npm run test:mobile:e2e:android`.'
    )
  }

  throw new Error(
    'No Android emulator/device is available. Create an AVD or set `AVD_NAME`, then rerun `npm run test:mobile:e2e:android`.'
  )
}

/**
 * Boot every simulator in a parallel iOS run and put Expo Go on each of them.
 *
 * @returns {Promise<{ platform: 'ios', appId: string, expoGoReady: boolean }>}
 */
const resolveParallelIosTarget = async () => {
  // Every device has to be booted and carrying Expo Go before Maestro starts,
  // because Maestro is handed the whole device list at once.
  let expoGoReady = true
  for (const udid of IOS_UDIDS) {
    iosSimulatorUdid = udid
    if (!(await hasBootedIosSimulator())) {
      log(`Booting simulator ${udid}`)
      await spawnProcess('xcrun', ['simctl', 'boot', udid], {
        timeoutMs: 120_000,
      }).catch(() => {
        // `simctl boot` exits non-zero when the device is already booted.
      })
      await waitForCondition(hasBootedIosSimulator, 120_000, 1_000)
    }
    expoGoReady = (await ensureExpoGoOnIos()) && expoGoReady
  }
  iosSimulatorUdid = IOS_UDIDS[0]
  log(`Using ${IOS_UDIDS.length} iOS simulators for a parallel Maestro run`)
  return { platform: 'ios', appId: 'host.exp.Exponent', expoGoReady }
}

/**
 * Boot the one simulator a serial iOS run drives.
 *
 * @returns {Promise<void>}
 */
const bootSingleIosSimulator = async () => {
  log('No iOS simulator detected. Attempting to boot an iOS simulator.')
  if (iosSimulatorUdid === 'booted') {
    await spawnProcess('bash', ['./scripts/start-ios-simulator.sh'], {
      timeoutMs: 60_000,
    })
  } else {
    // The shard owns a specific device; `start-ios-simulator.sh` boots whatever
    // the default device name resolves to, which is another shard's simulator.
    log(`Booting pinned simulator ${iosSimulatorUdid}`)
    await spawnProcess('xcrun', ['simctl', 'boot', iosSimulatorUdid], {
      timeoutMs: 120_000,
    }).catch(() => {
      // `simctl boot` exits non-zero when the device is already booted.
    })
    await waitForCondition(hasBootedIosSimulator, 120_000, 1_000)
  }
}

/**
 * Resolve the iOS target Maestro should drive, booting and installing as needed.
 *
 * @returns {Promise<{ platform: 'ios', appId: string, expoGoReady: boolean }>}
 */
const resolveIosTarget = async () => {
  await ensureIosSimulatorTooling()

  if (PARALLEL_DEVICES) {
    return resolveParallelIosTarget()
  }

  if (await hasBootedIosSimulator()) {
    const expoGoReady = await ensureExpoGoOnIos()
    log('Using booted iOS simulator for Maestro run')
    return { platform: 'ios', appId: 'host.exp.Exponent', expoGoReady }
  }

  await bootSingleIosSimulator()

  if (await hasBootedIosSimulator()) {
    const expoGoReady = await ensureExpoGoOnIos()
    log('Booted iOS simulator for Maestro run')
    return { platform: 'ios', appId: 'host.exp.Exponent', expoGoReady }
  }

  throw new Error(
    'No iOS simulator is available. Ensure Xcode Simulator has an installed runtime/device, then rerun `npm run test:mobile:e2e:ios`.'
  )
}

/**
 * Resolve the explicit mobile target that Maestro should drive.
 *
 * @returns {Promise<{ platform: 'android' | 'ios', appId: string, expoGoReady: boolean }>}
 */
const resolveTarget = async () => {
  if (REQUESTED_PLATFORM !== 'android' && REQUESTED_PLATFORM !== 'ios') {
    throw new Error(
      'Choose a mobile platform explicitly: `npm run test:mobile:e2e:android` or `npm run test:mobile:e2e:ios`.'
    )
  }

  if (REQUESTED_PLATFORM === 'android') {
    return resolveAndroidTarget()
  }

  return resolveIosTarget()
}

/**
 * Wrapper kept for readability at the call site.
 *
 * @returns {ReturnType<typeof resolveTarget>}
 */
const ensureMaestroTarget = async () => {
  return resolveTarget()
}

/**
 * Look up a simulator's name from its UDID.
 *
 * The name is the key the app matches on: `mobile-auth.ts` reads
 * `Constants.deviceName` and finds its own entry in the token map.
 *
 * @param {string} udid
 * @returns {Promise<string>}
 */
const getSimulatorName = async (udid) => {
  const result = await captureProcess('xcrun', ['simctl', 'list', 'devices', '-j'], {
    timeoutMs: 15_000,
  })
  const parsed = JSON.parse(result.stdout)
  for (const devices of Object.values(parsed.devices ?? {})) {
    for (const device of devices) {
      if (device?.udid === udid && typeof device?.name === 'string') {
        return device.name
      }
    }
  }
  throw new Error(`No simulator found for UDID ${udid}`)
}

/**
 * Give one emulator a device name of its own, and prove it took.
 *
 * On iOS the shard's name is a property of the simulator and `getSimulatorName`
 * just reads it. Android has no equivalent: `expo-device`'s `deviceName` reads
 * `Settings.Global.DEVICE_NAME` on API 32 and above and the `bluetooth_name`
 * secure setting below that, and on an emulator both default to the product
 * model. Four emulators created from four differently named AVDs all answer
 * `sdk_gphone64_arm64`, so the AVD name — the thing it would be natural to key
 * the token map by — never reaches the app at all. Measured on API 36:
 * `Medium_Phone_API_36.1` reports `sdk_gphone64_arm64` for both settings.
 *
 * So the name is written rather than read, and read back afterwards. A silent
 * `settings put` would give every shard the same key, the map would hand them
 * all the same token, and the shards would corrupt each other's data while
 * every flow still passed — the sharding equivalent of hollow green.
 *
 * @param {string} serial
 * @param {string} name
 * @returns {Promise<string>}
 */
const assignAndroidDeviceName = async (serial, name) => {
  const adbBinary = resolveAdbBinary()
  const adb = (args) =>
    captureProcess(adbBinary, ['-s', serial, ...args], { timeoutMs: 15_000 })

  const sdkResult = await adb(['shell', 'getprop', 'ro.build.version.sdk'])
  const sdkLevel = Number(sdkResult.stdout.trim())
  if (!Number.isFinite(sdkLevel)) {
    throw new Error(`Could not read the API level of ${serial}`)
  }

  // Match expo-device's own branch exactly. Writing the wrong one of these
  // succeeds and changes nothing the app can see.
  const [namespace, key] =
    sdkLevel > 31 ? ['global', 'device_name'] : ['secure', 'bluetooth_name']

  await adb(['shell', 'settings', 'put', namespace, key, name])
  const readBack = await adb(['shell', 'settings', 'get', namespace, key])
  const applied = readBack.stdout.trim()
  if (applied !== name) {
    throw new Error(
      `Could not name ${serial}: set ${namespace}/${key} to "${name}" but it reads "${applied}". ` +
        'Every shard would share one token map key.'
    )
  }

  log(`Named ${serial} "${name}" via ${namespace}/${key} (API ${sdkLevel})`)
  return applied
}

/**
 * The name the app will see for this device, whatever the platform.
 *
 * @param {string} deviceId
 * @param {number} index
 * @returns {Promise<string>}
 */
const resolveShardDeviceName = async (deviceId, index) => {
  if (SHARD_PLATFORM === 'android') {
    return assignAndroidDeviceName(deviceId, `${ANDROID_SHARD_NAME_PREFIX}-${index + 1}`)
  }
  return getSimulatorName(deviceId)
}

/**
 * Read which flows a JUnit report recorded as passed and failed.
 *
 * The report is the authority on a sharded run, not the exit code. Maestro
 * 2.0.10 has been observed exiting 0 from a `--shard-split` invocation whose own
 * summary said `Passed: 16/17` and whose report carried `failures="1"`. A runner
 * that trusts the exit code turns that into a green suite, which is the exact
 * hollow green this harness exists to prevent.
 *
 * Names here are flow titles (the `name:` inside the flow), not file names.
 *
 * @param {string} reportPath
 * @returns {{ passed: string[], failed: string[], skipped: string[], unreadable: string | null }}
 */
const readSuiteReport = (reportPath) => {
  const absolute = path.resolve(projectRoot, reportPath)
  let xml
  try {
    xml = fs.readFileSync(absolute, 'utf8')
  } catch (error) {
    // Returning an empty result here used to be indistinguishable from a report
    // that legitimately recorded nothing, which matters because this report is
    // the suite's source of truth: a silently empty read reports a green suite.
    return {
      passed: [],
      failed: [],
      skipped: [],
      unreadable: `${absolute}: ${error.message}`,
    }
  }

  const passed = []
  const failed = []
  const skipped = []
  // Each `<testcase>` runs to the next one, so a nested `<failure>` or
  // `<skipped>` can be attributed to the case that owns it. Self-closing cases
  // (`<testcase ... />`) carry neither and are passes.
  for (const segment of xml.split('<testcase').slice(1)) {
    const rawName = /name="([^"]+)"/.exec(segment)?.[1]
    if (!rawName) continue
    // The flow's title as it spells it, so the iOS path can match a flow to its entry.
    const name = decodeXmlText(rawName)
    const body = segment.split('</testcase>')[0]
    if (/<failure[\s>]/.test(body) || /<error[\s>]/.test(body)) {
      failed.push(name)
    } else if (/<skipped[\s/>]/.test(body)) {
      // A skipped flow did not assert anything. Counting it as passed is how a
      // suite reports success over work it never did.
      skipped.push(name)
    } else {
      passed.push(name)
    }
  }
  return { passed, failed, skipped, unreadable: null }
}

/**
 * Locate the JUnit report Maestro wrote, across layouts.
 *
 * Maestro 2.8.0 moved its artifacts to `<timestamp>/<Flow Name>/…` and writes
 * the report at the path given to `--output`. Resolving the requested path
 * first and falling back to a search keeps this working if the layout moves
 * again, rather than silently reading nothing.
 *
 * @param {string} requestedPath
 * @returns {string | null}
 */
const resolveReportPath = (requestedPath) => {
  const absolute = path.resolve(projectRoot, requestedPath)
  if (fs.existsSync(absolute)) return requestedPath

  const artifactRoot = path.resolve(projectRoot, MAESTRO_ARTIFACT_DIR)
  if (!fs.existsSync(artifactRoot)) return null
  const wanted = path.basename(requestedPath)
  const stack = [artifactRoot]
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) stack.push(full)
      else if (entry.name === wanted) return path.relative(projectRoot, full)
    }
  }
  return null
}

/**
 * Build the JavaScript bundle before the first flow runs.
 *
 * Metro answers its health check as soon as it is listening, long before it can
 * serve a bundle. A serial run hid that: `expo start --ios` opens the app on the
 * simulator during setup, so the cold bundle was already paid for by the time
 * Maestro started. Sharded runs do not open the app that way -- with four
 * simulators booted, Expo CLI would open it on whichever one it resolved first
 * -- so the cold build landed inside the first flow instead, and
 * `analytics.yaml` failed on `tab-home` after 3m28s having never mounted.
 *
 * Requesting the bundle over HTTP is the deterministic fix: the response does
 * not arrive until the bundle is built, so there is nothing to guess about.
 * Best-effort by design. If Expo changes its entry path this logs and continues
 * rather than failing a suite over a warm-up.
 *
 * @param {string} healthUrl
 * @param {'android' | 'ios'} platform
 * @returns {Promise<void>}
 */
const warmMetroBundle = async (healthUrl, platform) => {
  const bundleUrl =
    `${healthUrl.replace(/\/$/, '')}/node_modules/expo-router/entry.bundle` +
    `?platform=${platform}&dev=true&hot=false`
  const startedAt = Date.now()
  try {
    const response = await fetch(bundleUrl, {
      signal: AbortSignal.timeout(300_000),
    })
    if (!response.ok) {
      log(`Metro warm-up returned ${response.status}; continuing without it`)
      return
    }
    // The body has to be drained for Metro to consider the build served.
    const bytes = (await response.arrayBuffer()).byteLength
    const seconds = ((Date.now() - startedAt) / 1000).toFixed(1)
    log(`Metro bundle warm (${Math.round(bytes / 1024 / 1024)}MB in ${seconds}s)`)
  } catch (error) {
    log(`Metro warm-up failed (${error.message}); continuing without it`)
  }
}

/**
 * Run Maestro from the pinned installation, wherever that turns out to be.
 *
 * PATH is tried first, then the pinned install, then the pinned npx package.
 *
 * The middle step is the one that matters. `npm run maestro:install` puts the
 * binary in `~/.maestro/bin` and the installer adds that directory to the user's
 * SHELL PROFILE, which does nothing for the `npm run maestro:install && node
 * ./scripts/run-maestro.mjs` process that is already running on the PATH it
 * started with. So on a clean checkout the pinned binary exists, `maestro` is
 * still not on PATH, and this fell straight through to a floating version --
 * silently, and in the one place the pin was supposed to hold. The mobile
 * workflow already fails loudly on exactly this; local runs had nothing.
 *
 * The last step is pinned for the same reason. It was `maestro@latest`, which
 * meant the fallback tested whatever Maestro released that day. On Windows it is
 * not a fallback at all but the delivery mechanism: `maestro-install.mjs` has no
 * installer there and verifies the pin through npx.
 *
 * @param {string[]} args
 * @param {SpawnProcessOptions} [options]
 * @returns {Promise<void>}
 */
const runMaestroCommand = async (args, baseOptions = {}) => {
  // Record the iOS drivers this Maestro child starts so the next run can stop
  // exactly those; see scripts/lib/maestro-ios-driver-ownership.mjs.
  const options = isMac
    ? {
        ...baseOptions,
        onSpawn: (child) =>
          trackOwnedIosDrivers({
            pidfile: iosDriverPidfile(projectRoot),
            rootPid: child.pid,
          }),
      }
    : baseOptions
  try {
    await spawnProcess('maestro', args, options)
    return
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }

  if (fs.existsSync(MAESTRO_BIN)) {
    log(`maestro is not on PATH; using the pinned install at ${MAESTRO_BIN}`)
    await spawnProcess(MAESTRO_BIN, args, options)
    return
  }

  log(`No installed maestro found, retrying via npx maestro@${MAESTRO_PINNED_VERSION}`)
  await spawnProcess(
    'npx',
    ['--yes', `maestro@${MAESTRO_PINNED_VERSION}`, ...args],
    options
  )
}

/**
 * Run one operation against every Android device this run drives, then leave
 * the process pointed back at the first of them.
 *
 * A serial run has no explicit serials at all, and passes through once with
 * adb's own single-device default left alone.
 *
 * @param {() => Promise<void>} operation
 * @returns {Promise<void>}
 */
const forEachAndroidDevice = async (operation) => {
  for (const serial of ANDROID_SERIALS.length > 0 ? ANDROID_SERIALS : ['']) {
    if (serial) useAndroidDevice(serial)
    // eslint-disable-next-line no-await-in-loop -- adb is not concurrency safe
    await operation()
  }
  if (SHARD_PLATFORM === 'android') useAndroidDevice(ANDROID_SERIALS[0])
}

/**
 * Decide which host address the Android devices use to reach this machine.
 *
 * The route is a property of the image and the runner, not of the individual
 * emulator, so it is measured once on the first device.
 *
 * @param {number} metroPort
 * @returns {Promise<void>}
 */
const resolveAndroidHostRoute = async (metroPort) => {
  const reachable = []
  let anyVerdict = false
  for (const candidate of ['127.0.0.1', '10.0.2.2']) {
    // eslint-disable-next-line no-await-in-loop -- two candidates, ordered
    const verdict = await probeAndroidMetroReachability(candidate, metroPort)
    if (verdict !== null) anyVerdict = true
    if (verdict === true) reachable.push(candidate)
  }
  if (reachable.length > 0) {
    if (reachable[0] !== androidHost) {
      log(`Using ${reachable[0]} as the Android host: the device can reach it`)
      androidHost = reachable[0]
    }
  } else if (anyVerdict) {
    // A real refusal on both routes. 10.0.2.2 is QEMU's own alias and needs no
    // adb cooperation, so it is the better one to be wrong with.
    log('Neither host answered; falling back to 10.0.2.2')
    androidHost = '10.0.2.2'
  } else {
    // Nothing was measured. Changing the host on the strength of a probe that
    // could not run would be guessing with extra steps.
    log(`Reachability could not be measured; keeping ${androidHost}`)
  }
}

/**
 * Start the local API, or attach to one that is already serving, and make sure
 * a wardrobe worker is running against it.
 *
 * The child handles are recorded in `children` as each one is spawned rather
 * than returned at the end, because the steps that wait for readiness can
 * throw, and the caller still has to be able to stop whatever was started.
 *
 * @param {{ apiProcess?: import('node:child_process').ChildProcess, workerProcess?: import('node:child_process').ChildProcess }} children
 * @param {{ apiHealthUrl: string, deterministicFlagEnv: Record<string, string> }} config
 * @returns {Promise<void>}
 */
const startOrReuseLocalApi = async (children, { apiHealthUrl, deterministicFlagEnv }) => {
  let apiAlreadyRunning = false
  try {
    await waitForHealth(apiHealthUrl, 2_000, 250)
    apiAlreadyRunning = true
  } catch {
    apiAlreadyRunning = false
  }

  if (apiAlreadyRunning) {
    log(`Detected existing local API at ${apiHealthUrl}, reusing it`)
    if (SKIP_WORKER) {
      log('Skipping wardrobe worker start (MOBILE_E2E_SKIP_WORKER=1)')
    } else {
      children.workerProcess = spawn(
        'npm',
        ['run', 'start:workers:wardrobe', '--workspace', 'api'],
        {
          cwd: projectRoot,
          detached: process.platform !== 'win32',
          stdio: ['inherit', 'pipe', 'pipe'],
          env: {
            ...process.env,
            DATABASE_URL: mobileE2eDatabaseUrl(),
            GARMENT_TAGGING_ENGINE: 'fixture',
            ...deterministicFlagEnv,
            TEST_ENV: 'local',
          },
        }
      )
      managedProcesses.set(children.workerProcess, 'Wardrobe worker')
      await waitForProcessOutput(
        children.workerProcess,
        'Dedicated wardrobe worker started'
      )
    }
  } else {
    log('Starting local API for mobile E2E')
    children.apiProcess = spawn('npm', ['run', 'start:api:e2e-with-workers'], {
      cwd: projectRoot,
      detached: process.platform !== 'win32',
      stdio: 'inherit',
      env: {
        ...process.env,
        ALLOW_DEV_GUARDIAN_SECRET: 'true',
        DATABASE_URL: mobileE2eDatabaseUrl(),
        GUARDIAN_INVITE_WEB_BASE_URL: 'http://127.0.0.1:3005',
        GARMENT_TAGGING_ENGINE: 'fixture',
        // Story CC-9.2: opens the fixture import source for subflows/closet-import-review.yaml.
        CLOSET_IMPORT_FIXTURE: 'true',
        ...deterministicFlagEnv,
        TEST_ENV: 'local',
      },
    })
    managedProcesses.set(children.apiProcess, 'Local API')
    children.apiProcess.on('exit', (code) => {
      if (code !== null && code !== 0) {
        console.error(`[maestro:runner] Local API exited early with code ${code}`)
      }
    })
    await waitForHealth(apiHealthUrl, 180_000, 1_000)
    log(`Local API reachable on ${apiHealthUrl}`)
  }
}

/**
 * Create one authenticated fixture user per shard device and publish the token
 * map the bundle carries.
 *
 * One fixture user per simulator. The bundle carries the whole map and each
 * device selects its own entry in `mobile-auth.ts`, because a single Metro
 * bundle cannot hold a different token per device.
 *
 * @param {string} apiSetupBaseUrl
 * @param {{ accessToken: string, userId: string }[]} mobileIdentities collected in place, so a
 *   failure part way through still leaves the caller holding the ones already created
 * @returns {Promise<{ accessToken: string, userId: string }>}
 */
const createShardedMobileIdentities = async (apiSetupBaseUrl, mobileIdentities) => {
  const tokensByDeviceName = {}
  for (const [index, deviceId] of SHARD_DEVICE_IDS.entries()) {
    if (SHARD_PLATFORM === 'android') useAndroidDevice(deviceId)
    else iosSimulatorUdid = deviceId
    // eslint-disable-next-line no-await-in-loop -- one device at a time
    await clearMobileE2EDeviceSettings()
    // eslint-disable-next-line no-await-in-loop -- one device at a time
    const identity = await setupMobileE2EIdentity(apiSetupBaseUrl)
    // eslint-disable-next-line no-await-in-loop -- one device at a time
    const deviceName = await resolveShardDeviceName(deviceId, index)
    // Two devices answering to the same name would silently collapse the
    // map to one entry, so every shard after the first would sign in as
    // another shard's user and delete its garments mid-flow.
    if (tokensByDeviceName[deviceName]) {
      throw new Error(
        `Two shard devices both report the name "${deviceName}". ` +
          'The token map keys on that name, so they would share one fixture user.'
      )
    }
    tokensByDeviceName[deviceName] = identity.accessToken
    mobileIdentities.push(identity)
    log(`Created authenticated mobile E2E fixture for ${deviceName}`)
  }
  if (SHARD_PLATFORM === 'android') useAndroidDevice(SHARD_DEVICE_IDS[0])
  else iosSimulatorUdid = SHARD_DEVICE_IDS[0]
  const mobileIdentity = mobileIdentities[0]
  process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN_BY_DEVICE = JSON.stringify(tokensByDeviceName)
  return mobileIdentity
}

/**
 * Create the authenticated fixture users this run signs in as.
 *
 * @param {string} apiSetupBaseUrl
 * @param {{ accessToken: string, userId: string }[]} mobileIdentities collected in place
 * @returns {Promise<{ accessToken: string, userId: string }>} the identity the run's own env points at
 */
const createMobileIdentities = async (apiSetupBaseUrl, mobileIdentities) => {
  if (PARALLEL_DEVICES) {
    return createShardedMobileIdentities(apiSetupBaseUrl, mobileIdentities)
  }

  await clearMobileE2EDeviceSettings()
  const mobileIdentity = await setupMobileE2EIdentity(apiSetupBaseUrl)
  mobileIdentities.push(mobileIdentity)
  log('Created authenticated mobile E2E fixture')
  return mobileIdentity
}

/**
 * Publish the fixture identity and the seeded ids the flows assert on.
 *
 * @param {{ accessToken: string, userId: string, garmentIds?: string[] }} mobileIdentity
 * @param {string} mobileApiBaseUrl
 * @returns {void}
 */
const applyMobileFixtureEnv = (mobileIdentity, mobileApiBaseUrl) => {
  process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN = mobileIdentity.accessToken
  process.env.EXPO_PUBLIC_API_BASE_URL = mobileApiBaseUrl
  process.env.WEATHER_ALERT_ID = mobileE2EWeatherAlertId(mobileIdentity.userId)
  process.env.GARMENT_A_ID = mobileIdentity.garmentIds?.[0] ?? ''
  process.env.GARMENT_B_ID = mobileIdentity.garmentIds?.[1] ?? ''
  // The seeded capsule by id, so the repair flow stops taking whichever
  // capsule the library happens to list first. That order is
  // `is_favorite desc, updated_at desc` (`wardrobe-capsule.repository.ts`),
  // and this very flow favourites a capsule, so "first" is a property of what
  // ran before it rather than of the capsule the flow means.
  process.env.CAPSULE_ID = mobileE2ECapsuleId(mobileIdentity.userId)
  // A garment the seeded capsule does NOT already hold, so choosing a
  // replacement adds one rather than deselecting a member.
  // `seedMobileE2ECapsule` takes the two OLDEST garments, so the newest is
  // always outside it.
  process.env.REPLACEMENT_GARMENT_ID = mobileIdentity.garmentIds?.at(-1) ?? ''
}

/** `supabase status`, for a local run whose shell does not export the local keys. */
const readSupabaseStatus = () => {
  const status = spawnSync('npx', ['supabase', 'status', '-o', 'json'], {
    cwd: projectRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 60_000,
  })
  if (status.status !== 0)
    throw new Error(
      'Local Supabase is not running. Start it with Mailpit (`npm run supabase:start`) or export SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY.'
    )
  return JSON.parse(status.stdout)
}

const mailpitReachable = async () => {
  try {
    const response = await fetch(`${localMailpitUrl()}/api/v1/messages?limit=1`, {
      signal: AbortSignal.timeout(3_000),
    })
    return response.ok
  } catch {
    return false
  }
}

/**
 * Story 6.16: a signed-out run starts its issued-code list and, when the conversion flow
 * runs, points the API and the bundle at the local Supabase whose Auth mails the code to
 * Mailpit. A stack that cannot do that refuses the conversion flow by name.
 *
 * @param {'android' | 'ios'} platform
 * @returns {Promise<void>}
 */
const prepareSignedOutStack = async (platform) => {
  if (!SIGNED_OUT) return
  startIssuedCodeFile(guestConversion.otpFile)
  if (!flowsToRun.includes(GUEST_CONVERSION_FLOW)) return
  let cause
  try {
    const supabase = resolveLocalSupabase(process.env, readSupabaseStatus)
    guestConversion.supabase = supabase
    // The API verifies the app's real session against this Auth. The service role key
    // stays in this process, for cleanup.
    process.env.SUPABASE_URL = supabase.url
    process.env.SUPABASE_ANON_KEY = supabase.anonKey
    process.env.EXPO_PUBLIC_SUPABASE_URL = deviceSupabaseUrl(
      supabase.url,
      platform === 'android' ? androidHost : '127.0.0.1'
    )
    process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = supabase.anonKey
    if (!(await mailpitReachable()))
      cause = `Mailpit is not reachable at ${localMailpitUrl()}; local Supabase must run with Mailpit`
  } catch (error) {
    cause = error instanceof Error ? error.message : String(error)
  }
  if (cause) {
    flowRefusals.set(GUEST_CONVERSION_FLOW, cause)
    log(`REFUSE ${GUEST_CONVERSION_FLOW} (${cause})`)
    return
  }
  process.env.GUEST_PREVIEW_EMAIL = guestConversionEmail()
}

/**
 * The app users with this address, read from the run's database.
 *
 * @param {string} email
 * @returns {Promise<string[]>}
 */
const appUserIdsByEmail = async (email) => {
  const prisma = new PrismaClient({ datasourceUrl: mobileE2eDatabaseUrl() })
  try {
    const users = await prisma.user.findMany({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true },
    })
    return users.map((user) => user.id)
  } finally {
    await prisma.$disconnect()
  }
}

/**
 * Why the converted account's saved comfort row is not the proposal, or undefined.
 *
 * @param {string} email
 * @returns {Promise<string | undefined>}
 */
const readGuestComfortCause = async (email) => {
  const userIds = await appUserIdsByEmail(email)
  if (userIds.length !== 1)
    return `the converted address has ${userIds.length} app users, expected exactly one`
  const prisma = new PrismaClient({ datasourceUrl: mobileE2eDatabaseUrl() })
  try {
    const row = await prisma.comfortPreferences.findUnique({
      where: { user_id: userIds[0] },
    })
    return comfortMismatch(row)
  } finally {
    await prisma.$disconnect()
  }
}

/**
 * Step 2 of the conversion: the code reaches Maestro only as MAESTRO_OTP in this child's
 * environment. Its output and debug files stay in a private directory; only a redacted
 * log and report reach the artifacts.
 *
 * @param {{ platform: 'android' | 'ios' }} target
 * @param {NodeJS.ProcessEnv} maestroEnv
 * @param {string} code
 * @returns {Promise<void>}
 */
const runGuestVerifyFlow = async (target, maestroEnv, code) => {
  const device = androidSerial || DEFAULT_ADB_DEVICE
  const privateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'guest-preview-verify-'))
  const report = path.join(privateDir, 'report.xml')
  try {
    const driverArgs = await maestroDriverReuse.argsFor(target.platform, device)
    const udid = androidSerial ? ['--udid', androidSerial] : []
    const args = withTestOptions(
      [
        '--platform',
        target.platform,
        ...udid,
        'test',
        ...buildMaestroFlowEnvArgs(),
        '--format',
        'junit',
        '--output',
        report,
        '--test-output-dir',
        privateDir,
        '--debug-output',
        privateDir,
        maestroFlowPath(GUEST_CONVERSION_VERIFY_FLOW, target.platform),
      ],
      driverArgs
    )
    log(`Running Maestro flow ${GUEST_CONVERSION_VERIFY_FLOW} (output kept private)`)
    const startedAtMs = Date.now()
    try {
      await runPrivateMaestro({
        commands: [['maestro'], [MAESTRO_BIN]],
        args,
        env: { ...maestroEnv, MAESTRO_OTP: code },
        secrets: [code],
        timeoutMs: flowTimeoutMs(GUEST_CONVERSION_VERIFY_FLOW),
        logFile: WRITE_ARTIFACTS
          ? getFlowLogPath(GUEST_CONVERSION_VERIFY_FLOW)
          : undefined,
      })
      // The same pinned-element guard as every other flow, on this flow's private debug
      // output; runGuestConversionLeg redacts the code from whatever this throws.
      const causes = pinnedCenterScrollCauses({
        debugRoot: privateDir,
        flowTitle: flowTitleFor(GUEST_CONVERSION_VERIFY_FLOW),
        startedAtMs,
        finished: fs.existsSync(report),
      })
      if (causes.length > 0) throw new Error(causes.join('; '))
    } finally {
      maestroDriverReuse.recordInvocation(target.platform, device)
      if (WRITE_ARTIFACTS) {
        publishRedacted(
          report,
          path.resolve(projectRoot, getFlowReportPath(GUEST_CONVERSION_VERIFY_FLOW)),
          [code]
        )
        // Command logs, and screenshots when safe, for the next device failure, through the
        // same scan.
        publishRedactedTree(
          privateDir,
          path.resolve(
            projectRoot,
            MAESTRO_ARTIFACT_DIR,
            'guest-preview-conversion-verify'
          ),
          [code],
          {
            skip: ['report.xml'],
            // Screenshots only when none can show the typed code (S1).
            images: verifyScreenshotsArePublishable(
              privateDir,
              code,
              'guest-preview-review-proposed'
            ),
          }
        )
      }
    }
  } finally {
    fs.rmSync(privateDir, { recursive: true, force: true })
  }
}

/**
 * Story 6.16: records the guest address before the conversion flow creates its accounts,
 * and hands back the leg that runs once the flow passed.
 *
 * @param {string} flowPath
 * @param {{ platform: 'android' | 'ios' }} target
 * @param {NodeJS.ProcessEnv} maestroEnv
 * @param {string[]} maestroArgs the flow's arguments, which a retry updates in place
 * @returns {{
 *   beforeAttempt: () => void
 *   finish: (passed: boolean) => Promise<string | undefined>
 * } | undefined}
 */
const beginGuestConversion = (flowPath, target, maestroEnv, maestroArgs) => {
  if (flowPath !== GUEST_CONVERSION_FLOW) return undefined
  let email = process.env.GUEST_PREVIEW_EMAIL ?? ''
  recordGuestAccount(guestConversion.stateDir, email)
  let sinceMs = Date.now()
  let attempts = 0
  return {
    // Called before every attempt; the first keeps the address recorded above.
    beforeAttempt: () => {
      attempts += 1
      if (attempts === 1) return
      email = nextGuestConversionAttempt({
        directory: guestConversion.stateDir,
        args: maestroArgs,
      })
      process.env.GUEST_PREVIEW_EMAIL = email
      sinceMs = Date.now()
    },
    finish: async (passed) =>
      passed
        ? runGuestConversionLeg({
            readCode: () =>
              readMailpitCode({ mailpitUrl: localMailpitUrl(), email, sinceMs }),
            recordCode: (code) => recordIssuedCode(guestConversion.otpFile, code),
            runVerifyFlow: (code) => runGuestVerifyFlow(target, maestroEnv, code),
            verifyComfort: () => readGuestComfortCause(email),
          })
        : undefined,
  }
}

/**
 * Deletes the app user and the Auth user of every guest address recorded, this run's and
 * any a killed run left. A failure is reported and its row kept for the next run.
 *
 * @param {string} apiSetupBaseUrl
 * @returns {Promise<void>}
 */
const cleanupGuestConversionAccounts = async (apiSetupBaseUrl) => {
  /** @type {ReturnType<typeof localGuestAuthAdmin> | undefined} */
  let auth
  try {
    const summary = await cleanupGuestAccounts({
      directory: guestConversion.stateDir,
      deleteAppUser: async (email) => {
        for (const userId of await appUserIdsByEmail(email)) {
          // eslint-disable-next-line no-await-in-loop -- one user at a time
          await cleanupMobileE2EIdentity(apiSetupBaseUrl, {
            userId,
            accessToken: buildMobileE2EAccessToken(userId),
          })
        }
      },
      deleteAuthUser: async (email) => {
        auth ??= localGuestAuthAdmin(
          guestConversion.supabase ??
            resolveLocalSupabase(process.env, readSupabaseStatus)
        )
        await auth.deleteByEmail(email)
      },
    })
    if (summary.recorded > 0)
      log(`Guest conversion cleanup: ${summary.settled} account(s) deleted`)
    for (const failure of summary.failed)
      console.error(
        `[maestro:runner] Guest account cleanup failed, kept for the next run: ${failure}`
      )
  } catch (error) {
    console.error('[maestro:runner] Guest account cleanup failed')
    console.error(error)
  }
}

/**
 * Create the run's fixture members and publish their env, or, on a signed-out
 * run, publish only the API address: a guest flow starts with no session and
 * signs up through the app's real auth path when it converts.
 *
 * @param {string} apiSetupBaseUrl
 * @param {string} mobileApiBaseUrl
 * @param {{ accessToken: string, userId: string }[]} mobileIdentities collected in place
 * @returns {Promise<{ accessToken: string, userId: string, garmentIds?: string[] } | undefined>}
 */
const provisionMobileFixture = async (
  apiSetupBaseUrl,
  mobileApiBaseUrl,
  mobileIdentities
) => {
  if (SIGNED_OUT) {
    process.env.EXPO_PUBLIC_API_BASE_URL = mobileApiBaseUrl
    return undefined
  }
  const mobileIdentity = await createMobileIdentities(apiSetupBaseUrl, mobileIdentities)
  applyMobileFixtureEnv(mobileIdentity, mobileApiBaseUrl)
  await guardWeatherDoubleFlows(apiSetupBaseUrl, mobileIdentity.accessToken)
  await guardClosetImportFlow(apiSetupBaseUrl, mobileIdentity.accessToken)
  return mobileIdentity
}

/**
 * The app/health URL pairs to try, best candidate first.
 *
 * Maestro needs both an app URL and a health URL. We probe the explicit env
 * override first, then the chosen Metro port, then the default Expo port.
 *
 * @param {'android' | 'ios'} platform
 * @param {number} metroPort
 * @returns {{ app: string, health: string }[]}
 */
const buildPortPairs = (platform, metroPort) =>
  [
    {
      app: process.env.MOBILE_E2E_APP_URL,
      health: process.env.MOBILE_E2E_HEALTH_URL,
    },
    {
      app: getLocalAppUrl(platform, metroPort),
      health: `http://127.0.0.1:${metroPort}`,
    },
    {
      app: getLocalAppUrl(platform, 8081),
      health: 'http://127.0.0.1:8081',
    },
  ].filter((pair, index, self) => {
    if (!pair.app || !pair.health) {
      return false
    }
    const key = `${pair.app}-${pair.health}`
    return self.findIndex((p) => `${p.app}-${p.health}` === key) === index
  })

/**
 * Find an Expo dev server that is already serving one of the candidate pairs.
 *
 * @param {{ app: string, health: string }[]} portPairs
 * @returns {Promise<{ app: string, health: string } | undefined>}
 */
const findRunningExpoServer = async (portPairs) => {
  for (const pair of portPairs) {
    try {
      // Metro's /status: a request for `/` renders the web page first (lib/expo-dev-server.mjs).
      await waitForExpoStatus(pair.health, 5_000, 500)
      log(`Detected existing Expo dev server at ${pair.health}, reusing it`)
      return pair
    } catch {
      // keep checking
    }
  }

  return undefined
}

/**
 * Start the Expo dev server for this run.
 *
 * @param {'android' | 'ios'} platform
 * @param {number} metroPort
 * @returns {import('node:child_process').ChildProcess}
 */
const startExpoDevServer = (platform, metroPort) => {
  log(`Starting Expo dev server for mobile smoke (metro port ${metroPort})`)
  // A signed-out run starts Metro with no member token and the app's real auth
  // path. `start-mobile-server.sh` passes `--clear`, so no transform cached by a
  // member run can carry the inlined token into this bundle.
  // With artifacts on, Metro's output also goes to metroLog, which a failed flow saves.
  const serverProcess = spawn('npm', ['run', 'start:mobile:server'], {
    detached: process.platform !== 'win32',
    stdio: WRITE_ARTIFACTS ? ['inherit', 'pipe', 'pipe'] : 'inherit',
    env: metroEnvForAuthMode(AUTH_MODE, {
      ...process.env,
      MOBILE_E2E_PLATFORM: platform,
    }),
  })
  managedProcesses.set(serverProcess, 'Expo dev server')
  for (const [stream, out] of [
    [serverProcess.stdout, process.stdout],
    [serverProcess.stderr, process.stderr],
  ]) {
    if (!stream) continue
    const record = metroLog.writer()
    stream.on('data', (chunk) => {
      out.write(chunk)
      record.write(chunk)
    })
  }
  serverProcess.on('exit', (code) => {
    if (code !== null && code !== 0) {
      console.error(`[maestro:runner] Expo dev server exited early with code ${code}`)
    }
  })
  return serverProcess
}

/**
 * Wait for the Expo dev server to answer on one of the candidate pairs, and
 * check that it actually serves the Expo Go manifest.
 *
 * @param {{ app: string, health: string }[]} portPairs
 * @param {'android' | 'ios'} platform
 * @returns {Promise<{ app: string, health: string } | undefined>}
 */
const waitForExpoDevServer = async (portPairs, platform) => {
  let resolvedPair
  for (const pair of portPairs) {
    try {
      await waitForExpoStatus(pair.health)
      resolvedPair = pair
      log(`Expo dev server reachable on ${pair.health}`)
      // Reachable is not the same as serving Expo Go. Ask for the manifest
      // the way the app will, so a 500 here is named now rather than
      // surfacing later as every flow failing on `tab-home`.
      const manifest = await fetchExpoGoManifest(pair.health, platform)
      if (manifest.ok) {
        log(
          `Expo Go manifest served (HTTP ${manifest.statusCode}, ${manifest.contentType})`
        )
      } else {
        log(
          `Expo Go manifest request FAILED (HTTP ${manifest.statusCode}, ` +
            `content-type ${manifest.contentType || 'none'}). Expo Go will show ` +
            '"Something went wrong." and every flow will report tab-home missing. ' +
            `Body: ${manifest.body.slice(0, 600) || '(empty)'}`
        )
      }
      break
    } catch {
      // try next candidate
    }
  }

  return resolvedPair
}

/**
 * Publish the app URLs the flows are handed once a dev server is resolved.
 *
 * @param {{ app: string, health: string }} resolvedPair
 * @param {string} appId
 * @returns {void}
 */
const applyExpoUrlEnv = (resolvedPair, appId) => {
  process.env.MOBILE_E2E_APP_URL = resolvedPair.app
  process.env.MOBILE_E2E_HEALTH_URL = resolvedPair.health
  process.env.APP_URL = resolvedPair.app
  process.env.WARDROBE_URL = `${resolvedPair.app}wardrobe`
  // The same `exp://` form on both platforms.
  //
  // Android used to build these as `mobile://(tabs)?...`, the app's own
  // scheme, which Expo Go does not register — `openLink` failed with
  // `Activity not started, unable to resolve Intent` and the flow was written
  // off as impossible in the shell. iOS was already using the `exp://.../--/`
  // form, which Expo Go routes into the app with the query string intact, and
  // it is exactly how `APP_URL` and `WARDROBE_URL` reach the app on both
  // platforms. There was never a reason for the two to differ.
  //
  // The slots are `am` and `evening` rather than `now` and `next` so the flow
  // can assert what the link DID. `resolveDeepLinkScenario` maps those two
  // deterministically to `morning` and `evening`, while `now`/`next` resolve
  // against the current time and the ritual's forecast, which cannot be
  // asserted without either freezing the clock or reimplementing the
  // resolution in the flow. The deep link path under test is identical.
  const widgetUrl = (size, slot) =>
    `${resolvedPair.app}(tabs)?source=widget&size=${size}&slot=${slot}`
  process.env.WIDGET_MORNING_URL = widgetUrl('small', 'am')
  process.env.WIDGET_EVENING_URL = widgetUrl('medium', 'evening')
  if (!process.env.MAESTRO_APP_ID) {
    process.env.MAESTRO_APP_ID = appId
  }
}

/**
 * The environment Maestro itself runs under, plus the throwaway shim directory
 * the caller has to delete afterwards.
 *
 * @param {'android' | 'ios'} platform
 * @returns {{ maestroEnv: NodeJS.ProcessEnv, xcrunShimDir: string | undefined }}
 */
const createMaestroEnv = (platform) => {
  let xcrunShimDir
  const maestroEnv = { ...process.env }
  if (platform === 'android' && process.env.MAESTRO_DISABLE_ANDROID_XCRUN_SHIM !== '1') {
    xcrunShimDir = createAndroidXcrunShim()
    maestroEnv.PATH = `${xcrunShimDir}:${maestroEnv.PATH ?? ''}`
    log('Using Android-only xcrun shim to avoid broken iOS simulator discovery')
  }
  return { maestroEnv, xcrunShimDir }
}

/**
 * The `-e` pairs every Maestro invocation in this run is given.
 *
 * Identical on the sharded, user-scoped and serial paths, so it is built once
 * rather than being three lists that have to be kept in step by hand.
 *
 * @returns {string[]}
 */
const buildMaestroFlowEnvArgs = () => [
  '-e',
  `MAESTRO_APP_ID=${process.env.MAESTRO_APP_ID}`,
  '-e',
  `WEATHER_ALERT_ID=${process.env.WEATHER_ALERT_ID ?? ''}`,
  '-e',
  `GARMENT_A_ID=${process.env.GARMENT_A_ID ?? ''}`,
  '-e',
  `GARMENT_B_ID=${process.env.GARMENT_B_ID ?? ''}`,
  '-e',
  `CAPSULE_ID=${process.env.CAPSULE_ID ?? ''}`,
  '-e',
  `REPLACEMENT_GARMENT_ID=${process.env.REPLACEMENT_GARMENT_ID ?? ''}`,
  '-e',
  `LOCATION_SENTINEL_QUERY=${LOCATION_SENTINEL_QUERY}`,
  '-e',
  `LOCATION_SENTINEL_PLACE=${LOCATION_SENTINEL_PLACE_TEXT}`,
  '-e',
  `LOCATION_SENTINEL_TEMP_F=${LOCATION_SENTINEL_TEMP_F}`,
  // location-use-my-location.yaml sets the device here; the app must round it before sending.
  '-e',
  `USE_MY_LOCATION_LATITUDE=${USE_MY_LOCATION_DEVICE.latitude}`,
  '-e',
  `USE_MY_LOCATION_LONGITUDE=${USE_MY_LOCATION_DEVICE.longitude}`,
  // Seeded only while community-comments.yaml runs; the text is fixed.
  '-e',
  `COMMUNITY_COMMENTS_LONG_ROOT=${COMMUNITY_COMMENTS_LONG_ROOT}`,
  '-e',
  `APP_URL=${process.env.APP_URL}`,
  '-e',
  `WARDROBE_URL=${process.env.WARDROBE_URL}`,
  '-e',
  `WIDGET_MORNING_URL=${process.env.WIDGET_MORNING_URL}`,
  '-e',
  `WIDGET_EVENING_URL=${process.env.WIDGET_EVENING_URL}`,
  // Empty on iOS: `subflows/open-link.yaml` then keeps a plain `openLink`.
  '-e',
  `MAESTRO_EXPO_GO_OPEN_URL=${process.env.MAESTRO_EXPO_GO_OPEN_URL ?? ''}`,
  // Story CC-7.9: Android only; empty on iOS (scripts/lib/device-appearance-endpoint.mjs).
  '-e',
  `MAESTRO_APPEARANCE_URL=${process.env.MAESTRO_APPEARANCE_URL ?? ''}`,
  '-e',
  `MAESTRO_TODAY_FIXTURE_URL=${process.env.MAESTRO_TODAY_FIXTURE_URL ?? ''}`,
  // Story 6.16: the synthetic address the guest conversion signs up; empty otherwise.
  '-e',
  `GUEST_PREVIEW_EMAIL=${process.env.GUEST_PREVIEW_EMAIL ?? ''}`,
]

/**
 * Turn a sharded run's JUnit report into pass/fail lines and collected failures.
 *
 * @param {{ unreadable?: string, failed: string[], passed: string[], skipped: string[] }} report
 * @param {string} reportPath
 * @param {string[]} shardedFlows
 * @param {Error | undefined} maestroExitError
 * @param {string[]} flowFailures collected in place
 * @returns {void}
 */
/**
 * Flows observed to pass, by name or path, so `finishSuite` can COUNT passes
 * rather than infer them by subtraction.
 *
 * Module scope rather than threaded through four call sites: both the sharded
 * and the serial recorders below write to it, and `run()` clears it once at the
 * start. A Set because the two passes can both report a flow and it must not be
 * counted twice.
 */
const flowPasses = new Set()

const recordShardedSuiteOutcome = (
  report,
  reportPath,
  shardedFlows,
  maestroExitError,
  flowFailures
) => {
  if (report.unreadable) {
    flowFailures.push(`JUnit report unreadable (${report.unreadable})`)
    log(`FAIL JUnit report could not be read: ${report.unreadable}`)
  }
  for (const name of report.failed) {
    flowFailures.push(name)
    log(`FAIL ${name}`)
  }
  for (const name of report.skipped) {
    flowFailures.push(`${name} (skipped, asserted nothing)`)
    log(`FAIL ${name} was skipped and asserted nothing`)
  }
  for (const name of report.passed) {
    flowPasses.add(name)
    log(`PASS ${name}`)
  }

  const accountedFor = report.failed.length + report.passed.length + report.skipped.length
  if (accountedFor !== shardedFlows.length) {
    // Every flow handed to Maestro has to appear in the report, or the
    // count this run reports is a guess. Fail loudly instead.
    const missing = shardedFlows.length - accountedFor
    flowFailures.push(
      `${missing} flow(s) missing from ${reportPath} (ran ${shardedFlows.length}, report described ${accountedFor})`
    )
    log(`FAIL ${missing} flow(s) absent from the JUnit report`)
  } else if (maestroExitError && report.failed.length === 0) {
    flowFailures.push(
      `Maestro exited non-zero with no failure in the report: ${maestroExitError.message}`
    )
    log('FAIL Maestro exited non-zero while the report recorded no failure')
  }
}

/**
 * Story 6.7b R21: the Android shardable flows, one queue per device, each flow
 * with the serial path's flow cap, its single cap retry and the launch watchdog,
 * on the device's own pinned driver port.
 *
 * @param {string[]} shardedFlows
 * @param {{ platform: 'android' | 'ios' }} target
 * @param {NodeJS.ProcessEnv} maestroEnv
 * @param {string[]} flowFailures collected in place
 * @returns {Promise<void>}
 */
const runAndroidShardedFlows = async (shardedFlows, target, maestroEnv, flowFailures) => {
  /** @type {Record<string, number>} */
  let durations = {}
  try {
    durations = JSON.parse(
      fs.readFileSync(path.join(scriptDir, 'maestro-flow-durations.json'), 'utf8')
    )
  } catch (error) {
    log(`Flow durations unreadable (${error.message}); every flow counts the same`)
  }
  const runnable = shardedFlows.filter((flowPath) => {
    const refusal = flowRefusals.get(flowPath)
    if (refusal) failFlowWithCause(flowPath, refusal, flowFailures)
    return !refusal
  })
  log(`Running ${runnable.length} flows across ${SHARD_DEVICE_IDS.length} devices`)
  await runAndroidDeviceShards({
    flows: runnable,
    devices: SHARD_DEVICE_IDS,
    durations,
    timeoutMs: flowTimeoutMs,
    prepareDriver: (device, driverPort) =>
      maestroDriverReuse.argsFor(target.platform, device, { driverPort }),
    buildArgs: (flowPath, device) =>
      buildSingleFlowMaestroArgs(flowPath, target, device).maestroArgs,
    stallCheckFor: (flowPath, device) =>
      launchStallCheckFor(flowPath, target.platform, device),
    spawnOptionsFor: (flowPath) => ({
      env: maestroEnv,
      logFile: WRITE_ARTIFACTS ? getFlowLogPath(flowPath) : undefined,
    }),
    runMaestro: (args, options) => {
      log(`Running Maestro flow (${args.join(' ')})`)
      return runMaestroCommand(args, options)
    },
    // Same rule as the serial path: no attempt reads an earlier report (R28).
    beforeAttempt: (args) => removeMaestroReport(args),
    onRetry: (flowPath, device, error) =>
      log(`RETRY ${flowPath} on ${device} (${error.message})`),
    recordInvocation: (device) =>
      maestroDriverReuse.recordInvocation(target.platform, device),
    onRefused: (flowPath, device, cause) =>
      failFlowWithCause(flowPath, `${device}: ${cause}`, flowFailures),
    onFinished: (flowPath, device, error, startedAtMs) => {
      recordSingleFlowOutcome(
        flowPath,
        error,
        flowFailures,
        startedAtMs,
        target.platform,
        device
      )
      failPinnedCenterScrolls(flowPath, startedAtMs, flowFailures)
    },
    log,
  })
}

/**
 * Run the shardable flows across every device. Android gives each device its own
 * queue of single-flow invocations (scripts/lib/maestro-android-shards.mjs); iOS
 * keeps one Maestro invocation with `--shard-split`.
 *
 * @param {string[]} shardedFlows
 * @param {{ platform: 'android' | 'ios' }} target
 * @param {NodeJS.ProcessEnv} maestroEnv
 * @param {string[]} flowFailures collected in place
 * @returns {Promise<void>}
 */
const runShardedFlows = async (shardedFlows, target, maestroEnv, flowFailures) => {
  if (target.platform === 'android') {
    await runAndroidShardedFlows(shardedFlows, target, maestroEnv, flowFailures)
    return
  }
  const reportPath = toPosixPath(
    path.join(MAESTRO_ARTIFACT_DIR, 'parallel-suite-report.xml')
  )
  const parallelArgs = [
    '--platform',
    target.platform,
    '--udid',
    SHARD_DEVICE_IDS.join(','),
    'test',
    '--shard-split',
    String(SHARD_DEVICE_IDS.length),
    ...buildMaestroFlowEnvArgs(),
  ]
  if (WRITE_ARTIFACTS) {
    fs.mkdirSync(path.resolve(projectRoot, MAESTRO_ARTIFACT_DIR), {
      recursive: true,
    })
    parallelArgs.push(
      '--format',
      'junit',
      '--output',
      reportPath,
      '--test-output-dir',
      MAESTRO_ARTIFACT_DIR,
      '--debug-output',
      MAESTRO_ARTIFACT_DIR
    )
  }
  parallelArgs.push(
    ...shardedFlows.map((flowPath) => maestroFlowPath(flowPath, target.platform))
  )

  log(`Running ${shardedFlows.length} flows across ${SHARD_DEVICE_IDS.length} devices`)
  const suiteStartedAt = Date.now()
  // The exit code is not trusted on its own here. A sharded invocation
  // has been observed exiting 0 while its own summary printed
  // `Passed: 16/17` and the JUnit report recorded `failures="1"`, so
  // believing the exit code reported a green suite over a red one. The
  // report is the evidence; the exit code only adds a failure the
  // report could not describe.
  let maestroExitError
  // Same rule as the serial path: never read an earlier run's report (R28).
  removeMaestroReport(parallelArgs)
  // Story 6.7 R68: every shard device gets the serial path's driver lifecycle, and the
  // user-scoped pass that follows reuses what this invocation installed.
  const launch = await launchShardedSuite({
    reuse: maestroDriverReuse,
    platform: target.platform,
    devices: SHARD_DEVICE_IDS,
    args: parallelArgs,
    run: (args) =>
      runMaestroCommand(args, {
        env: maestroEnv,
        logFile: WRITE_ARTIFACTS
          ? path.resolve(projectRoot, MAESTRO_ARTIFACT_DIR, 'parallel-suite.log')
          : undefined,
      }),
  })
  if (launch.refused) {
    // A device that could not be prepared stops the launch; every flow carries why.
    for (const flowPath of shardedFlows)
      failFlowWithCause(flowPath, launch.refused, flowFailures)
    return
  }
  maestroExitError = launch.exitError

  const resolvedReportPath = resolveReportPath(reportPath) ?? reportPath
  const report = readSuiteReport(resolvedReportPath)
  recordShardedSuiteOutcome(
    report,
    reportPath,
    shardedFlows,
    maestroExitError,
    flowFailures
  )
  for (const flowPath of shardedFlows)
    failPinnedCenterScrolls(flowPath, suiteStartedAt, flowFailures, {
      suiteReport: report,
    })
}

/**
 * Run one Maestro command, resetting its fixture before the initial attempt and
 * the single watchdog retry. User-scoped flows keep their seeded garments,
 * capsule and alert; the reset clears only onboarding state, reactions and
 * whatever the flow's own `FLOW_STATE_HOOKS` entry clears.
 *
 * @param {string[]} args
 * @param {SpawnProcessOptions} options
 * @param {string} label
 * @param {() => Promise<void>} reset per-flow fixture reset
 * @param {(attemptStartedAtMs: number) => SpawnProcessOptions['stallCheck']} [stallCheckFor]
 *   builds the launch stall check for one attempt
 */
const runMaestroCommandWithWatchdogRetry = async (
  args,
  options,
  label,
  reset,
  stallCheckFor
) =>
  runMobileE2EFlow({
    run: () => {
      // Each attempt starts with no report on disk. A report left by an earlier
      // run (or an earlier attempt) would otherwise be read as this attempt's
      // outcome when Maestro is killed before writing one: locally a timed-out
      // flow was judged by a stale passing report (Story 1.2b R28).
      removeMaestroReport(args)
      // Every attempt watches its own launches (Story 6.7b R18).
      const stallCheck = stallCheckFor?.(Date.now())
      return runMaestroCommand(args, stallCheck ? { ...options, stallCheck } : options)
    },
    reset,
    onRetry: (error) => log(`RETRY ${label} (${error.message})`),
  })

/**
 * Story 6.7b R18: fails an Android flow whose Maestro `launchApp` has stopped
 * making progress, naming the step and what the device is running, long before
 * the flow cap. It reads the attempt's live debug log, so it needs `--artifacts`.
 * See scripts/lib/maestro-launch-watchdog.mjs.
 *
 * @param {string} flowPath
 * @param {'android' | 'ios'} platform
 * @param {string} device adb serial, or DEFAULT_ADB_DEVICE
 * @returns {((attemptStartedAtMs: number) => SpawnProcessOptions['stallCheck']) | undefined}
 */
const launchStallCheckFor = (flowPath, platform, device) => {
  // Maestro Cloud runs on its own devices and writes no local debug log.
  const cloud = Boolean(
    process.env.MAESTRO_CLOUD_API_KEY && process.env.MAESTRO_CLOUD_WORKSPACE
  )
  if (platform !== 'android' || !WRITE_ARTIFACTS || cloud) return undefined
  const title = flowTitleFor(flowPath)
  return (attemptStartedAtMs) =>
    createLaunchStallCheck({
      device,
      readDebugLog: () => {
        const logFile = newestFlowDebugLog(MAESTRO_ARTIFACT_DIR, title, {
          sinceMs: attemptStartedAtMs,
        })
        return logFile ? fs.readFileSync(logFile, 'utf8') : undefined
      },
      readDeviceProcesses: async () =>
        (
          await captureProcess(
            resolveAdbBinary(),
            [
              ...(device === DEFAULT_ADB_DEVICE ? [] : ['-s', device]),
              'shell',
              'ps',
              '-A',
              '-o',
              'PID,S,ARGS',
            ],
            { timeoutMs: 10_000 }
          )
        ).stdout,
    })
}

/**
 * Delete the JUnit report a Maestro invocation is about to write.
 *
 * @param {string[]} args Maestro arguments, with the report after `--output`
 * @returns {void}
 */
const removeMaestroReport = (args) => {
  const index = args.indexOf('--output')
  const reportPath = index >= 0 ? args[index + 1] : undefined
  if (!reportPath) return
  // Every same-named report under the artifact tree, not just this path: a
  // missing report is looked up by basename (`resolveReportPath`), so a nested
  // stale one could otherwise judge a killed attempt (R29).
  removeReportEverywhere(
    path.resolve(projectRoot, MAESTRO_ARTIFACT_DIR),
    path.resolve(projectRoot, reportPath)
  )
}

/**
 * Run the flows that cannot be sharded, one at a time on the first device.
 *
 * @param {string[]} serialFlows
 * @param {{ platform: 'android' | 'ios' }} target
 * @param {NodeJS.ProcessEnv} maestroEnv
 * @param {string[]} flowFailures collected in place
 * @returns {Promise<void>}
 */
const runUserScopedFlows = async (
  serialFlows,
  target,
  maestroEnv,
  flowFailures,
  identity
) => {
  for (const flowPath of serialFlows) {
    const refusal = flowRefusals.get(flowPath)
    if (refusal) {
      failFlowWithCause(flowPath, refusal, flowFailures)
      continue
    }
    let driverArgs
    try {
      driverArgs = await maestroDriverReuse.argsFor(target.platform, SHARD_DEVICE_IDS[0])
    } catch (error) {
      failFlowWithCause(flowPath, error.message, flowFailures)
      continue
    }
    const doubleWatch = await watchWeatherDouble(flowPath)
    if (doubleWatch?.cause) {
      failFlowWithCause(flowPath, doubleWatch.cause, flowFailures)
      continue
    }
    const serialArgs = [
      '--platform',
      target.platform,
      '--udid',
      SHARD_DEVICE_IDS[0],
      'test',
      ...buildMaestroFlowEnvArgs(),
    ]
    if (WRITE_ARTIFACTS) {
      serialArgs.push(
        '--format',
        'junit',
        '--output',
        getFlowReportPath(flowPath),
        '--test-output-dir',
        MAESTRO_ARTIFACT_DIR,
        '--debug-output',
        MAESTRO_ARTIFACT_DIR
      )
    }
    serialArgs.push(maestroFlowPath(flowPath, target.platform))

    log(`Running user-scoped flow on ${SHARD_DEVICE_IDS[0]}: ${flowPath}`)
    const flowStartedAt = Date.now()
    let maestroExitError
    try {
      await runMaestroCommandWithWatchdogRetry(
        withTestOptions(serialArgs, driverArgs),
        {
          env: maestroEnv,
          logFile: WRITE_ARTIFACTS ? getFlowLogPath(flowPath) : undefined,
          timeoutMs: flowTimeoutMs(flowPath),
        },
        flowPath,
        identity
          ? () => resetMobileE2EPerFlowState(identity, flowPath)
          : () => Promise.resolve(),
        launchStallCheckFor(flowPath, target.platform, SHARD_DEVICE_IDS[0])
      )
    } catch (error) {
      maestroExitError = error
    }
    maestroDriverReuse.recordInvocation(target.platform, SHARD_DEVICE_IDS[0])
    const restoreCause = await restoreMobileE2EStateOrCause(identity, flowPath, {
      passed: !maestroExitError,
    })
    const doubleCause = await doubleWatch?.verify?.()
    // Review (CodeRabbit, PR 344): an exit 0 is not a pass on its own. The flow's JUnit report
    // must record it passed, the same rule as the single-device and sharded paths.
    recordSingleFlowOutcome(
      flowPath,
      maestroExitError,
      flowFailures,
      flowStartedAt,
      target.platform,
      SHARD_DEVICE_IDS[0]
    )
    for (const cause of [doubleCause, restoreCause]) {
      if (cause)
        failFlowWithCause(flowPath, cause, flowFailures, { startedAtMs: flowStartedAt })
    }
    failPinnedCenterScrolls(flowPath, flowStartedAt, flowFailures)
  }
}

/**
 * Build the Maestro invocation for one flow on the single-device path.
 *
 * @param {string} flowPath
 * @param {{ platform: 'android' | 'ios' }} target
 * @param {string} [serial] the Android device, when not the run's current one
 * @returns {{ maestroArgs: string[], maestroLogFile: string | undefined }}
 */
const buildSingleFlowMaestroArgs = (flowPath, target, serial = androidSerial) => {
  const maestroArgs = []
  let maestroLogFile
  if (process.env.MAESTRO_CLOUD_API_KEY && process.env.MAESTRO_CLOUD_WORKSPACE) {
    maestroArgs.push(
      'cloud',
      '--workspace',
      process.env.MAESTRO_CLOUD_WORKSPACE,
      '--apiKey',
      process.env.MAESTRO_CLOUD_API_KEY,
      'test',
      flowPath
    )
  } else {
    maestroArgs.push('--platform', target.platform)
    if (target.platform === 'ios' && iosSimulatorUdid !== 'booted') {
      // Without this, concurrent shards all drive whichever simulator
      // Maestro picks first.
      maestroArgs.push('--udid', iosSimulatorUdid)
    }
    if (target.platform === 'android' && serial) {
      // The same for a chosen emulator: with a second one attached, Maestro
      // would otherwise drive whichever it lists first, not the one every adb
      // step of this run acted on.
      maestroArgs.push('--udid', serial)
    }
    maestroArgs.push('test')
    maestroArgs.push(...buildMaestroFlowEnvArgs())
    if (WRITE_ARTIFACTS) {
      fs.mkdirSync(path.resolve(projectRoot, MAESTRO_ARTIFACT_DIR), {
        recursive: true,
      })
      maestroLogFile = getFlowLogPath(flowPath)
      maestroArgs.push(
        '--format',
        'junit',
        '--output',
        getFlowReportPath(flowPath),
        '--test-output-dir',
        MAESTRO_ARTIFACT_DIR,
        '--debug-output',
        MAESTRO_ARTIFACT_DIR
      )
    }
    maestroArgs.push(maestroFlowPath(flowPath, target.platform))
  }

  return { maestroArgs, maestroLogFile }
}

/**
 * Turn one flow's own JUnit report into a pass/fail line and a collected failure.
 *
 * The report is the evidence on this path too, not just the sharded one.
 *
 * This used to take the exit code as the whole answer, which is the opposite of
 * what the sharded path does and the weaker of the two -- and it is the path CI
 * runs on Android, so the stricter rule was being applied only where it was
 * least needed. The rule is the same in both places now: a flow that the report
 * records as failed or skipped fails the run, a flow the report never mentions
 * fails the run, and a non-zero exit can only ADD a failure the report could not
 * describe, never clear one.
 *
 * @param {string} flowPath
 * @param {Error | undefined} maestroExitError
 * @param {string[]} flowFailures collected in place
 * @param {number} [startedAtMs] when the flow's first attempt began
 * @param {string} [platform] the platform the flow ran on
 * @param {string} [serial] the Android device it ran on
 * @returns {void}
 */
const recordSingleFlowOutcome = (
  flowPath,
  maestroExitError,
  flowFailures,
  startedAtMs,
  platform,
  serial = androidSerial
) => {
  const failuresBefore = flowFailures.length
  recordFlowOutcome(flowPath, maestroExitError, flowFailures, startedAtMs)
  if (flowFailures.length > failuresBefore && platform === 'android')
    captureAndroidWindowStack(flowPath, serial, startedAtMs)
}

/**
 * Save the Android window stack, device log, process list, Expo Go process id and Metro's output
 * next to a failed flow's artifacts (androidFailureCaptures).
 *
 * Expo Go sometimes dims the whole screen for a developer sheet that never
 * draws (CI runs 38934394685 and 38959860317). The dimming window is not in the
 * accessibility hierarchy Maestro records, so the screenshot and hierarchy
 * cannot say what it is. `dumpsys window windows` lists every window with its
 * owner, type and flags, which can. The device log can carry app output, like
 * the `device-logcat.txt` Maestro itself saves for a finished flow; CI's
 * artifact secret scan runs over all of it before upload.
 *
 * CI run 43919975098 left only Expo Go's system splash and no Expo Go process, and the log
 * tail of 4000 lines covered the last 36 s. The device log now runs from the flow's start,
 * `pidof` says whether Expo Go is alive, and Metro's lines over the flow say whether it ever
 * asked for the bundle.
 *
 * @param {string} flowPath
 * @param {string} [serial] the device to capture, the run's current one by default
 * @param {number} [startedAtMs] when the flow's first attempt began
 * @returns {void}
 */
const captureAndroidWindowStack = (flowPath, serial = androidSerial, startedAtMs) => {
  if (!WRITE_ARTIFACTS || IOS_UDIDS.length > 0) return
  // Story 1.2b R28: a flow killed at its watchdog leaves no Maestro debug
  // output, so the device side of the stall is captured here too. In CI job
  // 120347100806 `community-feed.yaml` sat in Maestro's `pm clear` for both
  // attempts while the next flow's clear took 1.6 s, and nothing recorded what
  // the device was doing. The log and the process list (a blocked
  // `pm clear` is still running there after Maestro is killed) say.
  const artifact = (suffix) =>
    path.join(MAESTRO_ARTIFACT_DIR, `${getFlowName(flowPath)}-${suffix}.txt`)
  for (const { suffix, args, label, describe } of androidFailureCaptures(startedAtMs)) {
    const result = spawnSync(resolveAdbBinary(), args, {
      encoding: 'utf8',
      timeout: 15_000,
      maxBuffer: 64 * 1024 * 1024,
      env: serial ? { ...process.env, ANDROID_SERIAL: serial } : process.env,
    })
    const text = describe(result)
    if (text === null) {
      log(`Could not capture the Android ${label} for ${flowPath}`)
      continue
    }
    // A write error is logged, never thrown: it must not stop the remaining
    // flows or replace the failure it documents (R29).
    saveDiagnostic(artifact(suffix), text, log, `the Android ${label} for ${flowPath}`)
  }
  if (Number.isFinite(startedAtMs))
    saveDiagnostic(
      artifact('metro'),
      metroOutputSince(metroLog, startedAtMs),
      log,
      `Metro's output for ${flowPath}`
    )
}

/**
 * The last command Maestro started for a flow, from its newest debug log.
 *
 * @param {string} flowPath
 * @param {number} [startedAtMs] ignore logs older than the flow's first attempt
 * @returns {string | undefined}
 */
const lastMaestroCommandFor = (flowPath, startedAtMs) => {
  try {
    // Only this flow's own run: an older log would name another run's step (R29).
    const logFile = newestFlowDebugLog(MAESTRO_ARTIFACT_DIR, flowTitleFor(flowPath), {
      sinceMs: startedAtMs,
    })
    return logFile
      ? lastStartedMaestroCommand(fs.readFileSync(logFile, 'utf8'))
      : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether the flow's own JUnit report was written: Maestro finished the flow. Every
 * attempt deletes the report first (R28), so a report here is this run's.
 *
 * @param {string} flowPath
 * @returns {boolean}
 */
const flowReportWritten = (flowPath) =>
  readSuiteReport(
    resolveReportPath(getFlowReportPath(flowPath)) ?? getFlowReportPath(flowPath)
  ).unreadable === null

/**
 * Every flow title a suite report described.
 *
 * @param {{ passed: string[], failed: string[], skipped: string[] }} report
 * @returns {Set<string>}
 */
const reportedNames = (report) =>
  new Set([...report.passed, ...report.failed, ...report.skipped])

/**
 * Fails a flow whose debug log shows a `scrollUntilVisible` step that kept swiping an
 * element fully visible at the same bounds: `centerElement` set on an element pinned to a
 * scroll edge. Those swipes passed unnoticed until one slow emulator pushed the step past
 * its timeout (CI run 44068684535, guest-preview.yaml); see
 * scripts/lib/maestro-pinned-center.mjs. Needs the debug output `--artifacts` writes. A
 * flow Maestro finished without a debug log the guard can find fails too, so the guard
 * never passes a flow it did not read.
 *
 * The iOS sharded path passes its suite report: that report names flows by title, so the
 * flow finished when its title is in the report, and a cause joins the title's entry.
 *
 * @param {string} flowPath
 * @param {number} startedAtMs when the flow's first attempt began
 * @param {string[]} flowFailures collected in place
 * @param {{ suiteReport?: { passed: string[], failed: string[], skipped: string[] } }} [options]
 * @returns {void}
 */
const failPinnedCenterScrolls = (
  flowPath,
  startedAtMs,
  flowFailures,
  { suiteReport } = {}
) => {
  if (!WRITE_ARTIFACTS) return
  let reportedAs
  let causes
  try {
    const flowTitle = flowTitleFor(flowPath)
    reportedAs = suiteReport ? flowTitle : undefined
    // Only this flow's own run, as in lastMaestroCommandFor (R29).
    causes = pinnedCenterScrollCauses({
      debugRoot: MAESTRO_ARTIFACT_DIR,
      flowTitle,
      startedAtMs,
      finished: suiteReport
        ? reportedNames(suiteReport).has(flowTitle)
        : flowReportWritten(flowPath),
    })
  } catch (error) {
    causes = [
      `pinned-center check could not read the Maestro debug log (${error.message})`,
    ]
  }
  for (const cause of causes)
    failFlowWithCause(flowPath, cause, flowFailures, {
      reportedAs,
      startedAtMs: suiteReport ? undefined : startedAtMs,
    })
}

/**
 * @param {string} flowPath
 * @param {Error | undefined} maestroExitError
 * @param {string[]} flowFailures collected in place
 * @param {number} [startedAtMs] when the flow's first attempt began
 * @returns {void}
 */
const recordFlowOutcome = (flowPath, maestroExitError, flowFailures, startedAtMs) => {
  if (WRITE_ARTIFACTS) {
    const resolvedReportPath =
      resolveReportPath(getFlowReportPath(flowPath)) ?? getFlowReportPath(flowPath)
    const report = readSuiteReport(resolvedReportPath)
    if (report.unreadable) {
      // A watchdog kill leaves no report; the kill is the failure (R28).
      const failure = describeMissingReport(
        flowPath,
        report.unreadable,
        maestroExitError,
        lastMaestroCommandFor(flowPath, startedAtMs)
      )
      flowFailures.push(failure)
      log(`FAIL ${failure}`)
    } else if (report.failed.length > 0) {
      flowFailures.push(flowPath)
      log(`FAIL ${flowPath} (${report.failed.join(', ')})`)
    } else if (report.skipped.length > 0) {
      flowFailures.push(`${flowPath} (skipped, asserted nothing)`)
      log(`FAIL ${flowPath} was skipped and asserted nothing`)
    } else if (report.passed.length === 0) {
      flowFailures.push(`${flowPath} (absent from its own JUnit report)`)
      log(`FAIL ${flowPath} did not appear in its JUnit report`)
    } else if (maestroExitError) {
      flowFailures.push(
        `${flowPath} (Maestro exited non-zero with no failure in the report: ${maestroExitError.message})`
      )
      log(`FAIL ${flowPath} (non-zero exit, clean report)`)
    } else {
      flowPasses.add(flowPath)
      log(`PASS ${flowPath}`)
    }
  } else if (maestroExitError) {
    flowFailures.push(flowPath)
    log(`FAIL ${flowPath} (${maestroExitError.message})`)
  } else {
    flowPasses.add(flowPath)
    log(`PASS ${flowPath}`)
  }
}

/**
 * Run every flow one at a time on the single-device path.
 *
 * @param {{ platform: 'android' | 'ios' }} target
 * @param {NodeJS.ProcessEnv} maestroEnv
 * @param {{ accessToken: string, userId: string } | undefined} mobileIdentity
 * @param {string[]} flowFailures collected in place
 * @returns {Promise<void>}
 */
const runFlowsSerially = async (target, maestroEnv, mobileIdentity, flowFailures) => {
  for (const flowPath of flowsToRun) {
    const refusal = flowRefusals.get(flowPath)
    if (refusal) {
      failFlowWithCause(flowPath, refusal, flowFailures)
      continue
    }
    // Maestro Cloud runs on its own devices; only a local device reuses the driver.
    const cloud = Boolean(
      process.env.MAESTRO_CLOUD_API_KEY && process.env.MAESTRO_CLOUD_WORKSPACE
    )
    let driverArgs = []
    if (!cloud) {
      try {
        driverArgs = await maestroDriverReuse.argsFor(
          target.platform,
          androidSerial || DEFAULT_ADB_DEVICE
        )
      } catch (error) {
        failFlowWithCause(flowPath, error.message, flowFailures)
        continue
      }
    }
    const doubleWatch = await watchWeatherDouble(flowPath)
    if (doubleWatch?.cause) {
      failFlowWithCause(flowPath, doubleWatch.cause, flowFailures)
      continue
    }
    const built = buildSingleFlowMaestroArgs(flowPath, target)
    const maestroArgs = withTestOptions(built.maestroArgs, driverArgs)
    const { maestroLogFile } = built
    const conversion = beginGuestConversion(flowPath, target, maestroEnv, maestroArgs)

    log(`Running Maestro flow (${maestroArgs.join(' ')})`)
    const flowStartedAt = Date.now()
    let maestroExitError
    try {
      await runMaestroCommandWithWatchdogRetry(
        maestroArgs,
        {
          env: maestroEnv,
          logFile: maestroLogFile,
          timeoutMs: flowTimeoutMs(flowPath),
        },
        flowPath,
        async () => {
          // Review F4: the attempt that stalled may have signed its address up already.
          conversion?.beforeAttempt()
          if (mobileIdentity) await resetMobileE2EPerFlowState(mobileIdentity, flowPath)
        },
        launchStallCheckFor(
          flowPath,
          target.platform,
          androidSerial || DEFAULT_ADB_DEVICE
        )
      )
    } catch (error) {
      maestroExitError = error
    }
    if (!cloud)
      maestroDriverReuse.recordInvocation(
        target.platform,
        androidSerial || DEFAULT_ADB_DEVICE
      )
    const restoreCause = await restoreMobileE2EStateOrCause(mobileIdentity, flowPath, {
      passed: !maestroExitError,
    })
    const doubleCause = await doubleWatch?.verify?.()

    recordSingleFlowOutcome(
      flowPath,
      maestroExitError,
      flowFailures,
      flowStartedAt,
      target.platform
    )
    const conversionCause = await conversion?.finish(flowPasses.has(flowPath))
    for (const cause of [doubleCause, restoreCause, conversionCause]) {
      if (cause)
        failFlowWithCause(flowPath, cause, flowFailures, { startedAtMs: flowStartedAt })
    }
    failPinnedCenterScrolls(flowPath, flowStartedAt, flowFailures)
  }
}

/**
 * Flows that depend on a value seeded for one specific user cannot be
 * sharded: Maestro passes one set of `-e` values to every device, so
 * `WEATHER_ALERT_ID`, `GARMENT_A_ID`/`GARMENT_B_ID`, `CAPSULE_ID` and
 * `REPLACEMENT_GARMENT_ID` can only ever match the user of one of them. Every
 * flow here runs on the first device after the sharded pass instead of being
 * weakened to suit the split.
 *
 * Found by grepping `maestro/*.yaml` for `${CAPSULE_ID}` /
 * `${GARMENT_A_ID}` / `${GARMENT_B_ID}` / `${REPLACEMENT_GARMENT_ID}` /
 * `${WEATHER_ALERT_ID}` -- keep that grep in sync with this list when a new
 * flow starts asserting on one of those ids. `garment-capsule-repair-flow`
 * shipped this same dependency without landing here, and only failed when
 * `npm run test:mobile:e2e:android`'s local 4-way shard happened to place it
 * on a device whose seeded user didn't own `CAPSULE_ID`
 * (`Element not found: Id matching regex: edit-capsule-button-<other user's
 * capsule>`); `garment-capsule-create-flow` has the identical shape
 * (`GARMENT_A_ID`/`GARMENT_B_ID`) and simply had not drawn the wrong device
 * yet.
 */
const USER_SCOPED_FLOWS = [
  'maestro/deep-link-handling.yaml',
  'maestro/garment-capsule-create-flow.yaml',
  'maestro/garment-capsule-repair-flow.yaml',
  // Story 1.2b: removes and restores the member's saved locations around
  // itself, which only the per-flow hooks of a serial run can do safely.
  LOCATION_CAPTURE_FLOW,
  // Production follow-up (2026-11-19): same saved-location hooks as location capture.
  USE_MY_LOCATION_FLOW,
  // Story 6.4: replies to a long root seeded and removed by its per-flow
  // hooks, which only a serial run calls.
  COMMUNITY_COMMENTS_FLOW,
  EXPO_GO_FACE_COVER_FLOW,
  // Story 7.6: deletes the dress its per-flow hook seeds, and the after hook
  // proves the DELETE landed; only a serial run calls those hooks.
  GARMENT_DELETE_FLOW,
  // Story 8.8: every flow with state hooks (scripts/lib/mobile-e2e-flow-state.mjs), the
  // premium theme pair included: the gallery's hooks entitle the first device's member for
  // that flow only, and the locked flow then runs as the same member after they removed it.
  ...FLOW_STATE_HOOKED_FLOWS,
]

/**
 * Run the suite across every shard device: the shardable flows in one Maestro
 * invocation, then the user-scoped ones on the first device.
 *
 * @param {{ platform: 'android' | 'ios' }} target
 * @param {NodeJS.ProcessEnv} maestroEnv
 * @param {{ accessToken: string, userId: string }[]} mobileIdentities
 * @param {string[]} flowFailures collected in place
 * @returns {Promise<void>}
 */
const runParallelSuite = async (target, maestroEnv, mobileIdentities, flowFailures) => {
  const { sharded: shardedFlows, serial: serialFlows } = partitionParallelSuiteFlows(
    flowsToRun,
    USER_SCOPED_FLOWS
  )

  for (const identity of mobileIdentities) {
    await resetMobileE2EPerFlowState(identity)
  }

  if (shardedFlows.length > 0) {
    await runShardedFlows(shardedFlows, target, maestroEnv, flowFailures)
  }

  // The first shard device runs these; its identity is the first one created.
  await runUserScopedFlows(
    serialFlows,
    target,
    maestroEnv,
    flowFailures,
    mobileIdentities[0]
  )
}

/**
 * The Metro addresses this run may wait on. A signed-out run, and a member run that provisions
 * its own member (scripts/lib/expo-server-reuse.mjs), wait only on the Metro they start: the env
 * override and 8081 fallbacks could answer from a server left running with another bundle, and
 * a server already on their own port refuses the run.
 *
 * @param {'android' | 'ios'} platform
 * @param {number} metroPort
 */
const runPortPairs = async (platform, metroPort) => {
  const { ownPortOnly } = expoServerReusePolicy({
    signedOut: SIGNED_OUT,
    startServer: START_SERVER,
    provisionsIdentity: PROVISIONS_MOBILE_IDENTITY,
  })
  if (ownPortOnly && !(await isPortFree(metroPort)))
    throw new Error(
      `Metro port ${metroPort} is held by another server, and this run needs a Metro of its own (its bundle bakes this run's member token). Stop that server or set MOBILE_E2E_METRO_PORT to a free port.`
    )
  return buildPortPairs(platform, metroPort).filter(
    (pair) => !ownPortOnly || pair.health === `http://127.0.0.1:${metroPort}`
  )
}

/**
 * Decide whether this run has to start Expo at all, reusing a dev server that
 * is already serving one of the candidate pairs.
 *
 * @param {{ app: string, health: string }[]} portPairs
 * @returns {Promise<{ resolvedPair: { app: string, health: string } | undefined, startServer: boolean }>}
 */
const resolveExpoServerReuse = async (portPairs) => {
  let resolvedPair
  let startServer = START_SERVER
  // A running dev server's env is unknowable from here, and a member one bakes
  // a token in, so a signed-out run, and a member run that provisions its own member
  // (scripts/lib/expo-server-reuse.mjs), always start their own.
  const policy = expoServerReusePolicy({
    signedOut: SIGNED_OUT,
    startServer,
    provisionsIdentity: PROVISIONS_MOBILE_IDENTITY,
  })
  if (SIGNED_OUT) {
    return { resolvedPair, startServer }
  }

  if (policy.mayReuseRunning) {
    const runningPair = await findRunningExpoServer(portPairs)
    if (runningPair) {
      resolvedPair = runningPair
      startServer = false
    }
  }

  return { resolvedPair, startServer }
}

/**
 * Make sure an Expo dev server is serving, and hand back the app/health pair
 * the rest of the run is built from.
 *
 * @param {object} options
 * @param {boolean} options.startServer
 * @param {{ app: string, health: string } | undefined} options.resolvedPair
 * @param {{ app: string, health: string }[]} options.portPairs
 * @param {'android' | 'ios'} options.platform
 * @param {number} options.metroPort
 * @param {{ serverProcess?: import('node:child_process').ChildProcess }} options.children records the spawned server so the caller can stop it
 * @returns {Promise<{ app: string, health: string }>}
 */
const ensureExpoServerPair = async ({
  startServer,
  resolvedPair,
  portPairs,
  platform,
  metroPort,
  children,
}) => {
  let pair = resolvedPair

  if (startServer) {
    children.serverProcess = startExpoDevServer(platform, metroPort)
    pair = await waitForExpoDevServer(portPairs, platform)
    if (!pair) {
      throw new Error(
        `Expo dev server never became healthy. Tried: ${portPairs.map((p) => p.health).join(', ')}`
      )
    }
  } else {
    log('Skipping Expo dev server start (MOBILE_E2E_SKIP_SERVER=1)')
    pair = portPairs[0]
    if (!pair) {
      throw new Error(
        'No MOBILE_E2E_APP_URL / MOBILE_E2E_HEALTH_URL provided while server skip is enabled'
      )
    }
  }

  if (!pair) {
    pair = portPairs[0]
    if (!pair) {
      throw new Error('Unable to resolve Expo dev server port configuration')
    }
  }

  return pair
}

/**
 * Wait until Expo Go is actually usable on the target, then warm the bundle.
 *
 * When Expo CLI has to install Expo Go on iOS, Metro can be healthy before
 * the app is ready. Poll briefly so Maestro does not race the install.
 *
 * @param {{ platform: 'android' | 'ios', expoGoReady: boolean }} target
 * @param {string} healthUrl
 * @returns {Promise<void>}
 */
const awaitExpoGoAndWarmBundle = async (target, healthUrl) => {
  const iosExpoGoReady =
    target.platform !== 'ios' ||
    (await waitForCondition(
      async () => (await getInstalledExpoGoVersionOnIos()) !== null,
      target.expoGoReady ? 10_000 : 90_000,
      2_000
    ))

  await warmMetroBundle(healthUrl, target.platform)

  if (!iosExpoGoReady) {
    throw new Error(
      'Expo Go is still unavailable on the booted iOS simulator after starting Expo. Verify the simulator is healthy, then rerun `npm run test:mobile:e2e:ios`.'
    )
  }
}

/**
 * Delete the fixture users this run created and stop everything it started.
 *
 * @param {string} apiSetupBaseUrl
 * @param {{ accessToken: string, userId: string }[]} mobileIdentities
 * @param {{ apiProcess?: import('node:child_process').ChildProcess, workerProcess?: import('node:child_process').ChildProcess, serverProcess?: import('node:child_process').ChildProcess }} children
 * @returns {Promise<void>}
 */
const cleanupMobileRun = async (apiSetupBaseUrl, mobileIdentities, children) => {
  // Before the API stops: app user cleanup lists garments through it.
  if (SIGNED_OUT) await cleanupGuestConversionAccounts(apiSetupBaseUrl)
  for (const identity of mobileIdentities) {
    log('Cleaning authenticated mobile E2E fixture')
    try {
      await cleanupMobileE2EIdentity(apiSetupBaseUrl, identity)
    } catch (cleanupError) {
      console.error('[maestro:runner] Failed to clean mobile E2E fixture')
      console.error(cleanupError)
    }
  }
  const processCleanup = [
    [children.serverProcess, 'Expo dev server'],
    [children.workerProcess, 'Wardrobe worker'],
    [children.apiProcess, 'Local API'],
  ].filter(([child]) => Boolean(child))
  const processCleanupResults = await Promise.allSettled(
    processCleanup.map(([child, label]) => {
      log(`Stopping ${label}`)
      return stopManagedProcess(child, label)
    })
  )
  for (const result of processCleanupResults) {
    if (result.status === 'rejected') {
      console.error('[maestro:runner] Failed to stop managed process')
      console.error(result.reason)
    }
  }
}

/**
 * Stop the iOS drivers an earlier run of this checkout left behind and refuse to
 * start while another process holds the driver port.
 *
 * @returns {Promise<void>}
 */
const reclaimOwnedIosDriverPort = async () => {
  if (!isMac) return
  await reclaimIosDriverPort({ pidfile: iosDriverPidfile(projectRoot) })
}

/**
 * End-to-end runner for the mobile smoke flow.
 *
 * High-level order:
 * 1) choose a Metro port,
 * 2) resolve a mobile target,
 * 3) start or reuse the local API and create an authenticated fixture,
 * 4) start or reuse Expo,
 * 5) wait until Expo Go is actually usable,
 * 6) run Maestro,
 * 7) stop local processes on the way out.
 *
 * @returns {Promise<void>}
 */
const run = async () => {
  await reclaimOwnedIosDriverPort()
  assertTestDiskSpace(projectRoot)
  const metroPort = await chooseMetroPort()
  process.env.MOBILE_E2E_METRO_PORT = String(metroPort)
  const target = await ensureMaestroTarget()
  assertAuthModePlatform(AUTH_MODE, target.platform, PARALLEL_DEVICES)
  log(`Maestro auth mode: ${AUTH_MODE} (${flowsToRun.length} flow(s))`)

  // Decide how Android addresses this machine BEFORE anything is derived from
  // it. `mobileApiBaseUrl` below is baked into the bundle as
  // EXPO_PUBLIC_API_BASE_URL, so resolving the host later would leave the app
  // loading over one route while every API call went out over another: with the
  // host switched to 10.0.2.2 and the API still on 127.0.0.1:4000, the device
  // would be calling itself. The probe opens its own throwaway listener rather
  // than fetching Metro, so it does not need the dev server to be up and can
  // run this early.
  if (target.platform === 'android') {
    await forEachAndroidDevice(suppressAndroidErrorDialogs)
    await forEachAndroidDevice(growAndroidLogBuffers)
    await forEachAndroidDevice(quietAndroidKeyboard)
    await forEachAndroidDevice(disableAndroidAnimations)
  }

  if (target.platform === 'android' && !process.env.MOBILE_E2E_ANDROID_HOST) {
    // Every emulator needs its own mapping: `adb reverse` is per device, so on a
    // sharded run mapping only the first one leaves the other three with no
    // route to Metro at all.
    await forEachAndroidDevice(() => reverseAndroidPorts(androidHostPorts(metroPort)))

    await resolveAndroidHostRoute(metroPort)
  }

  /**
   * Feature flags this suite asserts on come from the seeded database, not from
   * PostHog.
   *
   * A suite that asserts on flag-gated behaviour must not depend on a live
   * remote service evaluating a rollout for a user the run created seconds
   * earlier. `PostHogService` already treats a missing key as "remote answer
   * unavailable" rather than throwing, and `getFeatureFlag` then falls back to
   * the database cache, so clearing the key makes the seeded row authoritative
   * for the whole run. Verified not to disturb the flags the suite does rely on:
   * `commerce_affiliate_enabled` and `commerce_subscription_enabled` both still
   * read `true` after a run, and `commerce-affiliate` passes.
   *
   * Recorded honestly: this was introduced while chasing `premium-subscription`,
   * on the theory that a remote `false` was the cause. That theory was wrong.
   * The API was later queried directly and answers `purchasesEnabled: true`;
   * the flow was failing because its assertions required elements that render
   * below the fold. This is kept because removing a remote dependency from an
   * E2E run is right on its own terms, not because it fixed anything.
   *
   * This does not disable mobile analytics. `maestro/analytics.yaml` asserts on
   * the client's own diagnostics channel (`MOBILE_ANALYTICS_DIAGNOSTICS`), which
   * is unrelated to the API's flag provider.
   */
  const deterministicFlagEnv = { POSTHOG_API_KEY: '' }

  const apiHealthUrl = 'http://127.0.0.1:4000/api/health'
  const apiSetupBaseUrl = 'http://127.0.0.1:4000'
  const mobileApiBaseUrl = getLocalApiUrl(target.platform)
  /**
   * The child processes this run may start.
   *
   * One object rather than three `let` bindings so a helper can record a child
   * the moment it is spawned, before the step that waits for it can throw, and
   * the cleanup below still finds it.
   *
   * @type {{ apiProcess?: import('node:child_process').ChildProcess, workerProcess?: import('node:child_process').ChildProcess, serverProcess?: import('node:child_process').ChildProcess }}
   */
  const children = {}
  // Before the API starts: it verifies the guest's real Supabase session.
  await prepareSignedOutStack(target.platform)
  let mobileIdentity
  /** @type {{ accessToken: string, userId: string }[]} */
  const mobileIdentities = []

  try {
    if (process.env.MOBILE_E2E_SKIP_API !== '1') {
      await startOrReuseLocalApi(children, {
        apiHealthUrl,
        deterministicFlagEnv,
      })
      mobileIdentity = await provisionMobileFixture(
        apiSetupBaseUrl,
        mobileApiBaseUrl,
        mobileIdentities
      )
    } else if (!process.env.EXPO_PUBLIC_API_BASE_URL) {
      throw new Error(
        'MOBILE_E2E_SKIP_API=1 requires EXPO_PUBLIC_API_BASE_URL and an externally managed test identity.'
      )
    } else {
      // The external API is held to the same proof, through the address the
      // device uses; the emulator's alias for this machine is loopback here.
      const externalApi = process.env.EXPO_PUBLIC_API_BASE_URL.replace(
        '//10.0.2.2',
        '//127.0.0.1'
      )
      await guardWeatherDoubleFlows(externalApi, process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN)
      await guardClosetImportFlow(externalApi, process.env.EXPO_PUBLIC_E2E_ACCESS_TOKEN)
    }
  } catch (error) {
    await stopManagedProcess(children.workerProcess, 'Wardrobe worker')
    await stopManagedProcess(children.apiProcess, 'Local API')
    throw error
  }

  // Before any URL is handed to the device, give it a route to the host. Both
  // candidate Metro ports are mapped because the pair list below falls back
  // from the chosen port to 8081.
  if (target.platform === 'android') {
    await reverseAndroidPorts(androidHostPorts(metroPort))
  }

  const portPairs = await runPortPairs(target.platform, metroPort)
  const { resolvedPair: reusedPair, startServer } =
    await resolveExpoServerReuse(portPairs)

  let todayVisualFixtures = { close: () => Promise.resolve() }
  try {
    todayVisualFixtures = await prepareTodayVisualFixtures({
      platform: target.platform,
      mobileIdentity,
      apiSetupBaseUrl,
      startServer,
    })
    const resolvedPair = await ensureExpoServerPair({
      startServer,
      resolvedPair: reusedPair,
      portPairs,
      platform: target.platform,
      metroPort,
      children,
    })

    applyExpoUrlEnv(resolvedPair, target.appId)

    await awaitExpoGoAndWarmBundle(target, resolvedPair.health)

    // Story 1.2b R24: Android flows open deep links through this endpoint, which
    // launches Expo Go with its developer-menu onboarding off. See
    // scripts/lib/expo-go-link-endpoint.mjs. `MOBILE_E2E_EXPO_GO_ONBOARDING=show`
    // keeps Expo Go's default, for comparing the two.
    // R29: probe exactly the devices this run drives, and stop with a named
    // error if one of them is missing or not ready, never skip it silently.
    const androidDevices =
      target.platform === 'android'
        ? resolveProbeSerials(ANDROID_SERIALS, await adbDeviceStates(resolveAdbBinary()))
        : []
    // Story 1.2b R28: start no flow until each device's package manager answers
    // `pm clear` promptly. See scripts/lib/package-manager-readiness.mjs.
    for (const serial of androidDevices) {
      // eslint-disable-next-line no-await-in-loop -- one device at a time
      await waitForPackageManagerReady({
        runProbe: (signal) =>
          runAdb(
            resolveAdbBinary(),
            ['-s', serial, 'shell', 'pm', 'clear', target.appId],
            signal
          ),
        onUnreadyProbe: (attempt) =>
          captureSlowProbeState({
            adbBinary: resolveAdbBinary(),
            serial,
            artifactDir: path.resolve(projectRoot, MAESTRO_ARTIFACT_DIR),
            attempt,
            log,
          }),
        log: (message) => log(`[${serial}] ${message}`),
      })
    }
    // Story 6.7b R18: Android flows run from a copy that names Expo Go's
    // permissions, which spares Maestro its APK pull. See
    // scripts/lib/maestro-android-permissions.mjs.
    if (target.platform === 'android')
      androidFlowTree = await prepareAndroidFlows(target.appId, androidDevices)
    const expoGoLinks =
      target.platform === 'android'
        ? await startExpoGoLinkEndpoint({
            adbBinary: resolveAdbBinary(),
            devices: androidDevices,
            disableOnboarding: process.env.MOBILE_E2E_EXPO_GO_ONBOARDING !== 'show',
          })
        : undefined
    process.env.MAESTRO_EXPO_GO_OPEN_URL = expoGoLinks?.url ?? ''
    // Story CC-7.9: the shell snapshot flow flips Android dark mode and freezes the status bar
    // through this endpoint while the app stays open. See
    // scripts/lib/device-appearance-endpoint.mjs.
    const deviceAppearance = await startAppearanceEndpoint(
      target.platform,
      androidDevices
    )
    process.env.MAESTRO_APPEARANCE_URL = deviceAppearance.url

    const { maestroEnv, xcrunShimDir } = createMaestroEnv(target.platform)

    // A suite runner reports on every flow. Rejecting on the first failure hid
    // the state of the other seventeen and made a full pass take one boot per
    // flow, so failures are collected and rethrown as one summary at the end.
    const flowFailures = []
    flowPasses.clear()

    /**
     * @param {string[]} failures
     * @returns {void}
     */
    const finishSuite = (failures) => {
      /*
       * COUNTED, NOT SUBTRACTED. This used to report
       * `flowsToRun.length - failures.length`, which is a number nobody
       * measured: a `failures` entry can describe something other than one
       * flow (the missing-flow guard pushes a single entry covering N flows),
       * so the subtraction drifts from reality in both directions. One local
       * run printed "14/21 flows passed" while the JUnit report described 17
       * cases with 3 failures.
       *
       * `flowPasses` is incremented once per flow that actually passed, so the
       * line now states something that was observed. The two counts are printed
       * together when they disagree, because a discrepancy is itself a finding:
       * it means flows neither passed nor produced a recorded failure.
       */
      const accounted = flowPasses.size + failures.length
      log(`Maestro suite: ${flowPasses.size}/${flowsToRun.length} flows passed`)
      if (accounted !== flowsToRun.length) {
        log(
          `Maestro suite: ${flowsToRun.length - accounted} flow(s) neither passed nor ` +
            `recorded a failure (passed ${flowPasses.size}, failures ${failures.length}, ` +
            `ran ${flowsToRun.length})`
        )
      }
      if (failures.length > 0) {
        throw new Error(
          `${failures.length} Maestro flow(s) failed:\n  ${failures.join('\n  ')}`
        )
      }
    }

    try {
      if (PARALLEL_DEVICES) {
        await runParallelSuite(target, maestroEnv, mobileIdentities, flowFailures)
        return await finishSuite(flowFailures)
      }

      await runFlowsSerially(target, maestroEnv, mobileIdentity, flowFailures)
    } finally {
      await expoGoLinks?.close()
      await deviceAppearance.close()
      if (xcrunShimDir) {
        fs.rmSync(xcrunShimDir, { recursive: true, force: true })
      }
    }

    finishSuite(flowFailures)
  } finally {
    await todayVisualFixtures.close()
    await cleanupMobileRun(apiSetupBaseUrl, mobileIdentities, children)
  }
}

run().catch((err) => {
  console.error('[maestro:runner] Failed to complete flow')
  console.error(err)
  process.exit(1)
})
