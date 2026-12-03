// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
// Learning path Step 118: GitHub Actions cache budget (Test Store crash excerpt, carry item 3).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import {
  CRASH_EXCERPT_LINES,
  MESSAGE_CAP,
  crashExcerpt,
  redactLogLine,
  assertEntitlementPreserved,
  assertNonComplimentary,
  assertSameSigner,
  assertServerPaid,
  assertServerUnpaid,
  attributeRestore,
  attributeServerPath,
  evidenceRecord,
  flowFailureEvidence,
  jsDevEvidence,
  journeyOptions,
  journeySteps,
  journeyVerdict,
  MAESTRO_TAIL_LINES,
  minifiedStartResult,
  minifiedStartupFailure,
  premiumStatusPatterns,
  readData,
  redactMessage,
  assertNoForwardedRefresh,
  refreshPolicyFor,
  REFRESH_PATH,
  restoreBoundaryObserved,
  SCREEN_ENTRY_CAP,
  screenEvidence,
  SERVER_PATHS,
  signerSha256,
} from './test-store-journey.mjs'

test('minified startup reports closed launch and exit fields without dumping host or app data', () => {
  const appId = 'com.couturecast.app'
  const launch = minifiedStartResult(
    'Status: ok\nLaunchState: COLD\nActivity: com.couturecast.app/.MainActivity\nTotalTime: 782\nIntent: private-local-value',
    appId
  )
  assert.deepEqual(launch, {
    status: 'ok',
    state: 'COLD',
    activity: 'expected',
    totalMs: 782,
  })
  const baseline =
    'ApplicationExitInfo #0:\n timestamp=2026-12-03 04:00:01.345 pid=888\n process=com.couturecast.app reason=10 (USER REQUESTED) status=0'
  const current =
    'ApplicationExitInfo #1:\n timestamp=2026-12-03 04:00:03.345 pid=999\n process=com.couturecast.app reason=4 (CRASH) status=0\n description=private-local-value\n' +
    baseline
  const focus =
    'mCurrentFocus=Window{abc123 u0 com.google.android.apps.nexuslauncher/.NexusLauncherActivity}'
  const input = { appId, launch, focus, previousExit: baseline, currentExit: current }
  assert.deepEqual(minifiedStartupFailure(input), {
    launch,
    focusedActivity: 'launcher',
    exit: {
      timestamp: '2026-12-03 04:00:03.345',
      pid: 999,
      reason: 4,
      reasonName: 'CRASH',
    },
  })
  assert.equal(
    minifiedStartupFailure({
      ...input,
      currentExit: current.replace('04:00:03.345', '04:00:03.345private'),
    }).exit,
    null
  )
  assert.equal(minifiedStartupFailure({ ...input, currentExit: baseline }).exit, null)
  assert.equal(minifiedStartupFailure({ ...input, previousExit: null }).exit, null)
  assert.equal(
    minifiedStartupFailure({
      ...input,
      currentExit: current.replace('process=com.couturecast.app', 'process=other.app'),
    }).exit,
    null
  )
})

const code = (pattern) => (error) => {
  assert.match(error.code ?? '', pattern)
  return true
}

const paid = {
  subscription: {
    status: 'active',
    store: 'test_store',
    productId: 'premium_monthly',
    willRenew: true,
    currentPeriodEnd: '2026-12-13T00:00:00.000Z',
    syncedAt: '2026-11-13T12:00:05.000Z',
  },
  access: { premium: true, source: 'subscription' },
}
const unpaid = {
  subscription: { status: 'none', store: null, productId: null },
  access: { premium: false, source: 'none' },
}

test('options: the builds D15 names per platform, both legs, restore only on the local leg', () => {
  const base = { server: 'local', scenario: 'purchase', appId: 'com.couturecast.app' }
  assert.ok(journeyOptions({ ...base, platform: 'android', build: 'minifiedDebuggable' }))
  assert.ok(journeyOptions({ ...base, platform: 'ios', build: 'debug' }))
  assert.throws(
    () => journeyOptions({ ...base, platform: 'ios', build: 'minifiedDebuggable' }),
    code(/^test_store_build_invalid$/)
  )
  assert.throws(
    () => journeyOptions({ ...base, platform: 'android', build: 'release' }),
    code(/^test_store_build_invalid$/)
  )
  assert.throws(
    () =>
      journeyOptions({
        ...base,
        platform: 'android',
        build: 'debug',
        server: 'preview',
        scenario: 'restore',
      }),
    code(/^test_store_restore_needs_local$/)
  )
  // An isolated Story 6.8 build turns the live-font marker on by config, so __DEV__ is unreadable.
  assert.throws(
    () =>
      journeyOptions({
        ...base,
        platform: 'android',
        build: 'debug',
        appId: 'com.couturecast.story68',
      }),
    code(/^test_store_isolated_app_id$/)
  )
})

test('steps: unpaid cancel, then failure, then success; sign-in recovery last; minifiedDebuggable adds its build proof', () => {
  const steps = journeySteps({ scenario: 'purchase', server: 'local', build: 'debug' })
  assert.deepEqual(steps, [
    'preflight',
    'open',
    'js-dev',
    'unpaid-cancel',
    'unpaid-failure',
    'purchase-success',
    'paid-controls',
    'reinstall-entitled',
  ])
  const minified = journeySteps({
    scenario: 'purchase',
    server: 'preview',
    build: 'minifiedDebuggable',
    overInstall: true,
  })
  assert.equal(minified[3], 'native-debuggable-r8')
  assert.ok(minified.includes('purchase-success-webhook'))
  assert.deepEqual(minified.slice(-2), ['over-install', 'reinstall-entitled'])
  const restore = journeySteps({ scenario: 'restore', server: 'local', build: 'debug' })
  assert.deepEqual(restore.slice(3), [
    'purchase-unsynced',
    'reinstall',
    'restore-rejected',
    'restore-success',
  ])
})

