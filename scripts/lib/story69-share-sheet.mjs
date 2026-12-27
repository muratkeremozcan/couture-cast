// Story 6.9 Task 14 step 1 owner: run the share-sheet proof in `scripts/lib/story69-share-sheet.mjs`
// Story 6.9 `share-sheet` native command: the fixture share outcomes, the real-sheet smoke and the
// native presenter or receiver test, on the owned device the runner was given. Public output is
// closed: case ids and failure codes, never digests, file names or paths.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFile, spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { xcodebuildFailureReport } from './share-card-audit-report.mjs'
import {
  followAndroidReceiverReturn,
  readAndroidReceiverReturnShape,
} from './share-card-native-diagnostics.mjs'
import {
  assertNativeFaceCoverLandmarks,
  NATIVE_COVER_FLOW,
} from './story101-native-face-cover.mjs'
import { story68FocusObservationHandler } from './story68-ios-focus-observation.mjs'

// Story CC-8.15 (Step 118): every Gradle build runs through the resolution retry, whose retries
// ask Google's Maven Central mirror first, so a Maven Central 429 does not fail the lane.
const GRADLE_RESOLUTION_RETRY = fileURLToPath(
  new URL('../ci/gradle-resolution-retry.mjs', import.meta.url)
)

/** A handoff is named by its per-share directory, which holds one `couturecast-card.png`. */
export const SHARE_FILE_PATTERN = /^cc69-share-[a-f0-9-]+(?:~.+)?$/i
const SHARE_PUBLIC_NAME = 'couturecast-card.png'
export const SHARE_LEASE_MS = 30 * 60_000
// A file written in the same second as the device clock read can read up to a second ahead.
const CLOCK_TOLERANCE_MS = 2_000
const DEV_CLIENT_URL = `couturecast-story68://expo-development-client/?url=${encodeURIComponent('http://127.0.0.1:8089')}`
const FIXTURE_URL = 'couturecast-story68://__story68__/share-card?mode='

export const SHARE_FIXTURE_MODES = Object.freeze([
  'real',
  'share_completed_instagram',
  'share_chosen_pinterest',
  'share_target_other',
  'share_closed',
  'share_not_confirmed',
  'share_failed',
  'share_unavailable',
  'face_encode_failure_once',
])

/** Catalog keys under `shareCard` and the Maestro variables the share flows read them from. */
export const SHARE_COPY_ENV = Object.freeze({
  sharing: 'MAESTRO_SHARING',
  shared: 'MAESTRO_SHARED',
  sentToApp: 'MAESTRO_SENT_TO_APP',
  shareClosed: 'MAESTRO_SHARE_CLOSED',
  shareFailed: 'MAESTRO_SHARE_FAILED',
  shareUnavailable: 'MAESTRO_SHARE_UNAVAILABLE',
})

/**
 * The share copy as Maestro text selectors. Maestro matches text as a regular expression, so the
 * copy is escaped and an ellipsis or a question mark in any locale matches itself.
 */
