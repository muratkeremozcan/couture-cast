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
//                 data container. An uninstall or a data clear fails here first.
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

/** The app's data container (`simctl get_app_container <udid> <id> data`) did not change. */
export function iosContainerRetained(before, after) {
  const a = String(before ?? '').trim()
  const b = String(after ?? '').trim()
  if (!a || !b) return { pass: false, detail: 'no data container before or after' }
  if (a !== b) return { pass: false, detail: 'the data container changed: reinstalled' }
  return { pass: true, detail: 'same data container' }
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