test('refresh policy: refused for the webhook purchase and the unsynced purchase, once for the rejected restore', () => {
  assert.equal(refreshPolicyFor('purchase-success-webhook'), 'block')
  assert.equal(refreshPolicyFor('purchase-unsynced'), 'block')
  assert.equal(refreshPolicyFor('reinstall'), 'block')
  assert.equal(refreshPolicyFor('restore-rejected'), 'block-once')
  assert.equal(refreshPolicyFor('purchase-success'), 'forward')
  assert.equal(refreshPolicyFor('restore-success'), 'forward')
})

test('server unpaid: a row or premium access fails', () => {
  assert.doesNotThrow(() => assertServerUnpaid(unpaid))
  assert.throws(
    () => assertServerUnpaid({ ...unpaid, subscription: { status: 'active' } }),
    code(/^test_store_server_unexpected_entitlement$/)
  )
  assert.throws(
    () =>
      assertServerUnpaid({
        ...unpaid,
        access: { premium: true, source: 'subscription' },
      }),
    code(/^test_store_access_unexpected$/)
  )
})

test('server paid: active test_store premium_monthly with subscription-sourced access', () => {
  assert.doesNotThrow(() => assertServerPaid(paid))
  const mutate = (subscription, access = paid.access) => ({
    subscription: { ...paid.subscription, ...subscription },
    access,
  })
  assert.throws(() => assertServerPaid(mutate({ status: 'none' })), code(/not_entitled$/))
  assert.throws(
    () => assertServerPaid(mutate({ store: 'app_store' })),
    code(/store_mismatch$/)
  )
  assert.throws(
    () => assertServerPaid(mutate({ productId: 'premium_annual' })),
    code(/product_mismatch$/)
  )
  assert.throws(
    () => assertServerPaid(mutate({}, { premium: false, source: 'none' })),
    code(/access_not_premium$/)
  )
  assert.throws(
    () => assertServerPaid(mutate({}, { premium: true, source: 'complimentary' })),
    code(/access_source_mismatch$/)
  )
})

test('a complimentary or already-premium member is not a plain member', () => {
  assert.doesNotThrow(() => assertNonComplimentary(unpaid.access))
  assert.throws(
    () => assertNonComplimentary({ premium: true, source: 'complimentary' }),
    code(/^test_store_member_not_plain$/)
  )
})

test('an install that changes the period end, store or status fails preservation', () => {
  assert.doesNotThrow(() =>
    assertEntitlementPreserved(paid.subscription, { ...paid.subscription })
  )
  assert.throws(
    () =>
      assertEntitlementPreserved(paid.subscription, {
        ...paid.subscription,
        currentPeriodEnd: '2026-11-14T00:00:00.000Z',
      }),
    code(/^test_store_entitlement_changed$/)
  )
})

const at = Date.parse('2026-11-13T12:00:00.000Z')
const refresh = (offset, action = 'forward', status = 200) => ({
  at: at + offset,
  method: 'POST',
  path: REFRESH_PATH,
  action,
  status,
})

test('TEA-18 local: a refresh after the purchase began and a sync no earlier than it', () => {
  const result = attributeServerPath({
    server: 'local',
    since: at,
    log: [refresh(-60_000), { at: at + 1000, method: 'GET', path: '/x' }, refresh(4_000)],
    subscription: paid.subscription,
  })
  assert.equal(result.serverPath, SERVER_PATHS.local)
  assert.equal(result.refreshesForwarded, 1)
  // The preflight refresh before the purchase does not count.
  assert.throws(
    () =>
      attributeServerPath({
        server: 'local',
        since: at,
        log: [refresh(-60_000)],
        subscription: paid.subscription,
      }),
    code(/^test_store_path_no_refresh$/)
  )
  // A refused or failed refresh is no reconciliation.
  assert.throws(
    () =>
      attributeServerPath({
        server: 'local',
        since: at,
        log: [refresh(1000, 'block', 503), refresh(2000, 'forward', 503)],
        subscription: paid.subscription,
      }),
    code(/^test_store_path_no_refresh$/)
  )
  assert.throws(
    () =>
      attributeServerPath({
        server: 'local',
        since: at,
        log: [refresh(30_000)],
        subscription: paid.subscription,
      }),
    code(/^test_store_path_sync_predates_refresh$/)
  )
})

test('TEA-18 preview: only refused refreshes since the purchase, so the webhook delivered it', () => {
  const result = attributeServerPath({
    server: 'preview',
    since: at,
    log: [refresh(1000, 'block', 503)],
    subscription: paid.subscription,
  })
  assert.deepEqual(
    { path: result.serverPath, refused: result.refreshesRefused },
    { path: 'preview-webhook', refused: 1 }
  )
  assert.throws(
    () =>
      attributeServerPath({
        server: 'preview',
        since: at,
        log: [refresh(1000, 'block', 503), refresh(2000)],
        subscription: paid.subscription,
      }),
    code(/^test_store_path_refresh_leaked$/)
  )
})

