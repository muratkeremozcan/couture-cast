// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// F-00i (TD-01): the harness half of the text layout probe. The app's probe module
// (apps/mobile/modules/text-layout-probe, probe builds only) answers with one record per rendered
// text view in every window; this file asks for that answer, reads it back, checks it against
// the wire contract, and pairs each record with the hierarchy text node it renders. The oracle
// (live-font-scale-proof.mjs) judges the pairs. Design and TEA rulings:
// _bmad-output/implementation-artifacts/story-6-15/f-00i-text-layout-probe-design.md.
//
// Wire contract, version 1:
//   { version: 1, token, platform: 'android'|'ios',
//     windows: [{ id, rect, z, focused }],
//     records: [{ kind, text, window, viewRect, visibleRect|null, clipRect|null, contentRect,
//                 scrolledAway, lineCount, maxLines|null, ellipsized, unlimitedLineCount|null,
//                 opacity, accessibilityHidden, scrollViewport|null, offWindow? }] }
// Rects are [left, top, right, bottom]: screen pixels on Android (as uiautomator bounds), window
// points on iOS (as Maestro iOS bounds). `visibleRect` is the view cut by every clipping ancestor
// and the window; `clipRect` is the view cut by every clipping ancestor except scroll views and
// the window, so a scroll viewport edge never reads as a clip; `scrolledAway` is true when the
// view lies outside its nearest scroll view's clip or outside the window; `opacity` is the
// view's effective opacity, 0 to 1; `offWindow` (optional, false when absent) is true when the
// view lies wholly outside its window and no scroll view can bring it in; `accessibilityHidden`
// (TEA ruling r49, both platforms, required) is true when the text view is hidden from
// accessibility (importantForAccessibility no-hide-descendants, accessibilityElementsHidden, or
// not accessible inside an accessible parent), so no hierarchy node carries its text. Stored
// answers from before the field read as false in the matcher only. `scrollViewport` (TEA ruling
// r49 P2-2, both platforms, required) is the viewport of the nearest scroll view that can move
// the text sideways, cut by everything above it and the window, or null when none holds it; a
// record scrolled away sideways joins the volatile region that holds that viewport.
//
// Android: `am broadcast -a com.couturecast.textlayoutprobe.DUMP --es token <t> -p <package>`,
// then `logcat -d -s TextLayoutProbe` lines `begin <t> <chunks> <sha256>`, `chunk <t> <i>
// <base64>` and `done <t>`. iOS: the token in <data container>/Library/Caches/text-layout-probe/
// request, `simctl spawn <udid> notifyutil -p com.couturecast.textlayoutprobe.dump`, then
// <same dir>/<token>.json. Every external call is bounded; three asks without a whole answer
// fail as live_font_text_probe_missing.
import { createHash, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import nodeFs from 'node:fs'
import path from 'node:path'

import { boundOf } from './spawn-bound.mjs'

export const TEXT_PROBE_VERSION = 1
export const TEXT_PROBE_TAG = 'TextLayoutProbe'
export const TEXT_PROBE_ACTION = 'com.couturecast.textlayoutprobe.DUMP'
export const TEXT_PROBE_NOTIFICATION = 'com.couturecast.textlayoutprobe.dump'
export const TEXT_PROBE_IOS_DIR = 'Library/Caches/text-layout-probe'
/** How many times the harness asks before the capture fails. */
export const TEXT_PROBE_ASKS = 3
/** How long one ask waits for its answer, and the bound of each external call. */
export const TEXT_PROBE_ANSWER_MS = 8_000
export const TEXT_PROBE_CALL_MS = 30_000
const POLL_MS = 250

/**
 * The text view classes each platform's probe reports; any other is `unknown:<class>`. Text
 * inputs (TEA ruling 2026-11-14) are paired like text; a single-line one (maxLines 1) is judged
 * like text, a multi-line one scrolls its own content and is reported only.
 */
export const TEXT_PROBE_KINDS = {
  // ReactSwitch (TEA ruling 2026-11-14, r45): a CompoundButton, so a TextView; React Native
  // never gives it text, so it arrives empty and stays in the empty class. Text it ever carries
  // is paired and judged like ReactTextView's.
  android: ['ReactTextView', 'PreparedLayoutTextView', 'ReactEditText', 'ReactSwitch'],
  ios: ['RCTParagraphComponentView', 'RCTTextInputComponentView'],
}
export const INPUT_KINDS = new Set(['ReactEditText', 'RCTTextInputComponentView'])

/**
 * TEA ruling, 2026-11-14 (F-00i matching, change 5 as amended): on iOS a hierarchy text node is
 * an accessibility element, and an accessible view (a Pressable, the weather header, an hourly
 * item) groups the text views under it into one label that no text view carries. Under this rule
 * a leftover iOS node is such a group; it holds the leftover records its rect contains. Android
 * lists every text view, so it stays strictly one to one. Removing the rule makes every iOS group
 * unmatched both ways.
 */
export const IOS_ACCESSIBILITY_GROUPS = 'ios-accessibility-groups'

function fail(code, detail) {
  throw Object.assign(new Error(detail ? `${code}: ${detail}` : code), { code })
}

const RECORD_FIELDS = [
  'kind',
  'text',
  'window',
  'viewRect',
  'visibleRect',
  'clipRect',
  'contentRect',
  'scrolledAway',
  'lineCount',
  'maxLines',
  'ellipsized',
  'unlimitedLineCount',
  'opacity',
  'accessibilityHidden',
  'scrollViewport',
].sort()
const ANSWER_FIELDS = ['elements', 'platform', 'records', 'token', 'version', 'windows']
const IOS_FOREGROUND_FIELDS = ['elements', 'foreground', ...ANSWER_FIELDS.slice(1)]
const PROBE_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/**
 * The refusal the native probe answers with instead of windows and records (wire contract r44
 * P3-1): `{ version, token, platform, error: { code, record, kind } }`, `record` the index of the
 * first refused record and `kind` its kind. Each native code maps to the harness code it fails
 * with; any other code fails as live_font_text_probe_invalid.
 */
const ERROR_ANSWER_FIELDS = ['error', 'platform', 'token', 'version']
const ERROR_FIELDS = ['code', 'kind', 'record']
export const TEXT_PROBE_NATIVE_ERRORS = {
  text_probe_opacity_invalid: 'live_font_text_probe_opacity_invalid',
}
const WINDOW_FIELDS = ['focused', 'id', 'rect', 'z']

const isRect = (value) =>
  Array.isArray(value) &&
  value.length === 4 &&
  value.every((part) => typeof part === 'number' && Number.isFinite(part)) &&
  value[2] >= value[0] &&
  value[3] >= value[1]
const isCount = (value) => Number.isSafeInteger(value) && value >= 0
const sameFields = (object, fields) =>
  object !== null &&
  typeof object === 'object' &&
  !Array.isArray(object) &&
  JSON.stringify(Object.keys(object).sort()) === JSON.stringify(fields)

const nullOr = (check) => (value) => value === null || check(value)
const isMaxLines = (value) => Number.isSafeInteger(value) && value > 0

/**
 * The record rules in order, each a breach's name and the test it must pass: the shape of each
 * field, then how the rects agree. A view scrolled away shows nothing; what shows also lies in
 * its clipRect; and a view that shows nothing without a scroll view moving it away is hidden by
 * a non-scroll ancestor or a zero size, which leaves no clipRect either.
 */
const RECORD_RULES = [
  ['text', (record) => typeof record.text === 'string'],
  ['accessibilityHidden', (record) => typeof record.accessibilityHidden === 'boolean'],
  ['scrollViewport', (record) => nullOr(isRect)(record.scrollViewport)],
  ['viewRect', (record) => isRect(record.viewRect)],
  ['contentRect', (record) => isRect(record.contentRect)],
  ['visibleRect', (record) => nullOr(isRect)(record.visibleRect)],
  ['clipRect', (record) => nullOr(isRect)(record.clipRect)],
  ['scrolledAway', (record) => typeof record.scrolledAway === 'boolean'],
  ['lineCount', (record) => isCount(record.lineCount)],
  ['ellipsized', (record) => isCount(record.ellipsized)],
  ['maxLines', (record) => nullOr(isMaxLines)(record.maxLines)],
  ['unlimitedLineCount', (record) => nullOr(isCount)(record.unlimitedLineCount)],
  [
    'scrolledAway with a visibleRect',
    (record) => !record.scrolledAway || record.visibleRect === null,
  ],
  [
    'visibleRect without clipRect',
    (record) => record.visibleRect === null || record.clipRect !== null,
  ],
  [
    'hidden with a clipRect',
    (record) =>
      record.scrolledAway || record.visibleRect !== null || record.clipRect === null,
  ],
]

/**
 * `offWindow` (TEA ruling 2026-11-14): true when the text lies wholly outside its window and no
 * scroll view can bring it in (a sheet parked below the screen). Optional: a record from before
 * the field reads as false.
 */
const WITH_OFF_WINDOW = [...RECORD_FIELDS, 'offWindow'].sort()
const OFF_WINDOW_RULES = [
  [
    'offWindow',
    (record) => record.offWindow === undefined || typeof record.offWindow === 'boolean',
  ],
  [
    'offWindow with a visibleRect or scrolled away',
    (record) =>
      record.offWindow !== true || (record.visibleRect === null && !record.scrolledAway),
  ],
]

/**
 * TEA r44 P3-1: an opacity that is no finite number from 0 to 1 (NaN, missing, null, text, out
 * of range) is refused with its own code and never coerced, since only exactly 0 leaves a record
 * out of judging.
 */
const validOpacity = (record) =>
  typeof record.opacity === 'number' &&
  Number.isFinite(record.opacity) &&
  record.opacity >= 0 &&
  record.opacity <= 1

/**
 * `accessibilityAncestor` (TEA ruling r45, wire contract r44 4): every iOS record carries the
 * text view's own or its nearest accessibility element ancestor's identifier with its rect,
 * `{ identifier, rect }` (a non-empty string, a rect in the form of viewRect), or null when none
 * has one; Android records omit the field. The iOS attachment rule matches by it first
 * (matchTextProbe).
 */
const ANCESTOR_FIELDS = ['identifier', 'rect']
const validAncestor = (ancestor) =>
  ancestor === undefined ||
  ancestor === null ||
  (sameFields(ancestor, ANCESTOR_FIELDS) &&
    typeof ancestor.identifier === 'string' &&
    ancestor.identifier !== '' &&
    isRect(ancestor.rect))
/**
 * `behindModal` (TEA rulings r46 and r48, iOS only, required): null, or `{ rect, opaque }`, the
 * frame of the accessibilityViewIsModal view the text sits behind, in the form of viewRect, and
 * whether that view (or a full-size descendant with an opaque background) is opaque over it.
 * Android records omit it.
 */
const validModal = (modal) =>
  modal === null ||
  (sameFields(modal, ['opaque', 'rect']) &&
    isRect(modal.rect) &&
    typeof modal.opaque === 'boolean')
const IOS_FIELDS = [...RECORD_FIELDS, 'accessibilityAncestor', 'behindModal'].sort()
/** The record field sets each platform's contract takes, offWindow optional on both. */
const FIELD_SETS = {
  android: [RECORD_FIELDS, WITH_OFF_WINDOW],
  ios: [IOS_FIELDS, [...IOS_FIELDS, 'offWindow'].sort()],
}

/** Why `record` breaks the contract, or null. `unknown:*` kinds are judged by the caller. */
function recordProblem(record, platform, windowIds) {
  if (!FIELD_SETS[platform].some((fields) => sameFields(record, fields)))
    return `fields ${JSON.stringify(Object.keys(record ?? {}).sort())}`
  if (!TEXT_PROBE_KINDS[platform].includes(record.kind)) return `kind ${record.kind}`
  if (!windowIds.has(record.window)) return `window ${record.window}`
  if (!validAncestor(record.accessibilityAncestor)) return 'accessibilityAncestor'
  if (platform === 'ios' && !validModal(record.behindModal)) return 'behindModal'
  return (
    [...RECORD_RULES, ...OFF_WINDOW_RULES].find(([, holds]) => !holds(record))?.[0] ??
    null
  )
}

/** A native error answer for this ask fails with its mapped code; null for a record answer. */
function nativeError(answer, { platform, token }) {
  if (!sameFields(answer, ERROR_ANSWER_FIELDS)) return null
  const { error } = answer
  const shaped =
    sameFields(error, ERROR_FIELDS) &&
    typeof error.code === 'string' &&
    isCount(error.record) &&
    typeof error.kind === 'string'
  const stale =
    answer.version !== TEXT_PROBE_VERSION ||
    answer.token !== token ||
    answer.platform !== platform
  if (!shaped || stale)
    return fail('live_font_text_probe_invalid', `error answer ${JSON.stringify(answer)}`)
  return fail(
    Object.hasOwn(TEXT_PROBE_NATIVE_ERRORS, error.code)
      ? TEXT_PROBE_NATIVE_ERRORS[error.code]
      : 'live_font_text_probe_invalid',
    `native ${error.code}: record ${error.record} ${error.kind}`
  )
}

function validForeground({ foreground, windows }) {
  return (
    sameFields(foreground, ['scene', 'window', 'windowId']) &&
    [foreground.scene, foreground.window].every(
      (value) => typeof value === 'string' && PROBE_ID.test(value)
    ) &&
    windows.some(
      (window) => window?.id === foreground.windowId && window.focused === true
    )
  )
}

/** Why the answer's top level breaks the contract, or null. */
function answerProblem(answer, { platform, token }) {
  const fields =
    platform === 'ios' && Object.hasOwn(answer ?? {}, 'foreground')
      ? IOS_FOREGROUND_FIELDS
      : ANSWER_FIELDS
  if (!sameFields(answer, fields))
    return `fields ${JSON.stringify(Object.keys(answer ?? {}))}`
  if (answer.version !== TEXT_PROBE_VERSION) return `version ${answer.version}`
  if (answer.token !== token) return `token ${answer.token}, asked ${token}`
  if (answer.platform !== platform) return `platform ${answer.platform}, run ${platform}`
  if (
    !Array.isArray(answer.windows) ||
    !Array.isArray(answer.records) ||
    !Array.isArray(answer.elements)
  )
    return 'windows, records and elements must be lists'
  if (fields === IOS_FOREGROUND_FIELDS && !validForeground(answer))
    return 'foreground must name the focused iOS window and scene'
  return null
}

/**
 * TEA ruling r46: the accessibility elements the native probe lists beside the text records,
 * `{ identifier, label, rect, hasText, window }`: the testID (a non-empty string, or null), the
 * accessibility label (a non-empty string), the frame in the form of viewRect, whether a text
 * view sits inside, and the window. Never judged, never counted as text: they only let a
 * hierarchy node no text record takes pair (matchTextProbe).
 */
const ELEMENT_FIELDS = ['hasText', 'identifier', 'label', 'rect', 'window']
const elementProblem = (element, windowIds) => {
  if (!sameFields(element, ELEMENT_FIELDS))
    return `fields ${JSON.stringify(Object.keys(element ?? {}).sort())}`
  if (
    element.identifier !== null &&
    (typeof element.identifier !== 'string' || element.identifier === '')
  )
    return 'identifier'
  if (typeof element.label !== 'string' || element.label === '') return 'label'
  if (!isRect(element.rect)) return 'rect'
  if (typeof element.hasText !== 'boolean') return 'hasText'
  if (!windowIds.has(element.window)) return `window ${element.window}`
  return null
}

const isWindow = (window) =>
  sameFields(window, WINDOW_FIELDS) &&
  Number.isSafeInteger(window.id) &&
  Number.isSafeInteger(window.z) &&
  isRect(window.rect) &&
  typeof window.focused === 'boolean'

/** The ids of well-formed windows with unique ids, at most one of them focused. */
function windowIdsOf(windows) {
  const ids = new Set()
  for (const [index, window] of windows.entries()) {
    if (!isWindow(window) || ids.has(window.id))
      fail('live_font_text_probe_invalid', `window ${index}`)
    ids.add(window.id)
  }
  if (windows.filter((window) => window.focused).length > 1)
    fail('live_font_text_probe_invalid', 'more than one focused window')
  return ids
}

/**
 * The answer, checked against the wire contract: version 1, the token asked for, the run's
 * platform, windows with unique ids and at most one focused, and every record well formed. A
 * text view of a class the probe does not know fails as live_font_text_probe_unknown_view, so a
 * renderer change cannot hide text from the probe; an opacity that is no finite number from 0 to
 * 1 fails as live_font_text_probe_opacity_invalid (TEA r44 P3-1), as does the native answer
 * that reports one (TEXT_PROBE_NATIVE_ERRORS); any other breach fails as
 * live_font_text_probe_invalid.
 */
export function validateTextProbeAnswer(answer, { platform, token }) {
  if (!TEXT_PROBE_KINDS[platform])
    fail('live_font_text_probe_invalid', `platform ${platform}`)
  nativeError(answer, { platform, token })
  const problem = answerProblem(answer, { platform, token })
  if (problem) fail('live_font_text_probe_invalid', problem)
  const windowIds = windowIdsOf(answer.windows)
  for (const [index, record] of answer.records.entries()) {
    if (typeof record?.kind === 'string' && record.kind.startsWith('unknown:'))
      fail('live_font_text_probe_unknown_view', `record ${index} ${record.kind}`)
    if (record !== null && typeof record === 'object' && !validOpacity(record))
      fail(
        'live_font_text_probe_opacity_invalid',
        `record ${index} opacity ${String(record.opacity)}`
      )
    const breach = recordProblem(record, platform, windowIds)
    if (breach) fail('live_font_text_probe_invalid', `record ${index} ${breach}`)
  }
  for (const [index, element] of answer.elements.entries()) {
    const breach = elementProblem(element, windowIds)
    if (breach) fail('live_font_text_probe_invalid', `element ${index} ${breach}`)
  }
  return answer
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

/** The `begin`, `chunk` and `done` lines of one token, or the conflict that spoils them. */
function tokenLines(logcat, token) {
  const lines = { begin: undefined, done: false, chunks: new Map() }
  for (const line of String(logcat).split('\n')) {
    const at = line.indexOf(TEXT_PROBE_TAG)
    const message =
      at < 0
        ? undefined
        : /^TextLayoutProbe\s*:\s?(.*)$/.exec(line.slice(at).trimEnd())?.[1]
    const parts = message?.trim().split(/\s+/) ?? []
    if (parts[1] !== token) continue
    const conflict = takeLine(lines, parts)
    if (conflict) return { conflict }
  }
  return lines
}

/** `begin <token> <count> <sha256>`: the one begin line, or a conflict with an earlier one. */
function takeBegin(lines, count, hash) {
  const next = { count: Number(count), hash: hash.toLowerCase() }
  const { begin } = lines
  if (begin && (begin.count !== next.count || begin.hash !== next.hash))
    return 'two begin lines'
  lines.begin = next
  return undefined
}

/** `chunk <token> <index> <base64>`: one chunk, or a conflict with another at its index. */
function takeChunk(lines, at, chunk) {
  const index = Number(at)
  if (!Number.isSafeInteger(index) || index < 0 || !BASE64.test(chunk))
    return `bad chunk ${at}`
  if (lines.chunks.has(index) && lines.chunks.get(index) !== chunk)
    return `two chunks ${index}`
  lines.chunks.set(index, chunk)
  return undefined
}

/** Adds one line's parts to `lines`; the conflict it makes, if any. */
function takeLine(lines, [kind, , third, fourth, ...rest]) {
  if (rest.length) return undefined
  const whole = fourth !== undefined
  if (kind === 'begin' && whole) return takeBegin(lines, third, fourth)
  if (kind === 'chunk' && whole) return takeChunk(lines, third, fourth)
  if (kind === 'done' && third === undefined) lines.done = true
  return undefined
}

/** The chunks in index order, or why they are not a whole answer. */
function orderedChunks({ begin, chunks }) {
  if (
    !(Number.isSafeInteger(begin.count) && begin.count > 0) ||
    !/^[0-9a-f]{64}$/.test(begin.hash)
  )
    return { status: 'conflict', detail: 'bad begin line' }
  if ([...chunks.keys()].some((index) => index >= begin.count))
    return { status: 'conflict', detail: 'chunk past the count' }
  const pieces = []
  for (let index = 0; index < begin.count; index += 1) {
    if (!chunks.has(index)) return { status: 'incomplete', detail: `no chunk ${index}` }
    pieces.push(chunks.get(index))
  }
  return { pieces }
}

/**
 * One token's answer from `logcat -d -s TextLayoutProbe` output: `{ status: 'complete', json }`,
 * or why there is none yet (`absent`, `incomplete`), or why this ask's answer is bad
 * (`hash_mismatch`, `conflict`: two different lines for one slot, or bytes that are no UTF-8).
 * Chunks are joined in index order; chunks that are each whole base64 (a multiple of four
 * characters) are decoded one by one, so a probe that encodes each piece separately and one that
 * cuts one base64 string both read back. The hash is the SHA-256 of the UTF-8 JSON.
 */
function assembleLogcatRecords(lines) {
  if (lines.conflict) return { status: 'conflict', detail: lines.conflict }
  if (!lines.begin && !lines.chunks.size && !lines.done) return { status: 'absent' }
  if (!lines.begin || !lines.done)
    return { status: 'incomplete', detail: lines.begin ? 'no done' : 'no begin' }
  const ordered = orderedChunks(lines)
  if (!ordered.pieces) return ordered
  const { pieces } = ordered
  const bytes = pieces.every((piece) => piece.length % 4 === 0)
    ? Buffer.concat(pieces.map((piece) => Buffer.from(piece, 'base64')))
    : Buffer.from(pieces.join(''), 'base64')
  const hash = createHash('sha256').update(bytes).digest('hex')
  if (hash !== lines.begin.hash)
    return { status: 'hash_mismatch', detail: `${hash} != ${lines.begin.hash}` }
  try {
    return {
      status: 'complete',
      json: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    }
  } catch {
    return { status: 'conflict', detail: 'answer is no UTF-8' }
  }
}

export function assembleLogcatAnswer(logcat, token) {
  const answer = assembleLogcatRecords(tokenLines(logcat, token))
  if (answer.status === 'complete') return answer

  // TextLayoutProbeReceiver writes this fixed refusal outside the chunked JSON protocol.
  // The other error path logs an arbitrary exception class, outside the wire contract.
  const code = 'react_native_text_classes_missing'
  for (const line of String(logcat).split('\n')) {
    const match =
      /^(?:\d{2}-\d{2}\s+[\d:.]+\s+\d+\s+\d+\s+)?E(?:\s+TextLayoutProbe|\/TextLayoutProbe\(\s*\d+\))\s*:\s*error\s+(\S+)\s+(\S+)\s*$/.exec(
        line
      )
    if (match?.[1] === token && match[2] === code)
      return { status: 'native_error', detail: code }
  }
  return answer
}

/** A blocking pause: makeCapture and the hierarchy reads around it are synchronous. */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** spawnSync with a bound; a timeout, spawn error or nonzero exit throws a coded error. */
export function boundedCall(binary, args, { timeout = TEXT_PROBE_CALL_MS } = {}) {
  const result = spawnSync(binary, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: boundOf(timeout, 'live_font_text_probe_timeout_invalid'),
    killSignal: 'SIGKILL',
  })
  const call = `${path.basename(binary)} ${args.slice(0, 4).join(' ')}`
  if (result.error)
    fail(
      'live_font_text_probe_command_failed',
      `${call}: ${result.error.code ?? 'spawn_error'}`
    )
  if (result.status !== 0)
    fail(
      'live_font_text_probe_command_failed',
      `${call}: exit ${result.status ?? result.signal}`
    )
  return result.stdout
}

const SHELL_SAFE = /^[A-Za-z0-9._-]+$/

/**
 * The probe for one device. `exec(binary, args, { timeout })` runs one bounded call and returns
 * its stdout (boundedCall by default); `sleep`, `now`, `fs` and `makeToken` are injectable for
 * the units. `read()` asks up to TEXT_PROBE_ASKS times, each with a fresh token and an answer
 * deadline, and returns the checked answer with `asks`, the outcome of every ask.
 */
export function createTextProbe({
  platform,
  device,
  appId,
  adbBinary = 'adb',
  exec = boundedCall,
  sleep = sleepSync,
  now = () => Date.now(),
  fs = nodeFs,
  makeToken = () => `t${Date.now().toString(36)}${randomBytes(4).toString('hex')}`,
  answerMs = TEXT_PROBE_ANSWER_MS,
  callMs = TEXT_PROBE_CALL_MS,
  validate = validateTextProbeAnswer,
}) {
  if (!TEXT_PROBE_KINDS[platform])
    fail('live_font_text_probe_invalid', `platform ${platform}`)
  // adb shell joins its arguments into one device shell line, so every word must be inert there.
  for (const [name, value] of Object.entries({ device, appId }))
    if (typeof value !== 'string' || !SHELL_SAFE.test(value))
      fail('live_font_text_probe_invalid', `${name} ${value}`)
  const deadlineMs = boundOf(answerMs, 'live_font_text_probe_timeout_invalid')
  const call = (binary, args) => exec(binary, args, { timeout: callMs })

  const askAndroid = (token) => {
    call(adbBinary, [
      '-s',
      device,
      'shell',
      'am',
      'broadcast',
      '-a',
      TEXT_PROBE_ACTION,
      '--es',
      'token',
      token,
      '-p',
      appId,
    ])
    const deadline = now() + deadlineMs
    let outcome
    for (;;) {
      const logcat = call(adbBinary, ['-s', device, 'logcat', '-d', '-s', TEXT_PROBE_TAG])
      outcome = assembleLogcatAnswer(logcat, token)
      if (!['absent', 'incomplete'].includes(outcome.status) || now() >= deadline) break
      sleep(POLL_MS)
    }
    return outcome
  }

  let iosDir
  const askIos = (token) => {
    iosDir ??= path.join(
      call('xcrun', ['simctl', 'get_app_container', device, appId, 'data']).trim(),
      TEXT_PROBE_IOS_DIR
    )
    fs.mkdirSync(iosDir, { recursive: true })
    const request = path.join(iosDir, 'request')
    fs.writeFileSync(`${request}.tmp`, token)
    fs.renameSync(`${request}.tmp`, request)
    call('xcrun', [
      'simctl',
      'spawn',
      device,
      'notifyutil',
      '-p',
      TEXT_PROBE_NOTIFICATION,
    ])
    const answer = path.join(iosDir, `${token}.json`)
    const deadline = now() + deadlineMs
    let outcome = { status: 'absent' }
    for (;;) {
      if (fs.existsSync(answer)) {
        const text = fs.readFileSync(answer, 'utf8')
        try {
          JSON.parse(text)
          outcome = { status: 'complete', json: text }
          fs.rmSync(answer, { force: true })
          break
        } catch {
          // A file the app is still writing; read again until the deadline.
          outcome = { status: 'incomplete', detail: 'unparsed answer file' }
        }
      }
      if (now() >= deadline) break
      sleep(POLL_MS)
    }
    return outcome
  }

  return {
    read() {
      const asks = []
      for (let ask = 1; ask <= TEXT_PROBE_ASKS; ask += 1) {
        const token = makeToken()
        if (!SHELL_SAFE.test(token))
          fail('live_font_text_probe_invalid', `token ${token}`)
        const outcome = platform === 'android' ? askAndroid(token) : askIos(token)
        if (outcome.status === 'native_error')
          fail('live_font_text_probe_react_native_text_classes_missing', token)
        asks.push({
          token,
          status: outcome.status,
          ...(outcome.detail ? { detail: outcome.detail } : {}),
        })
        if (outcome.status !== 'complete') continue
        let parsed
        try {
          parsed = JSON.parse(outcome.json)
        } catch (error) {
          fail('live_font_text_probe_invalid', `answer is no JSON: ${error.message}`)
        }
        return { ...validate(parsed, { platform, token }), asks }
      }
      return fail(
        'live_font_text_probe_missing',
        asks
          .map(
            (ask) => `${ask.token} ${ask.status}${ask.detail ? ` (${ask.detail})` : ''}`
          )
          .join('; ')
      )
    },
  }
}

// Linking (nightly run 43707223465) ---------------------------------------------------------------

// The first four bytes of a Mach-O file or a universal binary, in either byte order.
const MACH_O_MAGIC = new Set([
  0xfeedface, 0xcefaedfe, 0xfeedfacf, 0xcffaedfe, 0xcafebabe, 0xbebafeca,
])

/**
 * Every Mach-O file under `directory`. A framework can reach its binary through a symlink
 * (Foo.framework/Foo -> Versions/Current/Foo), and Dirent reports a link as neither a file nor a
 * folder, so links are followed (PR 237 review P1): each real path is read once, so a link back
 * to a folder already read ends there, and a dangling link is skipped.
 */
function machOFiles(directory, fs, seen = new Set()) {
  const found = []
  const real = fs.realpathSync(directory)
  if (seen.has(real)) return found
  seen.add(real)
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name)
    let kind = entry
    if (entry.isSymbolicLink()) {
      let target
      try {
        target = fs.realpathSync(file)
        kind = fs.statSync(file)
      } catch {
        continue
      }
      if (kind.isFile()) {
        if (seen.has(target)) continue
        seen.add(target)
      }
    }
    if (kind.isDirectory()) found.push(...machOFiles(file, fs, seen))
    else if (kind.isFile()) {
      const head = Buffer.alloc(4)
      const fd = fs.openSync(file, 'r')
      try {
        if (
          fs.readSync(fd, head, 0, 4, 0) === 4 &&
          MACH_O_MAGIC.has(head.readUInt32BE(0))
        )
          found.push(file)
      } finally {
        fs.closeSync(fd)
      }
    }
  }
  return found
}

