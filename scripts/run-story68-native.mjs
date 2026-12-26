#!/usr/bin/env node
// Story 6.8 Task 11 step 1 owner: run the native proof in `scripts/run-story68-native.mjs`
// Story 6.8 native harness. Every mutation is scoped to the explicitly owned runtime/device.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-100-finish-scheduled-share-card-verification
import { assertShareCardCacheEmpty } from './lib/share-card-cache.mjs'
import {
  assertNativeFaceCoverPixels,
  nativeFaceEncoderMetrics,
} from './lib/story101-native-face-cover.mjs'
import { runNativeFaceDetectorProbe } from './lib/story101-native-detector-probe.mjs'
import { talkbackFailureSummary } from './lib/story68-talkback-failure.mjs'
import {
  bundleBuilds,
  focusHolders,
  focusLatencies,
  talkBackVersion,
  talkbackEvidence,
} from './lib/story68-talkback-evidence.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { runAccountDeletionJourney } from './lib/native-account-deletion.mjs'
import {
  iosAppContainerReader,
  story68FocusObservationHandler,
} from './lib/story68-ios-focus-observation.mjs'
import {
  SAVED_CARDS_FILE,
  readSavedCards,
  releasePreviewLoaded,
  releaseSavedDigest,
} from './lib/story68-prepared-card.mjs'
import { HOLD_FILE } from './lib/story68-api-hold.mjs'
import { startWeatherProviderDouble } from './weather-provider-double.mjs'
import {
  closedShareCardAuditReport,
  readAuditResult,
  xcodebuildFailureReport,
} from './lib/share-card-audit-report.mjs'
import { summarizeNativeFlowFailure } from './lib/share-card-native-failure.mjs'
import {
  readAndroidReceiverReturnShape,
  recordNativeFlowDiagnostics,
} from './lib/share-card-native-diagnostics.mjs'
import { clearAuditScreens, exportAuditScreens } from './lib/share-card-audit-screens.mjs'
import {
  assertShareCardDialogStatusBar,
  proveShareCardDialogAppearance,
  proveShareCardParentAppearance,
} from './lib/share-card-system-bars.mjs'
import { withColdAndroidFontScale } from './lib/story68-cold-font-scale.mjs'
import { runReleaseLiveFontCommand } from './lib/story68-release-live-font-command.mjs'
import { summarizeNativeBuildFailure } from './lib/native-build-failure.mjs'
import { nativeFlowTimeoutMs } from './ci/native-ios-flow-budget.mjs'
import { metroServerArgs, metroServerEnv } from './lib/story68-metro-env.mjs'
import {
  recordIosCommandTimings,
  recordIosOpenerTapAttempts,
  openerTapOutcome,
  recordIosFlowProgress,
  captureIosTimeoutHierarchy,
  recordIosHostSample,
  scheduleIosInFlowSample,
  logSize,
} from './ci/native-ios-maestro-trace.mjs'
import { recordIosStackPop } from './ci/native-ios-stack-pop.mjs'
import { beginExpoGoProbe, readExpoGoVersion } from './ci/native-ios-expo-go-probe.mjs'
import {
  inMatrixSection,
  localesForShard,
  parseShard,
  shardPlanFor,
} from './ci/native-matrix-shards.mjs'
import {
  iosDriverGlobalArgs,
  iosDriverTestArgs,
  recordIosDriverFlow,
} from './ci/native-ios-maestro-driver.mjs'
import {
  assertIosReadDenied,
  nativeFlowRecovery,
  assertOwnedStory68AppReset,
  restoreAndroidReverse,
  androidReversePorts,
  withNativeTransport,
  assertOwnedStory68EmulatorPort,
} from './lib/story68-native-safety.mjs'
import { assertStory68DiskSpace } from './lib/test-disk-space.mjs'
import {
  IOS_DERIVED_DATA,
  IOS_POD_INSTALL,
  runPodInstallWithRetry,
  MOBILE_DIRECTORY,
  buildSelection,
  nativeBuildCommand,
  nativeBuildEnv,
  nativeProjectDirectory,
  prebuildArgs,
  prebuildEnv,
} from './lib/story68-native-build.mjs'
import { assertNativeProbeMode } from './lib/text-layout-probe-mode.mjs'
import { MAESTRO_BIN } from './maestro-version.mjs'
import { STORY68_AUTH_PROXY_PORT } from './lib/story68-public-build-env.mjs'
import {
  IOS_RETRYABLE_DENIAL_EVIDENCE,
  osSettingsForeground,
} from './lib/story68-native-evidence-schema.mjs'
import { spawnIosFlow, recordIosFlowTiming } from './ci/native-ios-flow-deadline.mjs'
import {
  prepareWorkletsStaging,
  verifyWorkletsStaging,
} from './lib/story68-worklets-staging.mjs'
import {
  DRIVER_HOST_PORT_ARG,
  MAESTRO_ANDROID_DRIVER_PORT,
} from './lib/maestro-android-driver-session.mjs'
import {
  apiPrepareRequestClock,
  assertRapidWatermarkRuntime,
  rapidWatermarkRequests,
  withRapidWatermarkLock,
} from './lib/story68-rapid-watermark.mjs'
import {
  withRapidWatermarkControl,
  redactRapidWatermarkControl,
  closedRapidWatermarkFailure,
} from './lib/story68-rapid-watermark-control.mjs'
import {
  SHARE_FIXTURE_MODES,
  buildShareReceiveApks,
  readComposerLayout,
  runStory69ShareSheet,
} from './lib/story69-share-sheet.mjs'
import { EXPO_GO_SDK_VERSION } from './lib/expo-go-version.mjs'
import { story68DevClientUrl } from './lib/story68-dev-client-url.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const command = argv[0]
if (
  [
    'prebuild',
    'build',
    'emulator',
    'matrix',
    'a11y',
    'a11y-build',
    'expo-go-proof',
    'rapid-watermark',
    'fallback-focus',
    'release-live-font',
    'share-receive-build',
    'share-sheet',
  ].includes(command)
)
  assertStory68DiskSpace(root)
const option = (name) => {
  const at = argv.indexOf(`--${name}`)
  return at < 0 ? undefined : argv[at + 1]
}
const directory = path.resolve(
  option('harness') ?? '_bmad-output/test-artifacts/story-6-8/runtime'
)
const read = (name) => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'))
const privateJson = (name, value) =>
  fs.writeFileSync(path.join(directory, name), JSON.stringify(value, null, 2) + '\n', {
    mode: 0o600,
  })
function iosPhotoPermissions() {
  const devices = JSON.parse(run('xcrun', ['simctl', 'list', 'devices', '--json']))
  const selected = Object.values(devices.devices)
    .flat()
    .find((entry) => entry.udid === device)
  if (!selected) throw new Error('owned_simulator_required')
  return JSON.parse(
    run('python3', [
      '-c',
      'import sqlite3,json,sys; c=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True); r=dict(c.execute("select service,auth_value from access where client=? and service in (\'kTCCServicePhotos\',\'kTCCServicePhotosAdd\')",(sys.argv[2],))); c.close(); print(json.dumps({"read":r.get("kTCCServicePhotos"),"addOnly":r.get("kTCCServicePhotosAdd")}))',
      path.join(selected.dataPath, 'Library/TCC/TCC.db'),
      appId,
    ])
  )
}
function ownedEnv() {
  const env = read('owned-env.json')
  const db = new URL(env.DATABASE_URL)
  if (
    !['127.0.0.1', 'localhost'].includes(db.hostname) ||
    !/^\/tea_community_[a-f0-9]{32}$/.test(db.pathname)
  )
    throw new Error('owned_database_required')
  if (new URL(env.SUPABASE_URL).hostname !== '127.0.0.1')
    throw new Error('loopback_auth_required')
  return env
}
/** The TalkBack test APK and the module's unit tests. An unchanged second run takes seconds. */
function buildAccessibilityFocusTests(env) {
  run(
    // Through the resolution retry, whose retries ask Google's Maven Central mirror first
    // (Story CC-8.15, Step 118).
    process.execPath,
    [
      path.join(root, 'scripts/ci/gradle-resolution-retry.mjs'),
      '--',
      path.join(root, 'apps/mobile/android/gradlew'),
      '-p',
      path.join(root, 'apps/mobile/android'),
      ':accessibility-focus:assembleDebugAndroidTest',
      ':accessibility-focus:testDebugUnitTest',
      '--max-workers=2',
    ],
    env
  )
}
function child(binary, args, env, log, cwd = root) {
  const fd = fs.openSync(path.join(directory, log), 'a', 0o600)
  const process = spawn(binary, args, {
    cwd,
    env: { ...globalThis.process.env, ...env },
    stdio: ['ignore', fd, fd],
  })
  fs.closeSync(fd)
  return process
}
const DEV_CLIENT_APP_ID = 'com.couturecast.story68'
const appId = command === 'expo-go-proof' ? 'host.exp.Exponent' : DEV_CLIENT_APP_ID
const device = option('device')
const platform = option('platform')
let activeLocale = option('locale') ?? 'en-US'
const maestroBinary =
  process.env.MAESTRO_PATH ?? (fs.existsSync(MAESTRO_BIN) ? MAESTRO_BIN : 'maestro')