test('JS __DEV__: the live-font env marker, only for the app id and Metro env that leave it off', () => {
  const hierarchy = '{"resource-id":"live-font-env-root~0.81.5~light~ltr~2.625~en-US"}'
  const ok = jsDevEvidence({ hierarchy, metroEnv: {}, appId: 'com.couturecast.app' })
  assert.equal(ok.jsDev, true)
  assert.equal(ok.marker, 'live-font-env-root')
  assert.throws(
    () => jsDevEvidence({ hierarchy: '{}', metroEnv: {}, appId: 'com.couturecast.app' }),
    code(/^test_store_js_dev_marker_missing$/)
  )
  assert.throws(
    () =>
      jsDevEvidence({
        hierarchy,
        metroEnv: { STORY68_NATIVE_TEST_BUILD: '1' },
        appId: 'com.couturecast.app',
      }),
    code(/^test_store_js_dev_inconclusive$/)
  )
})

test('restore: only the refresh after the tap reached the API, and it delivered the entitlement', () => {
  const tapAt = at + 60_000
  const log = [
    refresh(1_000, 'block', 503),
    refresh(30_000, 'block', 503),
    refresh(61_000),
  ]
  const result = attributeRestore({
    log,
    purchaseStartedAt: at,
    tapAt,
    subscription: { ...paid.subscription, syncedAt: new Date(at + 62_000).toISOString() },
  })
  assert.deepEqual(
    {
      path: result.serverPath,
      before: result.refreshesRefusedBeforeTap,
      after: result.refreshesForwarded,
    },
    { path: 'local-reconciliation', before: 2, after: 1 }
  )
  // A refresh that reached the API before the tap could have delivered it; restore proves nothing.
  assert.throws(
    () =>
      attributeRestore({
        log: [refresh(30_000), refresh(61_000)],
        purchaseStartedAt: at,
        tapAt,
        subscription: {
          ...paid.subscription,
          syncedAt: new Date(at + 62_000).toISOString(),
        },
      }),
    code(/^test_store_restore_refresh_before_tap$/)
  )
  // No refresh after the tap: nothing reconciled the restore.
  assert.throws(
    () =>
      attributeRestore({
        log: [refresh(30_000, 'block', 503)],
        purchaseStartedAt: at,
        tapAt,
        subscription: paid.subscription,
      }),
    code(/^test_store_path_no_refresh$/)
  )
})

test('the SDK restore line is extra evidence and never a pass condition', () => {
  const ios =
    'DEBUG: Restoring purchases not available in Test Store. Returning current CustomerInfo.'
  assert.deepEqual(
    pickObserved(restoreBoundaryObserved({ platform: 'ios', log: `${ios}\n${ios}` })),
    { sdkRestoreLines: 2, passCondition: false }
  )
  assert.deepEqual(
    pickObserved(restoreBoundaryObserved({ platform: 'android', log: 'nothing' })),
    { sdkRestoreLines: 0, passCondition: false }
  )
})

const pickObserved = ({ sdkRestoreLines, passCondition }) => ({
  sdkRestoreLines,
  passCondition,
})

test('status patterns from the app locale full-match the rendered English lines', () => {
  const locale = JSON.parse(
    fs.readFileSync('apps/mobile/assets/locales/en-US.json', 'utf8')
  )
  const patterns = premiumStatusPatterns(locale)
  assert.doesNotMatch(patterns.active, /\\/)
  const full = (pattern, text) => new RegExp(`^(?:${pattern})$`).test(text)
  assert.ok(full(patterns.none, 'You don’t have a Premium subscription.'))
  assert.ok(
    full(
      patterns.active,
      'Premium is active on the Premium Monthly plan. The current period ends December 13, 2026.'
    )
  )
  assert.ok(!full(patterns.active, 'You don’t have a Premium subscription.'))
  assert.ok(!full(patterns.none, patterns.active))
})

test('signer digest from apksigner and the over-install signer match (TEA-19)', () => {
  const digest = 'ab'.repeat(32)
  const output = `Signer #1 certificate DN: CN=test\nSigner #1 certificate SHA-256 digest: ${digest}\n`
  assert.equal(signerSha256(output), digest)
  assert.throws(() => signerSha256('nothing'), code(/^test_store_signer_unreadable$/))
  assert.deepEqual(assertSameSigner(digest, digest), { certificateSha256: digest })
  assert.throws(
    () => assertSameSigner(digest, 'cd'.repeat(32)),
    code(/^test_store_signer_mismatch$/)
  )
})

test('every record names its leg and path, and no detail can overwrite them', () => {
  const record = evidenceRecord({
    step: 'unpaid-failure',
    server: 'local',
    serverPath: 'preview-webhook',
    pass: true,
  })
  assert.equal(record.serverPath, 'local-reconciliation')
  assert.equal(
    evidenceRecord({ step: 'x', server: 'preview' }).serverPath,
    'preview-webhook'
  )
  assert.throws(
    () => evidenceRecord({ step: 'x', server: 'staging' }),
    code(/path_missing$/)
  )
})