/** The first Android API that registers the probe's receiver (TextLayoutProbeReceiver.register). */
export const TEXT_PROBE_MIN_ANDROID_API = 29
/** How long the driver waits for the launched app to register the receiver. */
export const TEXT_PROBE_REGISTER_MS = 20_000
const REGISTER_POLL_MS = 1_000

/**
 * Whether `dumpsys activity broadcasts` lists a filter for the probe's action registered by
 * `appId`'s own process (PR 237 review P1): only the Registered Receivers section counts, and in
 * it only a ReceiverList block whose process is `appId`, so another CoutureCast build resident on
 * the device (story65 registers the same action) or a broadcast in the history never does.
 *   Registered Receivers:
 *   * ReceiverList{<hash> <pid> <process>/<uid>/u<user> remote:<hash>}
 *     Filter #0: BroadcastFilter{...}
 *       Action: "<action>"
 */
export function receiverRegistered(broadcasts, appId) {
  const lines = String(broadcasts).split('\n')
  const start = lines.findIndex((line) => line.trim() === 'Registered Receivers:')
  if (start < 0) return false
  const indent = (line) => line.length - line.trimStart().length
  const sectionIndent = indent(lines[start])
  const owner = new RegExp(
    `^\\* ReceiverList\\{\\S+ \\S+ ${appId.replaceAll('.', '\\.')}/\\d+/u\\d+ `
  )
  let ours = false
  for (const line of lines.slice(start + 1)) {
    const text = line.trim()
    if (!text) continue
    // The next section (Receiver Resolver Table, Historical broadcasts, Sticky broadcasts...).
    if (indent(line) <= sectionIndent && !text.startsWith('* ')) break
    if (text.startsWith('* ')) ours = owner.test(text)
    else if (ours && text === `Action: "${TEXT_PROBE_ACTION}"`) return true
  }
  return false
}

