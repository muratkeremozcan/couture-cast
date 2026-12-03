// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// The live font-scale journey for one screen, with device IO injected so its order, coverage
// and verdicts are testable (Codex R4-03, R4-06, R4-07; TEA F-13, F-16, F-17).
//   1. Cold references: one fresh launch per scale in the sequence, each with the screen's
//      update made afterwards; a growth control for each scale above the base (F-01).
//   2. One live launch at the base scale walks the whole sequence (Android 1.0, 1.5, back to
//      1.0; iOS large, extra-extra-extra-large, accessibility-medium, back to large). Each leg
//      captures at once and when settled, makes the update, captures, reverts it, and the
//      reverted state is the next leg's `before`.
// The driver turns the report into an exit code with `aggregateVerdict`.
import { assertLiveProvenance, IOS_CONTENT_SIZES } from './live-font-capture.mjs'
import { attachClipImages } from './live-font-pages.mjs'
import {
  assertColdControl,
  assertComposerControls,
  assertLiveFontProof,
  clipKeyEntries,
  ellipsizedRecords,
  evaluateLiveFontChange,
  textProbeSummary,
} from './live-font-scale-proof.mjs'

const TABS = ['tab-home', 'tab-community', 'tab-settings']

/**
 * Screens, anchors, required controls and measured probes (size in sp, as styled). `volatile`
 * lists id prefixes the capture drops with their subtrees (see flattenHierarchy).
 */
export const SCREENS = {
  home: {
    flow: 'open-home',
    mount: 'home',
    anchors: ['current-temperature'],
    // Shop this look renders only from a network-served ritual, never from the 15-minute cache
    // (Decision 6), so whether a launch shows it depends on the cache's age, not on text size.
    volatile: ['shop-this-look-'],
    // The iOS hierarchy omits horizontally scrolled-out mood buttons at accessibility size
    // (run 46142117136), even though the text probe still sees them offscreen. The vertical
    // text census must compare the screen outside this row; probe clipping checks still apply.
    iosVolatile: ['style-mood-'],
    controls: TABS,
    probes: [
      { id: 'current-temperature', sizeSp: 48 },
      { id: 'current-condition', sizeSp: 14 },
    ],
  },
  community: {
    flow: 'open-community',
    mount: 'community',
    anchors: ['community-new-post-label'],
    // Feed and spotlight cards change between launches on their own: ranking, the climate pill
    // each card derives, and images that fail to load and show a retry. The filter chips sit in
    // a horizontal row that shows fewer chips as text grows (Cold and dry leaves the screen at
    // 1.5), so the row is left out too. The header, band notice and New post stay measured.
    volatile: [
      'community-post-card-',
      'community-spotlight',
      'community-sticky-filter-chips',
    ],
    controls: TABS,
    probes: [{ id: 'community-new-post-label', sizeSp: 13 }],
  },
  settings: {
    flow: 'open-settings',
    mount: 'settings',
    anchors: ['settings-language-title'],
    controls: ['app-top-bar-back'],
    probes: [{ id: 'settings-language-title', sizeSp: 16 }],
  },
  composer: {
    flow: 'open-composer',
    // The composer's EdgeToEdgeModal carries the modal marker.
    mount: 'modal',
    anchors: ['share-card-title'],
    controls: ['share-card-save', 'share-card-share', 'share-card-cancel'],
    probes: [{ id: 'share-card-title', sizeSp: 26 }],
    composer: true,
  },
}

export function screenVolatileRegions(screen, platform) {
  const { volatile = [], iosVolatile = [] } = SCREENS[screen] ?? {}
  return platform === 'ios' ? [...volatile, ...iosVolatile] : volatile
}

export const SCALES = {
  android: { base: '1', sequence: ['1.5', '1'] },
  ios: {
    base: 'large',
    sequence: ['extra-extra-extra-large', 'accessibility-medium', 'large'],
  },
}

export function numericScale(platform, scale) {
  return platform === 'android' ? Number(scale) : IOS_CONTENT_SIZES[scale]
}

/**
 * Save and Share minimum size in capture units: 44 pt on iOS as captured, 48 dp converted to
 * pixels on Android. Only Android asks for its density (R4-06).
 */
export function touchTarget(platform, androidDensity) {
  if (platform === 'ios') return 44
  const dpi = androidDensity()
  if (!(dpi > 0)) throw new Error('live_font_density_required')
  return Math.floor((48 * dpi) / 160)
}