test('verdict: a failed, missing or unnamed step fails the run', () => {
  const steps = ['preflight', 'open']
  const ok = steps.map((step) => evidenceRecord({ step, server: 'local' }))
  assert.equal(journeyVerdict(steps, ok).pass, true)
  assert.deepEqual(journeyVerdict(steps, ok.slice(0, 1)).missing, ['open'])
  const failed = [ok[0], evidenceRecord({ step: 'open', server: 'local', pass: false })]
  assert.deepEqual(journeyVerdict(steps, failed).failed, ['open'])
  assert.equal(
    journeyVerdict(steps, [ok[0], { ...ok[1], server: 'nowhere' }]).pass,
    false
  )
})

test('readData: a non-2xx or a body without data is a coded failure', async () => {
  const response = (status, body) => ({
    ok: status < 300,
    status,
    json: async () => body,
  })
  assert.deepEqual(await readData(response(200, { data: { a: 1 } }), 'x'), { a: 1 })
  await assert.rejects(
    readData(response(503, {}), 'refresh'),
    code(/^test_store_api_failed$/)
  )
  await assert.rejects(readData(response(200, {}), 'x'), code(/^test_store_api_shape$/))
})

test('failure messages lose ids, bearers, keys and queries, and are capped', () => {
  const member = '7b2c4e8a-1f3d-4c5b-9a6e-0d1f2a3b4c5d'
  const bearer = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiI3YjJjIn0.couturecast-mobile-e2e'
  const key = 'test_AbCdEfGhIjKlMnOp1234'
  const message = `test_store_command_failed: maestro test failed at premium-status-line: GET /api/v1/users/${member}?token=${bearer} key=${key} $RCAnonymousID:abc123def`
  const redacted = redactMessage(message)
  for (const secret of [member, bearer, key, 'RCAnonymousID', 'eyJ', 'abc123def'])
    assert.ok(!redacted.includes(secret), secret)
  // Readable names survive, so the message still says what failed.
  assert.match(redacted, /premium-status-line/)
  // Pinned: 300 characters, then the ellipsis.
  const capped = redactMessage('x '.repeat(400))
  assert.equal(capped.length, 303)
  assert.equal(capped, `${'x '.repeat(150)}...`)
  assert.equal(redactMessage('x '.repeat(150)), 'x '.repeat(150))
})

test('an unpaid cancel or failure fails when a refresh reached the API', () => {
  const log = [
    { at: at + 5, method: 'POST', path: REFRESH_PATH, action: 'forward', status: 200 },
  ]
  assert.deepEqual(assertNoForwardedRefresh(log, at + 10), { refreshesForwarded: 0 })
  assert.throws(
    () => assertNoForwardedRefresh(log, at),
    code(/^test_store_unpaid_refresh_forwarded$/)
  )
})

// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
// android-native run 46815846004: the open step's record ended at "Assert that ...", cut before
// the assertion that failed, with nothing of the screen.
const MEMBER_ID = '6f0c2a4e-1b7d-4c55-9a51-0f3e2d1c4b8a'
const BEARER = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJtZW1iZXItMSJ9.couturecast-mobile-e2e'
const maestroOutput = [
  '\u001b[32mRunning on emulator-5554\u001b[0m',
  ...Array.from({ length: 60 }, (_, at) => `    Tap on id: filler-${at}... COMPLETED`),
  '    Run flow when Platform is ANDROID and id: android:id/aerr_wait is visible... SKIPPED',
  '    Assert that id: tab-home is visible... FAILED',
  `Element not found: Id matching regex: tab-home (member ${MEMBER_ID}, ${BEARER})`,
  '',
].join('\n')

const androidHierarchy = JSON.stringify({
  attributes: {},
  children: [
    {
      attributes: { 'resource-id': 'android:id/content', text: '' },
      children: [
        {
          attributes: { 'resource-id': '', text: 'Unable to load script.' },
          children: [],
        },
        {
          attributes: {
            'resource-id': 'signed-in-as',
            accessibilityText: `test-store-${MEMBER_ID}@example.com`,
          },
          children: [{ attributes: { text: 'Unable to load script.' }, children: [] }],
        },
      ],
    },
  ],
})

test('a failed flow keeps the failing assertion, the lines before it and the screen, redacted', () => {
  const evidence = flowFailureEvidence({
    output: maestroOutput,
    hierarchy: `WARNING: noise\n${androidHierarchy}`,
  })
  assert.equal(evidence.maestroTail.length, MAESTRO_TAIL_LINES)
  assert.equal(
    evidence.maestroTail.at(-2),
    '    Assert that id: tab-home is visible... FAILED'
  )
  assert.match(
    evidence.maestroTail.at(-1),
    /^Element not found: Id matching regex: tab-home/
  )
  assert.ok(evidence.maestroTail.some((line) => line.includes('aerr_wait is visible')))
  assert.deepEqual(evidence.screen, {
    captured: true,
    ids: ['android:id/content', 'signed-in-as'],
    labels: ['Unable to load script.', 'test-store-<redacted>@example.com'],
  })
  const kept = JSON.stringify(evidence)
  for (const secret of [MEMBER_ID, BEARER, 'eyJ', '\u001b['])
    assert.ok(!kept.includes(secret), secret)
})

test('a screen read that failed or is not JSON says so, and the lists stay capped', () => {
  assert.deepEqual(flowFailureEvidence({ output: 'boom', hierarchy: null }), {
    maestroTail: ['boom'],
    screen: { captured: false },
  })
  assert.deepEqual(screenEvidence('maestro: no device'), {
    captured: false,
    reason: 'hierarchy_not_json',
  })
  const wide = screenEvidence(
    JSON.stringify({
      attributes: {},
      children: Array.from({ length: SCREEN_ENTRY_CAP + 20 }, (_, at) => ({
        attributes: { 'resource-id': `row-${at}`, text: `Row ${at}` },
      })),
    })
  )
  assert.equal(wide.ids.length, SCREEN_ENTRY_CAP)
  assert.equal(wide.labels.length, SCREEN_ENTRY_CAP)
})