/**
 * Throws live_font_probe_not_linked unless the installed build carries the text layout probe.
 * A build prebuilt without COUTURE_TEXT_LAYOUT_PROBE=1 has none (plugins/with-text-layout-probe.js),
 * and every capture then asks three times before it fails as live_font_text_probe_missing: the
 * nightly iOS run 43707223465 spent its proof that way on all four screens. The driver checks once,
 * before its first screen, and stops the run on a missing probe.
 *   iOS      a Mach-O file in the installed app bundle (the executable for static pods, a
 *            framework for dynamic ones, symlinks followed) holds the notification name the probe
 *            listens for.
 *   Android  the launched app registered the probe's receiver (Application.onCreate, API 29 and
 *            later), so its own ReceiverList in `dumpsys activity broadcasts` lists a filter for the
 *            action; it is read every second for up to `registerMs` while the app starts. Below API
 *            29 the probe never registers, so the run fails as live_font_probe_api_unsupported.
 */
export function assertTextProbeLinked({
  platform,
  device,
  appId,
  androidApi,
  adbBinary = 'adb',
  exec = boundedCall,
  fs = nodeFs,
  sleep = sleepSync,
  now = Date.now,
  callMs = TEXT_PROBE_CALL_MS,
  registerMs = TEXT_PROBE_REGISTER_MS,
}) {
  if (!TEXT_PROBE_KINDS[platform])
    fail('live_font_text_probe_invalid', `platform ${platform}`)
  const call = (binary, args) => exec(binary, args, { timeout: callMs })
  if (platform === 'android') {
    if (!Number.isInteger(androidApi))
      fail('live_font_text_probe_invalid', `Android API ${androidApi}`)
    if (androidApi < TEXT_PROBE_MIN_ANDROID_API)
      fail(
        'live_font_probe_api_unsupported',
        `Android API ${androidApi} is below ${TEXT_PROBE_MIN_ANDROID_API}, where the text layout probe registers no receiver; run on API ${TEXT_PROBE_MIN_ANDROID_API} or later`
      )
    const deadline = now() + registerMs
    for (;;) {
      const broadcasts = call(adbBinary, [
        '-s',
        device,
        'shell',
        'dumpsys',
        'activity',
        'broadcasts',
      ])
      if (receiverRegistered(broadcasts, appId)) return
      if (now() >= deadline) break
      sleep(REGISTER_POLL_MS)
    }
    fail(
      'live_font_probe_not_linked',
      `${appId} registered no ${TEXT_PROBE_ACTION} receiver; prebuild with COUTURE_TEXT_LAYOUT_PROBE=1`
    )
  }
  const bundle = call('xcrun', [
    'simctl',
    'get_app_container',
    device,
    appId,
    'app',
  ]).trim()
  const marker = Buffer.from(TEXT_PROBE_NOTIFICATION, 'utf8')
  if (!machOFiles(bundle, fs).some((file) => fs.readFileSync(file).includes(marker)))
    fail(
      'live_font_probe_not_linked',
      `no binary in ${path.basename(bundle)} carries ${TEXT_PROBE_NOTIFICATION}; prebuild with COUTURE_TEXT_LAYOUT_PROBE=1`
    )
}