export function shareCopyEnv(catalog) {
  const copy = catalog?.shareCard ?? {}
  return Object.fromEntries(
    Object.entries(SHARE_COPY_ENV).map(([key, name]) => {
      const value = copy[key]
      if (typeof value !== 'string' || !value.trim())
        throw new Error('share_copy_missing')
      return [name, value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')]
    })
  )
}

/**
 * The plan, in run order. Consecutive steps settle on different copy, so a step can never pass on
 * the copy its predecessor left (tap-share.yaml also asserts this). `save` proves the lock was
 * released with a real Save and its original; `handoff` proves the exact preview bytes reached a
 * fresh leased cc69-share file; `relaunch` closes the composer, restarts the app and proves the
 * same file is still leased.
 */
export const SHARE_SHEET_STEPS = Object.freeze({
  ios: Object.freeze([
    { id: 'M-SHARE-FAILED', mode: 'share_failed', flow: 'share-failed.yaml', save: true },
    {
      id: 'M-SHARE-COMPLETED',
      mode: 'share_completed_instagram',
      flow: 'share-completed.yaml',
    },
    { id: 'M-SHARE-CLOSED', mode: 'share_closed', flow: 'share-closed.yaml' },
    { id: 'M-SHARE-OTHER', mode: 'share_target_other', flow: 'share-other.yaml' },
  ]),
  android: Object.freeze([
    { id: 'M-SHARE-FAILED', mode: 'share_failed', flow: 'share-failed.yaml', save: true },
    {
      id: 'M-SHARE-UNAVAILABLE',
      mode: 'share_unavailable',
      flow: 'share-unavailable.yaml',
      save: true,
    },
    { id: 'M-SHARE-CLOSED', mode: 'share_closed', flow: 'share-closed.yaml' },
    { id: 'M-SHARE-OTHER', mode: 'share_target_other', flow: 'share-other.yaml' },
    {
      id: 'M-SHARE-NOT-CONFIRMED',
      mode: 'share_not_confirmed',
      flow: 'share-not-confirmed.yaml',
    },
    {
      id: 'M-SHARE-CHOSEN',
      mode: 'share_chosen_pinterest',
      flow: 'share-chosen.yaml',
      handoff: true,
      save: true,
      relaunch: true,
    },
    {
      id: 'M-SHARE-SHEET-ANDROID',
      mode: 'real',
      flow: 'share-sheet.yaml',
      handoff: true,
    },
  ]),
})

/**
 * The native test each platform runs after the flows, with the case ids it reports. On iOS the
 * real sheet's open and dismiss (M-SHARE-SHEET-IOS) runs inside ShareCardShareSheetUITests: Maestro
 * cannot see UIActivityViewController on the CI simulator (iOS 18.5, run 41179795488), and the
 * XCUITest already presents the real sheet, so it closes it and proves the handoff file too.
 */
export const SHARE_SHEET_NATIVE_CASES = Object.freeze({
  ios: Object.freeze(['M-SHARE-SHEET-IOS', 'N-IOS-PRESENTER-UI']),
  android: Object.freeze(['N-AND-RECEIVE']),
})

const FRESH_RUNTIME_FLOWS = [
  'maestro/story65/open-app.yaml',
  'maestro/story65/set-locale.yaml',
]
const OPEN_FLOW = 'maestro/story68/open-outfit.yaml'
const CLOSE_FLOW = 'maestro/story68/cancel.yaml'
const SAVE_FLOW = 'maestro/story68/save.yaml'

/** Every Maestro flow the command runs on a platform, in order; the lane budget counts these. */
export function shareSheetFlowRuns(platform, { ownedDevice = true } = {}) {
  const steps = SHARE_SHEET_STEPS[platform]
  if (!steps) throw new Error('share_sheet_platform_required')
  return [
    ...FRESH_RUNTIME_FLOWS,
    OPEN_FLOW,
    ...steps.flatMap((step) => [
      `maestro/story68/${step.flow}`,
      ...(step.save ? [SAVE_FLOW] : []),
      ...(step.relaunch ? [CLOSE_FLOW, ...FRESH_RUNTIME_FLOWS, OPEN_FLOW] : []),
    ]),
    CLOSE_FLOW,
    ...(platform === 'android' && ownedDevice
      ? [OPEN_POST_FLOW, NATIVE_COVER_FLOW, COVERED_SHARE_FLOW, CLOSE_POST_FLOW]
      : []),
  ]
}

const COMPOSER_ACTIONS = new Set(
  ['save', 'share', 'retry', 'refresh', 'settings', 'cancel'].map(
    (name) => `share-card-${name}`
  )
)

/**
 * The composer's state from one hierarchy read: the loaded preview's digest and Share's offset
 * below the preview's bottom edge, in the platform's hierarchy units. Only the feedback slot sits
 * between the two, and the offset holds while the composer scrolls, so a changed offset means
 * status or error copy moved Share, the iPad popover anchor. `actionsInView` says Cancel and every
 * other action shown end inside the composer's scroll view (Android) or the screen (iOS, whose
 * hierarchy has no scroll view node), so none of them needs a scroll.
 */
export function readComposerLayout(hierarchy) {
  let preview
  let share
  let viewport
  let screen = 0
  const actions = new Map()
  const visit = (node) => {
    const id = node?.attributes?.['resource-id'] ?? ''
    const bounds = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(
      node?.attributes?.bounds ?? ''
    )
    if (bounds) {
      const [left, top, bottom] = [
        Number(bounds[1]),
        Number(bounds[2]),
        Number(bounds[4]),
      ]
      const digest = /^share-card-preview-loaded-([a-f0-9]{64})$/.exec(id)?.[1]
      if (digest) preview = { digest, bottom }
      if (id === 'share-card-share') share = { top, height: bottom - top }
      if (COMPOSER_ACTIONS.has(id)) actions.set(id, bottom)
      if (/ScrollView/.test(node.attributes.class ?? '') && viewport === undefined)
        viewport = bottom
      if (left === 0 && top === 0) screen = Math.max(screen, bottom)
    }
    for (const child of node?.children ?? []) visit(child)
  }
  visit(JSON.parse(hierarchy))
  if (!preview) throw new Error('loaded_approved_preview_required')
  if (!share || !(share.height > 0)) throw new Error('share_action_required')
  const fold = viewport ?? screen
  return {
    digest: preview.digest,
    share: { offset: share.top - preview.bottom, height: share.height },
    actionsInView:
      actions.has('share-card-cancel') &&
      [...actions.values()].every((bottom) => bottom <= fold),
  }
}

/** Every composer action, Cancel included, shows without scrolling (Story 6.9 composer fit). */
export function assertActionsInView(layout) {
  if (layout.actionsInView !== true) throw new Error('composer_action_below_fold')
}

/**
 * A step's copy replaced the earlier state's (resting, one line or two) in the reserved feedback
 * slot, so Share kept its frame.
 */
export function assertShareStill(previous, settled) {
  if (
    settled.share.offset !== previous.share.offset ||
    settled.share.height !== previous.share.height
  )
    throw new Error('share_action_moved')
}

/** Save proofs the command runs on a platform; each costs one extract. */
export const shareSheetSaveProofs = (platform) =>
  (SHARE_SHEET_STEPS[platform] ?? []).filter((step) => step.save).length

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/**
 * Proves one attempt handed off exactly the previewed bytes: exactly one cc69-share file is new
 * since `before`, it is a PNG whose SHA256 equals the preview digest, and its modification time
 * (the lease age) is inside the 30 minute lease. Returns the file name for later lease checks.
 */
export function assertFreshShareFile(store, before, digest) {
  const fresh = store.list().filter((name) => !before.includes(name))
  if (fresh.length !== 1) throw new Error('share_handoff_file_count')
  assertLeasedShareFile(store, fresh[0], digest)
  return fresh[0]
}

/** The named handoff file is still present, unchanged and inside its lease. */
export function assertLeasedShareFile(store, name, digest) {
  if (!SHARE_FILE_PATTERN.test(name) || !store.list().includes(name))
    throw new Error('share_handoff_file_removed')
  const bytes = store.read(name)
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE) || sha256(bytes) !== digest)
    throw new Error('share_handoff_digest_mismatch')
  const age = store.ageMs(name)
  if (!Number.isFinite(age) || age < -CLOCK_TOLERANCE_MS || age >= SHARE_LEASE_MS)
    throw new Error('share_handoff_lease_invalid')
}

/** The app's `cache/share-cards` handoff files on the owned simulator, read from its container. */
export function iosShareFileStore(ctx) {
  return containerShareFileStore(() =>
    ctx
      .run('xcrun', ['simctl', 'get_app_container', ctx.device, ctx.appId, 'data'])
      .trim()
  )
}

/** The same files under an app data container the caller has already looked up. */
export function containerShareFileStore(container) {
  const directory = () => path.join(container(), 'Library/Caches/share-cards')
  const file = (name, dir = directory()) => {
    if (!SHARE_FILE_PATTERN.test(name)) throw new Error('share_handoff_file_removed')
    return path.join(dir, name, SHARE_PUBLIC_NAME)
  }
  return {
    list: () => {
      const dir = directory()
      return fs.existsSync(dir)
        ? fs
            .readdirSync(dir)
            .filter((name) => SHARE_FILE_PATTERN.test(name))
            .filter((name) => fs.existsSync(file(name, dir)))
            .sort()
        : []
    },
    read: (name) => fs.readFileSync(file(name)),
    // The simulator shares the host clock.
    ageMs: (name) => Date.now() - fs.statSync(file(name)).mtimeMs,
  }
}

