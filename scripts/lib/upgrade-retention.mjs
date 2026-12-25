// Learning path Step 111: Expo SDK 55 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-111-expo-sdk-55-upgrade
// Learning path Step 119: Expo SDK 56 upgrade.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-119-expo-sdk-56-upgrade
//
// Story 6.15b review finding 7 (spec-6-15 D13, CX-09): what counts as retained when this head's
// Release build is installed over the previous step's, under one certificate, with no uninstall
// and no data clear. scripts/run-upgrade-journey.mjs observes the device; this file decides.
//
// Retained, on both platforms:
//   install       the over-install updated the one installed app: Android keeps its
//                 firstInstallTime and moves lastUpdateTime; the iOS simulator keeps the app's
//                 data, whatever path its container has then. An uninstall or a data clear fails here first.
//   session       the member signed in on the previous build is still signed in: the
//                 notification settings show the member's controls, never the sign-in.
//   ritualCache   with the API paused, Home still shows the ritual the previous build cached.
//   locale        the language chosen on the previous build is the selected language.
//   theme         the appearance chosen on the previous build is the checked appearance.
// Android adds backgroundTask: the ritual task's WorkManager job the previous build registered
// is still scheduled for the package, read before the head build first runs. The iOS simulator
// cannot register a background task (R2-01); it adds scene (the head app comes back to Home from
// the background) and deepLink (a link into the app opens its screen).
// From SDK 56 (Story 6.15c T10, spec-6-15 D13 Step 2) both add photoSave: on the head build a
// real share-card Save adds exactly one library PNG with the approved card's bytes. The iOS
// simulator also adds photoGrant (the add-only Photos grant, with read access denied, set on the
// previous build, is unchanged) and photoDenied (with add-only access revoked, Save shows the
// permanent denial and adds nothing). Android 13 and later save without a permission, so there
// is no Android Photos state to carry.
import { iosContainerFate } from './ios-container-marker.mjs'
import { parseEnvironment } from './live-font-capture.mjs'

export const RETAINED = Object.freeze({
  android: Object.freeze([
    'install',
    'session',
    'ritualCache',
    'locale',
    'theme',
    'backgroundTask',
    'photoSave',
  ]),
  ios: Object.freeze([
    'install',
    'session',
    'ritualCache',
    'locale',
    'theme',
    'scene',
    'deepLink',
    'photoGrant',
    'photoSave',
    'photoDenied',
  ]),
})

// TCC auth_value: 0 denied, 2 allowed, 3 limited (a selection of the library).
const TCC_ALLOWED = new Set([2, 3])

/**
 * The app's Photos access from the simulator's TCC row (`{ read, addOnly }`, auth values or null):
 * `read` is any read access, full or limited; `addOnly` is the add-only grant.
 */
export function iosPhotoAccess(text) {
  const rows = JSON.parse(text)
  return { read: TCC_ALLOWED.has(rows.read), addOnly: rows.addOnly === 2 }
}

/** `firstInstallTime` and `lastUpdateTime` of the package `dumpsys package <pkg>` printed. */
export function androidPackageTimes(dumpsys) {
  const read = (name) =>
    new RegExp(`^\\s*${name}=(.+)$`, 'm').exec(String(dumpsys ?? ''))?.[1]?.trim()
  return {
    firstInstallTime: read('firstInstallTime'),
    lastUpdateTime: read('lastUpdateTime'),
  }
}

/** Whether the package was updated in place between two `dumpsys package` reads. */
export function androidUpdatedInPlace(before, after) {
  const a = androidPackageTimes(before)
  const b = androidPackageTimes(after)
  if (!a.firstInstallTime || !b.firstInstallTime)
    return { pass: false, detail: 'package not installed before or after' }
  if (a.firstInstallTime !== b.firstInstallTime)
    return { pass: false, detail: 'firstInstallTime changed: the app was reinstalled' }
  if (a.lastUpdateTime === b.lastUpdateTime)
    return { pass: false, detail: 'lastUpdateTime unchanged: no update was installed' }
  return {
    pass: true,
    detail: `installed ${a.firstInstallTime}, updated ${b.lastUpdateTime}`,
  }
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The UID/job and service of each registered job owned by the package. */
export function scheduledJobEntries(dumpsys, pkg) {
  const job = new RegExp(
    `^[ \\t]*JOB #(\\S+/\\d+):[ \\t]+\\S+[ \\t]+(${escape(pkg)}/\\S+)`,
    'gm'
  )
  return Array.from(String(dumpsys ?? '').matchAll(job), ([, id, service]) => ({
    id,
    service,
  }))
}

export function scheduledJobs(dumpsys, pkg) {
  return scheduledJobEntries(dumpsys, pkg).length
}

/** The ritual task's registration carried over: jobs before the update, and still after it. */
export function backgroundTaskRetained(before, after, pkg) {
  const was = scheduledJobEntries(before, pkg)
  const is = scheduledJobEntries(after, pkg)
  if (was.length === 0)
    return { pass: false, detail: 'the previous build registered no job' }
  if (is.length === 0)
    return { pass: false, detail: `${was.length} job(s) before the update, none after` }
  const missing = was.find(
    ({ id, service }) => !is.some((job) => job.id === id && job.service === service)
  )
  if (missing)
    return {
      pass: false,
      detail: `job identity missing after update: ${missing.id} ${missing.service}`,
    }
  return {
    pass: true,
    detail: `${was.length} job(s) retained after update, ${is.length} total`,
  }
}

const WIDGET_UPDATE = 'android.appwidget.action.APPWIDGET_UPDATE'
const SMALL_WIDGET = 'OutfitWidgetProviderSmall'
const MEDIUM_WIDGET = 'OutfitWidgetProviderMedium'
const ANDROID_CLOCK = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}\.\d{3}$/