// Matching (TEA change 5 and the rulings of 2026-11-14) -----------------------------------------

const area = (rect) => (rect[2] - rect[0]) * (rect[3] - rect[1])
const centre = (rect) => [(rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2]
const touches = (a, b, tolerance) =>
  a[0] <= b[2] + tolerance &&
  b[0] <= a[2] + tolerance &&
  a[1] <= b[3] + tolerance &&
  b[1] <= a[3] + tolerance
const contains = (outer, inner, tolerance) =>
  outer[0] <= inner[0] + tolerance &&
  outer[1] <= inner[1] + tolerance &&
  outer[2] >= inner[2] - tolerance &&
  outer[3] >= inner[3] - tolerance
function overlapRatio(a, b) {
  const width = Math.min(a[2], b[2]) - Math.max(a[0], b[0])
  const height = Math.min(a[3], b[3]) - Math.max(a[1], b[1])
  if (width <= 0 || height <= 0) return 0
  const shared = width * height
  return shared / (area(a) + area(b) - shared)
}
const distance = (a, b) => {
  const [p, q] = [centre(a), centre(b)]
  return Math.hypot(p[0] - q[0], p[1] - q[1])
}
/** Top to bottom, then left to right, then list order: one order for repeats. */
const byPosition = (rectOf) => (a, b) =>
  rectOf(a)[1] - rectOf(b)[1] || rectOf(a)[0] - rectOf(b)[0] || a.index - b.index

/** Where a record shows: its visible part, or its own rect when nothing of it shows. */
export const recordRect = (record) => record.visibleRect ?? record.viewRect

/**
 * Windows under a focused window (higher `z`), by id: `{ by, whole }`. Android's hierarchy holds
 * only the focused window while a modal or a dialog is up, so the records of the Activity under
 * it have no node to match. `whole` when the focused window's rect covers theirs (the composer's
 * full-screen modal): nothing of them shows, so they are left out. Otherwise (a centred dialog,
 * TEA ruling on Antigravity r41 P2-3) they still show around it: out of matching, still judged
 * for clipping.
 */
export function coveredWindows(windows, tolerance) {
  const covered = new Map()
  for (const window of windows) {
    const above = windows.filter(
      (other) => other.focused && other.z > window.z && other.id !== window.id
    )
    const whole = above.find((other) => contains(other.rect, window.rect, tolerance))
    if (whole) covered.set(window.id, { by: whole.id, whole: true })
    else if (above.length) covered.set(window.id, { by: above[0].id, whole: false })
  }
  return covered
}

/** Each record's class (see matchTextProbe) and, for one in a volatile region, the region's index. */
function classifyRecords(records, coveredIds, volatileRegions, tolerance) {
  const classes = {
    empty: [],
    covered: [],
    modalCovered: [],
    invisible: [],
    offWindow: [],
    behind: [],
    regional: [],
    scrolled: [],
    hidden: [],
    visible: [],
  }
  const regionOf = new Map()
  const kinds = []
  for (const record of records) {
    const region = regionOfRecord(record, volatileRegions)
    let kind = 'visible'
    if (record.text === '') kind = 'empty'
    else if (coveredIds.get(record.window)?.whole) kind = 'covered'
    // TEA ruling 2026-11-14: opacity exactly 0 draws nothing (the inactive copy of a stacked
    // tab icon); anything above 0, a fade caught mid-way, is matched and judged.
    else if (record.opacity === 0) kind = 'invisible'
    // Wholly off its window with no scroll view to bring it in: drawn nowhere, so no clip.
    else if (record.offWindow === true) kind = 'offWindow'
    // TEA rulings r46 and r48: behind an accessibilityViewIsModal view that is opaque over it
    // (native says so; an answer from before the field never is) and whose frame holds it, it is
    // left out like a whole cover; behind any other (a transparent backdrop), like a partial cover.
    else if (
      record.behindModal?.opaque === true &&
      contains(record.behindModal.rect, recordRect(record), tolerance)
    )
      kind = 'modalCovered'
    else if (coveredIds.has(record.window) || record.behindModal) kind = 'behind'
    // In a volatile region: volatile only if no hierarchy node of its text takes it (matchTextProbe).
    else if (region >= 0) kind = 'regional'
    else if (record.scrolledAway) kind = 'scrolled'
    else if (record.visibleRect === null) kind = 'hidden'
    classes[kind].push(record)
    kinds[record.index] = kind
    if (kind === 'regional') regionOf.set(record.index, region)
  }
  return { classes, regionOf, kinds }
}

/**
 * Each invisible record with the node it would pair with (same text, touching rect, best
 * overlap) or null, for the report only: it takes no node from the matching. `comparable` is
 * false for a record the hidden-text count leaves out (TEA ruling 2026-11-14): one in a window
 * a focused window covers, whole or in part, one in a volatile region, and one scrolled away,
 * none of which can be compared across launches.
 */
function invisibleNodes(nodes, invisible, { covers, inVolatile, tolerance }) {
  return invisible.map((record) => {
    const rect = recordRect(record)
    const touching = nodes
      .filter((node) => node.text === record.text && touches(node.box, rect, tolerance))
      .sort((a, b) => overlapRatio(b.box, rect) - overlapRatio(a.box, rect))
    const comparable =
      !covers.has(record.window) && !inVolatile(record) && !record.scrolledAway
    return { record: record.index, node: touching[0]?.index ?? null, comparable }
  })
}

/** Whether a record's centre lies inside one of the volatile regions. */
const volatileRegionOf = (record, volatileRegions) => {
  const [x, y] = centre(recordRect(record))
  return volatileRegions.findIndex(
    (rect) => x >= rect[0] && x <= rect[2] && y >= rect[1] && y <= rect[3]
  )
}

/**
 * A record scrolled out sideways in a volatile region (a filter chip the row scrolled off screen,
 * Android 6c85bbb4 Community cold 1.5 "Cold and dry" at x 1315): the index of the region whose
 * box holds the centre of the record's `scrollViewport`, the viewport of the nearest scroll
 * view that can move it sideways, or -1. The hierarchy cuts a region to what shows, so the
 * chip's own centre lies outside it; the viewport it scrolls in ties it to the region (TEA ruling
 * r49 P2-2), whatever the padding or the window edge. A record with no viewport, or from an
 * answer before the field, belongs to no region this way.
 */
const overflowRegionOf = (record, volatileRegions) => {
  if (!isRect(record.scrollViewport)) return -1
  const [x, y] = centre(record.scrollViewport)
  return volatileRegions.findIndex(
    (region) => x >= region[0] && x <= region[2] && y >= region[1] && y <= region[3]
  )
}

/**
 * The volatile region a record belongs to: scrolled away in a sideways scroll view, by that
 * viewport; else by its centre.
 */
const regionOfRecord = (record, volatileRegions) =>
  // A record scrolled away in a sideways scroll view belongs to the region of that viewport
  // first (CodeRabbit on PR 230): its own centre may fall in a sibling region.
  record.scrolledAway && isRect(record.scrollViewport)
    ? overflowRegionOf(record, volatileRegions)
    : volatileRegionOf(record, volatileRegions)

/** Rank of each item in screen order: top to bottom, left to right, then list order. */
const ranks = (items, rectOf) =>
  new Map([...items].sort(byPosition(rectOf)).map((item, rank) => [item.index, rank]))

/**
 * Exact text, one to one: every node and record of one text whose rects touch, the best overlap
 * first, then the nearest centre, then screen order; each side is taken once. Takes the paired
 * ids out of `open` (nodes) and `free` (records).
 */
function pairByText({ nodes, candidates, open, free, tolerance, nodeRank, recordRank }) {
  const pairable = []
  for (const node of nodes)
    for (const record of candidates)
      if (
        open.has(node.index) &&
        node.text === record.text &&
        touches(node.box, recordRect(record), tolerance)
      )
        pairable.push({
          node,
          record,
          overlap: overlapRatio(node.box, recordRect(record)),
          distance: distance(node.box, recordRect(record)),
        })
  pairable.sort(
    (a, b) =>
      b.overlap - a.overlap ||
      a.distance - b.distance ||
      nodeRank.get(a.node.index) - nodeRank.get(b.node.index) ||
      recordRank.get(a.record.index) - recordRank.get(b.record.index)
  )
  const pairs = []
  for (const { node, record } of pairable) {
    if (!open.has(node.index) || !free.has(record.index)) continue
    open.delete(node.index)
    free.delete(record.index)
    pairs.push({ node: node.index, record: record.index, via: 'text' })
  }
  return pairs
}

/** The nodes `pick` would take, or every one tied for best when more than one ties. */
function best(nodes, score) {
  const ranked = nodes
    .map((node) => ({ node, score: score(node) }))
    .sort((a, b) => a.score - b.score)
  return ranked.filter((entry) => entry.score === ranked[0]?.score).map((e) => e.node)
}

/**
 * IOS_ACCESSIBILITY_GROUPS with the attachment rule (TEA ruling r45, identity first). Each
 * leftover record, in screen order:
 *   1. with an `accessibilityAncestor` (TEA ruling r47), joins the smallest node with that
 *      identifier whose box holds the record's rect (ties ambiguous); when nodes carry the
 *      identifier but none holds the record, it stays free, so a visible one is unmatched. An
 *      identifier no node carries (an ancestor XCUITest flattened into its accessible parent)
 *      falls back to the smallest node that holds both the record and the ancestor's rect.
 *   2. without one, joins the smallest node of any kind (by area; open, or one exact text
 *      took) whose rect holds its rect within the tolerance; two smallest of one area are
 *      ambiguous. The smallest holder is the most specific element: an icon in a tab button
 *      that a card scrolled under the tab bar also holds goes to the tab (iOS 9adc0d1a).
 * Window nodes take nothing. An open node that takes a record is a group; a node exact text
 * took that takes one has it attached. Members are in screen order. Takes the ids it places
 * out of `open` and `free`.
 */
function resolveLeftovers({
  nodes,
  leftover,
  open,
  free,
  tolerance,
  windowNodes,
  recordRank,
}) {
  const placeable = nodes.filter((node) => !windowNodes.includes(node))
  const members = new Map()
  const ambiguous = []
  const place = (record, holding) => {
    free.delete(record.index)
    if (holding.length > 1)
      ambiguous.push({ record: record.index, nodes: holding.map((node) => node.index) })
    else
      members.set(holding[0].index, [
        ...(members.get(holding[0].index) ?? []),
        record.index,
      ])
  }
  const holdingOf = (record, among) =>
    among.filter((node) => contains(node.box, recordRect(record), tolerance))
  const geometric = []
  for (const record of leftover) {
    const ancestor = record.accessibilityAncestor ?? null
    if (ancestor === null) {
      geometric.push(record)
      continue
    }
    // TEA ruling r47 (r45 P2-6): the named node must hold the record; of several such nodes
    // (one testID twice), the smallest.
    const named = placeable.filter((node) => node.id === ancestor.identifier)
    const holding = holdingOf(record, named)
    if (named.length) {
      if (holding.length)
        place(
          record,
          best(holding, (node) => area(node.box))
        )
      continue
    }
    // An ancestor XCUITest flattened away has no node: the smallest node that holds both the
    // record and the ancestor's rect.
    const around = holdingOf(record, placeable).filter((node) =>
      contains(node.box, ancestor.rect, tolerance)
    )
    if (around.length)
      place(
        record,
        best(around, (node) => area(node.box))
      )
  }
  const opened = new Set(open)
  for (const record of geometric) {
    const holding = holdingOf(record, placeable)
    if (holding.length)
      place(
        record,
        best(holding, (node) => area(node.box))
      )
  }
  const groups = []
  const attached = []
  for (const node of placeable) {
    const held = members.get(node.index)
    if (!held) continue
    held.sort((a, b) => recordRank.get(a) - recordRank.get(b))
    if (opened.has(node.index)) {
      open.delete(node.index)
      groups.push({ node: node.index, records: held })
    } else attached.push({ node: node.index, records: held })
  }
  return { groups, attached, ambiguous }
}

/**
 * TEA ruling r46: each hierarchy node no text record took (after text pairing, groups and
 * attachment), in screen order, pairs with one accessibility element of the same label: by
 * identity first (the element's identifier is the node's testID and its frame touches the
 * node's box; the best overlap, a tie ambiguous), else, for an element with no identifier
 * only, by frame (every edge within the tolerance; two such elements ambiguous). An element with a text view inside stands in only
 * when a text record lies inside it, so a probe that drops a text record cannot hide it behind
 * its own element. Each element pairs once; it is never judged and never counts as text.
 * The label a node shows the element is its accessibility `label` when the hierarchy reads one
 * apart from its text (iOS: a switch's text is its value, "1" or "0", and its label its name),
 * else its text.
 * Returns the pairs `{ node, element, label }`, with `ambiguous` beside them.
 */
function pairElements({ nodes, open, elements, records, tolerance, nodeRank }) {
  const used = new Set()
  const pairs = []
  pairs.ambiguous = []
  const holdsText = (element) =>
    records.some(
      (record) =>
        record.text !== '' && contains(element.rect, recordRect(record), tolerance)
    )
  const sameFrame = (a, b) => a.every((edge, at) => Math.abs(edge - b[at]) <= tolerance)
  const waiting = nodes
    .filter((node) => open.has(node.index))
    .sort((a, b) => nodeRank.get(a.index) - nodeRank.get(b.index))
  for (const node of waiting) {
    const eligible = elements
      .map((element, index) => ({ element, index }))
      .filter(
        ({ element, index }) =>
          !used.has(index) &&
          element.label === (node.label ?? node.text) &&
          (!element.hasText || holdsText(element))
      )
    const named = eligible.filter(
      ({ element }) =>
        node.id !== '' &&
        element.identifier === node.id &&
        overlapRatio(element.rect, node.box) > 0
    )
    // TEA ruling r48: an element with an identifier never stands in for a node with another
    // testID; only one with none falls back to label and frame.
    const chosen = named.length
      ? best(named, ({ element }) => -overlapRatio(element.rect, node.box))
      : eligible.filter(
          ({ element }) =>
            element.identifier === null && sameFrame(element.rect, node.box)
        )
    if (!chosen.length) continue
    open.delete(node.index)
    if (chosen.length > 1) {
      pairs.ambiguous.push({
        node: node.index,
        elements: chosen.map(({ index }) => index),
      })
      continue
    }
    used.add(chosen[0].index)
    pairs.push({
      node: node.index,
      element: chosen[0].index,
      label: node.label ?? node.text,
    })
  }
  return pairs
}

/**
 * A free record inside a paired element (an input's placeholder under the element carrying the
 * joined label) is attached to that element's node, the smallest such element first. Members
 * stay in screen order.
 */
function attachToElements({
  leftover,
  elementPairs,
  elements,
  attached,
  free,
  tolerance,
  recordRank,
}) {
  for (const record of leftover) {
    const holders = elementPairs
      .filter((pair) =>
        contains(elements[pair.element].rect, recordRect(record), tolerance)
      )
      .sort((a, b) => area(elements[a.element].rect) - area(elements[b.element].rect))
    if (!holders.length) continue
    free.delete(record.index)
    const entry = attached.find((each) => each.node === holders[0].node)
    if (entry) entry.records.push(record.index)
    else attached.push({ node: holders[0].node, records: [record.index] })
  }
  for (const entry of attached)
    entry.records.sort((a, b) => recordRank.get(a) - recordRank.get(b))
}

/** Text with every whitespace run one space, trimmed. */
const normalized = (text) => text.replace(/\s+/g, ' ').trim()

/** The gap between two rects, 0 when they touch or overlap. */
const gap = (a, b) =>
  Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]))