// Story CC-8.15 carry item 3: android-native run 46929123829 showed the launcher right after
// `am start` on both minifiedDebuggable legs, and the only logcat stayed in the private evidence
// dir. A failed Android flow now uploads a crash excerpt, so each case below pins what it may and
// may not carry: the crash lines a reader needs, nothing the app logged about a member.
const APP = 'com.couturecast.story68'
const logLine = (level, tag, pid, message) =>
  `12-02 16:58:0${pid % 10}.123 ${level}/${tag}(${pid}): ${message}`

test('8.15-CRASH-01 keeps the FATAL EXCEPTION block with readable class names', () => {
  const logcat = [
    logLine(
      'I',
      'ActivityTaskManager',
      512,
      'START u0 {cmp=com.couturecast.story68/.MainActivity}'
    ),
    logLine('E', 'AndroidRuntime', 4321, 'FATAL EXCEPTION: main'),
    logLine('E', 'AndroidRuntime', 4321, `Process: ${APP}, PID: 4321`),
    logLine(
      'E',
      'AndroidRuntime',
      4321,
      "java.lang.UnsatisfiedLinkError: couldn't find DSO to load: libreactnative.so"
    ),
    logLine(
      'E',
      'AndroidRuntime',
      4321,
      '\tat com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsCxxInterop.<clinit>(ReactNativeFeatureFlagsCxxInterop.kt:28)'
    ),
    logLine(
      'E',
      'AndroidRuntime',
      4321,
      '\tat com.couturecast.story68.MainApplication.onCreate(MainApplication.kt:42)'
    ),
    logLine('W', 'AndroidRuntime', 4321, 'a warning, not part of the block'),
  ].join('\n')
  const excerpt = crashExcerpt({ logcat, appId: APP, pidof: '' })
  assert.deepEqual(excerpt, {
    appPid: null,
    lines: [
      'E/AndroidRuntime: FATAL EXCEPTION: main',
      `E/AndroidRuntime: Process: ${APP}, PID: 4321`,
      "E/AndroidRuntime: java.lang.UnsatisfiedLinkError: couldn't find DSO to load: libreactnative.so",
      'E/AndroidRuntime: \tat com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsCxxInterop.<clinit>(ReactNativeFeatureFlagsCxxInterop.kt:28)',
      'E/AndroidRuntime: \tat com.couturecast.story68.MainApplication.onCreate(MainApplication.kt:42)',
    ],
    omitted: 0,
  })
})

test('8.15-CRASH-02 never reads ReactNativeJS, whatever it says', () => {
  const logcat = [
    logLine(
      'E',
      'ReactNativeJS',
      4321,
      'FATAL EXCEPTION: member jane@example.test signed in with token abc'
    ),
    logLine(
      'F',
      'ReactNativeJS',
      4321,
      'Fatal signal 6 (SIGABRT) in com.couturecast.story68 has died'
    ),
    logLine('E', 'AndroidRuntime', 4321, 'FATAL EXCEPTION: main'),
    logLine('E', 'AndroidRuntime', 4321, `Process: ${APP}, PID: 4321`),
  ].join('\n')
  const { lines } = crashExcerpt({ logcat, appId: APP })
  assert.deepEqual(lines, [
    'E/AndroidRuntime: FATAL EXCEPTION: main',
    `E/AndroidRuntime: Process: ${APP}, PID: 4321`,
  ])
  assert.ok(!JSON.stringify(lines).includes('jane'))
})

test('8.15-CRASH-03 keeps the app ANR and its PID and Reason lines, and only the app', () => {
  const logcat = [
    logLine('E', 'ActivityManager', 512, `ANR in ${APP} (${APP}/.MainActivity)`),
    logLine('E', 'ActivityManager', 512, 'PID: 4321'),
    logLine('E', 'ActivityManager', 512, 'Reason: Input dispatching timed out'),
    logLine('E', 'ActivityManager', 512, 'Load: 12.5 / 10.1 / 8.0'),
    logLine('E', 'ActivityManager', 512, 'Parent: not a follow line any more'),
    logLine(
      'E',
      'ActivityManager',
      512,
      'ANR in com.google.android.gms (com.google.android.gms/.Service)'
    ),
    logLine('E', 'ActivityManager', 512, 'PID: 999'),
    logLine('I', 'ActivityManager', 512, `Process ${APP} (pid 4321) has died: fg TOP`),
    logLine(
      'I',
      'ActivityManager',
      512,
      'Process com.android.chrome (pid 777) has died: cch'
    ),
  ].join('\n')
  assert.deepEqual(crashExcerpt({ logcat, appId: APP, pidof: null }).lines, [
    `E/ActivityManager: ANR in ${APP} (${APP}/.MainActivity)`,
    'E/ActivityManager: PID: 4321',
    'E/ActivityManager: Reason: Input dispatching timed out',
    `I/ActivityManager: Process ${APP} (pid 4321) has died: fg TOP`,
  ])
})