export function androidBroadcastClock(value) {
  return ANDROID_CLOCK.test(value) ? Date.parse(`${value.replace(' ', 'T')}Z`) : NaN
}

function isOwnedWidgetDelivery(record, { appId, pid, uid }, provider) {
  const caller = /^[ \t]*caller=(\S+) .+ pid=(\d+) uid=(\d+)[ \t]*$/m.exec(record)
  return (
    caller?.[1] === appId &&
    Number(caller[2]) === pid &&
    Number(caller[3]) === uid &&
    record.includes(`${WIDGET_UPDATE}/u0} to user 0`) &&
    record.includes(`name=${appId}.${provider}\n`) &&
    /^[ \t]*DELIVERED [^\r\n]* #0: \(manifest\)[ \t]*$/m.test(record)
  )
}

/** Story68 sends this owned explicit pair only after the widget data write is committed. */
export function androidRitualCachePublication(dump, { appId, pid, uid, boundary }) {
  if (!Number.isSafeInteger(pid) || pid <= 1 || !Number.isSafeInteger(uid) || uid < 10000)
    return null
  const started = androidBroadcastClock(boundary)
  if (!Number.isFinite(started)) return null
  const records = String(dump ?? '')
    .replaceAll('\r\n', '\n')
    .split(/^[ \t]*Historical Broadcast #\d+:[ \t]*$/m)
  records.shift()
  const events = []
  for (const record of records) {
    const intent = /^[ \t]*Intent \{ act=(\S+).*\bcmp=(\S+)/m.exec(record)
    if (intent?.[1] !== WIDGET_UPDATE) continue
    const provider = [SMALL_WIDGET, MEDIUM_WIDGET].find(
      (name) =>
        intent[2] === `${appId}/.${name}` || intent[2] === `${appId}/${appId}.${name}`
    )
    if (!provider) continue
    if (!isOwnedWidgetDelivery(record, { appId, pid, uid }, provider)) continue
    const enqueued = /^[ \t]*enqueueClockTime=(\S+ \S+) dispatchClockTime=/m.exec(
      record
    )?.[1]
    const time = androidBroadcastClock(enqueued)
    if (time > started) events.push({ provider, enqueued, time })
  }
  for (const small of events.filter(({ provider }) => provider === SMALL_WIDGET)) {
    const medium = events.find(
      ({ provider, time }) =>
        provider === MEDIUM_WIDGET && time >= small.time && time - small.time <= 1000
    )
    if (medium)
      return { smallEnqueuedAt: small.enqueued, mediumEnqueuedAt: medium.enqueued }
  }
  return null
}

/**
 * The app still holds the data marked before the over-install (ios-container-marker.mjs) in the
 * container `simctl get_app_container <udid> <id> data` names now.
 */
export function iosContainerRetained(marked, after) {
  const { fate, moved } = iosContainerFate(marked, after)
  if (fate !== 'retained') return { pass: false, detail: `the data container is ${fate}` }
  return { pass: true, detail: `same data, ${moved ? 'new' : 'same'} container path` }
}

const LANGUAGE_SCREEN = 'settings-language-screen'
const TOP_BAR_TITLE = 'app-top-bar-title'
const XCUI_APPLICATION = 2
// XCUIElementTypes.h: 3 is a group and 4 is a window. This read 3 until run 51737975815, so no
// real window was ever found on any iOS version.
const XCUI_WINDOW = 4
const RADIO_STATES = new Map([
  ['radio button, checked', 'checked'],
  ['radio button, unchecked', 'unchecked'],
  ['radio button, mixed', 'mixed'],
])

/** The native hierarchy endpoint belongs to the live XCTest runner for this simulator. */
export function iosDiagnosticListenerOwned(listeners, device, port) {
  if (
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(device) ||
    !listeners?.length
  )
    return false
  const runner = 'maestro-driver-iosUITests-Runner'
  const executable = new RegExp(
    `^/\\S*/CoreSimulator/Devices/${device}/data/Containers/Bundle/Application/` +
      `[a-f0-9-]{36}/${runner}\\.app/${runner}(?:\\s|$)`,
    'i'
  )
  const [{ pid }] = listeners
  return (
    Number.isSafeInteger(pid) &&
    pid > 1 &&
    listeners.some(({ address }) => address === `127.0.0.1:${port}`) &&
    listeners.every(
      (listener) => listener.pid === pid && executable.test(listener.command)
    )
  )
}

function nativeNodes(tree) {
  const nodes = []
  const pending = [tree]
  while (pending.length) {
    const node = pending.pop()
    if (!node || typeof node !== 'object') continue
    nodes.push(node)
    if (Array.isArray(node.children)) pending.push(...node.children)
  }
  return nodes
}

function nativeBounds(node) {
  const { X: left, Y: top, Width: width, Height: height } = node?.frame ?? {}
  if (![left, top, width, height].every(Number.isFinite)) return null
  const right = left + width
  const bottom = top + height
  return { left, top, right, bottom }
}

function withinLanguageScreen(node, screen) {
  const item = nativeBounds(node)
  const viewport = nativeBounds(screen)
  return Boolean(
    item &&
      viewport &&
      item.right > item.left &&
      item.bottom > item.top &&
      item.left >= viewport.left &&
      item.top >= viewport.top &&
      item.right <= viewport.right &&
      item.bottom <= viewport.bottom
  )
}

const byId = (list, id) => list.filter((node) => node.identifier === id)
const localeMarkers = (nodes, scope) =>
  nodes
    .map((node) => node.identifier)
    .filter((id) => typeof id === 'string' && id.startsWith(`live-font-env-${scope}~`))

function languageForScope(window, scope, locales) {
  const markers = localeMarkers(window, scope)
  const languages = new Set(markers.map((id) => parseEnvironment(id)?.language))
  const [language] = languages
  return languages.size === 1 && locales.includes(language) ? language : null
}

function displayTitleState(window, expectedTitle, englishTitle) {
  const titles = byId(window, TOP_BAR_TITLE)
  if (titles.length > 1) return 'ambiguous'
  const title = titles[0]?.label || titles[0]?.title
  if (!title) return 'missing'
  if (title === expectedTitle) return 'configured'
  return title === englishTitle ? 'english' : 'other'
}

function readSelectedLocale(screenNodes, locales) {
  const buttons = locales.flatMap((code) =>
    byId(screenNodes, `locale-btn-${code}`).map(({ enabled }) => ({ code, enabled }))
  )
  const disabled = buttons.filter(({ enabled }) => enabled === false)
  return disabled.length === 1 &&
    buttons.some(({ code, enabled }) => enabled === true && code !== disabled[0].code)
    ? disabled[0].code
    : null
}

function readDarkRadio(screenNodes, screen, dark) {
  const darkLabelNodes = screenNodes.filter(({ label }) => dark && label === dark)
  // RN sets the descriptive role and checked state in the same native value. Maestro 2.8
  // exposes that value, while its 'checked' flag recognizes only numeric native toggles.
  const radios = darkLabelNodes.filter(({ value }) => RADIO_STATES.has(value))
  let darkRadio = 'missing'
  if (radios.length === 1) darkRadio = RADIO_STATES.get(radios[0].value)
  else if (radios.length > 1) darkRadio = 'ambiguous'
  else if (darkLabelNodes.length) darkRadio = 'unrecognized'
  return {
    darkRadio,
    darkRadioVisible: radios.length === 1 && withinLanguageScreen(radios[0], screen),
  }
}

function windowKey(node) {
  const { windowContextID, displayID } = node ?? {}
  if (
    !Number.isSafeInteger(windowContextID) ||
    windowContextID <= 0 ||
    !Number.isSafeInteger(displayID) ||
    displayID < 0
  )
    return null
  return `${displayID}/${windowContextID}`
}

/**
 * The nodes of the screen's own window, or the closed reason that window is not proven. When
 * window nodes name a context, the one naming the screen's owns it; when none does, the one
 * window node around the screen owns it. Either way only nodes carrying the screen's own context
 * are read.
 */
function sameNativeWindow(nodes, screen) {
  const none = (failure) => ({ window: [], failure })
  const key = windowKey(screen)
  if (!key) return none('screen-window-unidentified')
  const windows = nodes.filter((node) => node.elementType === XCUI_WINDOW)
  const identified = windows.some(windowKey)
  const owners = windows.filter((node) =>
    identified ? windowKey(node) === key : nativeNodes(node).includes(screen)
  )
  if (owners.length > 1) return none('window-ambiguous')
  if (!owners.length)
    return none(identified ? 'window-of-another-context' : 'screen-outside-window')
  const children = nativeNodes(owners[0])
  if (!children.includes(screen)) return none('screen-outside-window')
  return { window: children.filter((node) => windowKey(node) === key), failure: null }
}

/** A closed diagnostic from the native driver response, which carries UIKit window identity. */
export function iosUpgradeDisplayWitness(
  snapshot,
  { locale, dark, expectedTitle, englishTitle, locales }
) {
  const root = snapshot?.axElement
  const foreground = root?.elementType === XCUI_APPLICATION ? root : root?.children?.[0]
  if (foreground?.elementType !== XCUI_APPLICATION || !Array.isArray(foreground.children))
    return { captureValid: false, windowVerified: false, route: 'unavailable' }
  const nodes = nativeNodes(foreground)
  const screens = byId(nodes, LANGUAGE_SCREEN)
  const [screen] = screens
  const route =
    screens.length === 1 ? 'display-language' : screens.length ? 'ambiguous' : 'other'
  const { window, failure } =
    screens.length === 1
      ? sameNativeWindow(nodes, screen)
      : { window: [], failure: 'screen-not-unique' }
  const windowVerified = window.length > 0
  const screenNodes = windowVerified
    ? nativeNodes(screen).filter((node) => window.includes(node))
    : []
  const rootLocale = languageForScope(window, 'root', locales)
  const settingsLocale = languageForScope(window, 'settings', locales)
  const renderedTitle = displayTitleState(window, expectedTitle, englishTitle)
  const selectedLocale = readSelectedLocale(screenNodes, locales)
  const { darkRadio, darkRadioVisible } = readDarkRadio(screenNodes, screen, dark)
  const localeMatches =
    rootLocale === locale &&
    settingsLocale === locale &&
    selectedLocale === locale &&
    renderedTitle === 'configured'
  return {
    captureValid: true,
    windowVerified,
    ...(failure ? { windowFailure: failure } : {}),
    route,
    renderedTitle,
    rootLocale,
    settingsLocale,
    selectedLocale,
    localeMatches,
    darkRadio,
    darkRadioVisible,
  }
}

/** A Dark radio can satisfy the checked-state gate only in this verified native context. */
export function iosDarkRadioContextVerified(witness) {
  return (
    witness?.captureValid === true &&
    witness.windowVerified === true &&
    witness.route === 'display-language' &&
    witness.localeMatches === true &&
    witness.darkRadioVisible === true
  )
}

/**
 * The verdict over every observation: each retained item of the platform observed and passing.
 * A missing item fails (a step that never ran proves nothing), as does one this platform does not
 * own (a typo would otherwise stand in for a missing one).
 */
export function retentionVerdict(platform, observations) {
  const required = RETAINED[platform]
  if (!required) throw new Error(`upgrade_platform_invalid:${platform}`)
  const reasons = []
  for (const item of required) {
    const seen = observations?.[item]
    if (!seen) reasons.push(`${item}: not observed`)
    else if (seen.pass !== true) reasons.push(`${item}: ${seen.detail ?? 'failed'}`)
  }
  for (const item of Object.keys(observations ?? {}))
    if (!required.includes(item)) reasons.push(`${item}: not a ${platform} item`)
  return { pass: reasons.length === 0, reasons }
}

/**
 * The Maestro env of the upgrade flows (maestro/upgrade/) in the member's `locale`, read from the
 * app's own catalogs: the dark appearance's label and the notification controls' label, which a
 * signed-out screen never shows. `catalog(locale)` returns the parsed catalog.
 */
export function upgradeFlowEnv({ locale, appId, platform, catalog }) {
  const json = catalog(locale)
  const english = catalog('en-US')
  const dark = json?.display?.dark
  const enabled = json?.community?.notifications?.enabled
  if (!dark || !enabled) throw new Error(`upgrade_catalog_incomplete:${locale}`)
  // A locale whose labels read as English proves nothing about the language being kept.
  if (locale !== 'en-US' && dark === english?.display?.dark)
    throw new Error(`upgrade_locale_not_distinct:${locale}`)
  return {
    MAESTRO_APP_ID: appId,
    MAESTRO_PLATFORM: platform,
    MAESTRO_LOCALE: locale,
    MAESTRO_BACK: json.common?.back ?? english.common.back,
    MAESTRO_ENABLED: enabled,
    UPGRADE_DARK: dark,
  }
}
