import {
  closedShareCardAuditReport,
  shareCardAuditLocales,
  shareCardAuditStates,
  shareCardAuditTestIDs,
  shareCardNativeBehaviors,
} from './share-card-audit-report.mjs'

// Closed schemas for the native evidence families that public-evidence.mjs publishes.
// Every object has exact keys; anything unlisted, missing or mistyped is rejected.

/**
 * iOS brings the Settings app to the front with a status-bar breadcrumb back to this app, on
 * whichever Settings screen app-settings: lands on: the app pane or the root. The element has id
 * `breadcrumb` and a label that ends with the app name, either the arrow form or `Return to`
 * (which of the two shows depends on how the accessibility session started).
 */
export const IOS_SETTINGS_MARKERS = Object.freeze(['breadcrumb', 'CoutureCast Story68'])

/** True when a Maestro hierarchy holds the Settings breadcrumb that names this app. */
export function breadcrumbIn(node) {
  const [id, appName] = IOS_SETTINGS_MARKERS
  if (!node || typeof node !== 'object') return false
  const attributes = node.attributes ?? {}
  return (
    (attributes['resource-id'] === id &&
      [attributes.text, attributes.accessibilityText].some(
        (label) => typeof label === 'string' && label.endsWith(appName)
      )) ||
    (Array.isArray(node.children) ? node.children : []).some(breadcrumbIn)
  )
}

/**
 * The harness's own read that the OS Settings app is in front after settings.yaml, taken once the
 * flow has ended. Android: the resumed activity's package. iOS: a fresh hierarchy read that must
 * hold the breadcrumb, since settings.yaml asserts nothing on this app's tree there (nightly run
 * 44298434117 shard 1). Throws `os_settings_not_opened` otherwise.
 */