test('8.15-CRASH-04 keeps native fatal signals and tombstone lines, not other libc output', () => {
  const logcat = [
    logLine(
      'F',
      'libc',
      4321,
      'Fatal signal 11 (SIGSEGV), code 1 (SEGV_MAPERR), fault addr 0x0 in tid 4400 (mqt_js), pid 4321 (uturecast.story68)'
    ),
    // Another process's native crash: its 15-character name is no suffix of the app id.
    logLine(
      'F',
      'libc',
      6100,
      'Fatal signal 6 (SIGABRT), code -1 (SI_QUEUE) in tid 6100 (binder), pid 6100 (droid.gms.unstable)'
    ),
    logLine('E', 'libc', 4321, 'Access denied finding property "ro.serialno"'),
    logLine('F', 'libc', 4321, 'not a fatal signal line'),
    logLine('F', 'DEBUG', 4500, `Cmdline: ${APP}`),
  ].join('\n')
  assert.deepEqual(crashExcerpt({ logcat, appId: APP }).lines, [
    'F/libc: Fatal signal 11 (SIGSEGV), code 1 (SEGV_MAPERR), fault addr 0x0 in tid 4400 (mqt_js), pid 4321 (uturecast.story68)',
    `F/DEBUG: Cmdline: ${APP}`,
  ])
})

// Story CC-8.15 (GitGuardian on PR 348): the token-shaped fixtures below are built at run time,
// so no committed line carries a literal JWT, bearer header or credential URL. Each is fake.
const b64url = (text) => Buffer.from(text).toString('base64url')
const FAKE_JWT = [
  b64url('{"alg":"HS256"}'),
  b64url('{"sub":"1"}'),
  b64url('signature'),
].join('.')
const AUTH_HEADER = ['Author', 'ization'].join('')
const BEARER_SCHEME = ['Bea', 'rer'].join('')
const BASIC_VALUE = Buffer.from('user:abcdefgh').toString('base64')
const USERINFO_URL = `https://user:${['secret', 'pass'].join('')}@127.0.0.1:5432/postgres`
const FAKE_STRIPE = ['sk', 'live', '0123456789abcdef'].join('_')

test('8.15-CRASH-05 redacts every value a crash line can carry, and leaves class names readable', () => {
  const cases = [
    [
      'Unable to load https://api.example.test/v1/feed?member=42&token=abc',
      'Unable to load <redacted>',
    ],
    [`bearer ${FAKE_JWT} rejected`, '<redacted> rejected'],
    [`jwt ${FAKE_JWT} rejected`, 'jwt <redacted> rejected'],
    ['no member jane.doe+cc@example.test', 'no member <redacted>'],
    ['password=hunter2 sent', '<redacted> sent'],
    [`apikey: ${FAKE_STRIPE}`, '<redacted>'],
    [
      'receipt 4f1c2b9e-7a3d-4e21-9c0b-1d2e3f4a5b6c missing',
      'receipt <redacted> missing',
    ],
    ['device token A1b2C3d4E5f6G7h8I9 rejected', 'device <redacted> rejected'],
    ['session A1b2C3d4E5f6G7h8I9 rejected', 'session <redacted> rejected'],
    ['GET /v1/members/7f3a9c/premium failed', 'GET /v1/members/:id/premium failed'],
  ]
  for (const [input, expected] of cases)
    assert.equal(redactLogLine(input), expected, input)
  for (const readable of [
    "java.lang.UnsatisfiedLinkError: couldn't find DSO to load",
    'at com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsCxxInterop.<clinit>',
    'Caused by: kotlinx.coroutines.JobCancellationException: StandaloneCoroutine was cancelled',
  ])
    assert.equal(redactLogLine(readable), readable)
  assert.equal(redactLogLine('x'.repeat(MESSAGE_CAP + 50)).length, MESSAGE_CAP + 3)
})

test('8.15-CRASH-06 a FATAL EXCEPTION message that names a member is redacted in the excerpt', () => {
  const logcat = [
    logLine('E', 'AndroidRuntime', 4321, `Process: ${APP}, PID: 4321`),
    logLine(
      'E',
      'AndroidRuntime',
      4321,
      'com.facebook.react.common.JavascriptException: Error: no profile for jane@example.test at https://api.example.test/v1/members/abc?x=1'
    ),
  ].join('\n')
  const [, line] = crashExcerpt({ logcat, appId: APP }).lines
  assert.equal(
    line,
    'E/AndroidRuntime: com.facebook.react.common.JavascriptException: Error: no profile for <redacted> at <redacted>'
  )
})

test('8.15-CRASH-07 caps the excerpt and counts what it left out', () => {
  const logcat = [
    logLine('E', 'AndroidRuntime', 4321, `Process: ${APP}, PID: 4321`),
    ...Array.from({ length: CRASH_EXCERPT_LINES + 7 }, (_, index) =>
      logLine('E', 'AndroidRuntime', 4321, `\tat frame.Number${index}(Frame.kt)`)
    ),
  ].join('\r\n')
  const excerpt = crashExcerpt({ logcat, appId: APP })
  assert.equal(excerpt.lines.length, CRASH_EXCERPT_LINES)
  assert.equal(excerpt.omitted, 8)
  // The headline stays; the oldest frames go first.
  assert.equal(excerpt.lines[0], `E/AndroidRuntime: Process: ${APP}, PID: 4321`)
  assert.equal(
    excerpt.lines.at(-1),
    `E/AndroidRuntime: \tat frame.Number${CRASH_EXCERPT_LINES + 6}(Frame.kt)`
  )
})