const adb = path.join(
  process.env.ANDROID_HOME ?? path.join(process.env.HOME, 'Library/Android/sdk'),
  'platform-tools/adb'
)
function run(binary, args, env = {}, cwd = root, input, timeout) {
  const result = spawnSync(binary, args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    input,
    timeout,
    maxBuffer: 30 * 1024 * 1024,
  })
  if (result.status !== 0)
    throw new Error(
      `owned_command_failed:${path.basename(binary)}:${result.status}:${result.stderr?.slice(-1500) || result.error?.code || ''}`
    )
  return result.stdout
}
/** The screen after an iOS deadline kill, which leaves no failed-step hierarchy; else null. */
// Codex RUNS-R4-01: the killed flow's runner may be wedged, so it is stopped and its reuse mark
// cleared first; the read then starts one fresh runner on the owned port, as hierarchyOutput()
// would, and the failure path's recordIosDriverFlow stops that one after.
/** Whether the iOS flow deadline killed this flow, whatever the reads after it return. */
function iosDeadlineKill(platform, result) {
  return platform === 'ios' && result.deadline?.timedOut === true
}
function afterTimeoutHierarchy(platform, result, output) {
  if (!iosDeadlineKill(platform, result)) return null
  recordIosDriverFlow({ platform, directory, device, ok: false })
  let driverArgs
  try {
    driverArgs = iosDriverTestArgs({ platform, directory, device })
  } catch {
    // A runner that could not be stopped is not read through; the flow keeps its failure.
    return null
  }
  return captureIosTimeoutHierarchy({
    maestroBinary,
    output,
    args: [
      '--device',
      device,
      ...iosDriverGlobalArgs(platform),
      'hierarchy',
      ...driverArgs,
    ],
  })
}
function requireDevice() {
  if (!device || !['android', 'ios'].includes(platform))
    throw new Error('explicit_device_and_platform_required')
  ownedEnv()
}
function reverse() {
  if (platform === 'android')
    restoreAndroidReverse({
      adb,
      device,
      ports: androidReversePorts([4088, 8089, STORY68_AUTH_PROXY_PORT]),
    })
}
function nativeOriginalPaths() {
  if (platform === 'android') {
    const rows = run(adb, [
      '-s',
      device,
      'shell',
      'content',
      'query',
      '--uri',
      'content://media/external/images/media',
      '--projection',
      '_id:_data:_display_name',
    ])
    return [...rows.matchAll(/_data=([^,\r\n]+)/g)]
      .map((match) => match[1])
      .filter((file) => /\/cc68-[a-f0-9-]+\.png$/.test(file))
  }
  const devices = JSON.parse(run('xcrun', ['simctl', 'list', 'devices', '--json']))
  const selected = Object.values(devices.devices)
    .flat()
    .find((entry) => entry.udid === device)
  if (!selected) throw new Error('owned_simulator_required')
  const visit = (directory) =>
    fs.existsSync(directory)
      ? fs
          .readdirSync(directory, { withFileTypes: true })
          .flatMap((entry) =>
            entry.isDirectory()
              ? visit(path.join(directory, entry.name))
              : [path.join(directory, entry.name)]
          )
      : []
  return visit(path.join(selected.dataPath, 'Media/DCIM'))
}
// Reads through the one XCUITest runner of the run (its pinned port, no reinstall) as the flows do.
// A bare `maestro hierarchy` cold starts a second runner beside it, and on run 40938852299 shard 2
// that runner did not answer inside Maestro's 120 s startup wait.
function hierarchyOutput() {
  return run(maestroBinary, [
    '--device',
    device,
    ...iosDriverGlobalArgs(platform),
    'hierarchy',
    ...iosDriverTestArgs({ platform, directory, device }),
  ])
}
function captureApproved() {
  requireDevice()
  const hierarchy = hierarchyOutput()
  fs.writeFileSync(path.join(directory, `hierarchy-${platform}.txt`), hierarchy, {
    mode: 0o600,
  })
  // Only `snapshot` is followed by an `extract` that finds the digest; the matrix compares it here.
  const release = command === 'snapshot' && option('build') === 'release'
  const digest = hierarchy.match(/share-card-preview-loaded-([a-f0-9]{64})/)?.[1]
  if (release ? !releasePreviewLoaded(hierarchy) : !digest)
    throw new Error('loaded_approved_preview_required')
  // A Release preview does not name its card: extract takes it from the Save that follows, so the
  // saves before this point are dropped.
  if (release) fs.rmSync(path.join(directory, SAVED_CARDS_FILE), { force: true })
  privateJson(`approved-${platform}.json`, {
    ...(release ? {} : { sha256: digest }),
    at: new Date().toISOString(),
    priorResources: nativeOriginalPaths(),
  })
  console.log(JSON.stringify({ platform, approvedPreviewLoaded: true }))
  return hierarchy
}
async function proveEditedCommunitySave(extract, mark) {
  const originalSha256 = read(`approved-${platform}.json`).sha256
  maestro('maestro/story68/cover-community-faces.yaml', {
    MAESTRO_NATIVE_FACE_ENCODER: 'required',
  })
  const metrics = nativeFaceEncoderMetrics(captureApproved())
  if (read(`approved-${platform}.json`).sha256 === originalSha256)
    throw new Error('face_cover_used_original_digest')
  maestro('maestro/story68/save-covered-community.yaml')
  extract('post-covered')
  await assertNativeFaceCoverPixels(
    path.join(directory, `saved-original-${platform}-post.png`),
    path.join(directory, `saved-original-${platform}-post-covered.png`)
  )
  console.log(JSON.stringify({ platform, nativeFaceEncoder: metrics }))
  mark('M-POST:face-cover-original-resource')
}
function previewDigest() {
  requireDevice()
  const digest = hierarchyOutput().match(/share-card-preview-loaded-([a-f0-9]{64})/)?.[1]
  if (!digest) throw new Error('loaded_approved_preview_required')
  return digest
}
function composerLayout() {
  requireDevice()
  return readComposerLayout(hierarchyOutput())
}
// settings.yaml asserts the destination in Maestro; this reads it again from the OS.
function openOsSettings() {
  maestro('maestro/story68/settings.yaml')
  requireDevice()
  return osSettingsForeground({
    platform,
    readAndroidActivities: () =>
      run(adb, ['-s', device, 'shell', 'dumpsys', 'activity', 'activities']),
    readIosHierarchy: () =>
      JSON.parse(run(maestroBinary, ['--device', device, 'hierarchy'])),
  })
}
// A cold Metro needs longer to build the launch bundle than open-app.yaml waits for the
// tab bar, so the dev client is only pointed at Metro once that exact bundle is built. Expo Go
// asks the same manifest for the same bundle, and the Expo Go proof runs in its own process after
// the shard's other flows: run 41010366797 sent it to Metro unwarmed and it stayed on its
// loading screen for the whole window.
const DEV_CLIENT_URL = 'couturecast-story68://expo-development-client/'
const EXPO_GO_URL = 'exp://127.0.0.1:8089'
const LAUNCH_BUNDLE_DEADLINE_SECONDS = 600
let launchBundleWarm = false
function warmLaunchBundle() {
  if (launchBundleWarm) return
  const manifest = JSON.parse(
    run('curl', [
      '-sf',
      '--max-time',
      '30',
      '-H',
      `expo-platform: ${platform}`,
      '-H',
      'Accept: application/expo+json,application/json',
      'http://127.0.0.1:8089',
    ])
  )
  const bundle = new URL(manifest.launchAsset?.url ?? '')
  if (bundle.origin !== 'http://127.0.0.1:8089' || !bundle.pathname.endsWith('.bundle'))
    throw new Error('owned_metro_launch_bundle_required')
  const started = Date.now()
  run('curl', [
    '-sf',
    '--max-time',
    String(LAUNCH_BUNDLE_DEADLINE_SECONDS),
    '-o',
    '/dev/null',
    bundle.href,
  ])
  launchBundleWarm = true
  console.log(
    JSON.stringify({
      launchBundleWarm: { seconds: Math.round((Date.now() - started) / 100) / 10 },
    })
  )
}
// Run 41019906459 sampled 74 MB free with the dev client still resident next to Expo Go. A
// client that is not running is not an error.
function terminateDevClient() {
  requireDevice()
  spawnSync('xcrun', ['simctl', 'terminate', device, DEV_CLIENT_APP_ID], {
    encoding: 'utf8',
  })
}
/** The emulator's SDK level on Android; iOS has none. */
function androidSdk() {
  if (platform !== 'android') return undefined
  requireDevice()
  return Number(
    run(adb, ['-s', device, 'shell', 'getprop', 'ro.build.version.sdk']).trim()
  )
}
/**
 * SDK 58 opens its developer menu over the app on a fresh install. In nightly runs 50470142517 to
 * 51602910185 that menu covered the tab bar: open-app.yaml never saw it, or set-locale.yaml tapped
 * Profile four times into the menu. On iOS the link turns the launch menu off for its process.
 */