/** The same files on the owned emulator, read through `run-as` in the debuggable app's sandbox. */
export function androidShareFileStore(ctx, execute = spawnSync) {
  const shell = (args) =>
    ctx.run(ctx.adb, ['-s', ctx.device, 'shell', 'run-as', ctx.appId, ...args])
  const relative = (name) => {
    if (!SHARE_FILE_PATTERN.test(name)) throw new Error('share_handoff_file_removed')
    return `cache/share-cards/${name}/${SHARE_PUBLIC_NAME}`
  }
  return {
    // `cache` always exists; `cache/share-cards` only after the first share or save.
    list: () =>
      shell(['find', 'cache', '-maxdepth', '3', '-name', SHARE_PUBLIC_NAME])
        .split(/\r?\n/)
        .map((line) =>
          /^cache\/share-cards\/([^/]+)\/couturecast-card\.png$/.exec(line.trim())
        )
        .map((match) => match?.[1])
        .filter((name) => name !== undefined && SHARE_FILE_PATTERN.test(name))
        .sort(),
    read: (name) => {
      const result = execute(
        ctx.adb,
        ['-s', ctx.device, 'exec-out', 'run-as', ctx.appId, 'cat', relative(name)],
        { maxBuffer: 30 * 1024 * 1024, timeout: 60_000 }
      )
      if (result.status !== 0 || result.error)
        throw new Error('share_handoff_file_removed')
      return Buffer.from(result.stdout)
    },
    ageMs: (name) => {
      const modified = Number(shell(['stat', '-c', '%Y', relative(name)]).trim())
      const now = Number(
        ctx.run(ctx.adb, ['-s', ctx.device, 'shell', 'date', '+%s']).trim()
      )
      return (now - modified) * 1000
    },
  }
}

/** The share-card-native-share Android namespace, read from the module's own Gradle file. */
export function shareModuleNamespace(root) {
  for (const name of ['build.gradle', 'build.gradle.kts']) {
    const file = path.join(
      root,
      'apps/mobile/modules/share-card-native-share/android',
      name
    )
    if (!fs.existsSync(file)) continue
    const match = /^\s*namespace\s*=?\s*["']([A-Za-z][\w.]*)["']/m.exec(
      fs.readFileSync(file, 'utf8')
    )
    if (match) return match[1]
  }
  throw new Error('share_receive_namespace_required')
}

// ASSUMPTION (workstream B owns the module): Expo autolinking names a local module's Gradle
// project after its directory, as it does for `:accessibility-focus`, so the androidTest APK is
// share-card-native-share-debug-androidTest.apk and the test class is
// `<namespace>.ShareCardShareReceiveTest`, run by AndroidJUnitRunner from `<namespace>.test`.
export const SHARE_RECEIVE_GRADLE_TASK =
  ':share-card-native-share:assembleDebugAndroidTest'
export const SHARE_RECEIVE_APK =
  'apps/mobile/modules/share-card-native-share/android/build/outputs/apk/androidTest/debug/share-card-native-share-debug-androidTest.apk'
export const SHARE_RECEIVE_TEST_CLASS = 'ShareCardShareReceiveTest'

/**
 * V15: the second app the receive test picks in the real chooser, so another UID reads the card
 * through the forwarded grant. It builds from the module's standalone Gradle project, never the
 * app's, and leaves the device once the instrumentation is done.
 */
export const SHARE_RECEIVER_PROJECT =
  'apps/mobile/modules/share-card-native-share/android/unit-tests'
export const SHARE_RECEIVER_GRADLE_TASK = ':test-receiver:assembleDebug'
export const SHARE_RECEIVER_APK =
  'apps/mobile/modules/share-card-native-share/android/test-receiver/build/outputs/apk/debug/test-receiver-debug.apk'
const COVERED_SHARE_FLOW = 'maestro/story68/share-covered-community-android.yaml'
const OPEN_POST_FLOW = 'maestro/story68/open-post.yaml'
const CLOSE_POST_FLOW = 'maestro/story68/close-post-share.yaml'
export const SHARE_RECEIVER_PACKAGE = 'expo.modules.sharecardnativeshare.receiver'

/** The receive androidTest source, under the module's namespace package. */
export const shareReceiveTestSource = (namespace) =>
  `apps/mobile/modules/share-card-native-share/android/src/androidTest/java/${namespace.replaceAll('.', '/')}/${SHARE_RECEIVE_TEST_CLASS}.kt`

/**
 * How many tests the receive class declares: every `@Test` annotation outside comments, ignored
 * or not. JUnit's `OK (n tests)` counts only tests that ran, so an `@Ignore` on the sibling or
 * out-of-scope denial test leaves the run one short of this and fails it.
 */
export function shareReceiveExpectedTests(root, namespace) {
  let source
  try {
    source = fs.readFileSync(path.join(root, shareReceiveTestSource(namespace)), 'utf8')
  } catch {
    throw new Error('share_receive_android_test_failed')
  }
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  const expected = (code.match(/@Test\b/g) ?? []).length
  if (expected < 1) throw new Error('share_receive_android_test_failed')
  return expected
}

/** Passes only an instrumentation run that ran every declared test and reported nothing else. */
export function assertShareReceiveInstrumentation(log, expected) {
  const ok = /^OK \((\d+) tests?\)\s*$/m.exec(log)
  if (
    !Number.isSafeInteger(expected) ||
    expected < 1 ||
    !ok ||
    Number(ok[1]) !== expected ||
    /FAILURES!!!|INSTRUMENTATION_FAILED|INSTRUMENTATION_RESULT: shortMsg=|Process crashed/.test(
      log
    )
  )
    throw new Error('share_receive_android_test_failed')
  return { tests: Number(ok[1]) }
}

/**
 * The manifests `SHARE_RECEIVE_GRADLE_TASK` generates: the module's merged library manifest (what
 * it contributes to the app) and the androidTest package the receive test runs in. The app's own
 * manifest keeps READ/WRITE_EXTERNAL_STORAGE for the legacy picker and add-only save, so the
 * module's contribution is checked here and never the app's.
 */
export const SHARE_RECEIVE_MANIFESTS = Object.freeze([
  'apps/mobile/modules/share-card-native-share/android/build/intermediates/merged_manifest/debug/processDebugManifest/AndroidManifest.xml',
  'apps/mobile/modules/share-card-native-share/android/build/intermediates/packaged_manifests/debugAndroidTest/processDebugAndroidTestManifest/AndroidManifest.xml',
])
export const SHARE_FORBIDDEN_PERMISSIONS = Object.freeze([
  'android.permission.QUERY_ALL_PACKAGES',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.READ_MEDIA_IMAGES',
])
const SHARE_PROVIDER_AUTHORITY = '.sharecardnativeshare.fileprovider'