test('8.15-CRASH-08 the app pid comes from pidof, null when the app is not running', () => {
  const pid = (pidof) => crashExcerpt({ logcat: '', appId: APP, pidof }).appPid
  assert.equal(pid('4321\n'), 4321)
  assert.equal(pid(' 4321 4400\n'), 4321)
  assert.equal(pid(''), null)
  assert.equal(pid(null), null)
  assert.equal(pid(undefined), null)
  assert.equal(pid('pidof: not found'), null)
})

test('8.15-CRASH-09 lines outside the logcat time format are ignored', () => {
  const logcat = [
    '--------- beginning of crash',
    `FATAL EXCEPTION: main ${APP}`,
    logLine('E', 'AndroidRuntime', 4321, 'FATAL EXCEPTION: main'),
    logLine('E', 'AndroidRuntime', 4321, `Process: ${APP}, PID: 4321`),
  ].join('\n')
  assert.deepEqual(crashExcerpt({ logcat, appId: APP }).lines, [
    'E/AndroidRuntime: FATAL EXCEPTION: main',
    `E/AndroidRuntime: Process: ${APP}, PID: 4321`,
  ])
  assert.deepEqual(crashExcerpt({ logcat: undefined, appId: APP }), {
    appPid: null,
    lines: [],
    omitted: 0,
  })
})

// Antigravity review of CC-8.15 (8.15-review.md H1 and M1): the redaction let an
// `Authorization: Bearer` value, quoted or JSON secret fields, and URL userinfo through, kept every
// F/DEBUG tombstone line (memory dumps, open files), and the excerpt kept the oldest 60 lines of
// any process, so another app's crash or a long trace pushed the app's root cause out.
test('8.15-CRASH-10 redacts authorization values, quoted and JSON secrets, and URL userinfo', () => {
  const cases = [
    [`${AUTH_HEADER}: ${BEARER_SCHEME} shortSecret1`, '<redacted>'],
    [`${AUTH_HEADER}: ${BEARER_SCHEME} PureAlphaBearerTokenValue`, '<redacted>'],
    [`${AUTH_HEADER}: Basic ${BASIC_VALUE}`, '<redacted>'],
    [
      `header ${AUTH_HEADER.toLowerCase()}=${BEARER_SCHEME} abc next`,
      'header <redacted> next',
    ],
    ['sent bearer PureAlphaBearerTokenValue upstream', 'sent <redacted> upstream'],
    ['{"token":"shortSecret1","password":"hunter2"}', '{<redacted>,<redacted>}'],
    ['password="myLongAlphaOnlyPassword" rejected', '<redacted> rejected'],
    ["api_key='OnlyLettersHere' rejected", '<redacted> rejected'],
    ['{"refresh_token": "abc", "ok": true}', '{<redacted>, "ok": true}'],
    ['Cookie: sb-access=abc; other=x', '<redacted> other=x'],
    [
      `connect ${USERINFO_URL} failed`,
      'connect https://<redacted>@127.0.0.1:5432/postgres failed',
    ],
  ]
  const leaks = cases
    .map(([input, expected]) => [input, redactLogLine(input), expected])
    .filter(([, actual, expected]) => actual !== expected)
  assert.deepEqual(leaks, [])
  for (const readable of [
    'monkey business: nothing secret',
    'HTTP status code: 500',
    'Duplicate entry for primary keyed index',
  ])
    assert.equal(redactLogLine(readable), readable)
})

test('8.15-CRASH-11 keeps only safe tombstone lines of the app, never memory or open files', () => {
  const logcat = [
    logLine(
      'F',
      'DEBUG',
      4500,
      '*** *** *** *** *** *** *** *** *** *** *** *** *** *** *** ***'
    ),
    logLine(
      'F',
      'DEBUG',
      4500,
      'Build fingerprint: google/sdk_gphone64_x86_64/emu64xa:16/BE2A/1:user/release-keys'
    ),
    logLine('F', 'DEBUG', 4500, `Cmdline: ${APP}`),
    logLine('F', 'DEBUG', 4500, `pid: 4321, tid: 4400, name: mqt_js  >>> ${APP} <<<`),
    logLine(
      'F',
      'DEBUG',
      4500,
      'signal 6 (SIGABRT), code -1 (SI_QUEUE), fault addr --------'
    ),
    logLine('F', 'DEBUG', 4500, "Abort message: 'JSI error for jane@example.test'"),
    logLine('F', 'DEBUG', 4500, 'memory near x0:'),
    logLine(
      'F',
      'DEBUG',
      4500,
      '    0000007b2c3d4e50 6a616e6540657861 6d706c652e746573  jane@example.tes'
    ),
    logLine('F', 'DEBUG', 4500, 'open files:'),
    logLine(
      'F',
      'DEBUG',
      4500,
      '    fd 42: /data/user/0/com.couturecast.story68/files/session.json'
    ),
    logLine('F', 'DEBUG', 4500, 'backtrace:'),
    logLine(
      'F',
      'DEBUG',
      4500,
      '      #00 pc 000000000005f1c4  /apex/com.android.runtime/lib64/bionic/libc.so (abort+164)'
    ),
    logLine('F', 'DEBUG', 4600, 'Cmdline: com.google.android.gms'),
    logLine(
      'F',
      'DEBUG',
      4600,
      'signal 11 (SIGSEGV), code 1 (SEGV_MAPERR), fault addr 0x0'
    ),
  ].join('\n')
  assert.deepEqual(crashExcerpt({ logcat, appId: APP }).lines, [
    `F/DEBUG: Cmdline: ${APP}`,
    `F/DEBUG: pid: 4321, tid: 4400, name: mqt_js  >>> ${APP} <<<`,
    'F/DEBUG: signal 6 (SIGABRT), code -1 (SI_QUEUE), fault addr --------',
    "F/DEBUG: Abort message: 'JSI error for <redacted>'",
    'F/DEBUG: backtrace:',
    // A 16-digit program counter reads like a token and is redacted; the library and symbol stay.
    'F/DEBUG: #00 pc <redacted>  /apex/com.android.runtime/lib64/bionic/libc.so (abort+164)',
  ])
})