function failure(error) {
  return {
    error: error.code ?? error.message?.split(':')[0] ?? 'live_font_failed',
    message: error.message,
  }
}

function judgeLeg(change) {
  try {
    assertLiveProvenance(change)
    const result = assertLiveFontProof(change)
    return {
      pass: true,
      verdict: result.verdict,
      checks: result.checks,
    }
  } catch (error) {
    let evaluated
    try {
      evaluated = evaluateLiveFontChange(change)
    } catch {
      evaluated = {}
    }
    return {
      pass: false,
      ...failure(error),
      verdict: evaluated.verdict ?? null,
      checks: evaluated.checks,
    }
  }
}

function composerGeometry(platform, androidDensity, captures) {
  try {
    const minTarget = touchTarget(platform, androidDensity)
    return {
      pass: true,
      tiers: captures.map(
        (capture) =>
          assertComposerControls({ capture, window: capture.window, minTarget }).tier
      ),
    }
  } catch (error) {
    return { pass: false, ...failure(error) }
  }
}

/**
 * Runs one screen's journey. `io` supplies: `cold(scale)` (fresh launch at the scale, settled,
 * with full text), `launch()`, `setScale(scale)`, `navigate()`, `capture(stage, scale)`,
 * `settle(stage, scale)` and `fullText(capture)` for the live launch, and `update()`/`revert()`.
 * An optional `witness()` records what the device shows when a journey stops on an error.
 */
export async function runScreenJourney({
  io,
  platform,
  androidApi,
  name,
  androidDensity = () => undefined,
}) {
  const screen = SCREENS[name]
  if (!screen) throw new Error(`live_font_unknown_screen:${name}`)
  const { base, sequence } = SCALES[platform]
  const report = {
    screen: name,
    scales: [base, ...sequence],
    legs: [],
    controls: [],
    // F-00i, TEA change 4: every record ellipsized at each cold launch, per scale, and what each
    // cold capture's probe answer held (groups, volatile records, covered windows), for review.
    coldTextProbe: {},
  }
  try {
    const cold = {}
    for (const scale of [...new Set([base, ...sequence])]) {
      const reference = await io.cold(scale)
      await io.update()
      const updated = await io.fullText(await io.settle('cold', scale))
      // An update can persist (the Settings locale does), so undo it before the next launch.
      await io.revert()
      cold[scale] = { reference, updated }
      report.coldTextProbe[scale] = Object.fromEntries(
        Object.entries(cold[scale]).map(([stage, capture]) => [
          stage,
          {
            ellipsized: ellipsizedRecords(capture, platform),
            ...textProbeSummary(capture, platform),
          },
        ])
      )
    }
    for (const scale of new Set(sequence.filter((scale) => scale !== base))) {
      try {
        assertColdControl({
          platform,
          androidApi,
          mount: screen.mount,
          base: cold[base].reference,
          target: cold[scale].reference,
          probes: screen.probes,
          updated: [cold[base].updated, cold[scale].updated],
        })
        report.controls.push({ scale, pass: true })
      } catch (error) {
        report.controls.push({ scale, pass: false, ...failure(error) })
      }
    }

    await io.setScale(base)
    await io.launch()
    await io.navigate()
    let before = await io.fullText(await io.settle('before', base))
    let from = base
    // Every capture of this launch's earlier legs: heights a measurement cache could hand back.
    const earlier = []
    // Every scale this launch has shown (TEA ruling r49 (ii): a box may keep any one's height).
    const passed = [base]
    for (const to of sequence) {
      await io.setScale(to)
      const immediate = await io.capture('immediate', to)
      const settled = await io.fullText(await io.settle('settled', to))
      await io.update()
      const updated = await io.fullText(await io.settle('updated', to))
      const change = {
        platform,
        androidApi,
        before,
        immediate,
        settled,
        cold: cold[to].reference,
        coldBefore: cold[from].reference,
        coldBase: cold[base].reference,
        coldBeforeUpdated: cold[from].updated,
        coldEarlier: passed.map((scale) => cold[scale]),
        earlier: [...earlier],
        updated,
        coldUpdated: cold[to].updated,
        anchors: screen.anchors,
        probes: screen.probes,
        requiredControls: screen.controls,
        mount: screen.mount,
      }
      const leg = { from, to, ...judgeLeg(change) }
      if (screen.composer) {
        leg.composer = composerGeometry(platform, androidDensity, [settled, updated])
        if (!leg.composer.pass) leg.pass = false
      }
      // Preserve both live and cold capture identities for the exact leg.
      leg.evidence = {
        before,
        immediate,
        settled,
        updated,
        coldBefore: cold[from].reference,
        cold: cold[to].reference,
        coldBeforeUpdated: cold[from].updated,
        coldUpdated: cold[to].updated,
      }
      // Every listed clip names the screenshot of each page it shows on, for review.
      attachClipImages(leg.checks, { settled, updated })
      const clipImages = clipImagesOf(leg.checks)
      if (Object.keys(clipImages).length) leg.clipImages = clipImages
      report.legs.push(leg)
      earlier.push(before, immediate, settled, updated)
      passed.push(to)
      await io.revert()
      before = await io.fullText(await io.settle('before', to))
      from = to
    }
  } catch (error) {
    report.error = failure(error)
    const witness = await failureWitness(io)
    if (witness) report.error.witness = witness
  }
  return report
}