/** Whether `label` holds `text` as whole words: no letter or digit on either side. */
function holdsWords(label, text) {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'u').test(label)
}

/**
 * How far from an element's frame a flagged record may sit and still be that element's (r48
 * P2-2): one of its own lines, or the tolerance when that is more. The iOS 6c85bbb4 Home
 * teaser's pill sits 3 px below the link it belongs to (a line of 13 px) and its in-app browser
 * caption 6 px below the shop button (a line of 16 px); a "cast" 460 px from "Forecast
 * details" is no part of it. A line is the laid-out text's (viewRect), whatever part of it a
 * scroll viewport leaves showing: in iOS run 43773613293 the caption showed its top 1.3 px,
 * still 6 px below the button, and a line read off that sliver left it unmatched.
 */
function bordersReach(record, tolerance) {
  const lines =
    Number.isInteger(record.lineCount) && record.lineCount > 0 ? record.lineCount : 1
  return Math.max(tolerance, (record.viewRect[3] - record.viewRect[1]) / lines)
}

/**
 * The one element and node a flagged accessibility-hidden record joins (attachHiddenRecords):
 * `{ element, node }`, `{ ambiguous }` with the tied element or node indexes, or null.
 */
function hiddenOwner(record, { nodes, elements, tolerance }) {
  const text = normalized(record.text)
  if (text === '') return null
  const rect = recordRect(record)
  const identified = elements
    .map((element, index) => ({ element, index }))
    .filter(({ element }) => element.identifier !== null)
  // TEA ruling r49 P2-1, r52 P2-4 b: the smallest identified elements whose frame holds the
  // record decide it: of those, the ones whose label holds its words own it (several are
  // ambiguous), and none leaves it unmatched.
  const holders = best(
    identified.filter(({ element }) => contains(element.rect, rect, tolerance)),
    ({ element }) => area(element.rect)
  )
  if (holders.length)
    return ownerOf(
      holders.filter(({ element }) => holdsWords(normalized(element.label), text)),
      nodes
    )
  // TEA ruling r52 P2-4 a: held by no identified element, it joins the nearest element that
  // borders it, but only when nothing else holds it apart from that element: no element (with an
  // identifier or none) and no hierarchy node whose box holds the record without holding the
  // element too (the badge of a card with no identifier, beside another card).
  // An element or node named by the record's own text is the record's own box (the pill's
  // element in the Home teaser), no container.
  const holdsRecord = [
    ...elements
      .filter((element) => normalized(element.label) !== text)
      .map((element) => element.rect),
    ...nodes
      .filter((node) => normalized(node.text ?? '') !== text)
      .map((node) => node.box),
  ].filter((box) => contains(box, rect, tolerance))
  const reach = bordersReach(record, tolerance)
  const nearest = best(
    identified.filter(
      ({ element }) =>
        holdsWords(normalized(element.label), text) &&
        gap(element.rect, rect) <= reach &&
        holdsRecord.every((box) => contains(box, element.rect, tolerance))
    ),
    ({ element }) => gap(element.rect, rect)
  )
  return ownerOf(nearest, nodes)
}