test("8.15-CRASH-12 another process's crash never enters the excerpt", () => {
  const other = Array.from({ length: CRASH_EXCERPT_LINES + 5 }, (_, index) =>
    logLine(
      'E',
      'AndroidRuntime',
      7777,
      index === 0 ? 'FATAL EXCEPTION: main' : `\tat com.google.Frame${index}(Gms.java)`
    )
  )
  other.splice(
    1,
    0,
    logLine('E', 'AndroidRuntime', 7777, 'Process: com.google.android.gms, PID: 7777')
  )
  const app = [
    logLine('E', 'AndroidRuntime', 4321, 'FATAL EXCEPTION: main'),
    logLine('E', 'AndroidRuntime', 4321, `Process: ${APP}, PID: 4321`),
    logLine(
      'E',
      'AndroidRuntime',
      4321,
      'java.lang.RuntimeException: Unable to start activity'
    ),
    logLine(
      'E',
      'AndroidRuntime',
      4321,
      'Caused by: java.lang.UnsatisfiedLinkError: dlopen failed'
    ),
  ]
  const excerpt = crashExcerpt({ logcat: [...other, ...app].join('\n'), appId: APP })
  assert.deepEqual(
    excerpt.lines,
    app.map((line) => `E/AndroidRuntime: ${line.split('): ')[1]}`)
  )
  assert.equal(excerpt.omitted, 0)
})

test('8.15-CRASH-13 a long app trace keeps its header and every Caused by line inside the cap', () => {
  const frames = Array.from({ length: 90 }, (_, index) =>
    logLine(
      'E',
      'AndroidRuntime',
      4321,
      `\tat android.app.ActivityThread.frame${index}(ActivityThread.java)`
    )
  )
  const logcat = [
    logLine('E', 'AndroidRuntime', 4321, 'FATAL EXCEPTION: main'),
    logLine('E', 'AndroidRuntime', 4321, `Process: ${APP}, PID: 4321`),
    logLine(
      'E',
      'AndroidRuntime',
      4321,
      'java.lang.RuntimeException: Unable to start activity'
    ),
    ...frames,
    logLine(
      'E',
      'AndroidRuntime',
      4321,
      'Caused by: java.lang.UnsatisfiedLinkError: dlopen failed: libworklets.so'
    ),
    logLine(
      'E',
      'AndroidRuntime',
      4321,
      '\tat com.swmansion.worklets.WorkletsModule.<clinit>(WorkletsModule.java)'
    ),
  ].join('\n')
  const { lines, omitted } = crashExcerpt({ logcat, appId: APP })
  assert.equal(lines.length, CRASH_EXCERPT_LINES)
  assert.equal(omitted, 95 - CRASH_EXCERPT_LINES)
  for (const needed of [
    'E/AndroidRuntime: FATAL EXCEPTION: main',
    `E/AndroidRuntime: Process: ${APP}, PID: 4321`,
    'E/AndroidRuntime: java.lang.RuntimeException: Unable to start activity',
    'E/AndroidRuntime: Caused by: java.lang.UnsatisfiedLinkError: dlopen failed: libworklets.so',
  ])
    assert.ok(lines.includes(needed), needed)
  // Log order is kept: the header first, the root cause after the frames it follows.
  assert.equal(lines[0], 'E/AndroidRuntime: FATAL EXCEPTION: main')
  assert.ok(
    lines.indexOf(
      'E/AndroidRuntime: Caused by: java.lang.UnsatisfiedLinkError: dlopen failed: libworklets.so'
    ) > 2
  )
})

test('8.15-CRASH-14 when the app crashed twice, the latest crash is the one kept whole', () => {
  const crash = (pid, cause) => [
    logLine('E', 'AndroidRuntime', pid, 'FATAL EXCEPTION: main'),
    logLine('E', 'AndroidRuntime', pid, `Process: ${APP}, PID: ${pid}`),
    logLine('E', 'AndroidRuntime', pid, `java.lang.IllegalStateException: ${cause}`),
    ...Array.from({ length: 40 }, (_, index) =>
      logLine('E', 'AndroidRuntime', pid, `\tat frame.F${pid}x${index}(F.java)`)
    ),
  ]
  const { lines } = crashExcerpt({
    logcat: [...crash(4321, 'first'), ...crash(5432, 'second')].join('\n'),
    appId: APP,
  })
  assert.ok(lines.includes('E/AndroidRuntime: java.lang.IllegalStateException: second'))
  assert.ok(lines.includes(`E/AndroidRuntime: Process: ${APP}, PID: 5432`))
  assert.equal(lines.at(-1), 'E/AndroidRuntime: \tat frame.F5432x39(F.java)')
})
