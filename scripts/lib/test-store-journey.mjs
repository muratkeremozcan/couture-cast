// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// Story 6.15 D15 (S4-12, S4-15, TEA-18, TEA-19): the decisions of the RevenueCat Test Store
// journey, kept free of devices so node tests can drive them with fakes. The device binding is
// scripts/run-test-store-journey.mjs.
//
// What each check reads, and why it is enough:
//
// - The Test Store purchase sheet (RevenueCat's own alert, the same four labels in
//   purchases-android 10.16 `SimulatedStoreBillingWrapper` and RevenueCat iOS 5.83
//   `SimulatedStorePurchaseUI`) appears only after `getOfferings()` returned the tapped plan's
//   package, so the sheet is the offerings proof.
// - The Premium section renders from our API's subscription alone. A purchase that the SDK
//   reports as success shows `premium-activating`; the entitled status line comes from our API.
// - Which server path delivered the entitlement (TEA-18) is decided from the journey proxy's
//   request log: the app reaches our API only through that proxy, the API's ledger pull runs only
//   on POST /subscription/refresh, and a RevenueCat webhook cannot reach a loopback API. On the
//   preview leg the proxy refuses every refresh, so an entitlement that still arrives can only
//   have come through the webhook.
// - JS `__DEV__` (R3-03) is read from the live-font environment marker: it renders when
//   `__DEV__` is true or the build's `extra.liveFontMountMarkers` is on, and that extra is on only
//   in the isolated Story 6.5 and 6.8 builds (their own package ids and env flags). So for the
//   `com.couturecast.app` build served by a Metro started without those flags, the marker is
//   `__DEV__`.

/** The Test Store sheet's title and buttons, identical on Android and iOS. */
export const TEST_STORE_SHEET = Object.freeze({
  title: 'Test Store Purchase',
  success: 'Test valid purchase',
  failure: 'Test failed purchase',
  cancel: 'Cancel',
})

export const SERVER_LEGS = Object.freeze(['local', 'preview'])

/** The delivery path each server leg proves (TEA-18). */
export const SERVER_PATHS = Object.freeze({
  local: 'local-reconciliation',
  preview: 'preview-webhook',
})

export const SCENARIOS = Object.freeze(['purchase', 'restore'])
export const PLAN_PRODUCT_ID = 'premium_monthly'
export const REFRESH_PATH = '/api/v1/commerce/subscription/refresh'
export const FLOW_DIR = 'maestro/test-store'

/** Builds each platform runs the journey on (D15). */
export const BUILDS = Object.freeze({
  android: ['debug', 'minifiedDebuggable'],
  ios: ['debug'],
})

/** Isolated test builds turn the marker on through their own config; it then proves nothing. */
const ISOLATED_BUILD_ENV = ['STORY65_NATIVE_TEST_BUILD', 'STORY68_NATIVE_TEST_BUILD']
const ISOLATED_APP_ID = /\.story6[58]$/

export class JourneyError extends Error {
  constructor(code, detail, options) {
    super(detail === undefined ? code : `${code}: ${detail}`, options)
    this.code = code
  }
}

const fail = (code, detail) => {
  throw new JourneyError(code, detail)
}

/** Validates the run's options; returns them normalized. */
export function journeyOptions({ platform, build, server, scenario, appId }) {
  if (!BUILDS[platform]) fail('test_store_platform_invalid', platform)
  if (!BUILDS[platform].includes(build))
    fail('test_store_build_invalid', `${platform} ${build}`)
  if (!SERVER_LEGS.includes(server)) fail('test_store_server_invalid', server)
  if (!SCENARIOS.includes(scenario)) fail('test_store_scenario_invalid', scenario)
  // The lost-mirror restore needs a purchase the server never heard of; on the preview leg the
  // webhook tells it within seconds.
  if (scenario === 'restore' && server !== 'local')
    fail('test_store_restore_needs_local', server)
  if (ISOLATED_APP_ID.test(appId)) fail('test_store_isolated_app_id', appId)
  return { platform, build, server, scenario, appId }
}

/**
 * The ordered steps of one scenario. `purchase` is the D15 order (TD-03): unpaid failure and
 * cancel, then success. `restore` buys with the refresh refused so the server never learns of
 * the purchase, reinstalls, and restores: once refused (the rejected-restore UI) and once through.
 */