/**
 * The element of `candidates` that owns a flagged record and its hierarchy node (hiddenOwner):
 * `{ element, node }`, `{ ambiguous }` with the tied element or node indexes, or null.
 */
function ownerOf(candidates, nodes) {
  if (candidates.length > 1)
    return { ambiguous: { elements: candidates.map((each) => each.index) } }
  if (!candidates.length) return null
  const [{ element, index }] = candidates
  const owners = best(
    nodes.filter(
      (node) =>
        node.id === element.identifier &&
        node.text === element.label &&
        overlapRatio(node.box, element.rect) > 0
    ),
    (node) => -overlapRatio(node.box, element.rect)
  )
  if (owners.length > 1) return { ambiguous: { nodes: owners.map((node) => node.index) } }
  return owners.length ? { element: index, node: owners[0].index } : null
}

/**
 * TEA ruling r49: a record native flags `accessibilityHidden` (a decorative pill or caption whose
 * words an accessible parent's label carries) that is still free after every other pairing joins
 * the nearest identified accessibility element (an identifier, not null) whose label holds its
 * text as whole words, whitespace normalized: the smallest identified element whose frame holds
 * the record, which leaves it unmatched when its label lacks those words (TEA ruling r49 P2-1),
 * or, when no identified element holds it, the nearest whose frame borders it (bordersReach, r48
 * P2-2). Two elements of one area, or at one gap, are ambiguous. It joins the hierarchy node of that
 * element (its testID and label, frames overlapping; of several, the best overlap, a tie
 * ambiguous): the node's group when the node is one, else its attached records, so each node
 * keeps one member list. It is keyed as that node's key, `>`, then its own `["",text]#n`, and
 * judged for clipping like any attached record. A record without the flag never takes this
 * path, and a flagged record no label contains, or whose element has no node, stays free. Takes
 * the records it places, or finds ambiguous, out of `free`; returns the placements
 * `{ record, element, node }` and the ambiguous ones.
 */
