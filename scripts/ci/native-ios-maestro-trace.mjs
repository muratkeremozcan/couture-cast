/** Read and project the Maestro command trace a flow leaves in its debug output. */
import fs from 'node:fs'
import path from 'node:path'
import { spawn as spawnChild, spawnSync } from 'node:child_process'
import { authOtpRows } from '../lib/story68-auth-otp-observations.mjs'

function commandFiles(directory) {
  let entries = []
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true })
  } catch {
    return []
  }
  return entries.flatMap((entry) => {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) return commandFiles(file)
    return entry.name === 'commands.json' ? [file] : []
  })
}

/** Every command row of every trace under the output directory; unreadable traces are skipped. */
export function maestroCommandRows(output) {
  return commandFiles(output).flatMap((file) => {
    try {
      const rows = JSON.parse(fs.readFileSync(file, 'utf8'))
      return Array.isArray(rows) ? rows : []
    } catch {
      return []
    }
  })
}

const COMMAND_NAME = /^[A-Za-z]{1,60}$/
const STATUSES = ['FAILED', 'RUNNING', 'COMPLETED', 'SKIPPED']

/** Commands that took at least `minMs`: name, status, depth and duration only, no selectors. */
export function slowMaestroCommands(output, minMs = 1000) {
  return maestroCommandRows(output).flatMap((row) => {
    const metadata = row?.metadata ?? {}
    const entry = Object.keys(metadata.evaluatedCommand ?? row?.command ?? {})[0]
    if (!Number.isSafeInteger(metadata.duration) || metadata.duration < minMs) return []
    return [
      {
        sequence: Number.isSafeInteger(metadata.sequenceNumber)
          ? metadata.sequenceNumber
          : null,
        depth: Number.isSafeInteger(metadata.depth) ? metadata.depth : null,
        name: COMMAND_NAME.test(entry ?? '') ? entry : 'unknown',
        status: STATUSES.includes(metadata.status) ? metadata.status : 'UNAVAILABLE',
        durationMs: metadata.duration,
      },
    ]
  })
}

/**
 * Append one flow's slow commands to the run's timing receipt (nonfatal). A flow killed before
 * Maestro wrote its command trace falls back to the progressive `maestroLog`, marked by source.
 */
export function recordIosCommandTimings({
  platform,
  flow,
  output,
  directory,
  minMs = 1000,
  maestroLog = '',
  log = console.log,
}) {
  if (platform !== 'ios') return null
  const entry =
    commandFiles(output).length || !maestroLog
      ? { flow, commands: slowMaestroCommands(output, minMs) }
      : { flow, source: 'maestro-log', commands: maestroLogCommands(maestroLog, minMs) }
  appendTimingReceipt(directory, 'flows', entry, log)
  return entry
}

export const COMMAND_TIMINGS_FILE = 'native-ios-flow-command-timings.json'

/** Appends `entry` to the receipt's `list`, keeping every other list the receipt holds. */
function appendTimingReceipt(directory, list, entry, log) {
  const file = path.join(directory, COMMAND_TIMINGS_FILE)
  try {
    const record = fs.existsSync(file)
      ? JSON.parse(fs.readFileSync(file, 'utf8'))
      : { version: 1, flows: [] }
    ;(record[list] ??= []).push(entry)
    fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n', { mode: 0o600 })
  } catch (error) {
    log(
      JSON.stringify({ iosCommandTimingsWriteFailure: { errorCode: error.code ?? null } })
    )
  }
}

/** How one maestro() run of a flow ended, for its opener tap attempts. */
export const OPENER_TAP_OUTCOMES = Object.freeze([
  'passed',
  'failed',
  'deadline-killed',
  'discarded-for-snapshot-retry',
])

/**
 * The outcome of one maestro() run from its spawn result: a pass, an attempt the snapshot retry
 * discards, a kill by the iOS flow deadline (spawnIosFlow's `deadline.timedOut`) or a failure.
 */
export function openerTapOutcome(result, recoverSnapshot) {
  if (result.status === 0) return 'passed'
  if (recoverSnapshot) return 'discarded-for-snapshot-retry'
  return result.deadline?.timedOut === true ? 'deadline-killed' : 'failed'
}

/**
 * tap-outfit-open.yaml retries the outfit opener tap up to four times and still passes, so the
 * count of tap commands a run started is the only record of how often the first one is repeated.
 * Every run counts, whatever its outcome: a passing flow, a failed one, one the deadline killed
 * and an attempt discarded for the snapshot retry. A count is of tap commands Maestro started (one
 * RUNNING line each): a started command may end before it sends a touch (its lookup failed, the
 * deadline struck), and a sent touch may be cancelled by the app; only app or driver evidence
 * tells those apart. Runs with no opener tap write nothing.
 */