export function journeySteps({ scenario, server, build, overInstall = false }) {
  // S4-15: the minifiedDebuggable build proves it is debuggable and went through R8, apart from
  // the JS `__DEV__` check.
  const opening = [
    'preflight',
    'open',
    'js-dev',
    ...(build === 'minifiedDebuggable' ? ['native-debuggable-r8'] : []),
  ]
  if (scenario === 'restore')
    return [
      ...opening,
      'purchase-unsynced',
      'reinstall',
      'restore-rejected',
      'restore-success',
    ]
  return [
    ...opening,
    'unpaid-cancel',
    'unpaid-failure',
    server === 'preview' ? 'purchase-success-webhook' : 'purchase-success',
    'paid-controls',
    ...(overInstall ? ['over-install'] : []),
    'reinstall-entitled',
  ]
}

/** The proxy policy each step needs: which refreshes reach the API. */
export function refreshPolicyFor(step) {
  // From the unsynced purchase until the restore tap every refresh is refused, so the restore's
  // own refresh is the only one that can reach the API.
  if (['purchase-success-webhook', 'purchase-unsynced', 'reinstall'].includes(step))
    return 'block'
  if (step === 'restore-rejected') return 'block-once'
  return 'forward'
}

/** A member with a complimentary grant never sees a purchase control (Story 6.14). */
export function assertNonComplimentary(access) {
  if (access?.source === 'complimentary' || access?.premium === true)
    fail('test_store_member_not_plain', JSON.stringify(access))
}

/**
 * The server answer for an unpaid member: no entitlement row, no premium.
 * `subscription` and `access` are the `data` of GET subscription and GET premium/access.
 */
export function assertServerUnpaid({ subscription, access }) {
  if (subscription?.status !== 'none')
    fail('test_store_server_unexpected_entitlement', subscription?.status)
  if (access?.premium !== false || access?.source !== 'none')
    fail('test_store_access_unexpected', JSON.stringify(access))
}

/** The server answer for a member the Test Store sold `premium_monthly` to. */
export function assertServerPaid({ subscription, access }) {
  if (subscription?.status !== 'active')
    fail('test_store_server_not_entitled', subscription?.status)
  if (subscription.store !== 'test_store')
    fail('test_store_server_store_mismatch', subscription.store)
  if (subscription.productId !== PLAN_PRODUCT_ID)
    fail('test_store_server_product_mismatch', subscription.productId)
  if (access?.premium !== true) fail('test_store_access_not_premium')
  if (access.source !== 'subscription')
    fail('test_store_access_source_mismatch', access.source)
}

/** The entitlement survived an install: same status, store, product and period end. */
export function assertEntitlementPreserved(before, after) {
  for (const key of ['status', 'store', 'productId', 'currentPeriodEnd'])
    if (before?.[key] !== after?.[key])
      fail('test_store_entitlement_changed', `${key} ${before?.[key]} -> ${after?.[key]}`)
}

const refreshEntries = (log, since) =>
  log.filter(
    (entry) => entry.method === 'POST' && entry.path === REFRESH_PATH && entry.at >= since
  )

/**
 * An unpaid cancel or failure never asks the API to pull the ledger: the app refreshes only
 * after a purchase or restore success (Antigravity r12). Any refresh reaching the API since
 * `since` fails the step.
 */
export function assertNoForwardedRefresh(log, since) {
  const forwarded = refreshEntries(log, since).filter(
    (entry) => entry.action === 'forward'
  )
  if (forwarded.length)
    fail('test_store_unpaid_refresh_forwarded', String(forwarded.length))
  return { refreshesForwarded: 0 }
}