function attachHiddenRecords({
  leftover,
  nodes,
  elements,
  groups,
  attached,
  free,
  recordRank,
  tolerance,
}) {
  const placed = []
  const ambiguous = []
  for (const record of leftover.filter((each) => each.accessibilityHidden === true)) {
    const owner = hiddenOwner(record, { nodes, elements, tolerance })
    if (owner === null) continue
    free.delete(record.index)
    if (owner.ambiguous) {
      ambiguous.push({ record: record.index, ...owner.ambiguous })
      continue
    }
    placed.push({ record: record.index, ...owner })
    const entry =
      groups.find((each) => each.node === owner.node) ??
      attached.find((each) => each.node === owner.node)
    if (entry) entry.records.push(record.index)
    else attached.push({ node: owner.node, records: [record.index] })
  }
  for (const entry of [...groups, ...attached])
    entry.records.sort((a, b) => recordRank.get(a) - recordRank.get(b))
  return { placed, ambiguous }
}

/**
 * The pairs of every group and attached member, via `group` or `attached`, or
 * `accessibilityHidden` for a
 * flagged record attachHiddenRecords placed.
 */
function memberPairs({ groups, attached, hidden }) {
  const placed = new Set(hidden.map((each) => each.record))
  const pairs = []
  for (const [via, list] of [
    ['group', groups],
    ['attached', attached],
  ])
    for (const entry of list)
      for (const record of entry.records)
        pairs.push({
          node: entry.node,
          record,
          via: placed.has(record) ? 'accessibilityHidden' : via,
        })
  return pairs
}