export function recordIosOpenerTapAttempts({
  platform,
  flow,
  outcome,
  progressLog,
  directory,
  log = console.log,
}) {
  if (platform !== 'ios') return null
  if (!OPENER_TAP_OUTCOMES.includes(outcome))
    throw new Error(`opener_tap_outcome_unknown:${outcome}`)
  const attempts = outfitOpenerTapAttempts(progressLog)
  if (attempts === 0) return null
  const entry = { flow, outcome, attempts }
  appendTimingReceipt(directory, 'openerTapAttempts', entry, log)
  if (attempts > 1 || outcome !== 'passed')
    log(JSON.stringify({ outfitOpenerTapAttempts: entry }))
  return entry
}

const PROGRESS_LINE =
  /^(\d{2}):(\d{2}):(\d{2})\.(\d{3}) \[ *\w+\] maestro\.cli\.runner\.MaestroCommandRunner\.runCommands\$lambda\$\d+: (.*) (RUNNING|COMPLETED|FAILED|SKIPPED)$/
// Only the leading words of a command label are kept: never its quoted text or coordinates.
const verbOf = (label) => /^[A-Za-z]+(?: [A-Za-z]+){0,2}/.exec(label)?.[0] ?? 'unknown'

// The outfit opener tap as the progressive log labels it, with or without its `, Index: 0`.
const OUTFIT_OPENER_TAP = /^Tap on id: outfit-share-card-open(?:,|$)/

/**
 * How many outfit opener tap commands a run started: one RUNNING line each, counted only. Maestro
 * logs RUNNING before it looks the element up or sends input, so this counts attempts, never
 * delivered touches.
 */
export function outfitOpenerTapAttempts(log) {
  let taps = 0
  for (const line of String(log ?? '').split('\n')) {
    const match = PROGRESS_LINE.exec(line)
    if (match?.[6] === 'RUNNING' && OUTFIT_OPENER_TAP.test(match[5])) taps++
  }
  return taps
}

const progressSeconds = (h, m, sec, ms) =>
  Number(h) * 3600 + Number(m) * 60 + Number(sec) + Number(ms) / 1000

/**
 * Per-command costs from the progressive Maestro log, the same row shape as the command trace
 * with the label's leading words as its name. Each RUNNING line pairs with the next terminal
 * line of the same label. A command still open when the log ends keeps status RUNNING and the
 * time it had run by the last progress line.
 */
export function maestroLogCommands(log, minMs = 1000) {
  const rows = []
  const open = []
  let base = 0
  let lastAt = null
  for (const line of String(log ?? '').split('\n')) {
    const match = PROGRESS_LINE.exec(line)
    if (!match) continue
    const [, h, m, sec, ms, label, status] = match
    // Midnight passes between two progress lines.
    if (lastAt !== null && progressSeconds(h, m, sec, ms) + base < lastAt) base += 86400
    const at = progressSeconds(h, m, sec, ms) + base
    lastAt = at
    if (status === 'RUNNING') {
      const row = { sequence: rows.length, depth: open.length, name: verbOf(label) }
      rows.push(row)
      open.push({ label, at, row })
      continue
    }
    const index = open.findLastIndex((entry) => entry.label === label)
    if (index < 0) continue
    const [entry] = open.splice(index, 1)
    entry.row.status = status
    entry.row.durationMs = Math.round((at - entry.at) * 1000)
  }
  for (const entry of open) {
    entry.row.status = 'RUNNING'
    entry.row.durationMs = Math.round((lastAt - entry.at) * 1000)
  }
  return rows.filter((row) => row.durationMs >= minMs)
}

/**
 * Where a flow was when it ended, from the progressive Maestro log: per command verb the
 * count of each status, the last command line and the seconds from the first to the last
 * command line. A killed flow leaves no command trace, so this is its only evidence.
 */