// Free-form text that could carry an id, a token or a key: URL queries, UUIDs, JWT-shaped and
// RevenueCat ids, and token-looking runs (TOKEN_RUN below).
const MESSAGE_REDACTIONS = [
  /\?[^\s'"]*/g,
  /\$RCAnonymousID:[^\s'"]*/gi,
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
  /[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
]
// A run of 16 or more token characters that carries a digit or mixes case: a key, a base64
// payload or an opaque id. Lowercase kebab names (premium-status-line) stay readable.
// `/` splits a run, so a path stays readable and each of its segments is judged alone.
const TOKEN_RUN = /[A-Za-z0-9+_=-]{16,}/g
const looksLikeToken = (run) => /\d/.test(run) || (/[a-z]/.test(run) && /[A-Z]/.test(run))
export const MESSAGE_CAP = 300

/**
 * A failure message as the evidence keeps it (Antigravity r12 P2): id-like and query text
 * replaced with `<redacted>`, capped at MESSAGE_CAP characters. Upstream output (a command's
 * stderr, an HTTP body) may name a member or carry a bearer; the code alone says what failed.
 */
export function redactMessage(message) {
  let text = String(message ?? '')
  // The segment after an id-bearing path segment, as the proxy log writes it.
  text = text.replace(/(\/(?:users|members|receipts|subscribers)\/)[^/\s'"?]+/g, '$1:id')
  for (const pattern of MESSAGE_REDACTIONS) text = text.replace(pattern, '<redacted>')
  text = text.replace(TOKEN_RUN, (run) => (looksLikeToken(run) ? '<redacted>' : run))
  return text.length > MESSAGE_CAP ? `${text.slice(0, MESSAGE_CAP)}...` : text
}

// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
//
// Story 6.15b: android-native run 46815846004 failed every Test Store leg's open step, and the
// evidence kept only the first MESSAGE_CAP characters of the last 900 of Maestro's output, which
// ended before the failing assertion, and nothing of the screen. A failed flow now keeps the last
// MAESTRO_TAIL_LINES lines of that output and the ids and labels on screen after it, each line
// redacted like any message.
export const MAESTRO_TAIL_LINES = 40
export const SCREEN_ENTRY_CAP = 80
// Terminal colour codes: ESC, `[`, parameters, a final letter.
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, 'g')

/** The ids and labels of a `maestro hierarchy` answer, each list unique and capped. */
export function screenEvidence(hierarchy) {
  if (hierarchy === null || hierarchy === undefined) return { captured: false }
  const text = String(hierarchy)
  let root
  try {
    root = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
  } catch {
    return { captured: false, reason: 'hierarchy_not_json' }
  }
  const ids = new Set()
  const labels = new Set()
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    const attributes = node.attributes ?? {}
    const id = attributes['resource-id']
    if (id) ids.add(redactMessage(id))
    for (const label of [attributes.text, attributes.accessibilityText])
      if (typeof label === 'string' && label.trim())
        labels.add(redactMessage(label.trim()))
    for (const child of node.children ?? []) visit(child)
  }
  visit(root)
  return {
    captured: true,
    ids: [...ids].slice(0, SCREEN_ENTRY_CAP),
    labels: [...labels].slice(0, SCREEN_ENTRY_CAP),
  }
}

/** What a failed flow leaves in the evidence: Maestro's last lines and the screen after it. */
export function flowFailureEvidence({ output, hierarchy }) {
  const lines = String(output ?? '')
    .replace(ANSI, '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim())
  return {
    maestroTail: lines.slice(-MAESTRO_TAIL_LINES).map(redactMessage),
    screen: screenEvidence(hierarchy),
  }
}

function isAppMainActivity(component, appId) {
  return (
    component === `${appId}/.MainActivity` ||
    component === `${appId}/${appId}.MainActivity`
  )
}

export function minifiedStartResult(output, appId, commandFailed = false) {
  const status = /^Status: (ok|timeout)\s*$/m.exec(output)?.[1]
  const state = /^LaunchState: (COLD|WARM|HOT)\s*$/m.exec(output)?.[1]
  const component = /^Activity: (\S+)\s*$/m.exec(output)?.[1]
  const ms = /^TotalTime: (\d{1,8})\s*$/m.exec(output)?.[1]
  let activity = null
  if (component) activity = isAppMainActivity(component, appId) ? 'expected' : 'other'
  return {
    status: commandFailed ? 'command_failed' : (status ?? 'unreported'),
    state: state ?? null,
    activity,
    totalMs: ms ? Number(ms) : null,
  }
}

function latestAppExit(output, appId) {
  for (const item of String(output ?? '')
    .split(/^\s*ApplicationExitInfo #\d+:/m)
    .slice(1)) {
    if (/\bprocess=(\S+)/.exec(item)?.[1] !== appId) continue
    const timestamp =
      /\btimestamp=(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3})(?=\s|$)/.exec(item)?.[1]
    const pid = /\bpid=(\d{1,10})\b/.exec(item)?.[1]
    const reason = /\breason=(\d{1,3})\b(?: \(([A-Z_ ]{1,40})\))?/.exec(item)
    if (!timestamp || !pid || !reason) continue
    return {
      key: `${timestamp}/${pid}`,
      timestamp,
      pid: Number(pid),
      reason: Number(reason[1]),
      reasonName: reason[2] ?? null,
    }
  }
}

/** Only record a new exit for the exact app process, with no dump content in the report. */
export function minifiedStartupFailure({
  appId,
  launch,
  focus,
  previousExit,
  currentExit,
}) {
  const component = /mCurrentFocus=Window\{[a-f0-9]+ u\d+ (\S+)\}/.exec(focus ?? '')?.[1]
  let focusedActivity = 'unavailable'
  if (component) {
    if (isAppMainActivity(component, appId)) focusedActivity = 'app'
    else if (
      /^(?:com\.android\.launcher3|com\.google\.android\.apps\.nexuslauncher)\//.test(
        component
      )
    )
      focusedActivity = 'launcher'
    else focusedActivity = 'other'
  }
  const previous = latestAppExit(previousExit, appId)
  const current = latestAppExit(currentExit, appId)
  const exit =
    previousExit !== null && current && current.key !== previous?.key
      ? {
          timestamp: current.timestamp,
          pid: current.pid,
          reason: current.reason,
          reasonName: current.reasonName,
        }
      : null
  return { launch, focusedActivity, exit }
}

// Learning path Step 118: GitHub Actions cache budget (CC-8.15 carry item 3).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-118-github-actions-cache-budget
//
// android-native run 46929123829: both minifiedDebuggable legs showed the Android launcher right
// after `am start`, on every SDK 55 run and once with an ANR dialog, and the only logcat went to the
// private evidence dir, which is never uploaded. A failed Android flow now keeps a crash excerpt:
// AndroidRuntime (the FATAL EXCEPTION block), ActivityManager ANR, crash and died lines for the
// app, native fatal signal lines, and whether the app still has a pid. ReactNativeJS lines are
// never read, and every kept line is redacted.
export const CRASH_EXCERPT_LINES = 60
// `logcat -v time`: `MM-DD HH:MM:SS.mmm P/Tag( pid): message`.
const LOGCAT_TIME =
  /^\d\d-\d\d \d\d:\d\d:\d\d\.\d{3} ([VDIWEFA])\/([^(]+?)\(\s*(\d+)\):\s?(.*)$/
const ACTIVITY_MANAGER_FOLLOW = /^(?:PID|Reason|Parent|Frozen|ErrorId):/
const APP_EXIT = /ANR in|has died|crash|Force finishing|Process .* died|Killing/i
// A key or token in a log line: a 16+ character run that carries a digit. Java and Kotlin names
// (UnsatisfiedLinkError, ReactNativeFeatureFlags) have none and stay readable, unlike in
// redactMessage, whose dotted-triple rule would hide every class name.
const LOG_TOKEN = /[A-Za-z0-9+_=-]{16,}/g
// Field names whose value is a secret, bare or quoted, as code and JSON bodies spell them.
const SECRET_FIELDS =
  'access_?token|refresh_?token|id_?token|auth_?token|client_?secret|private_?key|api_?key|' +
  'apikey|session_?id|password|passwd|secret|token|otp'
const LOG_REDACTIONS = [
  // URL userinfo (`scheme://user:pass@host`), with or without a query.
  [/([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^\s'"/@]+@/g, '$1<redacted>@'],
  // An Authorization header or field: its scheme and value go together.
  [
    /\b(?:proxy-)?authorization["']?\s*[:=]\s*["']?(?:(?:bearer|basic|token)\s+)?[^\s'",;}]+["']?/gi,
    '<redacted>',
  ],
  [/\b(?:set-)?cookie\s*[:=]\s*[^\s;]+;?/gi, '<redacted>'],
  [/\bbearer\s+[^\s'",;}]+/gi, '<redacted>'],
  // A secret field with its value, quoted or JSON (`"token":"..."`, `password='...'`).
  [
    new RegExp(
      `["']?(?<![A-Za-z0-9_])(?:${SECRET_FIELDS})["']?\\s*[:=]\\s*(?:"[^"]*"|'[^']*'|[^\\s'",;}]+)`,
      'gi'
    ),
    '<redacted>',
  ],
  // A URL with a query, or any query or fragment: the query is where values travel.
  [/[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s'"]*\?[^\s'"]*/g, '<redacted>'],
  [/\?[^\s'"]*/g, '<redacted>'],
  [/\$RCAnonymousID:[^\s'"]*/gi, '<redacted>'],
  [/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<redacted>'],
  // A JWT or other base64url triple.
  [/eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '<redacted>'],
  [/[^\s@'"<>]+@[^\s@'"<>]+\.[A-Za-z]{2,}/g, '<redacted>'],
  // A secret word followed by its value (`token A1b2...`, `key: x`), not inside a longer word.
  [
    /(?<![A-Za-z])(?:bearer|token|key|secret|password|apikey|authorization)[=:\s]+[^\s'"]+/gi,
    '<redacted>',
  ],
]

/** One logcat line as the evidence keeps it: values, queries and tokens replaced, capped. */
export function redactLogLine(line) {
  let text = String(line ?? '')
  text = text.replace(/(\/(?:users|members|receipts|subscribers)\/)[^/\s'"?]+/g, '$1:id')
  for (const [pattern, replacement] of LOG_REDACTIONS)
    text = text.replace(pattern, replacement)
  text = text.replace(LOG_TOKEN, (run) => (/\d/.test(run) ? '<redacted>' : run))
  return text.length > MESSAGE_CAP ? `${text.slice(0, MESSAGE_CAP)}...` : text
}

// Lines that name a crash rather than one of its frames: kept first when an excerpt is cut.
const CRASH_HEADLINE =
  /^(?:FATAL EXCEPTION|Process: |Caused by:|[\w.$]+(?:Exception|Error)\b|ANR in|PID:|Reason:|Cmdline:|pid: \d|signal \d|Abort message:)|has died|Fatal signal/
// The tombstone lines worth reading: process, signal, abort message and backtrace frames. Memory
// dumps, registers and open files (paths into the app's data) never leave the device log.
const TOMBSTONE_SAFE =
  /^(?:Cmdline:|pid: \d|signal \d|Abort message:|backtrace:|#\d+ pc )/

/**
 * The crash lines of `logcat -d -v time` for `appId`, redacted, and the app's pid from `pidof`
 * (null when it is not running). Only the app's own crash, ANR, death, native signal and
 * tombstone lines are read; ReactNativeJS never is. Past CRASH_EXCERPT_LINES the excerpt keeps
 * every headline (latest first) and then the latest frames, in log order, and counts the rest.
 *
 * @param {{ logcat: string, appId: string, pidof?: string | null }} input
 */
export function crashExcerpt({ logcat, appId, pidof = null }) {
  const parsed = []
  for (const raw of String(logcat ?? '').split(/\r?\n/)) {
    const match = LOGCAT_TIME.exec(raw.trimEnd())
    if (!match) continue
    const [, level, rawTag, pid, message] = match
    parsed.push({ level, tag: rawTag.trim(), pid: Number(pid), message })
  }
  // The app's crashing processes: AndroidRuntime names them in its `Process: <app>, PID: <n>` line.
  const appPids = new Set(
    parsed
      .filter((line) => line.tag === 'AndroidRuntime' && line.level === 'E')
      .flatMap((line) => {
        const named = /^Process: (\S+), PID: (\d+)/.exec(line.message)
        return named && named[1] === appId ? [line.pid] : []
      })
  )
  const kept = []
  const state = { follow: 0, tombstone: null }
  for (const line of parsed) {
    const text = keepCrashLine({ ...line, appId, appPids }, state)
    if (text !== null)
      kept.push({
        text: redactLogLine(`${line.level}/${line.tag}: ${text}`),
        headline: CRASH_HEADLINE.test(text),
      })
  }
  const pid = /^\s*(\d+)/.exec(String(pidof ?? ''))
  return {
    appPid: pid ? Number(pid[1]) : null,
    ...selectCrashLines(kept),
  }
}

/** At most CRASH_EXCERPT_LINES of `kept`: headlines first, latest first; then the latest frames. */
function selectCrashLines(kept) {
  if (kept.length <= CRASH_EXCERPT_LINES)
    return { lines: kept.map((entry) => entry.text), omitted: 0 }
  const order = kept.map((entry, index) => ({ ...entry, index }))
  const headlines = order.filter((entry) => entry.headline).slice(-CRASH_EXCERPT_LINES)
  const room = CRASH_EXCERPT_LINES - headlines.length
  const frames = room > 0 ? order.filter((entry) => !entry.headline).slice(-room) : []
  const chosen = [...headlines, ...frames].sort((a, b) => a.index - b.index)
  return {
    lines: chosen.map((entry) => entry.text),
    omitted: kept.length - chosen.length,
  }
}

/** The text one parsed logcat line adds to the crash excerpt, or null. ReactNativeJS never does. */
function keepCrashLine(line, state) {
  if (line.tag === 'AndroidRuntime')
    return line.level === 'E' && line.appPids.has(line.pid) ? line.message : null
  if (line.tag === 'libc') return nativeSignalLine(line)
  if (line.tag === 'DEBUG') return tombstoneLine(line, state)
  if (line.tag === 'ActivityManager') return activityManagerLine(line, state)
  return null
}

/** A native fatal signal of the app: `... pid 4321 (uturecast.story68)`, the name's last 15. */
function nativeSignalLine({ level, pid, message, appId, appPids }) {
  if (level !== 'F' || !/Fatal signal/.test(message)) return null
  const named = /pid \d+ \(([^)]+)\)/.exec(message)
  return appPids.has(pid) || (named && appId.endsWith(named[1])) ? message : null
}

/** The safe lines of the app's tombstone: from its `Cmdline:` to the next tombstone. */
function tombstoneLine({ level, pid, message, appId }, state) {
  if (level !== 'F') return null
  const line = message.trim()
  const cmdline = /^Cmdline:\s*(\S+)/.exec(line)
  if (cmdline) state.tombstone = cmdline[1] === appId ? pid : null
  else if (/^\*\*\* \*\*\*/.test(line)) state.tombstone = null
  return state.tombstone === pid && TOMBSTONE_SAFE.test(line) ? line : null
}

/** The app's ANR, crash and death lines, and the PID and Reason lines after its ANR. */
function activityManagerLine({ message, appId }, state) {
  if (message.includes(appId) && APP_EXIT.test(message)) {
    state.follow = /ANR in/.test(message) ? 4 : 0
    return message
  }
  if (state.follow > 0 && ACTIVITY_MANAGER_FOLLOW.test(message.trim())) {
    state.follow--
    return message
  }
  state.follow = 0
  return null
}

/**
 * TEA-18: which path delivered the entitlement now on the server.
 *
 * local: the API pulled the ledger because the app's refresh reached it after the purchase
 * started, and the row was synced no earlier than that refresh (2 s of clock slack; the API and
 * the proxy share the host clock).
 * preview: no refresh reached the API since the purchase started, so the webhook delivered it.
 */
export function attributeServerPath({ server, log, since, subscription }) {
  const refreshes = refreshEntries(log, since)
  if (server === 'local') {
    const forwarded = refreshes.filter(
      (entry) => entry.action === 'forward' && entry.status === 200
    )
    if (forwarded.length === 0) fail('test_store_path_no_refresh')
    const syncedAt = Date.parse(subscription?.syncedAt ?? '')
    if (!Number.isFinite(syncedAt)) fail('test_store_path_synced_at_missing')
    if (syncedAt < forwarded[0].at - 2_000)
      fail('test_store_path_sync_predates_refresh', subscription.syncedAt)
    return {
      serverPath: SERVER_PATHS.local,
      refreshesForwarded: forwarded.length,
      syncedAt: subscription.syncedAt,
    }
  }
  const leaked = refreshes.filter((entry) => entry.action === 'forward')
  if (leaked.length) fail('test_store_path_refresh_leaked', String(leaked.length))
  return {
    serverPath: SERVER_PATHS.preview,
    refreshesRefused: refreshes.length,
    syncedAt: subscription?.syncedAt ?? null,
  }
}

const MARKER = /live-font-env-(root|settings)~([^"\s]+)/

/** R3-03: JS `__DEV__` is true in the bundle the device runs. */
export function jsDevEvidence({ hierarchy, metroEnv = {}, appId }) {
  const flagged = ISOLATED_BUILD_ENV.filter((name) => metroEnv[name] === '1')
  if (flagged.length || ISOLATED_APP_ID.test(appId ?? ''))
    fail('test_store_js_dev_inconclusive', flagged.join(',') || appId)
  const match = MARKER.exec(hierarchy ?? '')
  if (!match) fail('test_store_js_dev_marker_missing')
  return {
    jsDev: true,
    via: 'live-font-env marker; extra.liveFontMountMarkers off for this app id and Metro env',
    marker: `live-font-env-${match[1]}`,
  }
}

/**
 * TD-04, restore from the paywall in the lost-mirror state. The app calls the refresh only after
 * a purchase success or a restore success, and every refresh from the unsynced purchase up to
 * the restore tap was refused at the proxy. So a refresh that reached the API after the tap is
 * the restore's own, and the entitlement it pulled is the restore's result (local
 * reconciliation). The UI half, not entitled before the tap and entitled after it, is
 * restore-success.yaml.
 */
export function attributeRestore({ log, purchaseStartedAt, tapAt, subscription }) {
  const before = refreshEntries(log, purchaseStartedAt).filter(
    (entry) => entry.at < tapAt
  )
  const leaked = before.filter((entry) => entry.action === 'forward')
  if (leaked.length) fail('test_store_restore_refresh_before_tap', String(leaked.length))
  return {
    ...attributeServerPath({ server: 'local', log, since: tapAt, subscription }),
    refreshesRefusedBeforeTap: before.length,
  }
}

/**
 * Extra evidence only, never a pass condition: under a Test Store key each
 * `Purchases.restorePurchases()` call logs, at debug level, "Restoring purchases not available in
 * Test Store. Returning current CustomerInfo." (RevenueCat iOS 5.83 `PurchaseStrings`). iOS Debug
 * logs debug lines by default; Android logs them only at log level DEBUG, which the app does not
 * set, so Android records none.
 */
export const RESTORE_BOUNDARY = /Restoring purchases not available in test store/i

export function restoreBoundaryObserved({ platform, log }) {
  const lines = (log ?? '')
    .split('\n')
    .filter((line) => RESTORE_BOUNDARY.test(line)).length
  return {
    sdkRestoreLines: lines,
    passCondition: false,
    note:
      platform === 'ios'
        ? 'RevenueCat debug line, extra evidence'
        : 'Android RevenueCat logs at INFO; no line expected',
  }
}

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g

/**
 * Maestro full-match patterns for the Premium status line, from the app's locale file. Regex
 * characters become `.` (any character, which still matches the literal), so no backslash has to
 * survive Maestro's `${}` substitution; interpolations become `.*`.
 */
export function premiumStatusPatterns(locale) {
  const status = locale?.commerce?.premium?.status
  if (!status?.none || !status?.active) fail('test_store_locale_unreadable')
  const pattern = (text) =>
    text
      .split(/\{\{[^}]+\}\}/)
      .map((part) => part.replace(REGEX_SPECIAL, '.'))
      .join('.*')
  return { none: pattern(status.none), active: pattern(status.active) }
}

/** `apksigner verify --print-certs` output: the signer's certificate SHA-256 (TEA-19). */
export function signerSha256(output) {
  const match = /certificate SHA-256 digest: ([0-9a-f]{64})/i.exec(output ?? '')
  if (!match) fail('test_store_signer_unreadable')
  return match[1].toLowerCase()
}

/** Both sides of a paid over-install carry one certificate (TEA-19). */
export function assertSameSigner(installed, overInstall) {
  if (installed !== overInstall)
    fail('test_store_signer_mismatch', `${installed} vs ${overInstall}`)
  return { certificateSha256: installed }
}

/**
 * One evidence record. Every record names the server leg it ran against and the delivery path
 * that leg proves (TEA-18), whether or not the step delivered an entitlement.
 */
export function evidenceRecord({
  step,
  server,
  pass = true,
  entitlementDelivered,
  ...details
}) {
  if (!SERVER_PATHS[server]) fail('test_store_record_path_missing', step)
  // The leg, path and verdict are written last, so no detail can overwrite them.
  return {
    step,
    ...details,
    server,
    serverPath: SERVER_PATHS[server],
    entitlementDelivered: Boolean(entitlementDelivered),
    pass,
  }
}

/** The report's verdict: every planned step has a passing record, and nothing failed. */
export function journeyVerdict(steps, records) {
  const failed = records.filter((record) => !record.pass).map((record) => record.step)
  const recorded = new Set(records.map((record) => record.step))
  const missing = steps.filter((step) => !recorded.has(step))
  const unnamed = records.filter((record) => !SERVER_PATHS[record.server])
  return {
    pass: failed.length === 0 && missing.length === 0 && unnamed.length === 0,
    failed,
    missing,
  }
}

/** The `data` of an API JSON answer, or a coded failure naming the endpoint and status. */
export async function readData(response, label) {
  const body = await response.json().catch(() => undefined)
  if (!response.ok) fail('test_store_api_failed', `${label} ${response.status}`)
  if (body?.data === undefined) fail('test_store_api_shape', label)
  return body.data
}