function quietDevClientUrl(url) {
  return platform === 'ios' && url.startsWith(DEV_CLIENT_URL)
    ? `${url}&__expo_disable_auto_launch=1`
    : url
}
function openUrl(url) {
  requireDevice()
  reverse()
  if (url.startsWith(DEV_CLIENT_URL) || url.startsWith(EXPO_GO_URL)) warmLaunchBundle()
  if (platform === 'ios')
    run('xcrun', ['simctl', 'openurl', device, quietDevClientUrl(url)])
  else
    run(adb, [
      '-s',
      device,
      'shell',
      'am',
      'start',
      '-a',
      'android.intent.action.VIEW',
      '-d',
      url,
      appId,
    ])
}
function readLocale() {
  return JSON.parse(
    fs.readFileSync(path.join(root, `apps/mobile/assets/locales/${activeLocale}.json`))
  )
}
function localeEnv() {
  const locale = activeLocale
  const json = JSON.parse(
    fs.readFileSync(path.join(root, `apps/mobile/assets/locales/${locale}.json`))
  )
  const n = json.community.notifications
  return {
    MAESTRO_APP_ID: appId,
    MAESTRO_TITLE: n.title,
    MAESTRO_SIGNIN: n.signin,
    MAESTRO_SEND: n.sendCode,
    MAESTRO_VERIFY: n.verify,
    MAESTRO_CODE_SENT: n.codeSent,
    MAESTRO_EMAIL_LABEL: n.email,
    MAESTRO_CODE_LABEL: n.code,
    MAESTRO_ENABLED: n.enabled,
    MAESTRO_PREFS_RETRY: n.retry,
    MAESTRO_LOAD_FAILED: n.loadFailed,
    MAESTRO_SIGNOUT: n.signout,
    MAESTRO_BACK: json.common.back,
    MAESTRO_SAVED: json.shareCard.saved,
    MAESTRO_SAVING: json.shareCard.saving,
    MAESTRO_PREPARING: json.shareCard.preparing,
    MAESTRO_DENIED: json.shareCard.permissionDenied,
    MAESTRO_PERMANENT: json.shareCard.permissionPermanent,
    MAESTRO_RETRY: json.shareCard.retry,
    MAESTRO_SETTINGS: json.shareCard.openSettings,
    MAESTRO_STORAGE: json.shareCard.storage,
    MAESTRO_UNAVAILABLE: json.shareCard.nativeSaveUnavailable,
    MAESTRO_FAILURE: json.shareCard.storage,
    MAESTRO_PENDING: json.shareCard.finishingSave,
    MAESTRO_CARD_TITLE: json.shareCard.title,
    MAESTRO_WATERMARK: json.shareCard.watermark,
    MAESTRO_SAVE_LABEL: json.shareCard.save,
    MAESTRO_CANCEL_LABEL: json.shareCard.cancel,
    MAESTRO_POST_ID: read('fixtures.json').postId,
  }
}
function maestro(flow, env = {}, secret = '', attempt = 0) {
  function nativeFlowError(output) {
    const error = new Error(`native_flow_failed:${flow}`)
    if (
      platform === 'android' &&
      flow === 'maestro/story68/close-post-share.yaml' &&
      env.MAESTRO_CC101_RECEIVER_RETURN === '1'
    )
      error.receiverReturnShape = readAndroidReceiverReturnShape(output)
    return error
  }
  requireDevice()
  const started = Date.now()
  const apiLogFromByte = logSize(path.join(directory, 'api.log'))
  const output = path.join(directory, `maestro-${platform}-${Date.now()}`)
  fs.mkdirSync(output, { mode: 0o700 })
  scheduleIosInFlowSample(flow, { platform, root })
  const result = withNativeTransport(() => {
    const launch = platform === 'ios' ? spawnIosFlow : spawnSync
    const result = launch(
      maestroBinary,
      [
        '--device',
        device,
        ...iosDriverGlobalArgs(platform),
        'test',
        ...iosDriverTestArgs({ platform, directory, device }),
        ...(platform === 'android'
          ? [DRIVER_HOST_PORT_ARG, String(MAESTRO_ANDROID_DRIVER_PORT)]
          : []),
        '--test-output-dir',
        output,
        '--debug-output',
        output,
        '--flatten-debug-output',
        // What a retry reopens the app with (maestro/subflows/relaunch-app.yaml through
        // open-app.yaml, which maestro/story68/signout.yaml reaches): the development client link
        // every open here uses. Unset, a retry opened an empty VIEW intent (Story CC-8.15,
        // Step 118; scripts/ci/dev-client-relaunch.test.mjs). The Release build's flows
        // (release-live-font) never reach that path. Spelled inline: sandboxed specs run this
        // function on its own.
        '-e',
        `APP_URL=couturecast-story68://expo-development-client/?url=${encodeURIComponent('http://127.0.0.1:8089')}${platform === 'ios' ? '&__expo_disable_auto_launch=1' : ''}`,
        path.join(root, flow),
      ],
      {
        cwd: root,
        env: {
          ...process.env,
          JAVA_HOME:
            process.env.JAVA_HOME ??
            '/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home',
          MAESTRO_CLI_NO_ANALYTICS: '1',
          ...localeEnv(),
          ...env,
        },
        encoding: 'utf8',
        maxBuffer: 30 * 1024 * 1024,
        detached: true,
        timeout: nativeFlowTimeoutMs(flow, platform),
        killSignal: 'SIGTERM',
      },
      path.join(output, 'flow-timing.json')
    )
    if (result.error?.code === 'ETIMEDOUT') {
      // Detached child owns this process group, including its XCTest driver.
      try {
        process.kill(-result.pid, 'SIGTERM')
      } catch (error) {
        if (error.code !== 'ESRCH') throw error
      }
    }
    return result
  }, reverse)
  const driverLog = path.join(output, 'maestro.log')
  const snapshotLog = fs.existsSync(driverLog) ? fs.readFileSync(driverLog, 'utf8') : ''
  const failureDurationMs = Math.max(0, Date.now() - started)
  recordIosFlowTiming(
    path.join(output, 'flow-timing.json'),
    result,
    failureDurationMs,
    flow
  )
  const recovery = nativeFlowRecovery({
    platform,
    attempt,
    flow,
    result,
    driverLog: snapshotLog,
  })
  // Every run's opener tap attempts, whatever its outcome, so a repeated tap is never hidden by a
  // failure, a deadline kill or a discarded snapshot attempt.
  recordIosOpenerTapAttempts({
    platform,
    flow,
    directory,
    progressLog: snapshotLog,
    outcome: openerTapOutcome(result, recovery === 'snapshot'),
  })
  if (result.status !== 0 && !recovery) {
    // A deadline kill leaves no failed-step screen; read it once more while the device lives.
    // The deadline, not the read's success, decides which screen is current (Codex RUNS-R5-01).
    const deadlineKilled = iosDeadlineKill(platform, result)
    const timeoutHierarchy = afterTimeoutHierarchy(platform, result, output)
    recordIosFlowProgress({
      timeoutHierarchy,
      deadlineKilled,
      platform,
      flow,
      maestroLog: snapshotLog,
      directory,
      apiLogFile: path.join(directory, 'api.log'),
      apiLogFromByte,
      startedAt: started,
      output,
      root,
      device,
      appId,
    })
    privateJson(
      `native-flow-failure-${platform}.json`,
      summarizeNativeFlowFailure({
        flow,
        platform,
        durationMs: failureDurationMs,
        log: `${snapshotLog}\n${result.stdout ?? ''}\n${result.stderr ?? ''}`,
      })
    )
    // Capture while the emulator and the exact failed-step artifacts still exist.
    // The child projects closed diagnostics; raw captures stay runner-private.
    try {
      recordNativeFlowDiagnostics({
        root,
        directory,
        output,
        flow,
        platform,
        device,
        adb,
        durationMs: failureDurationMs,
        exitCode: result.status,
        deadlineKilled,
        signal: result.signal ?? null,
        sensitive: secret !== '',
        startedAt: started,
        log: `${snapshotLog}\n${result.stdout ?? ''}\n${result.stderr ?? ''}`.slice(
          -200000
        ),
      })
    } catch {
      // Diagnostics must preserve the original Maestro failure.
    }
  }
  recordIosDriverFlow({ platform, directory, device, ok: result.status === 0 })
  const log = `${result.stdout}\n${result.stderr}`
    .split(secret || '\0')
    .join('[REDACTED]')
  const successOutput = output
  if (secret) fs.rmSync(output, { recursive: true })
  fs.writeFileSync(
    path.join(directory, `maestro-${platform}-${path.basename(flow)}.log`),
    log,
    { mode: 0o600 }
  )
  if (recovery === 'snapshot') return maestro(flow, env, secret, attempt + 1)
  if (recovery === 'signin') {
    console.log(
      'Maestro lost its Android driver before the code request; asking once more.'
    )
    // The sign-in screen may still be open, so start again from the tabs.
    maestro('maestro/story65/open-app.yaml')
    return maestro(flow, env, secret, attempt + 1)
  }
  if (result.status !== 0) throw nativeFlowError(successOutput)
  recordIosCommandTimings({
    platform,
    flow,
    output: successOutput,
    directory,
  })
  recordIosStackPop({
    platform,
    flow,
    output: successOutput,
    directory,
    label: localeEnv().MAESTRO_BACK,
  })
  return successOutput
}
async function signin() {
  activeLocale = 'en-US'
  maestro('maestro/story65/open-app.yaml')
  maestro('maestro/story65/set-locale.yaml', { MAESTRO_LOCALE: activeLocale })
  const account = read('fixtures.json').identities.find(
    (identity) => identity.label === (option('account') ?? 'cc68-primary')
  )
  if (!account || account.pending) throw new Error('ready_owned_identity_required')
  const since = Date.now()
  maestro(
    'maestro/story65/signin-request.yaml',
    { MAESTRO_EMAIL: account.email },
    account.email
  )
  const code = await freshOwnedCode(account.email, since)
  maestro('maestro/story65/signin-verify.yaml', { MAESTRO_OTP: code }, code)
  maestro('maestro/story65/open-app.yaml')
  console.log('Genuine owned account signed in through product UI.')
}
/** The code the owned Auth proxy issued for `email` after `since`. */
async function freshOwnedCode(email, since) {
  const file = path.join(
    read('auth-harness.json').otpDir,
    createHash('sha256').update(email).digest('hex') + '.json'
  )
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      const value = JSON.parse(fs.readFileSync(file))
      if (value.issuedAt >= since && /^\d{6,10}$/.test(value.code)) return value.code
    } catch {
      // The owned proxy has not written a fresh code yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error('owned_fresh_otp_timeout')
}
/** Story 8.17 AC17: the signed-in owned account deletes itself, then its address signs up again. */
async function deleteAccount() {
  activeLocale = 'en-US'
  const label = option('account') ?? 'cc68-primary'
  const account = read('fixtures.json').identities.find((row) => row.label === label)
  if (!account || account.pending) throw new Error('ready_owned_identity_required')
  // Loaded here, because the other commands run before the dependencies are installed.
  const { default: pg } = await import('pg')
  const client = new pg.Client({ connectionString: ownedEnv().DATABASE_URL })
  await client.connect()
  try {
    await runAccountDeletionJourney({
      account,
      maestro,
      freshCode: freshOwnedCode,
      query: async (text, values) => (await client.query(text, values)).rows,
      // The recorded Auth user is gone; cleanup finds the one the new signup creates by address.
      onDeleted: () =>
        privateJson(
          'created-identities.json',
          read('created-identities.json').map((row) =>
            row.email === account.email ? { ...row, authUserId: undefined } : row
          )
        ),
    })
  } finally {
    await client.end()
  }
  console.log('The owned account deleted itself and its address signed up again.')
}
function rapidWatermarkFlow(signal, control) {
  const started = Date.now()
  const flow = 'maestro/story68/rapid-watermark-held.yaml'
  const apiLogFile = path.join(directory, 'api.log')
  const apiLogFromByte = fs.existsSync(apiLogFile) ? fs.statSync(apiLogFile).size : 0
  reverse()
  const output = path.join(directory, `maestro-${platform}-rapid-${Date.now()}`)
  fs.mkdirSync(output, { mode: 0o700 })
  const maestroLog = () => {
    const file = path.join(output, 'maestro.log')
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  }
  const fd = fs.openSync(path.join(output, 'process.log'), 'wx', 0o600)
  let heldOutcome = 'passed'
  return new Promise((resolve, reject) => {
    const process = spawn(
      maestroBinary,
      [
        '--device',
        device,
        'test',
        ...(platform === 'android'
          ? [DRIVER_HOST_PORT_ARG, String(MAESTRO_ANDROID_DRIVER_PORT)]
          : []),
        '--test-output-dir',
        output,
        '--debug-output',
        output,
        '--flatten-debug-output',
        path.join(root, flow),
      ],
      {
        cwd: root,
        detached: true,
        stdio: ['ignore', fd, fd],
        env: {
          ...globalThis.process.env,
          ...localeEnv(),
          MAESTRO_RAPID_CONTROL_URL: control.url,
          MAESTRO_CLI_NO_ANALYTICS: '1',
          JAVA_HOME:
            globalThis.process.env.JAVA_HOME ??
            '/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home',
        },
      }
    )
    fs.closeSync(fd)
    let killTimer
    const kill = (signal) => {
      if (!process.pid) return
      try {
        globalThis.process.kill(-process.pid, signal)
      } catch (error) {
        if (error.code !== 'ESRCH') throw error
      }
    }
    const stop = () => {
      kill('SIGTERM')
      killTimer = setTimeout(() => kill('SIGKILL'), 500)
    }
    signal.addEventListener('abort', stop, { once: true })
    if (signal.aborted) stop()
    const cleanup = () => {
      clearTimeout(killTimer)
      signal.removeEventListener('abort', stop)
    }
    process.once('error', (error) => {
      cleanup()
      reject(error)
    })
    process.once('close', (code) => {
      cleanup()
      if (signal.aborted) reject(signal.reason)
      else if (code !== 0) reject(new Error('native_rapid_watermark_flow_failed'))
      else resolve()
    })
  })
    .catch((error) => {
      heldOutcome = 'failed'
      const processLog = path.join(output, 'process.log')
      const logs = `${maestroLog()}\n${fs.existsSync(processLog) ? fs.readFileSync(processLog, 'utf8') : ''}`
      privateJson(
        `native-flow-failure-${platform}.json`,
        summarizeNativeFlowFailure({
          flow,
          platform,
          durationMs: Math.max(0, Date.now() - started),
          log: logs,
          // The harness killed Maestro, so its own reason is the only failure text there is.
          harnessStop: signal.aborted ? closedRapidWatermarkFailure(signal.reason) : null,
        })
      )
      // A killed Maestro writes no command trace; its progressive log still shows how far it got.
      recordIosFlowProgress({
        platform,
        flow,
        maestroLog: maestroLog(),
        directory,
        apiLogFile,
        apiLogFromByte,
        output,
        root,
        device,
        appId,
      })
      throw error
    })
    .finally(() => {
      // The hold is timed per prepare request, so keep every command's cost, pass or fail.
      recordIosCommandTimings({
        platform,
        flow,
        output,
        directory,
        minMs: 0,
        maestroLog: maestroLog(),
      })
      recordIosOpenerTapAttempts({
        platform,
        flow,
        directory,
        progressLog: maestroLog(),
        outcome: heldOutcome,
      })
      redactRapidWatermarkControl(output, control.url)
    })
}
if (command === 'prebuild') {
  ownedEnv()
  const env = read('public-build-env.json')
  const fd = fs.openSync(path.join(directory, `prebuild-${platform}.log`), 'w', 0o600)
  const result = spawnSync(
    path.join(root, 'node_modules/.bin/expo'),
    prebuildArgs(platform, { clean: option('clean') === 'yes' }),
    {
      cwd: path.join(root, MOBILE_DIRECTORY),
      env: prebuildEnv(process.env, env),
      stdio: ['ignore', fd, fd],
    }
  )
  fs.closeSync(fd)
  if (result.status !== 0) throw new Error('native_prebuild_failed')
  // Story 6.15 F-00i: the project links the text layout probe exactly when it was asked for.
  // The Pods are checked once pod install has brought them in line with the Podfile.
  const probeModeCheck = {
    platform,
    mobileDirectory: path.join(root, MOBILE_DIRECTORY),
    env: prebuildEnv(process.env, env),
  }
  assertNativeProbeMode({ ...probeModeCheck, pods: false })
  if (platform === 'ios') {
    // Story 8.8: a pod tarball download the network cut is retried; the error keeps stdout,
    // where CocoaPods prints why it stopped.
    runPodInstallWithRetry(
      () =>
        spawnSync(IOS_POD_INSTALL.binary, [...IOS_POD_INSTALL.args], {
          cwd: path.join(root, nativeProjectDirectory('ios')),
          env: process.env,
          encoding: 'utf8',
          maxBuffer: 30 * 1024 * 1024,
        }),
      {
        wait: (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
        log: (message) => console.log(`::warning::${message}`),
      }
    )
    assertNativeProbeMode(probeModeCheck)
  }
} else if (command === 'build') {
  // A record an earlier build left would publish a failure this build did not have, also when
  // this build fails before it runs (CodeRabbit on PR 232), so it is cleared first.
  fs.rmSync(path.join(directory, `native-build-failure-${platform}.json`), {
    force: true,
  })
  ownedEnv()
  const { configuration, arch } = buildSelection({
    platform,
    configuration: option('configuration'),
    arch: option('arch'),
    hostArch: process.arch,
  })
  const fd = fs.openSync(
    path.join(directory, `build-${platform}-${configuration}.log`),
    'w',
    0o600
  )
  const buildEnv = nativeBuildEnv(
    process.env,
    read('public-build-env.json'),
    path.dirname(path.dirname(adb))
  )
  // Story 6.15 F-00i: a build reuses the last prebuild's project, which must link the text
  // layout probe exactly when this build asks for it (a probe build once reused a production
  // project). It runs before anything is staged into that project; on iOS it covers what the
  // last pod install left as well as the Podfile.
  assertNativeProbeMode({
    platform,
    mobileDirectory: path.join(root, MOBILE_DIRECTORY),
    env: buildEnv,
  })
  const workletsStaging =
    platform === 'android'
      ? prepareWorkletsStaging({
          projectRoot: path.join(root, nativeProjectDirectory('android')),
          configuration,
          architectures: arch,
          evidenceDirectory: directory,
        })
      : undefined
  const { binary, args } = nativeBuildCommand({
    platform,
    configuration,
    arch,
    derivedData: option('derived-data') ?? IOS_DERIVED_DATA,
    workletsArgs: workletsStaging?.args ?? [],
    buildEnv,
  })
  const buildStarted = performance.now()
  const result = spawnSync(binary, args, {
    cwd: path.join(root, nativeProjectDirectory(platform)),
    env: buildEnv,
    stdio: ['ignore', fd, fd],
  })
  fs.closeSync(fd)
  if (result.status !== 0) {
    // The log stays private; its closed record names the failed tasks and the cause for the
    // public evidence (dispatch 43693424172 android36-controls failed with neither).
    privateJson(
      `native-build-failure-${platform}.json`,
      summarizeNativeBuildFailure({
        platform,
        configuration,
        durationMs: performance.now() - buildStarted,
        status: result.status,
        signal: result.signal,
        log: fs.readFileSync(
          path.join(directory, `build-${platform}-${configuration}.log`),
          'utf8'
        ),
      })
    )
    throw new Error('native_build_failed')
  }
  if (workletsStaging) verifyWorkletsStaging(workletsStaging)
  console.log(`Owned ${platform} ${configuration} native build passed.`)
} else if (command === 'a11y' && platform === 'android') {
  requireDevice()
  activeLocale = 'en-US'
  const env = {
    ...read('public-build-env.json'),
    ANDROID_SERIAL: device,
    ANDROID_HOME: process.env.ANDROID_HOME ?? path.dirname(path.dirname(adb)),
  }
  const moduleDirectory = path.join(
    root,
    'apps/mobile/modules/accessibility-focus/android'
  )
  const previous = run(adb, [
    '-s',
    device,
    'shell',
    'settings',
    'get',
    'secure',
    'enabled_accessibility_services',
  ]).trim()
  const enabled = run(adb, [
    '-s',
    device,
    'shell',
    'settings',
    'get',
    'secure',
    'accessibility_enabled',
  ]).trim()
  try {
    buildAccessibilityFocusTests(env)
    run(adb, [
      '-s',
      device,
      'install',
      '-r',
      path.join(
        moduleDirectory,
        'build/outputs/apk/androidTest/debug/accessibility-focus-debug-androidTest.apk'
      ),
    ])
    run(adb, ['-s', device, 'shell', 'am', 'force-stop', appId])
    openUrl(
      `couturecast-story68://expo-development-client/?url=${encodeURIComponent('http://127.0.0.1:8089')}`
    )
    maestro('maestro/story65/open-app.yaml')
    maestro('maestro/story65/set-locale.yaml', { MAESTRO_LOCALE: activeLocale })
    // Maestro owns UiAutomation during setup and its teardown changes touch
    // exploration. Bind TalkBack and await readiness after that handoff.
    const readMetro = () => {
      try {
        return bundleBuilds(fs.readFileSync(path.join(directory, 'metro.log'), 'utf8'))
      } catch {
        return []
      }
    }
    const bundlesBefore = readMetro()
    const enableStarted = performance.now()
    run('bash', ['scripts/ci/android-talkback.sh', 'enable'], { ...env, ADB: adb })
    const enableMs = performance.now() - enableStarted
    const instrumentStarted = performance.now()
    const output = run(adb, [
      '-s',
      device,
      'shell',
      'am',
      'instrument',
      '-w',
      '-e',
      'class',
      'expo.modules.accessibilityfocus.ShareCardComposerTalkBackTest',
      '-e',
      'story101PostId',
      read('fixtures.json').postId,
      'expo.modules.accessibilityfocus.test/androidx.test.runner.AndroidJUnitRunner',
    ])
    const instrumentMs = performance.now() - instrumentStarted
    const editorWidth = output.match(/CC101_ANDROID_EDITOR_FOCUS_PASS\|([0-9]{3})/)?.[1]
    if (editorWidth)
      console.log(
        JSON.stringify({
          editor: 'talkback_focus',
          platform,
          widthDp: Number(editorWidth),
        })
      )
    fs.writeFileSync(path.join(directory, 'talkback-composer.log'), output, {
      mode: 0o600,
    })
    // Closed facts for telling a flake apart from a regression; printed on pass and fail.
    console.log(
      JSON.stringify({
        talkbackEvidence: talkbackEvidence({
          version: talkBackVersion(
            run(adb, [
              '-s',
              device,
              'shell',
              'dumpsys',
              'package',
              'com.google.android.marvin.talkback',
            ])
          ),
          enableMs,
          instrumentMs,
          bundlesBefore,
          bundlesAfter: readMetro(),
          focusWaits: focusLatencies(output),
          focusHolders: focusHolders(output),
        }),
      })
    )
    if (
      !/OK \(3 tests\)/.test(output) ||
      !/CC101_ANDROID_EDITOR_FOCUS_PASS\|[0-9]{3}/.test(output) ||
      /FAILURES|INSTRUMENTATION_FAILED/.test(output)
    ) {
      // The full output stays private; the closed summary names the failing assertion.
      console.log(JSON.stringify({ talkbackComposer: talkbackFailureSummary(output) }))
      throw new Error('actual_talkback_composer_failed')
    }
    privateJson('accessibility-android.json', {
      platform,
      service: 'TalkBack',
      actualService: true,
      openTitleFocus: true,
      saveFocusContained: true,
      cancelOpenerFocus: true,
      ownedSavingFocus: true,
      reopenedFinishingFocus: true,
      watermarkReenabled: true,
      existingHeaderLabels: true,
      traversalLabelsTraits: true,
    })
  } finally {
    if (!previous || previous === 'null')
      run(adb, [
        '-s',
        device,
        'shell',
        'settings',
        'delete',
        'secure',
        'enabled_accessibility_services',
      ])
    else
      run(adb, [
        '-s',
        device,
        'shell',
        'settings',
        'put',
        'secure',
        'enabled_accessibility_services',
        previous,
      ])
    run(adb, [
      '-s',
      device,
      'shell',
      'settings',
      'put',
      'secure',
      'accessibility_enabled',
      enabled === 'null' ? '0' : enabled,
    ])
  }
} else if (command === 'a11y' && platform === 'ios') {
  requireDevice()
  // Only this run's refused issues may be published (share-card-audit-screens.mjs). Cleared
  // before the project copy and xcodegen, so a run that fails there cannot publish an earlier
  // run's screens (PR 237 review).
  clearAuditScreens(directory)
  const generated = path.join(directory, 'accessibility-project')
  fs.mkdirSync(generated, { recursive: true })
  for (const name of [
    'project.yml',
    'ShareCardAccessibilityUITests.swift',
    'ShareCardHeaderSemantics.swift',
    'ShareCardHeaderQuery.swift',
    'ShareCardComposerDismissal.swift',
    'ShareCardLocaleSelection.swift',
  ])
    fs.copyFileSync(
      path.join(root, 'apps/mobile/native-tests', name),
      path.join(generated, name)
    )
  const catalogs = path.join(generated, 'catalogs')
  fs.mkdirSync(catalogs, { recursive: true })
  for (const name of fs
    .readdirSync(path.join(root, 'apps/api/src/modules/share-cards/assets'))
    .filter((name) => name.endsWith('.json'))) {
    fs.copyFileSync(
      path.join(root, 'apps/api/src/modules/share-cards/assets', name),
      path.join(catalogs, name)
    )
    fs.copyFileSync(
      path.join(root, 'apps/mobile/assets/locales', name),
      path.join(catalogs, `client-${name}`)
    )
  }
  run('xcodegen', [
    'generate',
    '--spec',
    path.join(generated, 'project.yml'),
    '--project',
    generated,
  ])
  const readContainer = iosAppContainerReader({ device, appId })
  const focusObservation = story68FocusObservationHandler({
    device,
    appId,
    readContainer,
  })
  const control = createServer((request, response) => {
    if (focusObservation(request, response)) return
    const url = new URL(request.url, 'http://127.0.0.1:63068')
    const mode = url.searchParams.get('mode')
    if (
      url.pathname !== '/fixture' ||
      ![
        'real',
        'storage',
        'offline',
        'unavailable',
        'limited',
        'prepare_deferred',
        'permission_denied',
        'permission_permanent',
        'cache_failure',
        'deferred',
        'release',
      ].includes(mode)
    ) {
      response.writeHead(400).end()
      return
    }
    try {
      openUrl(`couturecast-story68://__story68__/share-card?mode=${mode}`)
      response.writeHead(200).end()
    } catch {
      response.writeHead(503).end()
    }
  })
  await new Promise((resolve) => control.listen(63068, '127.0.0.1', resolve))
  // Resolve the container before the first focus read; a failure is retried by the next request.
  await readContainer().catch(() => undefined)
  const result = path.join(directory, `accessibility-ios-${Date.now()}.xcresult`)
  const auditLog = path.join(directory, 'accessibility-ios.log')
  const offset = fs.existsSync(auditLog) ? fs.statSync(auditLog).size : 0
  const audit = child(
    'xcodebuild',
    [
      'test',
      '-project',
      path.join(generated, 'ShareCardAccessibility.xcodeproj'),
      '-scheme',
      'ShareCardAccessibility',
      '-destination',
      `platform=iOS Simulator,id=${device}`,
      '-collect-test-diagnostics',
      'never',
      '-derivedDataPath',
      path.join(directory, 'accessibility-build'),
      '-resultBundlePath',
      result,
      'CODE_SIGN_IDENTITY=-',
      'CODE_SIGNING_ALLOWED=YES',
      'CODE_SIGNING_REQUIRED=NO',
    ],
    {},
    'accessibility-ios.log'
  )
  try {
    const code = await new Promise((resolve) => audit.once('exit', resolve))
    // The log first, then the result bundle, which a failed run may not have written.
    const auditText = fs.readFileSync(auditLog).subarray(offset).toString()
    const { summary, tree, resultError } = readAuditResult({
      result,
      exists: fs.existsSync,
      read: (kind) =>
        run('xcrun', ['xcresulttool', 'get', 'test-results', kind, '--path', result]),
    })
    const closed = closedShareCardAuditReport(summary, tree, auditText)
    privateJson('accessibility-ios.json', closed)
    if (code !== 0 || !closed.passed) {
      console.log(
        JSON.stringify({
          // Story 6.15 (dispatch 43393273500 shard 3): a run with no failed test case printed
          // three empty arrays, so the exit code, the xcresult counts and the log tail say why.
          iosAuditFailure: {
            exitCode: code,
            resultError,
            counts: closed.counts,
            failedTestIDs: closed.failedTestIDs,
            ...xcodebuildFailureReport(auditText, summary, closed.failedTestIDs),
          },
        })
      )
      // The screen of every refused audit issue, as audit-failure-<state>.png for the public
      // evidence. A failed export is reported by its code and never replaces the audit failure.
      try {
        console.log(
          JSON.stringify({
            iosAuditFailureScreens: exportAuditScreens({ result, directory, run }),
          })
        )
      } catch (error) {
        console.log(
          JSON.stringify({ iosAuditFailureScreens: error.message.split(':')[0] })
        )
      }
      // Antigravity audit-diag P2: earlier flows left the owned driver on its port and the
      // XCUITest bundle may have displaced it, so it is stopped and cleared first and the screen
      // is read through the owned port (one fresh runner, as after a deadline kill). Nothing here
      // may replace the audit failure.
      try {
        recordIosDriverFlow({ platform, directory, device, ok: false })
        if (hierarchyOutput().includes('share-card-title'))
          run('xcrun', [
            'simctl',
            'io',
            device,
            'screenshot',
            path.join(directory, 'native-ios-audit-failure.png'),
          ])
      } catch {
        console.log(JSON.stringify({ iosAuditFailureScreen: 'unavailable' }))
      }
      throw new Error('ios_accessibility_audit_failed')
    }
  } finally {
    await new Promise((resolve) => control.close(resolve))
  }
} else if (command === 'serve') {
  const env = ownedEnv()
  env.CC68_EXPECTED_DATABASE_URL = env.DATABASE_URL
  env.CC68_API_HOLD_FILE = path.join(directory, HOLD_FILE)
  env.CC68_SAVED_CARDS_FILE = path.join(directory, SAVED_CARDS_FILE)
  for (const file of [env.CC68_API_HOLD_FILE, env.CC68_SAVED_CARDS_FILE])
    fs.rmSync(file, { force: true })
  env.E2E_CALLER_OWNED_ENV_KEYS = Object.keys(env).join(',')
  const weather = await startWeatherProviderDouble({
    port: Number(env.E2E_WEATHER_DOUBLE_PORT ?? env.WEATHER_PROVIDER_TEST_DOUBLE_PORT),
  })
  const api = child(
    process.execPath,
    ['scripts/lib/story68-api-entry.mjs'],
    env,
    'api.log'
  )
  privateJson('owned-processes.json', { harnessPid: process.pid, apiPid: api.pid })
  let stopping = false
  const stop = async () => {
    if (stopping) return
    stopping = true
    api.kill('SIGTERM')
    await weather.close()
    process.exit(0)
  }
  process.once('SIGINT', () => void stop())
  process.once('SIGTERM', () => void stop())
  api.once('exit', (code) => {
    if (!stopping) {
      console.error('owned_api_exited')
      void weather.close().then(() => process.exit(code ?? 1))
    }
  })
  console.log('Owned Story68 API and weather processes started. See private api.log.')
} else if (command === 'metro') {
  ownedEnv()
  const env = metroServerEnv(read('public-build-env.json'), platform)
  const metro = child(
    path.join(root, 'node_modules/.bin/expo'),
    [
      'start',
      '--dev-client',
      '--port',
      '8089',
      '--localhost',
      ...metroServerArgs(platform),
    ],
    env,
    'metro.log',
    path.join(root, 'apps/mobile')
  )
  privateJson('owned-metro-process.json', {
    harnessPid: process.pid,
    metroPid: metro.pid,
  })
  process.once('SIGINT', () => metro.kill('SIGTERM'))
  process.once('SIGTERM', () => metro.kill('SIGTERM'))
  metro.once('exit', (code) => process.exit(code ?? 1))
  console.log('Owned Story68 Metro started. See private metro.log.')
} else if (command === 'emulator') {
  ownedEnv()
  const avd = option('avd')
  const port = option('port') ?? '5584'
  assertOwnedStory68EmulatorPort({ avd, port })
  const sdk =
    process.env.ANDROID_HOME ?? path.join(process.env.HOME, 'Library/Android/sdk')
  const emulator = child(
    path.join(sdk, 'emulator/emulator'),
    [
      '-avd',
      avd,
      '-port',
      port,
      '-memory',
      '4096',
      '-gpu',
      'swiftshader_indirect',
      '-no-window',
      '-no-audio',
      '-no-boot-anim',
      '-no-snapshot',
    ],
    {},
    `${avd}.log`
  )
  privateJson(`owned-${avd}-process.json`, {
    harnessPid: process.pid,
    emulatorPid: emulator.pid,
    avd,
    device: `emulator-${port}`,
  })
  process.once('SIGINT', () => emulator.kill('SIGTERM'))
  process.once('SIGTERM', () => emulator.kill('SIGTERM'))
  emulator.once('exit', (code) => process.exit(code ?? 1))
  console.log(`Owned ${avd} emulator started on port ${port}.`)
} else if (command === 'open') {
  requireDevice()
  if (platform === 'android') run(adb, ['-s', device, 'shell', 'am', 'force-stop', appId])
  openUrl(story68DevClientUrl())
  maestro('maestro/story65/open-app.yaml')
} else if (command === 'expo-go-proof') {
  requireDevice()
  if (platform !== 'ios') throw new Error('ios_expo_go_device_required')
  const inventory = JSON.parse(run('xcrun', ['simctl', 'list', 'devices', '--json']))
  const selected = Object.values(inventory.devices)
    .flat()
    .find((entry) => entry.udid === device)
  if (!selected) throw new Error('explicit_existing_simulator_required')
  const wasBooted = selected.state === 'Booted'
  let installed = false
  privateJson('expo-go-owned-install.json', {
    device,
    wasBooted,
    installed: false,
    appId,
  })
  try {
    if (!wasBooted) {
      run('xcrun', ['simctl', 'boot', device])
      run('xcrun', ['simctl', 'bootstatus', device, '-b'])
    }
    const apps = JSON.parse(
      run(
        'plutil',
        ['-convert', 'json', '-o', '-', '-'],
        {},
        root,
        run('xcrun', ['simctl', 'listapps', device])
      )
    )
    if (apps[appId])
      throw new Error('preexisting_expo_go_preserved_use_another_explicit_device')
    process.env.__UNSAFE_EXPO_HOME_DIRECTORY = path.join(directory, 'expo-home')
    const expoDownloads = (
      await import('../node_modules/@expo/cli/build/src/utils/downloadExpoGoAsync.js')
    ).default
    const downloaded = await expoDownloads.downloadExpoGoAsync('ios', {
      sdkVersion: EXPO_GO_SDK_VERSION,
    })
    privateJson('expo-go-owned-install.json', {
      device,
      wasBooted,
      installed: false,
      appId,
      downloaded,
    })
    run('xcrun', ['simctl', 'install', device, downloaded])
    installed = true
    privateJson('expo-go-owned-install.json', {
      device,
      wasBooted,
      installed: true,
      appId,
      downloaded,
    })
    terminateDevClient()
    // Built before the probe takes its Metro baseline, so the counts are Expo Go's own.
    warmLaunchBundle()
    const probe = beginExpoGoProbe({
      directory,
      device,
      version: readExpoGoVersion(downloaded),
    })
    openUrl(EXPO_GO_URL)
    try {
      maestro('maestro/story68/expo-go-open.yaml')
    } finally {
      probe.finish()
    }
    await signin()
    const before = JSON.stringify(nativeOriginalPaths())
    maestro('maestro/story68/expo-go-unavailable.yaml')
    if (JSON.stringify(nativeOriginalPaths()) !== before)
      throw new Error('unavailable_adapter_created_asset')
    run('xcrun', [
      'simctl',
      'io',
      device,
      'screenshot',
      path.join(directory, 'native-ios-expo-go-unavailable.png'),
    ])
    privateJson('expo-go-unavailable.json', {
      platform,
      actualExpoGo: true,
      nativeAdapterAbsent: true,
      previewLoaded: true,
      saveDisabled: true,
      actualAssetCountUnchanged: true,
    })
  } finally {
    if (installed) run('xcrun', ['simctl', 'uninstall', device, appId])
    if (!wasBooted) run('xcrun', ['simctl', 'shutdown', device])
    privateJson('expo-go-owned-install-cleanup.json', {
      device,
      installedByThisRun: installed,
      uninstalledOwnedInstall: installed,
      restoredInitialBootState: true,
    })
  }
} else if (command === 'signin') {
  await signin()
} else if (command === 'delete-account') {
  await deleteAccount()
} else if (command === 'flow') {
  const flow = option('flow') ?? 'share-card-export'
  if (!/^[a-z-]+$/.test(flow)) throw new Error('flow_name_required')
  maestro(
    flow === 'share-card-export'
      ? 'maestro/share-card-export.yaml'
      : `maestro/story68/${flow}.yaml`
  )
} else if (command === 'release-live-font') {
  privateJson('native-release-live-font-android.json', {
    platform: 'android',
    configuration: 'Release',
    passed: false,
  })
  requireDevice()
  activeLocale = 'en-US'
  await runReleaseLiveFontCommand({
    root,
    directory,
    platform,
    device,
    appId,
    adb,
    maestroBinary,
    maestro,
    read,
    privateJson,
    apkPath: path.resolve(
      option('apk') ??
        path.join(
          root,
          'apps/mobile/android/app/build/outputs/apk/release/app-release.apk'
        )
    ),
  })
} else if (command === 'fallback-focus') {
  requireDevice()
  activeLocale = 'en-US'
  const { runStory68FallbackFocus } = await import('./lib/story68-fallback-focus.mjs')
  await runStory68FallbackFocus({
    root,
    directory,
    device,
    platform,
    appId,
    adb,
    maestro,
    run,
    read,
    privateJson,
    openUrl,
  })
} else if (command === 'share-sheet') {
  requireDevice()
  activeLocale = 'en-US'
  await runStory69ShareSheet({
    root,
    directory,
    device,
    platform,
    appId,
    adb,
    maestro,
    run,
    read,
    privateJson,
    openUrl,
    composerLayout,
    captureApproved,
    catalog: readLocale(),
    ownedDevice: true,
    // CI built, scanned and placed both share-receive APKs before the emulator started.
    shareReceivePrebuilt: process.env.CC68_SHARE_RECEIVE_PREBUILT === '1',
    extract: () =>
      run(process.execPath, [
        fileURLToPath(import.meta.url),
        'extract',
        '--harness',
        directory,
        '--platform',
        platform,
        '--device',
        device,
      ]),
  })
} else if (command === 'share-receive-build') {
  // The two Gradle builds of the share-sheet receive test, without a device, so CI can run them
  // before the emulator starts and cache them by the native fingerprint.
  if (platform !== 'android') throw new Error('share_receive_build_android_only')
  ownedEnv()
  buildShareReceiveApks({ root, adb, run, read })
  console.log('Owned Android share-receive APKs built.')
} else if (command === 'a11y-build') {
  // The Gradle build of the TalkBack proof, without a device. Inside the journey it took 8 to 9
  // minutes beside the emulator and pushed main run 51917309660 past its 25-minute limit, so CI
  // runs it before the emulator starts; `a11y` then finds it up to date.
  if (platform !== 'android') throw new Error('a11y_build_android_only')
  buildAccessibilityFocusTests({
    ...read('public-build-env.json'),
    ANDROID_HOME: process.env.ANDROID_HOME ?? path.dirname(path.dirname(adb)),
  })
  console.log('Owned Android accessibility test APK built.')
} else if (command === 'rapid-watermark') {
  requireDevice()
  const report = { platform, passed: false, stage: 'validating_runtime' }
  privateJson(`native-rapid-watermark-${platform}.json`, report)
  try {
    const connectionString = assertRapidWatermarkRuntime({
      environment: ownedEnv(),
      build: read('public-build-env.json'),
      resources: read('resources.json'),
      apiLog: fs.readFileSync(path.join(directory, 'api.log'), 'utf8'),
    })
    report.stage = 'fresh_runtime'
    // A new JS runtime removes all retained preview keys and resets restricted adapters to real.
    if (platform === 'ios') run('xcrun', ['simctl', 'terminate', device, appId])
    else run(adb, ['-s', device, 'shell', 'am', 'force-stop', appId])
    openUrl(
      `couturecast-story68://expo-development-client/?url=${encodeURIComponent('http://127.0.0.1:8089')}`
    )
    maestro('maestro/story65/open-app.yaml')
    maestro('maestro/story65/set-locale.yaml', { MAESTRO_LOCALE: activeLocale })
    report.stage = 'ready_opener'
    // Feed requests and the visible opener must settle before the table is held.
    maestro('maestro/story68/rapid-ready-outfit.yaml')
    const logPath = path.join(directory, 'api.log')
    const offset = fs.statSync(logPath).size
    const { default: pg } = await import('pg')
    report.stage = 'held_flow'
    const result = await withRapidWatermarkControl({
      withLock: (whileLocked) =>
        withRapidWatermarkLock({
          connectionString,
          createClient: (options) =>
            new pg.Client({
              ...options,
              connectionTimeoutMillis: 2000,
              query_timeout: 2000,
            }),
          whileLocked,
          // Each prepare request's own deadline starts when the API logs its arrival.
          oldestLiveRequestMs: apiPrepareRequestClock({
            file: logPath,
            fromByte: offset,
          }),
        }),
      runFlow: (control, signal) => rapidWatermarkFlow(signal, control),
    })
    report.stage = 'fresh_preview'
    maestro('maestro/story68/rapid-watermark-loaded.yaml')
    maestro('maestro/story68/cancel.yaml')
    report.stage = 'requests'
    const requests = rapidWatermarkRequests(
      fs.readFileSync(logPath).subarray(offset).toString()
    )
    privateJson(`native-rapid-watermark-${platform}.json`, {
      platform,
      passed: true,
      stage: 'completed',
      preparation: 'actual_api_owned_postgresql_source_barrier',
      lockTiming: 'warmed_host_http_handshake',
      freshAppRuntime: true,
      readyOpenerBeforeLock: true,
      ...result,
      ...requests,
    })
    console.log(
      `Native ${platform} actual API rapid watermark passed in ${result.heldMs}ms held time.`
    )
  } catch (error) {
    privateJson(`native-rapid-watermark-${platform}.json`, {
      ...report,
      code: closedRapidWatermarkFailure(error),
    })
    throw error
  }
} else if (command === 'proof') {
  requireDevice()
  if (platform === 'ios') {
    run('xcrun', ['simctl', 'privacy', device, 'revoke', 'photos', appId])
    run('xcrun', ['simctl', 'privacy', device, 'reset', 'photos-add', appId])
    assertIosReadDenied(iosPhotoPermissions())
    openUrl(
      `couturecast-story68://expo-development-client/?url=${encodeURIComponent('http://127.0.0.1:8089')}`
    )
    maestro('maestro/story65/open-app.yaml')
  }
  if (
    platform === 'android' &&
    Number(run(adb, ['-s', device, 'shell', 'getprop', 'ro.build.version.sdk']).trim()) <
      33
  ) {
    const installed = run(adb, ['-s', device, 'shell', 'dumpsys', 'package', appId])
    assertOwnedStory68AppReset({
      appId,
      isolatedBuild: read('public-build-env.json').STORY68_NATIVE_TEST_BUILD,
      debuggable: installed.includes('DEBUGGABLE'),
      explicit: option('reinitialize-owned-app'),
    })
    // API32 has no clear-permission-flags shell command. Initialize this owned app
    // alone, then establish genuine UI Auth before the real permission prompts.
    run(adb, ['-s', device, 'shell', 'pm', 'clear', appId])
    openUrl(
      `couturecast-story68://expo-development-client/?url=${encodeURIComponent('http://127.0.0.1:8089')}`
    )
    maestro('maestro/story65/open-app.yaml')
    await signin()
  }
  maestro('maestro/story68/open-outfit.yaml')
  maestro('maestro/story68/watermark.yaml', { MAESTRO_ON_PREVIEW: previewDigest() })
  captureApproved()
  if (
    platform === 'android' &&
    Number(run(adb, ['-s', device, 'shell', 'getprop', 'ro.build.version.sdk']).trim()) <
      33
  ) {
    const before = nativeOriginalPaths()
    maestro('maestro/story68/denied.yaml')
    maestro('maestro/story68/permanent.yaml')
    if (JSON.stringify(nativeOriginalPaths()) !== JSON.stringify(before))
      throw new Error('denial_created_asset')
    openOsSettings()
    run(adb, [
      '-s',
      device,
      'shell',
      'pm',
      'grant',
      appId,
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ])
    run(adb, ['-s', device, 'shell', 'input', 'keyevent', 'KEYCODE_BACK'])
    maestro('maestro/story68/permission-return.yaml')
    if (JSON.stringify(nativeOriginalPaths()) !== JSON.stringify(before))
      throw new Error('settings_return_auto_saved')
    // Settings grant activates permission only. A second explicit Save follows below.
  }
  if (platform === 'ios') {
    const before = JSON.stringify(nativeOriginalPaths())
    // iOS reports canAskAgain=false after the first real add-only denial.
    maestro('maestro/story68/permanent.yaml')
    if (JSON.stringify(nativeOriginalPaths()) !== before)
      throw new Error('denial_created_asset')
    const settingsEvidence = openOsSettings()
    run('xcrun', ['simctl', 'privacy', device, 'grant', 'photos-add', appId])
    openUrl(
      `couturecast-story68://expo-development-client/?url=${encodeURIComponent('http://127.0.0.1:8089')}`
    )
    maestro('maestro/story65/open-app.yaml')
    maestro('maestro/story68/open-outfit.yaml')
    maestro('maestro/story68/permission-return.yaml')
    if (JSON.stringify(nativeOriginalPaths()) !== before)
      throw new Error('settings_return_auto_saved')
    privateJson('permission-ios.json', {
      platform,
      actualAddOnlyDenial: true,
      readPermissionBeforeSave: iosPhotoPermissions(),
      canAskAgain: false,
      actualSettingsOpened: true,
      settingsEvidence,
      settingsGrantReturnedWithoutImport: true,
      retryableDenialEvidence: IOS_RETRYABLE_DENIAL_EVIDENCE,
    })
  }
  maestro('maestro/story68/save.yaml')
  run(process.execPath, [
    fileURLToPath(import.meta.url),
    'extract',
    '--harness',
    directory,
    '--platform',
    platform,
    '--device',
    device,
  ])
  if (platform === 'ios') {
    const after = iosPhotoPermissions()
    assertIosReadDenied(after, true)
    privateJson('permission-ios.json', {
      ...read('permission-ios.json'),
      readPermissionAfterSave: after,
      readRemainedDenied: true,
      addOnlyGranted: true,
    })
  }
  // Finish the owned dialog before the next command opens Settings through tabs.
  // Extraction and the iOS permission assertions must complete before dismissal.
  maestro('maestro/story68/cancel.yaml')
  console.log('Explicit native save and fresh OS original proof passed.')
} else if (command === 'matrix') {
  requireDevice()
  const report = { platform, cases: [], completed: false }
  // Each sharded lane has its own plan: iOS, or the Android plan of the emulator's API.
  const plan =
    option('shard') === undefined ? undefined : shardPlanFor(platform, androidSdk())
  const shard = plan === undefined ? undefined : parseShard(plan, option('shard'))
  let before
  const mark = (id) => {
    report.cases.push({ id, passed: true })
    privateJson(`native-matrix-${platform}.json`, report)
  }
  const fixture = (mode) =>
    openUrl(`couturecast-story68://__story68__/share-card?mode=${mode}`)
  const close = () => maestro('maestro/story68/cancel.yaml')
  const open = (source) =>
    maestro(
      `maestro/story68/open-${source}.yaml`,
      platform === 'ios' && source === 'outfit' && activeLocale === 'pt-PT'
        ? { MAESTRO_CC68_REQUIRE_TODAY_DETAILS: '1' }
        : {}
    )
  const originals = () => JSON.stringify(nativeOriginalPaths().sort())
  const assertUnchanged = (before) => {
    if (originals() !== before) throw new Error('unexpected_native_import')
  }
  const extract = (name) => {
    run(process.execPath, [
      fileURLToPath(import.meta.url),
      'extract',
      '--harness',
      directory,
      '--platform',
      platform,
      '--device',
      device,
    ])
    fs.copyFileSync(
      path.join(directory, `original-proof-${platform}.json`),
      path.join(directory, `original-proof-${platform}-${name}.json`)
    )
    fs.copyFileSync(
      path.join(directory, `saved-original-${platform}.png`),
      path.join(directory, `saved-original-${platform}-${name}.png`)
    )
  }
  const screenshot = (name) => {
    const output = path.join(directory, `native-${platform}-${name}.png`)
    if (platform === 'ios') run('xcrun', ['simctl', 'io', device, 'screenshot', output])
    else
      fs.writeFileSync(
        output,
        spawnSync(adb, ['-s', device, 'exec-out', 'screencap', '-p']).stdout
      )
  }
  // Learning path Step 121: prove the Activity restyles behind the same focused Dialog.
  const systemBarsCommand = (...args) =>
    run(adb, ['-s', device, 'shell', ...args], {}, root, undefined, 5_000)
  const windowDump = () => systemBarsCommand('dumpsys', 'window')
  const applyAndroidNightMode = (mode) =>
    systemBarsCommand('cmd', 'uimode', 'night', mode)
  const setAndroidNightMode = async (mode) => {
    applyAndroidNightMode(mode)
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  // Real Settings controls establish locale; no direct i18n test setter is used.
  activeLocale = 'en-US'
  maestro('maestro/story65/set-locale.yaml', { MAESTRO_LOCALE: activeLocale })
  if (inMatrixSection(plan, shard, 'pre-locale')) {
    const beforePreparation = originals()
    fixture('prepare_deferred')
    maestro('maestro/story68/preparing-cancel.yaml')
    fixture('release')
    maestro('maestro/story68/no-late-feedback.yaml')
    assertUnchanged(beforePreparation)
    mark('M-CANCEL:preparation-before-commit')
    fixture('real')
    open('post')
    captureApproved()
    maestro('maestro/story68/save.yaml')
    extract('post')
    mark('M-POST M-SAVE')
    await proveEditedCommunitySave(extract, mark)
    maestro('maestro/story68/close-post-share.yaml')
    const detector = await runNativeFaceDetectorProbe({
      root,
      device,
      platform,
      appId,
      adb,
      run,
      openUrl,
    })
    console.log(JSON.stringify({ osLocalFaceDetector: detector }))
    if (platform === 'ios') {
      maestro('maestro/story68/community-draft-background-ios.yaml')
      mark('M-A11Y:community-draft-native-host-foreground')
    }
    open('outfit')
    maestro('maestro/story68/watermark.yaml', { MAESTRO_ON_PREVIEW: previewDigest() })
    captureApproved()
    const retained = read(`approved-${platform}.json`).sha256
    before = originals()
    close()
    open('outfit')
    captureApproved()
    if (read(`approved-${platform}.json`).sha256 !== retained)
      throw new Error('reopen_composition_changed')
    assertUnchanged(before)
    mark('M-CANCEL M-WATERMARK')
    for (const mode of ['cache_failure', 'storage', 'offline']) {
      before = originals()
      fixture(mode)
      maestro('maestro/story68/failure.yaml', {
        MAESTRO_FAILURE:
          readLocale().shareCard[mode === 'offline' ? 'offline' : 'storage'],
      })
      assertUnchanged(before)
      mark(mode === 'offline' ? 'M-OFFLINE' : `M-STORAGE:${mode}`)
      // Retry prepares a fresh preview; the next Save takes a new final authorization.
      fixture('real')
      maestro('maestro/story68/retry.yaml')
      assertUnchanged(before)
      captureApproved()
      maestro('maestro/story68/save.yaml')
      extract(`retry-${mode}`)
      mark(`${mode === 'offline' ? 'M-OFFLINE' : `M-STORAGE:${mode}`}:retry-recovers`)
      before = originals()
    }
    fixture('real')
    close()
    fixture('unavailable')
    open('outfit')
    maestro('maestro/story68/unavailable.yaml')
    assertUnchanged(before)
    mark('M-NATIVE-UNAVAILABLE:restricted-adapter-boundary')
    close()
    fixture('limited')
    open('outfit')
    captureApproved()
    maestro('maestro/story68/save.yaml')
    extract('limited')
    mark('U-PERMISSION-LIMITED:native-adapter-integration')
    close()
  }
  fixture('real')
  for (const locale of localesForShard(plan, shard)) {
    activeLocale = locale
    if (platform === 'ios') recordIosHostSample('locale-loop', { root })
    maestro('maestro/story65/set-locale.yaml', { MAESTRO_LOCALE: locale })
    open('outfit')
    maestro('maestro/story68/localized.yaml')
    const catalog = JSON.parse(
      fs.readFileSync(
        path.join(root, `apps/api/src/modules/share-cards/assets/${locale}.json`)
      )
    )
    const body = [
      catalog.outfit,
      catalog.scenarios.morning,
      ...['top', 'bottom', 'shoes'].map((category) => catalog.categories[category]),
      'CoutureCast',
    ].join('. ')
    const matchesLabel = (expected) => {
      const hierarchy = JSON.parse(hierarchyOutput())
      const findPreview = (node) =>
        node.attributes?.['resource-id']?.includes('share-card-preview-loaded-')
          ? node.attributes
          : (node.children ?? []).map(findPreview).find(Boolean)
      const image = findPreview(hierarchy)
      return image && [image.text, image.accessibilityText].includes(expected)
    }
    const waitLabel = async (expected) => {
      for (let n = 0; n < 10; n++) {
        if (matchesLabel(expected)) return
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      throw new Error('localized_full_preview_label_mismatch')
    }
    await waitLabel(`${body}. ${catalog.watermarkRole}: CoutureCast`)
    maestro('maestro/story68/toggle-once.yaml', {
      MAESTRO_PREVIOUS_PREVIEW: previewDigest(),
    })
    await waitLabel(body)
    maestro('maestro/story68/toggle-once.yaml', {
      MAESTRO_PREVIOUS_PREVIEW: previewDigest(),
    })
    await waitLabel(`${body}. ${catalog.watermarkRole}: CoutureCast`)
    let expectedParent
    if (platform === 'android') {
      assertShareCardDialogStatusBar(windowDump(), appId)
      mark(`M-A11Y:dark-dialog-status-icons:${locale}`)
      if (locale === 'en-US')
        expectedParent = await proveShareCardDialogAppearance({
          appId,
          windowDump,
          readNightMode: () => systemBarsCommand('cmd', 'uimode', 'night'),
          setNightMode: applyAndroidNightMode,
          observe: (record) =>
            console.log(JSON.stringify({ shareCardDialogAppearance: record })),
        })
    }
    screenshot(locale)
    mark(`M-LOCALE:${locale}`)
    close()
    if (expectedParent)
      await proveShareCardParentAppearance({
        appId,
        windowDump,
        expected: expectedParent,
        observe: (record) =>
          console.log(JSON.stringify({ shareCardDialogDismissal: record })),
      })
  }
  if (inMatrixSection(plan, shard, 'large-text')) {
    activeLocale = 'pt-PT'
    maestro('maestro/story65/set-locale.yaml', { MAESTRO_LOCALE: activeLocale })
    const previousFont =
      platform === 'ios'
        ? run('xcrun', ['simctl', 'ui', device, 'content_size']).trim()
        : undefined
    const verifyLargeText = () => {
      open('outfit')
      maestro('maestro/story68/large-text.yaml')
      screenshot('large-text')
      close()
      mark('M-A11Y:large-text-pt-PT')
    }
    if (platform === 'android') {
      await withColdAndroidFontScale(
        { appId, adb, device, run, openUrl, maestro },
        verifyLargeText
      )
    } else {
      try {
        run('xcrun', ['simctl', 'ui', device, 'content_size', 'accessibility-medium'])
        verifyLargeText()
      } finally {
        run('xcrun', ['simctl', 'ui', device, 'content_size', previousFont])
      }
    }
  }
  if (
    inMatrixSection(plan, shard, 'precommit-lifecycle') ||
    inMatrixSection(plan, shard, 'save-lifecycle')
  ) {
    activeLocale = 'en-US'
    maestro('maestro/story65/set-locale.yaml', { MAESTRO_LOCALE: activeLocale })
  }
  if (inMatrixSection(plan, shard, 'precommit-lifecycle')) {
    for (const lifecycle of ['close', 'navigation']) {
      fixture('real')
      open('outfit')
      captureApproved()
      const retainedDigest = read(`approved-${platform}.json`).sha256
      close()
      open('outfit')
      captureApproved()
      if (read(`approved-${platform}.json`).sha256 !== retainedDigest)
        throw new Error('retained_precommit_preview_changed')
      fixture('authorization_deferred')
      before = originals()
      maestro('maestro/story68/precommit-cancel.yaml')
      if (lifecycle === 'navigation') maestro('maestro/story68/navigate-pending.yaml')
      fixture('release')
      maestro('maestro/story68/no-late-feedback.yaml')
      assertUnchanged(before)
      fixture('real')
      open('outfit')
      captureApproved()
      if (read(`approved-${platform}.json`).sha256 !== retainedDigest)
        throw new Error('cancelled_precommit_composition_changed')
      maestro('maestro/story68/precommit-reopened.yaml')
      assertUnchanged(before)
      close()
      mark(`M-CANCEL M-SINGLE-WRITE:precommit-authorization-${lifecycle}`)
    }
  }
  if (inMatrixSection(plan, shard, 'save-lifecycle')) {
    for (const lifecycle of ['close', 'navigation', 'signout']) {
      fixture('deferred')
      open('outfit')
      captureApproved()
      before = originals()
      maestro('maestro/story68/pending.yaml')
      assertUnchanged(before)
      mark('M-SAVE-OWNERSHIP:current-saving')
      if (lifecycle === 'close') {
        open('outfit')
        maestro('maestro/story68/pending-reopened.yaml')
        mark('M-SAVE-OWNERSHIP:reopened-finishing')
      }
      if (lifecycle !== 'close') maestro('maestro/story68/navigate-pending.yaml')
      if (lifecycle === 'signout') maestro('maestro/story68/signout.yaml')
      fixture('release')
      for (let n = 0; n < 80 && originals() === before; n++)
        await new Promise((resolve) => setTimeout(resolve, 100))

      if (lifecycle === 'close') {
        maestro('maestro/story68/pending-settled.yaml', {
          MAESTRO_ON_PREVIEW: read(`approved-${platform}.json`).sha256,
        })
        mark('M-WATERMARK:reopen-after-settlement')
        close()
      }
      maestro('maestro/story68/no-late-feedback.yaml')
      extract(`pending-${lifecycle}`)
      mark(`M-SINGLE-WRITE M-IDENTITY:${lifecycle}`)
      fixture('real')
      if (lifecycle === 'signout') await signin()
    }
  }
  // Native pixel evidence of the stalled notification-settings state in both color schemes.
  const setAppearance = async (scheme) => {
    if (platform === 'android')
      return setAndroidNightMode(scheme === 'dark' ? 'yes' : 'no')
    run('xcrun', ['simctl', 'ui', device, 'appearance', scheme])
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  if (inMatrixSection(plan, shard, 'prefs-failed')) {
    fixture('prefs_unavailable')
    try {
      maestro('maestro/story68/prefs-failed.yaml')
      for (const scheme of ['light', 'dark']) {
        await setAppearance(scheme)
        screenshot(`prefs-failed-${scheme}`)
      }
      mark('M-UI:prefs-failed-state-light-dark')
    } finally {
      await setAppearance('light')
      fixture('real')
    }
  }
  report.completed = true
  privateJson(`native-matrix-${platform}.json`, report)
  console.log(`Native ${platform} matrix passed ${report.cases.length} cases.`)
} else if (command === 'permission-baseline') {
  // The permission state `proof` leaves behind, for the shard that does not run `proof`. On iOS
  // that is Photos read denied and add-only granted: without it the first Save shows the add-only
  // prompt instead of Saving. On API32 it is WRITE_EXTERNAL_STORAGE, which Saves need there.
  requireDevice()
  if (platform === 'ios') {
    run('xcrun', ['simctl', 'privacy', device, 'revoke', 'photos', appId])
    run('xcrun', ['simctl', 'privacy', device, 'grant', 'photos-add', appId])
    assertIosReadDenied(iosPhotoPermissions(), true)
    // proof relaunches the dev client after its grant; do the same so the app reads the
    // permission in a fresh JS runtime and the next flow starts on the tabs.
    openUrl(
      `couturecast-story68://expo-development-client/?url=${encodeURIComponent('http://127.0.0.1:8089')}`
    )
    maestro('maestro/story65/open-app.yaml')
  } else if (androidSdk() < 33) {
    run(adb, [
      '-s',
      device,
      'shell',
      'pm',
      'grant',
      appId,
      'android.permission.WRITE_EXTERNAL_STORAGE',
    ])
    const granted = run(adb, ['-s', device, 'shell', 'dumpsys', 'package', appId])
    if (!granted.includes('android.permission.WRITE_EXTERNAL_STORAGE: granted=true'))
      throw new Error('android_storage_permission_not_granted')
    // Reopen the dev client cold, as the large-text section does, so the next flow starts on
    // the tabs of a runtime that has the permission.
    run(adb, ['-s', device, 'shell', 'am', 'force-stop', appId])
    openUrl(
      `couturecast-story68://expo-development-client/?url=${encodeURIComponent('http://127.0.0.1:8089')}`
    )
    maestro('maestro/story65/open-app.yaml')
  }
} else if (command === 'fixture') {
  const mode = option('mode')
  if (
    ![
      'real',
      'limited',
      'prepare_deferred',
      'authorization_deferred',
      'permission_denied',
      'permission_permanent',
      'storage',
      'cache_failure',
      'offline',
      'unavailable',
      'deferred',
      'release',
      ...SHARE_FIXTURE_MODES,
    ].includes(mode)
  )
    throw new Error('fixture_mode_required')
  openUrl(`couturecast-story68://__story68__/share-card?mode=${mode}`)
} else if (command === 'settings') {
  console.log(
    JSON.stringify({ platform, actualSettingsOpened: true, ...openOsSettings() })
  )
} else if (command === 'snapshot') {
  captureApproved()
} else if (command === 'extract') {
  requireDevice()
  const approved = read(`approved-${platform}.json`)
  if (option('build') === 'release')
    approved.sha256 = releaseSavedDigest(
      readSavedCards(path.join(directory, SAVED_CARDS_FILE))
    )
  const output = path.join(directory, `saved-original-${platform}.png`)
  let bytes
  const freshResources = nativeOriginalPaths().filter(
    (file) => !approved.priorResources?.includes(file)
  )
  if (!Array.isArray(approved.priorResources))
    throw new Error('pre_save_resource_baseline_required')
  const freshPngs = freshResources.filter((file) => /\.png$/i.test(file))
  if (freshPngs.length !== 1) throw new Error('exactly_one_fresh_original_required')
  if (platform === 'android') {
    const rows = run(adb, [
      '-s',
      device,
      'shell',
      'content',
      'query',
      '--uri',
      'content://media/external/images/media',
      '--projection',
      '_id:_data:_display_name',
    ])
    const files = [...rows.matchAll(/_data=([^,\r\n]+)/g)]
      .map((match) => match[1])
      .filter((file) => /\/cc68-[a-f0-9-]+\.png$/.test(file))
      .filter((file) => freshResources.includes(file))
    const temporary = fs.mkdtempSync(path.join(directory, '.save-extraction-'))
    try {
      const candidatePath = path.join(temporary, 'candidate.png')
      for (const file of files) {
        run(adb, ['-s', device, 'pull', file, candidatePath])
        const candidate = fs.readFileSync(candidatePath)
        if (createHash('sha256').update(candidate).digest('hex') === approved.sha256) {
          bytes = candidate
          break
        }
      }
    } finally {
      fs.rmSync(temporary, { recursive: true, force: true })
    }
  } else {
    const devices = JSON.parse(run('xcrun', ['simctl', 'list', 'devices', '--json']))
    const selected = Object.values(devices.devices)
      .flat()
      .find((entry) => entry.udid === device)
    if (!selected) throw new Error('owned_simulator_required')
    const media = path.join(selected.dataPath, 'Media/DCIM')
    const visit = (directory) =>
      fs.existsSync(directory)
        ? fs
            .readdirSync(directory, { withFileTypes: true })
            .flatMap((entry) =>
              entry.isDirectory()
                ? visit(path.join(directory, entry.name))
                : [path.join(directory, entry.name)]
            )
        : []
    for (const file of visit(media).filter((file) => freshResources.includes(file))) {
      const candidate = fs.readFileSync(file)
      if (createHash('sha256').update(candidate).digest('hex') === approved.sha256) {
        bytes = candidate
        break
      }
    }
  }
  if (!bytes) throw new Error('actual_os_original_not_found')
  if (platform === 'android') {
    assertShareCardCacheEmpty({
      shell: (...args) => run(adb, ['-s', device, 'shell', ...args]),
      appId,
      release: option('build') === 'release',
    })
  } else {
    const container = run('xcrun', [
      'simctl',
      'get_app_container',
      device,
      appId,
      'data',
    ]).trim()
    const cache = path.join(container, 'Library/Caches/share-cards')
    if (
      fs.existsSync(cache) &&
      fs.readdirSync(cache).some((file) => /^cc68-.*\.png$/.test(file))
    )
      throw new Error('settled_feature_cache_not_cleaned')
  }
  const { validateShareCardPng } = await import('@couture/api-client')
  validateShareCardPng(bytes)
  fs.writeFileSync(output, bytes, { mode: 0o600 })
  privateJson(`original-proof-${platform}.json`, {
    sha256: approved.sha256,
    bytes: bytes.length,
    resource: output,
    newNativeResources: freshResources,
    exactOneNewAsset: true,
    featureCacheEmpty: true,
    chunks: ['IHDR', 'IDAT', 'IEND'],
  })
  console.log(
    JSON.stringify({
      proof: 'actual_os_original_matches_approved_preview',
      platform,
      bytes: bytes.length,
    })
  )
} else if (command === 'inspect-png') {
  const expected = option('sha256')
  const file = option('file')
  if (!file || !/^[a-f0-9]{64}$/.test(expected ?? ''))
    throw new Error('file_and_preview_digest_required')
  const bytes = fs.readFileSync(file)
  const { validateShareCardPng } = await import('@couture/api-client')
  validateShareCardPng(bytes)
  if (createHash('sha256').update(bytes).digest('hex') !== expected)
    throw new Error('saved_original_mismatch')
  console.log(
    JSON.stringify({
      proof: 'saved_original_matches_approved_preview',
      bytes: bytes.length,
      chunks: ['IHDR', 'IDAT', 'IEND'],
    })
  )
} else {
  throw new Error(
    'Use serve, metro or inspect-png; native test/extraction commands require an explicit device and built client.'
  )
}