export function maestroFlowProgress(log) {
  const counts = new Map()
  let first = null
  let last = null
  for (const line of String(log ?? '').split('\n')) {
    const match = PROGRESS_LINE.exec(line)
    if (!match) continue
    const [, h, m, sec, ms, label, status] = match
    const at = progressSeconds(h, m, sec, ms)
    first ??= at
    const verb = verbOf(label)
    const key = `${verb}\0${status}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
    last = { verb, status, at }
  }
  return {
    commandLines: [...counts.values()].reduce((total, count) => total + count, 0),
    verbs: [...counts]
      .map(([key, count]) => ({
        verb: key.split('\0')[0],
        status: key.split('\0')[1],
        count,
      }))
      .sort((a, b) => b.count - a.count || a.verb.localeCompare(b.verb)),
    last: last && { verb: last.verb, status: last.status },
    spanSeconds: first === null ? null : Math.round((last.at - first) * 10) / 10,
  }
}

/**
 * Share-card API requests from the owned API's JSON request log: path, method, status and
 * duration only (never user ids or bodies). The last [limit] rows are kept, newest last.
 */
export function shareCardApiRows(apiLog, limit = 20) {
  const rows = []
  for (const line of String(apiLog ?? '').split('\n')) {
    let row
    try {
      row = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof row?.path !== 'string' || !row.path.startsWith('/api/v1/share-cards/'))
      continue
    const method = ['GET', 'POST', 'PUT', 'DELETE'].includes(row.method)
      ? row.method
      : 'OTHER'
    rows.push({
      path: row.path.replace(/[^A-Za-z0-9/_-]/g, '_').slice(0, 80),
      method,
      status: Number.isSafeInteger(row.statusCode) ? row.statusCode : null,
      ms: Number.isSafeInteger(row.durationMs) ? row.durationMs : null,
    })
  }
  return rows.slice(-limit)
}

/**
 * Notification-preference requests from the owned API's JSON request log: method, status and
 * duration only. They show whether the settings screen's load after sign-in reached the API.
 */
const REQUEST_PHASES = {
  request_received: 'received',
  request_completed: 'completed',
  request_failed: 'failed',
}
export function communityPreferenceApiRows(apiLog, limit = 10) {
  const rows = []
  for (const line of String(apiLog ?? '').split('\n')) {
    let row
    try {
      row = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof row?.path !== 'string' || !row.path.endsWith('/notification-preferences'))
      continue
    rows.push({
      // The API logs two lines per request: request_received (no status) and a completion line.
      // The phase keeps one request from reading as two, and an unfinished one as no answer.
      phase:
        typeof row.message === 'string' && Object.hasOwn(REQUEST_PHASES, row.message)
          ? REQUEST_PHASES[row.message]
          : 'other',
      method: ['GET', 'PATCH'].includes(row.method) ? row.method : 'OTHER',
      status: Number.isSafeInteger(row.statusCode) ? row.statusCode : null,
      ms: Number.isSafeInteger(row.durationMs) ? row.durationMs : null,
    })
  }
  return rows.slice(-limit)
}

/** Current byte length of a log file, 0 when it does not exist yet. */
export function logSize(file) {
  try {
    return fs.statSync(file).size
  } catch {
    return 0
  }
}

/** The last 256 KiB of a log file, never reaching before `fromByte`; '' when unreadable. */
function logTail(file, fromByte = 0) {
  try {
    const size = fs.statSync(file).size
    const length = Math.min(size - Math.min(fromByte, size), 256 * 1024)
    const fd = fs.openSync(file, 'r')
    try {
      const buffer = Buffer.alloc(length)
      fs.readSync(fd, buffer, 0, length, size - length)
      return buffer.toString('utf8')
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return ''
  }
}

const ALERT_BUTTONS = [
  "Don't Allow",
  'Don\u2019t Allow',
  'Allow',
  'Allow Once',
  'Allow Full Access',
  'Limit Access',
  'OK',
]

/** The hierarchy Maestro stored for the failed step (springboard alerts included), else null. */
export function failedStepHierarchy(output) {
  for (const file of commandFiles(output)) {
    try {
      const rows = JSON.parse(fs.readFileSync(file, 'utf8'))
      const failed = (Array.isArray(rows) ? rows : [])
        .filter((row) => ['FAILED', 'RUNNING'].includes(row?.metadata?.status))
        .sort(
          (a, b) =>
            (b.metadata.depth ?? 0) - (a.metadata.depth ?? 0) ||
            (b.metadata.sequenceNumber ?? 0) - (a.metadata.sequenceNumber ?? 0)
        )[0]
      const base = path.dirname(file)
      for (const artifact of failed?.metadata?.artifacts ?? []) {
        // Artifact paths are relative to the trace, often in a subdirectory (screen-hierarchy/x.json).
        if (artifact?.type !== 'SCREEN_HIERARCHY' || typeof artifact.path !== 'string')
          continue
        if (path.isAbsolute(artifact.path)) continue
        const stored = path.resolve(base, artifact.path)
        if (!stored.startsWith(path.resolve(base) + path.sep)) continue
        return JSON.parse(fs.readFileSync(stored, 'utf8'))
      }
    } catch {
      // Unreadable raw artifacts stay private; the summary is then null.
    }
  }
  return null
}

/**
 * A closed summary of the screen at failure: node counts, which system alert buttons from a fixed
 * list are on it, and whether any text asks for permission. No raw text or identifiers leave.
 */
const APPLE_RESOURCE_ID = /^com\.apple\.[A-Za-z0-9._-]{1,60}$/
const MAX_APPLE_IDS = 40

export function systemSurfaceSummary(hierarchy) {
  if (!hierarchy || typeof hierarchy !== 'object') return null
  const found = new Set()
  let nodeCount = 0
  let permissionTextSeen = false
  let breadcrumbSeen = false
  let returnLinkSeen = false
  const appleIds = new Set()
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    nodeCount++
    // Which OS screen is in front: system ids only, never an id the app owns.
    const id = node.attributes?.['resource-id']
    if (typeof id === 'string') {
      if (APPLE_RESOURCE_ID.test(id) && appleIds.size < MAX_APPLE_IDS) appleIds.add(id)
      if (id === 'breadcrumb') breadcrumbSeen = true
    }
    for (const key of ['text', 'accessibilityText', 'title']) {
      const value = node.attributes?.[key]
      if (typeof value !== 'string') continue
      if (ALERT_BUTTONS.includes(value)) found.add(value.replace('\u2019', "'"))
      if (/would like to|access to your photos|add to your photos/i.test(value))
        permissionTextSeen = true
      if (/^Return to /.test(value)) returnLinkSeen = true
    }
    for (const child of Array.isArray(node.children) ? node.children : []) visit(child)
  }
  visit(hierarchy)
  return {
    nodeCount,
    topLevelCount: Array.isArray(hierarchy.children) ? hierarchy.children.length : 0,
    alertButtons: [...found].sort(),
    permissionTextSeen,
    appleResourceIds: [...appleIds].sort(),
    breadcrumbSeen,
    returnLinkSeen,
  }
}

const CODE_INPUT_ID = 'signin-code-input'
const EMAIL_INPUT_ID = 'signin-email-input'
const SUBMIT_ID = 'signin-submit'

const isTrue = (node, key) => node?.[key] === true || node?.attributes?.[key] === 'true'
const childrenOf = (node) => (Array.isArray(node?.children) ? node.children : [])

/**
 * A sign-in field's flags and length. iOS can put the focus (signin-verify.yaml) and the typed
 * value on a child of the node that carries the testID, so the subtree counts: focused when any
 * node in it is, and the longest text in it, capped at 99, as the length.
 */
function fieldState(node) {
  let focused = false
  let textLength = 0
  const visit = (current) => {
    if (isTrue(current, 'focused')) focused = true
    const text = current?.attributes?.text
    if (typeof text === 'string')
      textLength = Math.max(textLength, Math.min(text.length, 99))
    for (const child of childrenOf(current)) visit(child)
  }
  visit(node)
  return { focused, enabled: isTrue(node, 'enabled'), textLength }
}

/**
 * What the sign-in fields and the Send/Verify button looked like when a step failed, without
 * their content: whether each is on screen, enabled and focused, and how many characters a field
 * held. The steps carry the owner's email and one-time code, so only lengths and flags leave,
 * never a character. Nightly run 44532964440 shard 3 tapped Send and no code request followed:
 * an empty email field says the address missed it, a disabled Send beside a full field says a
 * request was in flight or the screen's state never took the text, and an enabled Send beside a
 * full field says the tap never reached the app.
 */
export function inputSurface(hierarchy) {
  if (!hierarchy || typeof hierarchy !== 'object') return null
  let codeInput = null
  let emailInput = null
  let submit = null
  let focusedNodeCount = 0
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    if (isTrue(node, 'focused')) focusedNodeCount++
    const id = node.attributes?.['resource-id']
    if (id === CODE_INPUT_ID && !codeInput) codeInput = fieldState(node)
    if (id === EMAIL_INPUT_ID && !emailInput) emailInput = fieldState(node)
    if (id === SUBMIT_ID && !submit) submit = { enabled: isTrue(node, 'enabled') }
    for (const child of childrenOf(node)) visit(child)
  }
  visit(hierarchy)
  return { codeInput, emailInput, submit, focusedNodeCount }
}

// Screen kinds Expo Go can show once the open prompt is answered, as flags only: no text of the
// screen is kept. Run 41002591476 stopped on a hierarchy of 46 nodes whose only bundled label was
// "Expo Go", which names neither a loading screen, an error screen nor the project list.
const EXPO_GO_SCREENS = {
  loading: /opening|downloading|loading|bundl/i,
  error:
    /something went wrong|uncaught|unhandled|exception|invariant violation|could not be loaded|failed to/i,
  incompatible: /incompatible|sdk version|newer version|older version/i,
  connection:
    /could not connect|unable to connect|network request failed|timed out|offline/i,
  retry: /^(reload|try again|go back|go to home)$/i,
  projectList: /development servers|enter url manually|recently opened/i,
  developerMenu: /developer menu|connected to/i,
}

/** What an Expo Go failed-step hierarchy shows: node and text counts plus screen-kind flags. */
export function expoGoScreenSummary(hierarchy) {
  if (!hierarchy || typeof hierarchy !== 'object') return null
  let nodeCount = 0
  let textNodes = 0
  const seen = Object.fromEntries(Object.keys(EXPO_GO_SCREENS).map((key) => [key, false]))
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    nodeCount++
    let labelled = false
    for (const key of ['text', 'accessibilityText', 'title']) {
      const value = node.attributes?.[key]
      if (typeof value !== 'string' || value.trim() === '') continue
      labelled = true
      for (const [kind, pattern] of Object.entries(EXPO_GO_SCREENS))
        if (pattern.test(value.trim())) seen[kind] = true
    }
    if (labelled) textNodes++
    for (const child of Array.isArray(node.children) ? node.children : []) visit(child)
  }
  visit(hierarchy)
  return { nodeCount, textNodes, ...seen }
}

const GEOMETRY_IDS = {
  header: 'app-top-bar',
  opener: 'outfit-share-card-open',
  tab: 'tab-home',
}

const nodeBounds = (node) => {
  const match = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(
    node?.attributes?.bounds ?? ''
  )
  return match ? match.slice(1).map(Number) : null
}

/**
 * Where the outfit opener sat against the app header and the tab bar when the step failed,
 * in points. `centreCoveredBy` names what the tap centre (the centre of the opener) lay inside:
 * a tap there reaches that bar, never the opener. Null when the opener is not on the screen.
 */
export function openerGeometry(hierarchy) {
  if (!hierarchy || typeof hierarchy !== 'object') return null
  const found = {}
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    for (const [name, id] of Object.entries(GEOMETRY_IDS))
      if (node.attributes?.['resource-id'] === id && !found[name])
        found[name] = nodeBounds(node)
    for (const child of Array.isArray(node.children) ? node.children : []) visit(child)
  }
  visit(hierarchy)
  const opener = found.opener ?? null
  if (!opener) return null
  const centre = (opener[1] + opener[3]) / 2
  const inside = (box) => !!box && centre >= box[1] && centre <= box[3]
  return {
    header: found.header ?? null,
    opener,
    tab: found.tab ?? null,
    centreCoveredBy: inside(found.header) ? 'header' : inside(found.tab) ? 'tab' : null,
  }
}

const SCROLL_KINDS = {
  swipeCommand: 'swipe',
  scrollCommand: 'scroll',
  scrollUntilVisible: 'scrollUntilVisible',
}

/**
 * The ordered swipes and scrolls of the failed flow with their status, and the top (in points)
 * of the element at each scroll attempt, so the path that left the opener where it was is on record.
 */
export function scrollPath(output, maestroLog = '') {
  const steps = maestroCommandRows(output)
    .flatMap((row) => {
      const kind = Object.keys(row?.command ?? {}).find((key) => SCROLL_KINDS[key])
      return kind
        ? [
            {
              kind: SCROLL_KINDS[kind],
              status: String(row.metadata?.status ?? 'UNKNOWN'),
            },
          ]
        : []
    })
    .slice(-24)
  const elementTops = [
    ...String(maestroLog).matchAll(
      /Element bounds: Bounds\(x=-?\d+, y=(-?\d+), width=\d+, height=\d+\)/g
    ),
  ]
    .map((match) => Number(match[1]))
    .slice(-12)
  return { steps, elementTops }
}

const OPENER_EVENTS = new Set([
  'signin-email-focus',
  'signin-request-press',
  'signin-request-ok',
  'signin-request-denied',
  'signin-request-code_invalid',
  'signin-request-unavailable',
  'signin-code-focus',
  'signin-code-change',
  'signin-verify-press',
  'signin-verify-ok',
  'signin-verify-denied',
  'signin-verify-code_invalid',
  'signin-verify-unavailable',
  'prefs-loaded',
  'prefs-failed',
  'prefs-token-null',
  'prefs-stale',
  'prefs-retry',
  'press',
  'opener-press-in',
  'opener-touch-cancel',
  'state-open',
  'composer-idle',
  'composer-cached',
  'composer-prepare',
  'reset-identity',
  'reset-blur',
  'today-details-collapsed-eligible',
  'today-details-collapsed-ineligible',
  'today-details-expanded-eligible',
  'today-details-expanded-ineligible',
  'today-details-press-collapsed',
  'today-details-press-expanded',
])

/** The app's own opener trace (fixture build only): closed event names with ms offsets. */
export function readIosOpenerTrace({ device, appId, spawn = spawnSync }) {
  try {
    const container = spawn(
      'xcrun',
      ['simctl', 'get_app_container', device, appId, 'data'],
      { encoding: 'utf8', timeout: 15000 }
    )
    if (container.status !== 0) return null
    const file = path.join(container.stdout.trim(), 'Documents', 'cc68-opener-trace.json')
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!Array.isArray(parsed?.events)) return null
    return parsed.events
      .filter(
        (row) =>
          OPENER_EVENTS.has(row?.e) &&
          Number.isFinite(row?.t) &&
          row.t >= 0 &&
          row.t < 1e10
      )
      .map((row) => ({
        event: row.e,
        ms: Math.round(row.t),
        // Only a small count (an input length) may ride along; nothing else is read.
        ...(!row.e.startsWith('today-details-') &&
        Number.isSafeInteger(row.n) &&
        row.n >= 0 &&
        row.n <= 99
          ? { length: row.n }
          : {}),
      }))
      .slice(-40)
  } catch {
    return null
  }
}

/** Counts by level and JavaScript exception lines from `log show --style ndjson`; no text kept. */
export function summarizeAppLog(ndjson) {
  const summary = { lines: 0, error: 0, fault: 0, jsException: 0 }
  for (const line of String(ndjson ?? '').split('\n')) {
    let row
    try {
      row = JSON.parse(line)
    } catch {
      continue
    }
    if (!row || typeof row !== 'object' || typeof row.messageType !== 'string') continue
    summary.lines++
    if (row.messageType === 'Error') summary.error++
    if (row.messageType === 'Fault') summary.fault++
    if (
      /Unhandled JS Exception|RCTFatal|JavaScript (?:error|exception)/i.test(
        row.eventMessage ?? ''
      )
    )
      summary.jsException++
  }
  return summary
}

// Expo Go's bundle id and the process name its log lines carry: the app log of an Expo Go flow
// is this process, not the dev client's, or a flow that ran for minutes reports zero lines.
export const EXPO_GO_APP_ID = 'host.exp.Exponent'
export const EXPO_GO_PROCESS = 'Expo Go'

/** The `expoGoScreen` entry of a failed Expo Go flow; nothing for any other app. */
const expoGoScreen = (appId, hierarchy) =>
  appId === EXPO_GO_APP_ID ? { expoGoScreen: expoGoScreenSummary(hierarchy) } : {}

/** The `processName` option of readIosAppLogSummary for the app a flow ran in. */
const appLogProcess = (appId) =>
  appId === EXPO_GO_APP_ID ? { processName: EXPO_GO_PROCESS } : {}

/** The app process's log of the last minute, as counts only; null when the query fails. */
export function readIosAppLogSummary({
  device,
  processName = 'CoutureCastStory68',
  spawn = spawnSync,
}) {
  try {
    const result = spawn(
      'xcrun',
      [
        'simctl',
        'spawn',
        device,
        'log',
        'show',
        '--last',
        '60s',
        '--style',
        'ndjson',
        '--predicate',
        `process == "${processName}"`,
      ],
      {
        encoding: 'utf8',
        timeout: 30000,
        maxBuffer: 64 * 1024 * 1024,
        killSignal: 'SIGKILL',
      }
    )
    return result.status === 0 ? summarizeAppLog(result.stdout) : null
  } catch {
    return null
  }
}

/** One closed host sample at this instant (paging counters, swap, top memory); nonfatal. */
export function recordIosHostSample(
  label,
  { root = process.cwd(), spawn = spawnSync, report = console.log } = {}
) {
  try {
    const result = spawn(
      process.execPath,
      ['scripts/ci/native-host-evidence.mjs', 'sample', label, '--platform', 'ios'],
      {
        cwd: root,
        env: process.env,
        encoding: 'utf8',
        timeout: 20000,
        killSignal: 'SIGKILL',
      }
    )
    if (result.status !== 0)
      report(
        JSON.stringify({ hostSampleFailure: { label, exitCode: result.status ?? null } })
      )
    return result.status === 0
  } catch {
    return false
  }
}

/** Seconds into a flow at which the in-flow host sample is taken, with Maestro's JVM alive. */
export const IN_FLOW_SAMPLE_SECONDS = 30

/**
 * Take one host sample while the flow is running (the other samples fall between flows, when
 * the Maestro JVM is gone). A detached shell sleeps, then runs the sampler; the flow does not
 * wait for it, and a failure to start it is ignored. Returns whether it was started (iOS only).
 */
export function scheduleIosInFlowSample(
  flow,
  {
    platform = 'ios',
    root = process.cwd(),
    spawn = spawnChild,
    seconds = IN_FLOW_SAMPLE_SECONDS,
  } = {}
) {
  if (platform !== 'ios') return false
  try {
    const child = spawn(
      '/bin/sh',
      [
        '-c',
        'sleep "$1"; shift; exec "$@"',
        'sh',
        String(seconds),
        process.execPath,
        'scripts/ci/native-host-evidence.mjs',
        'sample',
        'in-flow',
        '--flow',
        flow,
        '--platform',
        'ios',
      ],
      { cwd: root, env: process.env, detached: true, stdio: 'ignore' }
    )
    child.unref?.()
    return true
  } catch {
    return false
  }
}

/** Where a deadline-killed iOS flow's after-timeout hierarchy is kept, inside its Maestro output. */
export const TIMEOUT_HIERARCHY_FILE = 'after-timeout-hierarchy.json'

/**
 * Story 6.15 (Codex RUNS-R3-01): a flow the deadline killed leaves no failed-step artifacts, so
 * the screen at the kill was unknown. This reads the hierarchy once more through Maestro and keeps
 * it beside the flow's output. `args` are the runner's own (Codex RUNS-R4-01): the pinned
 * `--driver-host-port` and its reuse flag, never a bare `hierarchy`, which cold-starts a second
 * runner (run 40938852299 shard 2). JVM and driver start took 37 to 59 s on the iOS 26.5
 * simulator, hence 120 s. Returns the parsed hierarchy or null; never throws.
 */
export function captureIosTimeoutHierarchy({
  maestroBinary,
  args,
  output,
  spawn = spawnSync,
  report = console.log,
  timeoutMs = 120000,
}) {
  const began = Date.now()
  let exitCode = null
  try {
    if (!Array.isArray(args) || !args.includes('hierarchy')) return null
    const result = spawn(maestroBinary, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      killSignal: 'SIGKILL',
      maxBuffer: 30 * 1024 * 1024,
    })
    exitCode = result.status ?? null
    if (result.status !== 0) return null
    const hierarchy = JSON.parse(result.stdout)
    fs.writeFileSync(
      path.join(output, TIMEOUT_HIERARCHY_FILE),
      JSON.stringify(hierarchy),
      {
        mode: 0o600,
      }
    )
    return hierarchy
  } catch {
    return null
  } finally {
    report(
      JSON.stringify({
        iosTimeoutHierarchy: { exitCode, durationMs: Math.max(0, Date.now() - began) },
      })
    )
  }
}

/**
 * Whether the app under test is a running process in the simulator, from launchd's list:
 * `{ running, pid, lastExitStatus }`, `{ running: false }` when launchd has no such job, or null
 * when the list could not be read. Only numbers leave here, never the label.
 */
export function readIosAppProcess({ device, appId, spawn = spawnSync }) {
  try {
    const result = spawn('xcrun', ['simctl', 'spawn', device, 'launchctl', 'list'], {
      encoding: 'utf8',
      timeout: 15000,
      killSignal: 'SIGKILL',
      maxBuffer: 8 * 1024 * 1024,
    })
    if (result.status !== 0) return null
    const row = String(result.stdout)
      .split('\n')
      .map((line) => line.split('\t'))
      .find(
        (fields) =>
          fields.length >= 3 && fields[2].trim().startsWith(`UIKitApplication:${appId}[`)
      )
    if (!row) return { running: false }
    const pid = /^\d+$/.test(row[0].trim()) ? Number(row[0].trim()) : null
    const status = /^-?\d+$/.test(row[1].trim()) ? Number(row[1].trim()) : null
    return { running: pid !== null, pid, lastExitStatus: status }
  } catch {
    return null
  }
}

// Codex RUNS-R4-02 and RUNS-R5-01: the runner says whether the deadline killed the flow. After a
// kill only the after-timeout read is the current screen, and when that read failed the screen is
// unavailable: a failed-step hierarchy beside it is an earlier retry's, so it never stands in.
// Ordinary failures keep the failed step.
const hierarchySource = (deadlineKilled, failedStep, timeoutHierarchy) => {
  if (deadlineKilled)
    return timeoutHierarchy ? 'after-timeout' : 'unavailable-after-timeout'
  return failedStep ? 'failed-step' : null
}
const earlierRetry = (deadlineKilled, failedStep) => deadlineKilled && failedStep !== null
const currentHierarchy = (deadlineKilled, failedStep, timeoutHierarchy) =>
  deadlineKilled ? timeoutHierarchy : failedStep
const appProcessOf = ({ device, appId, spawn }) =>
  device && appId ? readIosAppProcess({ device, appId, spawn }) : null

/** Append a failed flow's progress to the run's receipt (nonfatal, iOS only). */
export function recordIosFlowProgress({
  platform,
  flow,
  maestroLog,
  directory,
  apiLogFile = null,
  apiLogFromByte = 0,
  startedAt = null,
  output = null,
  root = process.cwd(),
  device = null,
  appId = null,
  timeoutHierarchy = null,
  deadlineKilled = false,
  spawn = spawnSync,
  report = console.log,
}) {
  if (platform !== 'ios') return null
  // Diagnostics never replace the original Maestro failure, so nothing here may throw.
  try {
    // First, so the sample is as close to the failure as the host allows.
    // Only the runner passes `output`; callers that record progress alone never sample the host.
    const hostSampled = output
      ? recordIosHostSample('flow-failure', { root, spawn, report })
      : false
    // After a deadline kill the after-timeout read is the screen; else the failed step is.
    const failedStep = output ? failedStepHierarchy(output) : null
    const hierarchy = currentHierarchy(deadlineKilled, failedStep, timeoutHierarchy)
    const geometry = openerGeometry(hierarchy)
    if (geometry?.centreCoveredBy) report(JSON.stringify({ openerObstructed: geometry }))
    const entry = {
      flow,
      hostSampled,
      hierarchySource: hierarchySource(deadlineKilled, failedStep, timeoutHierarchy),
      // Provenance only: an earlier retry's failed step existed beside a deadline kill.
      earlierRetryHierarchy: earlierRetry(deadlineKilled, failedStep),
      appProcess: appProcessOf({ device, appId, spawn }),
      systemSurface: systemSurfaceSummary(hierarchy),
      inputSurface: inputSurface(hierarchy),
      ...expoGoScreen(appId, hierarchy),
      openerGeometry: geometry,
      scrollPath: output ? scrollPath(output, maestroLog) : null,
      openerTrace: device && appId ? readIosOpenerTrace({ device, appId, spawn }) : null,
      appLog: device
        ? readIosAppLogSummary({ device, spawn, ...appLogProcess(appId) })
        : null,
      ...maestroFlowProgress(maestroLog),
      communityApi: apiLogFile
        ? communityPreferenceApiRows(logTail(apiLogFile, apiLogFromByte))
        : [],
      // Only rows written since the flow began, so an earlier flow's requests never pose as its own.
      shareCardApi: apiLogFile
        ? shareCardApiRows(logTail(apiLogFile, apiLogFromByte))
        : [],
      authOtp: authOtpRows({ directory, since: startedAt }),
    }
    const file = path.join(directory, 'native-ios-flow-progress.json')
    try {
      const record = fs.existsSync(file)
        ? JSON.parse(fs.readFileSync(file, 'utf8'))
        : { version: 1, failedFlows: [] }
      record.failedFlows.push(entry)
      fs.writeFileSync(file, JSON.stringify(record, null, 2) + '\n', { mode: 0o600 })
    } catch (error) {
      report(
        JSON.stringify({ iosFlowProgressWriteFailure: { errorCode: error.code ?? null } })
      )
    }
    report(JSON.stringify({ iosFlowProgress: entry }))
    return entry
  } catch {
    return null
  }
}