/**
 * Pairs the probe records of one capture with its hierarchy text nodes. `nodes` are the app's
 * text nodes ({ text, id, box }, box as [l, t, r, b]), `answer` the checked probe answer,
 * `window` the capture's window rect, `volatileRegions` the rects of the regions the capture
 * leaves out. Every record falls in one class:
 *   empty      text '' (no text to cut), left out
 *   covered    in a window a focused higher window covers whole, left out
 *   invisible  opacity exactly 0: left out of matching and judging, listed for review
 *   offWindow  wholly off its window, no scroll view to bring it in: may match, never
 *              required, never judged, listed for review
 *   modalCovered  behind an accessibilityViewIsModal view that is opaque over it and whose
 *              frame holds it (iOS `behindModal`, TEA rulings r46 and r48), left out like a
 *              whole cover; checked after invisible and offWindow
 *   behind     in a window under a focused higher window that does not cover it whole (a
 *              centred dialog), or behind a modal view whose frame does not hold it: out of
 *              matching, still judged for clipping, with no key
 *   volatile   centre inside a volatile region and taken by no hierarchy node of its text: out
 *              of matching, still judged for clipping. The hierarchy drops a region's subtree by
 *              testID, so a text it keeps inside the region's rect (a sibling the region's
 *              bounds overlap) pairs with its record like any other and is judged by its key:
 *              a region leaves out on the record side only what it leaves out on the node side
 *   scrolled   scrolledAway: may match, never required, never judged
 *   hidden     visibleRect null but not scrolled away: a full clip, judged
 *   visible    must match a node
 * Exact text first, one to one: a node and a record of the same text pair only when the node's
 * box touches the record's rect (visibleRect, else viewRect; the Android hierarchy rect is
 * already cut to what shows), the best overlap first, then the nearest centre, then screen
 * order, so five "68°F" labels pair by position whatever order either side lists them in. On
 * iOS (IOS_ACCESSIBILITY_GROUPS) nodes that cover the whole window are left out, and each
 * leftover record is placed by resolveLeftovers: by its accessibility ancestor's identifier
 * when it reports one, else into the smallest open node (a group) whose rect holds it, else
 * attached to the smallest node of any kind that holds it; ties are ambiguous. A group that
 * holds no record, a visible record no node takes, and on Android any leftover node, are
 * unmatched, unless an accessibility element of the node's label takes the node (pairElements,
 * TEA ruling r46, both platforms); a free record inside such an element is attached to its
 * node. A covering window none of whose records pairs is a missing answer. Indexes refer to
 * `nodes` and `answer.records`.
 */
export function matchTextProbe({
  platform,
  nodes,
  answer,
  window,
  volatileRegions = [],
  tolerance,
  groupRule = platform === 'ios',
}) {
  const records = answer.records.map((record, index) => ({ ...record, index }))
  const covers = coveredWindows(answer.windows, tolerance)
  const { classes, regionOf, kinds } = classifyRecords(
    records,
    covers,
    volatileRegions,
    tolerance
  )
  const indexed = nodes.map((node, index) => ({ ...node, index }))
  const windowNodes =
    groupRule && window
      ? indexed.filter((node) => contains(node.box, window, tolerance))
      : []
  const open = new Set(
    indexed.filter((node) => !windowNodes.includes(node)).map((node) => node.index)
  )
  const candidates = [
    ...classes.visible,
    ...classes.hidden,
    ...classes.scrolled,
    ...classes.offWindow,
  ]
  // A record in a volatile region pairs by exact text only, never joins a group, and is never
  // owed a node: what no node takes is the region's own, volatile.
  const textCandidates = [...candidates, ...classes.regional]
  const free = new Set(textCandidates.map((record) => record.index))
  const nodeRank = ranks(indexed, (node) => node.box)
  const recordRank = ranks(records, recordRect)
  const pairs = pairByText({
    nodes: indexed,
    candidates: textCandidates,
    open,
    free,
    tolerance,
    nodeRank,
    recordRank,
  })
  const volatile = classes.regional.filter((record) => free.has(record.index))
  for (const record of volatile) free.delete(record.index)
  const leftover = candidates
    .filter((record) => free.has(record.index))
    .sort(byPosition(recordRect))
  const { groups, attached, ambiguous } = groupRule
    ? resolveLeftovers({
        nodes: indexed,
        leftover,
        open,
        free,
        tolerance,
        windowNodes,
        recordRank,
      })
    : { groups: [], attached: [], ambiguous: [] }
  const elements = answer.elements ?? []
  const elementPairs = pairElements({
    nodes: indexed,
    open,
    elements,
    records,
    tolerance,
    nodeRank,
  })
  attachToElements({
    leftover: candidates.filter((record) => free.has(record.index)),
    elementPairs,
    elements,
    attached,
    free,
    tolerance,
    recordRank,
  })
  // TEA ruling r49: last of all, flagged accessibility-hidden records join an element's node.
  const hidden = attachHiddenRecords({
    leftover: candidates.filter((record) => free.has(record.index)),
    nodes: indexed,
    elements,
    groups,
    attached,
    free,
    recordRank,
    tolerance,
  })
  pairs.push(...memberPairs({ groups, attached, hidden: hidden.placed }))
  const unmatchedRecords = classes.visible
    .filter((record) => free.has(record.index))
    .map((record) => record.index)
  const unmatchedNodes = [...open].sort((a, b) => nodeRank.get(a) - nodeRank.get(b))
  // A covering window must answer for itself: the hierarchy shows only it, so a capture that
  // pairs none of its records read the wrong windows.
  const coverAnswered = [...new Set([...covers.values()].map((cover) => cover.by))].every(
    (id) => pairs.some((pair) => answer.records[pair.record].window === id)
  )
  let code = null
  if (!coverAnswered) code = 'live_font_text_probe_missing'
  else if (
    [ambiguous, elementPairs.ambiguous, hidden.ambiguous].some((list) => list.length)
  )
    code = 'live_font_text_probe_ambiguous'
  else if (unmatchedRecords.length || unmatchedNodes.length)
    code = 'live_font_text_probe_unmatched'
  return {
    pass: code === null,
    code,
    pairs,
    groups,
    attached,
    elements: [...elementPairs],
    elementAmbiguous: elementPairs.ambiguous,
    hiddenAttached: hidden.placed,
    hiddenAmbiguous: hidden.ambiguous,
    modalCovered: classes.modalCovered.map((record) => record.index),
    ambiguous,
    unmatchedRecords,
    unmatchedNodes,
    offscreen: classes.scrolled
      .filter((record) => free.has(record.index))
      .map((record) => record.index),
    hiddenRecords: classes.hidden.map((record) => record.index),
    volatile: volatile.map((record) => ({
      record: record.index,
      region: regionOf.get(record.index),
    })),
    covered: [...covers].map(([id, { by, whole }]) => ({
      window: id,
      by,
      whole,
      records: records.filter((record) => record.window === id && record.text !== '')
        .length,
    })),
    behind: classes.behind.map((record) => record.index),
    invisible: invisibleNodes(indexed, classes.invisible, {
      covers,
      inVolatile: (record) => volatileRegionOf(record, volatileRegions) >= 0,
      tolerance,
    }),
    offWindow: invisibleNodes(indexed, classes.offWindow, {
      covers,
      inVolatile: (record) => volatileRegionOf(record, volatileRegions) >= 0,
      tolerance,
    }),
    empty: classes.empty.map((record) => record.index),
    // Each record's class, by index (volatile records are 'regional' with no node of their text).
    kinds: records.map((record) =>
      kinds[record.index] === 'regional' &&
      volatile.some((each) => each.index === record.index)
        ? 'volatile'
        : kinds[record.index]
    ),
    windowNodes: windowNodes.map((node) => node.index),
  }
}