export function osSettingsForeground({
  platform,
  readAndroidActivities,
  readIosHierarchy,
}) {
  if (platform === 'android') {
    const resumed = readAndroidActivities()
      .split('\n')
      .find((line) =>
        /^\s*(topResumedActivity|mResumedActivity|ResumedActivity)/.test(line)
      )
      ?.match(/ActivityRecord\{\S+ \S+ ([\w.]+)\//)?.[1]
    if (resumed !== 'com.android.settings') throw new Error('os_settings_not_opened')
    return { foregroundPackage: resumed }
  }
  if (!breadcrumbIn(readIosHierarchy())) throw new Error('os_settings_not_opened')
  return { foregroundMarkers: IOS_SETTINGS_MARKERS }
}
export const IOS_RETRYABLE_DENIAL_EVIDENCE =
  'restricted adapter response; iOS denies further runtime prompts after its first real denial'
// Mirrors the states bridge-a11y.mjs requires per locale.
const bridgeStates = [
  'saved',
  'storage',
  'offline',
  'permissionDenied',
  'permissionPermanent',
  'limited',
  'finishingSave',
  'nativeSaveUnavailable',
  'preparing',
]
const auditTemplate = closedShareCardAuditReport({}, {}, '')

// Each schema node is a checker; composite nodes hold the checkers of their parts.
const literal = (expected) => (value) => value === expected
const oneOf =
  (...values) =>
  (value) =>
    values.includes(value)
const integer = (min, max) => (value) =>
  Number.isSafeInteger(value) && value >= min && value <= max
const nullable = (schema) => (value) => value === null || schema(value)
const list = (item, max) => (value) =>
  Array.isArray(value) && value.length <= max && value.every(item)
const object =
  (fields, optional = []) =>
  (value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    const keys = Object.keys(value)
    return (
      Object.keys(fields).every(
        (key) => optional.includes(key) || Object.hasOwn(value, key)
      ) && keys.every((key) => Object.hasOwn(fields, key) && fields[key](value[key]))
    )
  }
const TRUE = literal(true)
const BOOLEAN = (value) => typeof value === 'boolean'
const count = integer(0, 100000)

// Only operational IDs emitted by the native matrix may leave the private harness.
// Parameters are finite too: a bounded string still admits names and identifiers.
const matrixIDs = (platform) => [
  'M-CANCEL:preparation-before-commit',
  'M-POST M-SAVE',
  'M-POST:face-cover-original-resource',
  'M-CANCEL M-WATERMARK',
  ...['M-STORAGE:cache_failure', 'M-STORAGE:storage', 'M-OFFLINE'].flatMap((id) => [
    id,
    `${id}:retry-recovers`,
  ]),
  'M-NATIVE-UNAVAILABLE:restricted-adapter-boundary',
  'U-PERMISSION-LIMITED:native-adapter-integration',
  'M-UI:prefs-failed-state-light-dark',
  ...shareCardAuditLocales.map((locale) => `M-LOCALE:${locale}`),
  'M-A11Y:large-text-pt-PT',
  ...['close', 'navigation'].map(
    (lifecycle) => `M-CANCEL M-SINGLE-WRITE:precommit-authorization-${lifecycle}`
  ),
  'M-SAVE-OWNERSHIP:current-saving',
  'M-SAVE-OWNERSHIP:reopened-finishing',
  'M-WATERMARK:reopen-after-settlement',
  ...['close', 'navigation', 'signout'].map(
    (lifecycle) => `M-SINGLE-WRITE M-IDENTITY:${lifecycle}`
  ),
  ...(platform === 'ios'
    ? ['M-A11Y:community-draft-native-host-foreground']
    : shareCardAuditLocales.map((locale) => `M-A11Y:dark-dialog-status-icons:${locale}`)),
]
const matrix = (platform) =>
  object({
    platform: literal(platform),
    cases: list(
      object({
        id: oneOf(...matrixIDs(platform)),
        passed: TRUE,
      }),
      200
    ),
    completed: BOOLEAN,
  })
const auditTest = oneOf(...shareCardAuditTestIDs)
const auditState = oneOf(...shareCardAuditStates)
const tccValue = nullable(integer(0, 5))
const tcc = object({ read: tccValue, addOnly: tccValue })
const afterSave = ['readPermissionAfterSave', 'readRemainedDenied', 'addOnlyGranted']
const schemas = {
  'native-matrix-android.json': matrix('android'),
  'native-matrix-ios.json': matrix('ios'),
  'accessibility-android.json': object({
    platform: literal('android'),
    service: literal('TalkBack'),
    actualService: TRUE,
    openTitleFocus: TRUE,
    saveFocusContained: TRUE,
    cancelOpenerFocus: TRUE,
    ownedSavingFocus: TRUE,
    reopenedFinishingFocus: TRUE,
    watermarkReenabled: TRUE,
    existingHeaderLabels: TRUE,
    traversalLabelsTraits: TRUE,
  }),
  'accessibility-ios.json': object({
    platform: literal('ios'),
    method: literal(auditTemplate.method),
    auditTypes: literal('all'),
    passed: BOOLEAN,
    counts: object({ total: count, passed: count, failed: count, skipped: count }),
    tests: list(
      object({ id: auditTest, result: oneOf('Passed', 'Failed', 'Skipped', 'Unknown') }),
      shareCardAuditTestIDs.length * 4
    ),
    failedTestIDs: list(auditTest, shareCardAuditTestIDs.length * 4),
    missingTests: list(auditTest, shareCardAuditTestIDs.length),
    missingStates: list(auditState, shareCardAuditStates.length),
    missingLocaleWatermarks: list(
      oneOf(
        ...shareCardAuditLocales.flatMap((locale) => [`${locale}:on`, `${locale}:off`])
      ),
      shareCardAuditLocales.length * 2
    ),
    nativeBehaviors: list(oneOf(...shareCardNativeBehaviors), 4),
    missingNativeBehaviors: list(oneOf(...shareCardNativeBehaviors), 4),
    states: list(
      object({
        locale: oneOf(...shareCardAuditLocales),
        state: auditState,
        watermark: oneOf('on', 'off', 'none'),
        fullLabelAndImageTrait: BOOLEAN,
        ownLocalizedStatusElement: BOOLEAN,
        traversalAndIntendedFocusTarget: TRUE,
      }),
      1000
    ),
    strictIssues: list(
      object({
        state: auditState,
        type: integer(0, 2 ** 32),
        hasElement: BOOLEAN,
        compact: oneOf(
          'Potentially inaccessible element',
          'Potentially inaccessible text',
          'Element has no description',
          'unclassified_audit_issue'
        ),
      }),
      1000
    ),
    focusEvidence: literal(auditTemplate.focusEvidence),
    announcementEvidence: literal(auditTemplate.announcementEvidence),
  }),
  'accessibility-bridge.json': object({
    method: literal(
      'React Native posted accessibility announcement and intended focus bridge unit assertions'
    ),
    passed: BOOLEAN,
    cases: list(
      object({
        locale: oneOf(...shareCardAuditLocales),
        state: oneOf(...bridgeStates),
        passed: BOOLEAN,
      }),
      shareCardAuditLocales.length * bridgeStates.length
    ),
    runner: object({
      classification: oneOf(
        'passed',
        'browser_missing',
        'browser_dependencies_missing',
        'runner_start_failed',
        'report_invalid',
        'report_missing',
        'tests_failed',
        'assertions_missing'
      ),
      exitCode: nullable(integer(-255, 255)),
      reportPresent: BOOLEAN,
      reportSuccessful: BOOLEAN,
      assertionsObserved: count,
      assertionsFailed: count,
      matchedCases: count,
      requiredCases: count,
    }),
  }),
  'expo-go-unavailable.json': object({
    platform: literal('ios'),
    actualExpoGo: TRUE,
    nativeAdapterAbsent: TRUE,
    previewLoaded: TRUE,
    saveDisabled: TRUE,
    actualAssetCountUnchanged: TRUE,
  }),
  'permission-ios.json': object(
    {
      platform: literal('ios'),
      actualAddOnlyDenial: TRUE,
      readPermissionBeforeSave: tcc,
      canAskAgain: literal(false),
      actualSettingsOpened: TRUE,
      settingsEvidence: object({
        foregroundMarkers: list(oneOf(...IOS_SETTINGS_MARKERS), 2),
      }),
      settingsGrantReturnedWithoutImport: TRUE,
      retryableDenialEvidence: literal(IOS_RETRYABLE_DENIAL_EVIDENCE),
      readPermissionAfterSave: tcc,
      readRemainedDenied: TRUE,
      addOnlyGranted: TRUE,
    },
    afterSave
  ),
}

export const nativeEvidenceFamilies = Object.freeze(Object.keys(schemas))

/** Throws a closed code unless `value` is exactly the published shape for `name`. */
export function assertNativeEvidence(name, value) {
  const schema = schemas[name]
  if (!schema) throw new Error('unknown_native_evidence_family')
  const valid =
    schema(value) &&
    // Settings evidence lists every marker once; the after-save trio is all or none.
    (name !== 'permission-ios.json' ||
      (new Set(value.settingsEvidence.foregroundMarkers).size ===
        IOS_SETTINGS_MARKERS.length &&
        [0, afterSave.length].includes(
          afterSave.filter((key) => Object.hasOwn(value, key)).length
        )))
  if (!valid) throw new Error('invalid_native_evidence')
  return value
}