/**
 * CC-6.15b (iOS run 46815842473, community): a journey that stops on a failed flow kept nothing
 * of the screen it stopped on, so the report could not say what showed instead of the anchor.
 * `io.witness()` saves the screen there and resolves to what it saved (file names, whether the
 * app still runs); a witness that fails itself is recorded as its error and never replaces the
 * journey's own. Undefined when `io` has no witness.
 */
async function failureWitness(io) {
  if (typeof io.witness !== 'function') return undefined
  try {
    return await io.witness()
  } catch (error) {
    return { error: error?.message ?? String(error) }
  }
}

function failedLegReason(screen, leg) {
  const reason = leg?.error ?? leg?.composer?.error ?? 'failed'
  return `${screen}: ${leg?.from}->${leg?.to} ${reason}`
}

function scalePathProblems(result, legs, base, expected) {
  const reasons = []
  const scalePath = [base, ...expected]
  if (JSON.stringify(result.scales) !== JSON.stringify(scalePath))
    reasons.push(`${result.screen}: invalid declared scale path`)
  const visited = legs.map((leg) => leg?.to)
  if (JSON.stringify(visited) !== JSON.stringify(expected))
    reasons.push(
      `${result.screen}: visited ${visited.join(',') || 'nothing'} of ${expected.join(',')}`
    )
  const from = legs.map((leg) => leg?.from)
  if (JSON.stringify(from) !== JSON.stringify(scalePath.slice(0, -1)))
    reasons.push(`${result.screen}: invalid scale transition origins`)
  return reasons
}

function screenVerdictProblems(result, base, expected, expectedControls) {
  const reasons = []
  const legs = Array.isArray(result.legs) ? result.legs : []
  const controls = Array.isArray(result.controls) ? result.controls : []
  if (result.error) reasons.push(`${result.screen}: ${result.error.error}`)
  reasons.push(...scalePathProblems(result, legs, base, expected))
  const scales = controls.map((control) => control?.scale)
  if (JSON.stringify(scales) !== JSON.stringify(expectedControls))
    reasons.push(
      `${result.screen}: growth controls ${scales.join(',') || 'none'} of ${expectedControls.join(',')}`
    )
  for (const control of controls)
    if (control?.pass !== true)
      reasons.push(`${result.screen}: control ${control?.scale} ${control?.error}`)
  for (const leg of legs)
    if (leg?.pass !== true || leg.verdict !== 'fixed')
      reasons.push(failedLegReason(result.screen, leg))
  return reasons
}

/** Every requested screen must complete the sequence, growth controls and fixed live legs. */
export function aggregateVerdict(results, platform) {
  const { base, sequence } = SCALES[platform]
  const expectedControls = [...new Set(sequence.filter((scale) => scale !== base))]
  const reasons = results.flatMap((result) =>
    screenVerdictProblems(result, base, sequence, expectedControls)
  )
  if (!results.length) reasons.push('no screen ran')
  return { pass: reasons.length === 0, reasons }
}

/**
 * What the driver does for one requested screen, in order. Every run, a config-change run
 * included, first reads the React Native version the installed build reports, since every
 * hierarchy is checked against it and the report records it.
 */
export function screenRunSteps({ configChange, versionKnown }) {
  return [
    ...(versionKnown ? [] : ['read-version']),
    configChange ? 'config-change' : 'journey',
  ]
}

/**
 * The layout clip keys with the page screenshots on which each one appears.
 */
export function clipImagesOf(checks) {
  const images = {}
  for (const [entry, key] of clipKeyEntries(checks ?? {}))
    images[key] = [...new Set([...(images[key] ?? []), ...(entry.images ?? [])])]
  return images
}