/**
 * A generated manifest carries exactly one share-card FileProvider, unexported, and none of the
 * broad package or storage permissions the share path must never need.
 */
export function assertShareReceiveManifest(xml) {
  const text = String(xml).replace(/<!--[\s\S]*?-->/g, '')
  const attribute = (tag, name) =>
    new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`).exec(tag)?.[1]
  const providers = (text.match(/<provider\b[^>]*>/g) ?? []).filter(
    (tag) =>
      /\.ShareCardFileProvider$/.test(attribute(tag, 'android:name') ?? '') ||
      (attribute(tag, 'android:authorities') ?? '')
        .split(';')
        .some((authority) => authority.trim().endsWith(SHARE_PROVIDER_AUTHORITY))
  )
  const permissions = (text.match(/<uses-permission(?:-sdk-23)?\b[^>]*>/g) ?? []).map(
    (tag) => attribute(tag, 'android:name')
  )
  if (
    providers.length !== 1 ||
    attribute(providers[0], 'android:exported') !== 'false' ||
    permissions.some((name) => SHARE_FORBIDDEN_PERMISSIONS.includes(name))
  )
    throw new Error('share_receive_manifest_invalid')
  return { providers: providers.length }
}

/** The closed shape of a failed instrumentation run: counts only, no test output. */
export function shareReceiveFailureSummary(log) {
  const run = /^Tests run: (\d+),\s+Failures: (\d+)/m.exec(log)
  return {
    testsRun: run ? Number(run[1]) : null,
    failures: run ? Number(run[2]) : null,
    crashed: /Process crashed|INSTRUMENTATION_RESULT: shortMsg=/.test(log),
    instrumentationFailed: /INSTRUMENTATION_FAILED/.test(log),
  }
}

export const SHARE_SHEET_UITEST_CLASS = 'ShareCardShareSheetUITests'
export const SHARE_SHEET_UITEST_MARKERS = Object.freeze([
  'CC69_PRESENTER_ITEM_PASS',
  'CC101_IOS_EDITED_ITEM_PASS',
  'CC101_IOS_EDITOR_FOCUS_PASS',
  'CC69_PRESENTER_PUBLIC_NAME_PASS',
  'CC69_PRESENTER_ANCHOR_PASS',
  'CC69_PRESENTER_CLOSED_PASS',
  'CC69_PRESENTER_HANDOFF_PASS',
  'CC69_PRESENTER_FAILED_FOCUS_PASS',
])

/**
 * The xcodegen spec for the presenter XCUITest, generated beside the copied sources so no
 * generated native project is edited. Every `ShareCardShareSheet*.swift` in native-tests and the
 * shared composer dismissal and language selection helpers are sources. `share-sheet-fixture.json` carries
 * the localized copy the test may read.
 */
export function shareSheetUITestProject(sources, { ipad = false } = {}) {
  return [
    'name: ShareCardShareSheet',
    'options:',
    '  deploymentTarget:',
    "    iOS: '17.0'",
    'targets:',
    `  ${SHARE_SHEET_UITEST_CLASS}:`,
    '    type: bundle.ui-testing',
    '    platform: iOS',
    '    sources:',
    ...sources.map((source) => `      - ${source}`),
    '      - path: share-sheet-fixture.json',
    '        buildPhase: resources',
    '    settings:',
    '      base:',
    '        PRODUCT_BUNDLE_IDENTIFIER: com.couturecast.story68.sharesheettests',
    '        GENERATE_INFOPLIST_FILE: YES',
    ...(ipad ? ["        TARGETED_DEVICE_FAMILY: '2'"] : []),
    "        SWIFT_VERSION: '5.0'",
    '        INFOPLIST_KEY_NSAppTransportSecurity_NSAllowsLocalNetworking: YES',
    "        CODE_SIGN_IDENTITY: '-'",
    '        CODE_SIGNING_ALLOWED: YES',
    '        CODE_SIGNING_REQUIRED: NO',
    'schemes:',
    '  ShareCardShareSheet:',
    '    build:',
    '      targets:',
    `        ${SHARE_SHEET_UITEST_CLASS}: all`,
    '    test:',
    '      targets:',
    `        - ${SHARE_SHEET_UITEST_CLASS}`,
    '',
  ].join('\n')
}

/**
 * Passes only a result bundle in which every test case belongs to the presenter class and passed,
 * with at least one case and none failed or skipped.
 */
export function assertShareSheetUITestResult(summary, tree) {
  const tests = []
  const visit = (node) => {
    if (node?.nodeType === 'Test Case') tests.push(node)
    for (const child of node?.children ?? []) visit(child)
  }
  for (const node of tree?.testNodes ?? []) visit(node)
  if (
    summary?.result !== 'Passed' ||
    !(summary.totalTestCount >= 1) ||
    summary.passedTests !== summary.totalTestCount ||
    (summary.failedTests ?? 0) !== 0 ||
    (summary.skippedTests ?? 0) !== 0 ||
    tests.length !== summary.totalTestCount ||
    tests.some(
      (test) =>
        !String(test.nodeIdentifier ?? '').startsWith(`${SHARE_SHEET_UITEST_CLASS}/`) ||
        test.result !== 'Passed'
    )
  )
    throw new Error('share_sheet_ios_uitest_failed')
  return { tests: tests.length }
}

const CLOSED_CODES = Object.freeze([
  'share_copy_missing',
  'share_composition_changed',
  'share_handoff_file_count',
  'share_handoff_file_removed',
  'share_handoff_digest_mismatch',
  'share_handoff_lease_invalid',
  'share_sheet_ios_uitest_failed',
  'share_receive_android_test_failed',
  'share_receive_manifest_invalid',
  'share_receive_prebuilt_missing',
  'share_receive_namespace_required',
  'share_sheet_platform_required',
  'loaded_approved_preview_required',
  'share_action_required',
  'share_action_moved',
  'composer_action_below_fold',
  'share_save_proof_failed',
])

/** A failure as one closed code; flow failures keep only their class, never the flow output. */
export function closedShareSheetFailure(error) {
  const message = error instanceof Error ? error.message : ''
  if (CLOSED_CODES.includes(message)) return message
  if (message.startsWith('native_flow_failed:')) return 'native_flow_failed'
  return 'share_sheet_failed'
}

function recorded(ctx, binary, args, name, { timeout, env = {} }) {
  const execute = ctx.spawnSync ?? spawnSync
  const file = path.join(ctx.directory, name)
  const fd = fs.openSync(file, 'w', 0o600)
  let result
  try {
    result = execute(binary, args, {
      cwd: ctx.root,
      env: { ...process.env, ...env },
      stdio: ['ignore', fd, fd],
      detached: true,
      timeout,
      killSignal: 'SIGTERM',
    })
  } finally {
    fs.closeSync(fd)
  }
  if (result.error?.code === 'ETIMEDOUT' && result.pid) {
    try {
      process.kill(-result.pid, 'SIGKILL')
    } catch (error) {
      if (error.code !== 'ESRCH') throw error
    }
  }
  return { ok: !result.error && result.status === 0, log: fs.readFileSync(file, 'utf8') }
}

/**
 * A read-only route over one test-build report in the owned app's `Documents`: 404 before the
 * report exists, the closed record `project` returns after it, 503 for anything malformed or
 * outside the owned container.
 */
function ownedReportHandler({ device, readContainer, readFile, route, file, project }) {
  return (request, response) => {
    if (request.url !== route) return false
    if (request.method !== 'GET') {
      response.writeHead(405).end()
      return true
    }
    const serve = (container) => {
      try {
        const directory = String(container).trim()
        if (
          !path.isAbsolute(directory) ||
          !directory.includes(`/Devices/${device}/data/Containers/Data/Application/`)
        )
          throw new Error('owned_container_required')
        let text
        try {
          text = readFile(path.join(directory, 'Documents', file), 'utf8')
        } catch (error) {
          if (error?.code !== 'ENOENT') throw error
          response.writeHead(404).end()
          return
        }
        const record = project(JSON.parse(text))
        response
          .writeHead(200, {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
          })
          .end(JSON.stringify(record))
      } catch {
        response.writeHead(503).end()
      }
    }
    try {
      const container = readContainer()
      if (typeof container?.then === 'function')
        container.then(serve, () => response.writeHead(503).end())
      else serve(container)
    } catch {
      response.writeHead(503).end()
    }
    return true
  }
}

const ownedShareReport = (device, appId) => {
  if (appId !== 'com.couturecast.story68' || !/^[A-Fa-f0-9-]{36}$/.test(device))
    throw new Error('owned_ios_share_anchor_required')
}

/**
 * The share module's test-build anchor report, `Documents/cc69-share-anchor.json` in the owned
 * app's container, served read-only at `/share-anchor`.
 */
export function shareAnchorHandler({
  device,
  appId,
  readContainer,
  readFile = fs.readFileSync,
}) {
  ownedShareReport(device, appId)
  return ownedReportHandler({
    device,
    readContainer,
    readFile,
    route: '/share-anchor',
    file: 'cc69-share-anchor.json',
    project: (record) => {
      const rect = record.sourceRect
      if (
        !/^[a-f0-9-]{36}$/i.test(record.session) ||
        !Number.isSafeInteger(record.sequence) ||
        record.sequence < 0 ||
        !['presented', 'mainThread', 'sourceViewSet', 'sourceViewIsPresenterView'].every(
          (key) => typeof record[key] === 'boolean'
        ) ||
        !['x', 'y', 'width', 'height'].every((key) => Number.isFinite(rect?.[key]))
      )
        throw new Error('invalid_record')
      return {
        session: record.session,
        sequence: record.sequence,
        presented: record.presented,
        mainThread: record.mainThread,
        sourceViewSet: record.sourceViewSet,
        sourceViewIsPresenterView: record.sourceViewIsPresenterView,
        sourceRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      }
    },
  })
}

/**
 * The activity item's test-build report, `Documents/cc69-share-item.json`, served read-only at
 * `/share-item`: a fresh id per item, whether `itemForActivityType: nil` returned a file URL and
 * the SHA256 of the bytes it names (null for anything else). No path is ever served.
 */
export function shareItemHandler({
  device,
  appId,
  readContainer,
  readFile = fs.readFileSync,
}) {
  ownedShareReport(device, appId)
  return ownedReportHandler({
    device,
    readContainer,
    readFile,
    route: '/share-item',
    file: 'cc69-share-item.json',
    project: (record) => {
      if (
        !/^[a-f0-9-]{36}$/i.test(record.id) ||
        typeof record.itemIsFileURL !== 'boolean' ||
        !(record.itemSha256 === null || /^[a-f0-9]{64}$/.test(record.itemSha256))
      )
        throw new Error('invalid_record')
      return {
        id: record.id,
        itemIsFileURL: record.itemIsFileURL,
        itemSha256: record.itemSha256,
      }
    },
  })
}

const HANDOFF_CODES = Object.freeze([
  'share_handoff_mark_required',
  'share_handoff_file_count',
  'share_handoff_file_removed',
  'share_handoff_digest_mismatch',
  'share_handoff_lease_invalid',
])

/**
 * The real-sheet handoff proof ShareCardShareSheetUITests asks for around its Share tap, the one
 * M-SHARE-SHEET-IOS made after its Maestro flow. `/share-handoff/mark` records the cc69-share files
 * before the tap; `/share-handoff/check?digest=` then requires exactly one fresh file since the
 * mark, a PNG of the previewed bytes inside its lease (assertFreshShareFile). 200 on a pass, 409
 * with the closed code on a failed proof, 503 when the files cannot be read. No name or path is
 * ever served. `store` resolves to the owned app's file store.
 */
export function shareHandoffHandler({ store }) {
  let before
  return (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    if (!['/share-handoff/mark', '/share-handoff/check'].includes(url.pathname))
      return false
    if (request.method !== 'GET') {
      response.writeHead(405).end()
      return true
    }
    const reply = (status, body) =>
      response
        .writeHead(status, {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
        })
        .end(JSON.stringify(body))
    Promise.resolve()
      .then(store)
      .then((files) => {
        if (url.pathname === '/share-handoff/mark') {
          before = files.list()
          return { marked: true }
        }
        const digest = url.searchParams.get('digest') ?? ''
        if (before === undefined || !/^[a-f0-9]{64}$/.test(digest))
          throw new Error('share_handoff_mark_required')
        const file = assertFreshShareFile(files, before, digest)
        if (url.searchParams.get('edited') === 'true') {
          return assertNativeFaceCoverLandmarks(files.read(file)).then(() => ({
            fresh: 1,
            leased: true,
            maskedLandmarks: true,
          }))
        }
        return { fresh: 1, leased: true }
      })
      .then(
        (body) => reply(200, body),
        (error) =>
          HANDOFF_CODES.includes(error?.message)
            ? reply(409, { code: error.message })
            : response.writeHead(503).end()
      )
    return true
  }
}

const execFileText = promisify(execFile)
/**
 * The owned app's data container, looked up asynchronously once and kept, so a starved host never
 * blocks the loop that answers the XCUITest (see withIosFocusObservation). A failed lookup is
 * forgotten and the next request asks again.
 */
function cachedContainer(ctx) {
  const lookup =
    ctx.readContainer ??
    (async () =>
      (
        await execFileText(
          'xcrun',
          ['simctl', 'get_app_container', ctx.device, ctx.appId, 'data'],
          { timeout: 60_000 }
        )
      ).stdout)
  let pending
  return () => {
    const attempt = (pending ??= Promise.resolve()
      .then(lookup)
      .catch((error) => {
        if (pending === attempt) pending = undefined
        throw error
      }))
    return attempt
  }
}

/**
 * The loopback ingress ShareCardShareSheetUITests talks to while it runs: `/fixture?mode=` for the
 * share modes (as the a11y runner serves its own modes), `/focus-observation` for the posted
 * focus request, `/share-anchor` for the presenter's anchor report, `/share-item` for the
 * activity item's report and `/share-handoff/*` for the handoff file proof.
 */
export async function withShareFixtureIngress(
  ctx,
  work,
  port = ctx.fixturePort ?? 63068
) {
  const readContainer = cachedContainer(ctx)
  const routes = [
    ...(ctx.additionalFixtureRoutes ?? []),
    story68FocusObservationHandler({
      device: ctx.device,
      appId: ctx.appId,
      readContainer,
    }),
    shareAnchorHandler({ device: ctx.device, appId: ctx.appId, readContainer }),
    shareItemHandler({ device: ctx.device, appId: ctx.appId, readContainer }),
    shareHandoffHandler({
      // The looked-up container, so a starved host never blocks the loop on simctl.
      store:
        ctx.store !== undefined
          ? () => ctx.store
          : async () => {
              const directory = String(await readContainer()).trim()
              if (
                !path.isAbsolute(directory) ||
                !directory.includes(
                  `/Devices/${ctx.device}/data/Containers/Data/Application/`
                )
              )
                throw new Error('owned_container_required')
              return containerShareFileStore(() => directory)
            },
    }),
  ]
  const server = createServer((request, response) => {
    if (routes.some((route) => route(request, response))) return
    const url = new URL(request.url, 'http://127.0.0.1')
    const mode = url.searchParams.get('mode')
    if (url.pathname !== '/fixture' || !SHARE_FIXTURE_MODES.includes(mode)) {
      response.writeHead(400).end()
      return
    }
    try {
      ctx.openUrl(`${FIXTURE_URL}${mode}`)
      response.writeHead(200).end()
    } catch {
      response.writeHead(503).end()
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  try {
    return await work(server.address().port)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

/** N-IOS-PRESENTER-UI: ShareCardShareSheetUITests against the installed dev client. */
export async function runShareSheetUITest(ctx, { ipad } = {}) {
  const generated = path.join(ctx.directory, 'share-sheet-project')
  fs.mkdirSync(generated, { recursive: true, mode: 0o700 })
  const tests = path.join(ctx.root, 'apps/mobile/native-tests')
  const sources = fs
    .readdirSync(tests)
    .filter((name) =>
      /^ShareCard(ShareSheet\w*|ComposerDismissal|LocaleSelection)\.swift$/.test(name)
    )
    .sort()
  if (!sources.includes(`${SHARE_SHEET_UITEST_CLASS}.swift`))
    throw new Error('share_sheet_ios_uitest_failed')
  if (ipad) sources.push(ipad.source)
  for (const name of sources)
    fs.copyFileSync(path.join(tests, name), path.join(generated, name))
  const copy = ctx.catalog.shareCard
  fs.writeFileSync(
    path.join(generated, 'share-sheet-fixture.json'),
    JSON.stringify({
      share: copy.share,
      sharing: copy.sharing,
      shareClosed: copy.shareClosed,
      save: copy.save,
      title: copy.title,
      cancel: copy.cancel,
      postId: ctx.read('fixtures.json').postId,
    }),
    { mode: 0o600 }
  )
  fs.writeFileSync(
    path.join(generated, 'project.yml'),
    shareSheetUITestProject(sources, { ipad: Boolean(ipad) }),
    { mode: 0o600 }
  )
  ctx.run('xcodegen', [
    'generate',
    '--spec',
    path.join(generated, 'project.yml'),
    '--project',
    generated,
  ])
  const args = [
    '-project',
    path.join(generated, 'ShareCardShareSheet.xcodeproj'),
    '-scheme',
    'ShareCardShareSheet',
    '-destination',
    `platform=iOS Simulator,id=${ctx.device}`,
    ...(ipad ? ['-parallel-testing-enabled', 'NO'] : []),
    '-collect-test-diagnostics',
    'never',
    '-derivedDataPath',
    path.join(ctx.directory, 'share-sheet-build'),
    'CODE_SIGN_IDENTITY=-',
    'CODE_SIGNING_ALLOWED=YES',
    'CODE_SIGNING_REQUIRED=NO',
  ]
  const build = recorded(
    ctx,
    'xcodebuild',
    ['build-for-testing', ...args],
    'share-sheet-ios-build.log',
    { timeout: 600_000 }
  )
  if (!build.ok) {
    console.log(
      JSON.stringify({ iosShareSheetFailure: xcodebuildFailureReport(build.log) })
    )
    throw new Error('share_sheet_ios_uitest_failed')
  }
  const result = path.join(ctx.directory, `share-sheet-ios-${Date.now()}.xcresult`)
  // The XCUITest asks for fixture modes over loopback while xcodebuild runs, so the run is
  // asynchronous and the event loop stays free to answer it.
  const log = await withShareFixtureIngress(ctx, () =>
    recordedAsync(
      ctx,
      [
        'test-without-building',
        ...args,
        // Target/Class/method. Without the target, Xcode reads the class as the target, runs no
        // test and still exits 0 (ios-native run 51702613087).
        ...(ipad
          ? [`-only-testing:${SHARE_SHEET_UITEST_CLASS}/${ipad.testIdentifier}`]
          : []),
        '-resultBundlePath',
        result,
      ],
      'share-sheet-ios.log'
    )
  )
  // Each phase of the test prints its marker once it passed; a run missing one proved nothing.
  const markers = ipad ? [ipad.marker] : SHARE_SHEET_UITEST_MARKERS
  if (!log.ok || markers.some((marker) => !log.log.includes(marker))) {
    console.log(
      JSON.stringify({ iosShareSheetFailure: xcodebuildFailureReport(log.log) })
    )
    throw new Error('share_sheet_ios_uitest_failed')
  }
  const editorWidth = log.log.match(/CC101_IOS_EDITOR_WIDTH\|([0-9]{3})/)?.[1]
  if (editorWidth)
    console.log(
      JSON.stringify({
        editor: 'attached_focus_requests',
        platform: 'ios',
        widthPt: Number(editorWidth),
      })
    )
  const summary = JSON.parse(
    ctx.run('xcrun', ['xcresulttool', 'get', 'test-results', 'summary', '--path', result])
  )
  const tree = JSON.parse(
    ctx.run('xcrun', ['xcresulttool', 'get', 'test-results', 'tests', '--path', result])
  )
  const passed = assertShareSheetUITestResult(summary, tree)
  return ipad ? { ...passed, result, log: log.log } : passed
}

function recordedAsync(ctx, args, name, timeout = 300_000) {
  const spawnChild = ctx.spawn ?? spawn
  const file = path.join(ctx.directory, name)
  const fd = fs.openSync(file, 'w', 0o600)
  return new Promise((resolve, reject) => {
    const child = spawnChild('xcodebuild', args, {
      cwd: ctx.root,
      stdio: ['ignore', fd, fd],
      detached: true,
    })
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch (error) {
        if (error.code !== 'ESRCH') reject(error)
      }
    }, timeout)
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      resolve({ ok: code === 0, log: fs.readFileSync(file, 'utf8') })
    })
  }).finally(() => fs.closeSync(fd))
}

/** Each generated manifest exists and passes `assertShareReceiveManifest`. */
function assertShareReceiveManifests(root) {
  for (const manifest of SHARE_RECEIVE_MANIFESTS) {
    let xml
    try {
      xml = fs.readFileSync(path.join(root, manifest), 'utf8')
    } catch {
      throw new Error('share_receive_manifest_invalid')
    }
    assertShareReceiveManifest(xml)
  }
}

/**
 * Everything the receive test takes from its two Gradle builds: both APKs and the manifests it
 * asserts. CI builds these before the emulator starts and caches them by the native fingerprint
 * (pr-share-card-native.yml), so the four paths are also the cached paths.
 */
export const SHARE_RECEIVE_PREBUILT_FILES = Object.freeze([
  SHARE_RECEIVE_APK,
  SHARE_RECEIVER_APK,
  ...SHARE_RECEIVE_MANIFESTS,
])

/** The Gradle environment of both builds: the owned public build env and the SDK. */
export const shareReceiveBuildEnv = (ctx) => ({
  ...ctx.read('public-build-env.json'),
  ANDROID_HOME: process.env.ANDROID_HOME ?? path.dirname(path.dirname(ctx.adb)),
})

/**
 * The two Gradle builds the receive test needs: the module's androidTest APK, its generated
 * manifests checked before anything else builds, then the second app from the module's standalone
 * project. No device is needed, so CI runs this as `share-receive-build` before the emulator.
 */
export function buildShareReceiveApks(ctx, env = shareReceiveBuildEnv(ctx)) {
  ctx.run(
    process.execPath,
    [
      GRADLE_RESOLUTION_RETRY,
      '--',
      path.join(ctx.root, 'apps/mobile/android/gradlew'),
      '-p',
      path.join(ctx.root, 'apps/mobile/android'),
      SHARE_RECEIVE_GRADLE_TASK,
      '--max-workers=2',
    ],
    env
  )
  assertShareReceiveManifests(ctx.root)
  ctx.run(
    process.execPath,
    [
      GRADLE_RESOLUTION_RETRY,
      '--',
      path.join(ctx.root, 'apps/mobile/android/gradlew'),
      '-p',
      path.join(ctx.root, SHARE_RECEIVER_PROJECT),
      SHARE_RECEIVER_GRADLE_TASK,
      '--max-workers=2',
    ],
    env
  )
}

/**
 * A prebuilt run (`CC68_SHARE_RECEIVE_PREBUILT=1`) skips both builds, so every file they would
 * have written must already be there. A missing one fails the run with a closed code.
 */
export function assertShareReceivePrebuilt(root) {
  if (
    !SHARE_RECEIVE_PREBUILT_FILES.every((file) => {
      try {
        return fs.statSync(path.join(root, file)).isFile()
      } catch {
        return false
      }
    })
  )
    throw new Error('share_receive_prebuilt_missing')
  assertShareReceiveManifests(root)
}

/**
 * N-AND-RECEIVE: the module's receiving-Activity androidTest on the owned emulator. It builds both
 * APKs first unless `ctx.shareReceivePrebuilt` says CI already built, scanned and placed them.
 */

async function proveAndroidEditedReceipt(ctx) {
  const execute = ctx.spawnSync ?? spawnSync
  const store = androidShareFileStore(ctx, execute)
  ctx.maestro(OPEN_POST_FLOW)
  const original = ctx.composerLayout().digest
  ctx.maestro(NATIVE_COVER_FLOW, { MAESTRO_NATIVE_FACE_ENCODER: 'required' })
  const edited = ctx.composerLayout().digest
  if (edited === original) throw new Error('share_handoff_digest_mismatch')
  const before = store.list()
  ctx.run(ctx.adb, [
    '-s',
    ctx.device,
    'shell',
    'run-as',
    SHARE_RECEIVER_PACKAGE,
    'rm',
    '-f',
    'cache/received.png',
  ])
  // One stop, however the attempt ends; the second call only repeats its result.
  let stopped
  const stopStream = await followAndroidReceiverReturn(ctx, execute, ctx.spawnStream)
  const stopTrace = () => (stopped ??= stopStream())
  try {
    ctx.maestro(COVERED_SHARE_FLOW)
    const received = execute(
      ctx.adb,
      [
        '-s',
        ctx.device,
        'exec-out',
        'run-as',
        SHARE_RECEIVER_PACKAGE,
        'cat',
        'cache/received.png',
      ],
      { timeout: 10_000, maxBuffer: 3 * 1024 * 1024 + 1 }
    )
    if (received.status !== 0 || !received.stdout || sha256(received.stdout) !== edited)
      throw new Error('share_handoff_digest_mismatch')
    await assertNativeFaceCoverLandmarks(received.stdout)
    assertFreshShareFile(store, before, edited)
    console.log(
      JSON.stringify({
        editedReceiver: {
          originalSha256: original,
          receivedSha256: edited,
          bytes: received.stdout.length,
        },
      })
    )
    let shape = 'unavailable'
    try {
      shape = readAndroidReceiverReturnShape(
        ctx.maestro(CLOSE_POST_FLOW, { MAESTRO_CC101_RECEIVER_RETURN: '1' })
      )
    } catch (error) {
      if (
        error?.receiverReturnShape === 'composer' ||
        error?.receiverReturnShape === 'detail'
      )
        shape = error.receiverReturnShape
      throw error
    } finally {
      console.log(
        JSON.stringify({
          editedReceiverReturn: {
            shape,
            recentTrace: await stopTrace(),
          },
        })
      )
    }
  } finally {
    await stopTrace()
  }
  console.log('CC101_ANDROID_EDITED_RECEIVER_PASS')
}

export async function runShareReceiveTest(ctx) {
  const namespace = shareModuleNamespace(ctx.root)
  const expected = shareReceiveExpectedTests(ctx.root, namespace)
  if (ctx.shareReceivePrebuilt) assertShareReceivePrebuilt(ctx.root)
  else
    buildShareReceiveApks(ctx, {
      ...shareReceiveBuildEnv(ctx),
      ANDROID_SERIAL: ctx.device,
    })
  ctx.run(ctx.adb, [
    '-s',
    ctx.device,
    'install',
    '-r',
    '-t',
    path.join(ctx.root, SHARE_RECEIVER_APK),
  ])
  ctx.run(ctx.adb, [
    '-s',
    ctx.device,
    'install',
    '-r',
    '-t',
    path.join(ctx.root, SHARE_RECEIVE_APK),
  ])
  try {
    if (ctx.ownedDevice) await proveAndroidEditedReceipt(ctx)
  } catch (error) {
    ctx.run(ctx.adb, ['-s', ctx.device, 'uninstall', SHARE_RECEIVER_PACKAGE])
    throw error
  }
  const instrument = recorded(
    ctx,
    ctx.adb,
    [
      '-s',
      ctx.device,
      'shell',
      'am',
      'instrument',
      '-w',
      '-e',
      'class',
      `${namespace}.${SHARE_RECEIVE_TEST_CLASS}`,
      `${namespace}.test/androidx.test.runner.AndroidJUnitRunner`,
    ],
    'share-receive-android.log',
    { timeout: 300_000 }
  )
  ctx.run(ctx.adb, ['-s', ctx.device, 'uninstall', SHARE_RECEIVER_PACKAGE])
  try {
    if (!instrument.ok) throw new Error('share_receive_android_test_failed')
    return assertShareReceiveInstrumentation(instrument.log, expected)
  } catch (error) {
    // The instrumentation output stays private; the job log gets counts only.
    console.log(
      JSON.stringify({
        androidShareReceiveFailure: shareReceiveFailureSummary(instrument.log),
      })
    )
    throw error
  }
}

function freshRuntime(ctx) {
  if (ctx.platform === 'ios')
    ctx.run('xcrun', ['simctl', 'terminate', ctx.device, ctx.appId])
  else ctx.run(ctx.adb, ['-s', ctx.device, 'shell', 'am', 'force-stop', ctx.appId])
  ctx.openUrl(DEV_CLIENT_URL)
  ctx.maestro(FRESH_RUNTIME_FLOWS[0])
  ctx.maestro(FRESH_RUNTIME_FLOWS[1], { MAESTRO_LOCALE: 'en-US' })
}

/**
 * Runs the plan for the runner's platform. `ctx` carries the runner's owned-device helpers:
 * maestro, run, openUrl, read, privateJson, composerLayout, captureApproved, extract and the
 * en-US catalog. The runner signs in before this command; a fresh runtime starts it, so it does
 * not depend on what ran before it in the lane.
 */
export async function runStory69ShareSheet(ctx) {
  const report = { platform: ctx.platform, passed: false, cases: [] }
  const name = `native-share-sheet-${ctx.platform}.json`
  ctx.privateJson(name, report)
  try {
    const steps = SHARE_SHEET_STEPS[ctx.platform]
    if (!steps) throw new Error('share_sheet_platform_required')
    const env = shareCopyEnv(ctx.catalog)
    const store =
      ctx.store ??
      (ctx.platform === 'ios' ? iosShareFileStore(ctx) : androidShareFileStore(ctx))
    const fixture = (mode) => ctx.openUrl(`${FIXTURE_URL}${mode}`)
    const mark = (id) => {
      report.cases.push(id)
      ctx.privateJson(name, report)
    }
    freshRuntime(ctx)
    fixture('real')
    ctx.maestro(OPEN_FLOW)
    for (const step of steps) {
      fixture(step.mode)
      const previous = ctx.composerLayout()
      const digest = previous.digest
      const before = step.handoff ? store.list() : []
      ctx.maestro(`maestro/story68/${step.flow}`, env)
      const settled = ctx.composerLayout()
      // The digest covers the composition and the watermark choice.
      if (settled.digest !== digest) throw new Error('share_composition_changed')
      assertShareStill(previous, settled)
      assertActionsInView(previous)
      assertActionsInView(settled)
      const handoff = step.handoff
        ? assertFreshShareFile(store, before, digest)
        : undefined
      if (step.save) {
        ctx.captureApproved()
        ctx.maestro(SAVE_FLOW)
        try {
          ctx.extract()
        } catch (error) {
          throw new Error('share_save_proof_failed', { cause: error })
        }
        // Save's settlement cleanup and the cc68 orphan sweep leave the share lease alone.
        if (handoff) assertLeasedShareFile(store, handoff, digest)
      }
      if (step.relaunch) {
        ctx.maestro(CLOSE_FLOW)
        freshRuntime(ctx)
        assertLeasedShareFile(store, handoff, digest)
        fixture('real')
        ctx.maestro(OPEN_FLOW)
      }
      mark(step.id)
    }
    fixture('real')
    ctx.maestro(CLOSE_FLOW)
    if (ctx.platform === 'ios') await runShareSheetUITest(ctx)
    else await runShareReceiveTest(ctx)
    for (const id of SHARE_SHEET_NATIVE_CASES[ctx.platform]) mark(id)
    report.passed = true
    ctx.privateJson(name, report)
    console.log(JSON.stringify({ shareSheet: report }))
  } catch (error) {
    report.code = closedShareSheetFailure(error)
    ctx.privateJson(name, report)
    console.log(JSON.stringify({ shareSheet: report }))
    throw error
  }
}
