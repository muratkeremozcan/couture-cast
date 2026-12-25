// Learning path Step 55: Expo SDK 58 upgrade for live font-scale layout.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-55-expo-sdk-58-upgrade-for-live-font-scale-layout
//
// IO-free helpers that turn Maestro hierarchies and adb output into the captures the live
// font-scale oracle (live-font-scale-proof.mjs) judges. scripts/run-live-font-proof.mjs does the
// device IO.

const MARKER = /^live-font-mount-([a-z]+)-([a-z0-9]+)$/
const SCALE = /^live-font-scale-([a-z]+)-(\d+(?:\.\d+)?)$/
const IOS_LABEL_GROUPS = new Set([
  'hourly-item',
  'community-feed-next',
  'community-feed-previous',
])

function attributes(node) {
  return node?.attributes ?? {}
}

const matchesPrefix = (id, prefixes) =>
  id !== '' && prefixes.some((prefix) => id.startsWith(prefix))

function containsNonemptyBounds(innerBounds, outerBounds) {
  const coordinates = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/
  const inner = coordinates.exec(innerBounds)?.slice(1).map(Number)
  const outer = coordinates.exec(outerBounds)?.slice(1).map(Number)
  if (!inner || !outer) return false
  const [left, top, right, bottom] = inner
  return (
    left >= outer[0] &&
    top >= outer[1] &&
    right <= outer[2] &&
    bottom <= outer[3] &&
    left < right &&
    top < bottom
  )
}

// iOS Release run 47266739613 exposed optional presentation children under these
// identified groups, with identical native text geometry on live and cold captures.
// Keep each group in the hierarchy. The native probe still judges the child text.
function repeatsIOSGroupLabel(entry, parentAttrs) {
  if (!entry || !parentAttrs || entry.id || entry.label) return false
  const id = parentAttrs['resource-id']
  if (!IOS_LABEL_GROUPS.has(id)) return false
  const text = nodeText(parentAttrs, 'ios')
  return (
    text !== '' &&
    (id === 'hourly-item' || entry.text === text) &&
    containsNonemptyBounds(entry.bounds, parentAttrs.bounds)
  )
}

/**
 * An identical, unnamed element inside a group label that was just dropped. repeatsParent drops
 * such a copy inside a kept label; a dropped label leaves no entry for it to repeat, so nightly
 * runs 50026240712 to 51720795552 kept the inner copy of "Previous post" (community-013 and
 * community-017: no id, and a parent with the same bounds as its own).
 */
function repeatsDroppedLabel(entry, dropped) {
  return (
    dropped !== undefined &&
    entry.id === '' &&
    entry.label === undefined &&
    entry.text === dropped.text &&
    entry.bounds === dropped.bounds
  )
}

/**
 * iOS repeats one accessibility element as an identical element (same label, same bounds)
 * inside the one that labels it: a static text inside its label, or an image carrying the
 * testID inside an id-less element with the same label (iOS 9adc0d1a, the Community card
 * image). One of the two is kept; when only the inner one has a testID, the kept node takes it.
 */
function repeatsParent(entry, parentEntry) {
  return (
    entry !== undefined &&
    parentEntry !== undefined &&
    entry.text === parentEntry.text &&
    entry.bounds === parentEntry.bounds &&
    (entry.id === '' || entry.id === parentEntry.id || parentEntry.id === '')
  )
}

/** UIKit's scroll indicators: their value text ("0%") changes as the page scrolls. */
function iosSystemNode(attrs) {
  return /^(Vertical|Horizontal) scroll bar\b/.test(attrs.accessibilityText ?? '')
}

const topSpan = (bounds) => bounds?.replace(/,-?\d+\]$/, '')

// iOS 27 Release Home and Community export structural Toolbar labels in frames
// identical to their parent and spanning the window from its top edge. Maestro
// 2.8 does not expose their native type. Keep the controls and descend as usual.
function isIOSWindowToolbarLabel({ id, text, bounds, parentBounds, windowTopSpan }) {
  return (
    windowTopSpan !== undefined &&
    id === 'Toolbar' &&
    text === 'Toolbar' &&
    bounds === parentBounds &&
    topSpan(bounds) === windowTopSpan
  )
}

/** Sorts a test-build marker id into the reading it carries. */
function readMarker(id, { markers, jsScales, environments }) {
  if (MARKER.test(id)) markers.push(id)
  const reading = SCALE.exec(id)
  if (reading) jsScales.push(Number(reading[2]))
  if (id.startsWith('live-font-env-')) environments.push(id)
}

/**
 * Text nodes with their parent's bounds. Android puts a TextView's string in `text`; iOS puts a
 * static text's label in `accessibilityText` when `text` is empty, so it falls back to that.
 * A node whose id starts with a `volatile` prefix is dropped with its subtree and counted in
 * `volatileDropped`: a region whose presence the app decides on grounds unrelated to text size.
 * With `markVolatile` the region's text stays, flagged `volatile: true`, so scroll pages can
 * still be aligned on it (stitchPages leaves it out of the result). `volatileRegions` holds the
 * bounds of each dropped region, so the text layout probe's records inside one that no kept node
 * takes are left out of matching too (F-00i; they are still judged for clipping), and
 * `volatileRegionIds` the testID of each, in the same order, which keys those records (TEA
 * ruling r45).
 */
export function flattenHierarchy(
  tree,
  { platform, volatile = [], markVolatile = false }
) {
  const nodes = []
  let volatileDropped = 0
  const volatileRegions = []
  const volatileRegionIds = []
  const controls = []
  const markers = []
  const jsScales = []
  const environments = []
  const windowTopSpan = platform === 'ios' ? topSpan(windowBounds(tree)) : undefined
  const record = ({ entry, parentEntry, groupCopy, id, bounds, isVolatile }) => {
    const repeat =
      groupCopy !== undefined || (platform === 'ios' && repeatsParent(entry, parentEntry))
    if (repeat && parentEntry.id === '' && entry.id !== '') parentEntry.id = entry.id
    if (entry && !repeat) nodes.push(entry)
    if (id && bounds && !isVolatile) controls.push({ id, bounds })
    return repeat
  }
  const droppedLabel = (entry, parentAttrs, dropped) =>
    platform === 'ios' &&
    entry !== undefined &&
    (repeatsIOSGroupLabel(entry, parentAttrs) || repeatsDroppedLabel(entry, dropped))
      ? entry
      : undefined
  const walk = (node, parentBounds, inVolatile, parentEntry, parentAttrs, dropped) => {
    const attrs = attributes(node)
    if (platform === 'ios' && iosSystemNode(attrs)) return
    const id = attrs['resource-id'] ?? ''
    const bounds = attrs.bounds
    readMarker(id, { markers, jsScales, environments })
    const isVolatile = inVolatile || matchesPrefix(id, volatile)
    // A region's own bounds, whether its text is dropped or kept flagged on a scroll page.
    if (isVolatile && !inVolatile && bounds) {
      volatileRegions.push(bounds)
      volatileRegionIds.push(id)
    }
    if (isVolatile && !markVolatile) {
      volatileDropped += countText(node, platform)
      return
    }
    const entry = textEntry({
      attrs,
      id,
      bounds,
      parentBounds,
      isVolatile,
      platform,
      windowTopSpan,
    })
    // A skipped repeat hands its descendants the entry it repeats, so a deeper copy with that
    // entry's id still matches it.
    const groupCopy = droppedLabel(entry, parentAttrs, dropped)
    const repeat = record({ entry, parentEntry, groupCopy, id, bounds, isVolatile })
    for (const child of node?.children ?? [])
      walk(
        child,
        bounds ?? parentBounds,
        isVolatile,
        repeat ? parentEntry : (entry ?? parentEntry),
        attrs,
        groupCopy
      )
  }
  // On iOS the root's other windows (the status bar, under an empty-bounds container) are the
  // system's, so only windows with bounds are read.
  if (platform === 'ios')
    for (const child of tree?.children ?? []) {
      if (!/^\[0,0\]\[0,0\]$/.test(attributes(child).bounds ?? '[0,0][0,0]'))
        walk(child, undefined, false)
    }
  else walk(tree, undefined, false)
  // Every marked window reads the same scale; disagreeing readings are no reading.
  const jsFontScale =
    jsScales.length && new Set(jsScales).size === 1 ? jsScales[0] : undefined
  const environment = new Set(environments.map((id) => id.slice(id.indexOf('~'))))
  return {
    nodes,
    controls,
    markers: markers.sort(),
    jsFontScale,
    environment: environment.size === 1 ? parseEnvironment(environments[0]) : undefined,
    volatileDropped,
    volatileRegions,
    volatileRegionIds,
  }
}

/**
 * The flattened node for a view with text: the text with the parent's bounds. On iOS a node whose
 * `text` is not its accessibility label (a switch's value, "1" or "0", beside its name) keeps the
 * label as `label`, the name the text layout probe's element carries (matchTextProbe).
 */
function textEntry({
  attrs,
  id,
  bounds,
  parentBounds,
  isVolatile,
  platform,
  windowTopSpan,
}) {
  const text = nodeText(attrs, platform)
  if (!text || !bounds) return undefined
  if (isIOSWindowToolbarLabel({ id, text, bounds, parentBounds, windowTopSpan }))
    return undefined
  const label = platform === 'ios' ? (attrs.accessibilityText ?? '') : ''
  return {
    text,
    id,
    bounds,
    ...(label !== '' && label !== text ? { label } : {}),
    ...(parentBounds ? { parent: parentBounds } : {}),
    ...(isVolatile ? { volatile: true } : {}),
  }
}

/**
 * Where the iOS hierarchy holds a pagination button's label: for every node reading exactly that
 * label, its ancestors from the window down as ids and bounds, with `label` telling whether each
 * reads the button's label ('same'), other text ('other') or none (''). No other text is saved.
 * flattenHierarchy keeps only an entry's own and parent bounds, which cannot tell a wrapper from
 * a nested copy (run 51720795552).
 */
export function feedLabelChains(tree) {
  const found = []
  const walk = (node, chain) => {
    const attrs = attributes(node)
    const next = [
      ...chain,
      {
        id: attrs['resource-id'] ?? '',
        bounds: attrs.bounds ?? '',
        text: nodeText(attrs, 'ios'),
      },
    ]
    found.push(next)
    for (const child of node?.children ?? []) walk(child, next)
  }
  walk(tree, [])
  const labels = new Set(
    found
      .map((chain) => chain.at(-1))
      .filter(({ id, text }) => text && /^community-feed-(next|previous)$/.test(id))
      .map(({ text }) => text)
  )
  return found
    .filter((chain) => labels.has(chain.at(-1).text))
    .map((chain) => {
      const { text: label } = chain.at(-1)
      return chain.map(({ id, bounds, text }) => ({
        id,
        bounds,
        label: text === label ? 'same' : text && 'other',
      }))
    })
}

/** Android's `text`; on iOS a static text's `accessibilityText` when `text` is empty. */
function nodeText(attrs, platform) {
  return attrs.text || (platform === 'ios' ? (attrs.accessibilityText ?? '') : '')
}

function countText(node, platform) {
  const own = nodeText(attributes(node), platform) ? 1 : 0
  return (node?.children ?? []).reduce(
    (sum, child) => sum + countText(child, platform),
    own
  )
}

/** The marker scopes `markers` carry. */
export function mountScopes(markers) {
  return [
    ...new Set(
      markers
        .map((marker) => /^live-font-mount-([a-z]+)-/.exec(marker)?.[1])
        .filter(Boolean)
    ),
  ]
}

/**
 * `scopes` plus every scope `markers` carry. After a leg's before capture the runner rereads
 * for each scope that capture showed (Home kept mounted under Community or Settings, Home under
 * the composer's modal), since the identity check requires each of them in every stage.
 */
export function widenMounts(scopes, markers) {
  return [...new Set([...scopes, ...mountScopes(markers)])]
}

/**
 * The scopes the runner rereads for on one screen: `base` (root and the screen's own) at each
 * launch, widened by every scope a before capture shows until the next launch.
 */
export function mountTracker(base) {
  let scopes = [...base]
  return {
    launched() {
      scopes = [...base]
    },
    captured(stage, markers) {
      if (stage === 'before') scopes = widenMounts(scopes, markers)
    },
    scopes: () => scopes,
  }
}

/** The scopes among `scopes` that no mount marker in `markers` carries. */
export function missingMounts(markers, scopes) {
  const seen = new Set(mountScopes(markers))
  return scopes.filter((scope) => !seen.has(scope))
}

/**
 * Reads until a read carries every scope in `scopes`, at most `attempts` times; the last read is
 * returned either way, so a marker still missing reaches the identity check. `read` returns an
 * object with the flattened `markers`.
 */
export function readWithMounts(read, scopes, attempts = 3) {
  for (let attempt = 1; ; attempt += 1) {
    const result = read()
    if (attempt >= attempts || missingMounts(result.markers, scopes).length === 0)
      return result
  }
}

/** The mount markers joined in order: one string that changes when any marked mount changes. */
export function rootIdentity(markers) {
  return markers.length ? markers.join(',') : undefined
}

/**
 * The locales and layout direction the system last reported to MainActivity, read from its
 * ActivityRecord in `dumpsys activity activities`: the configuration the Activity itself
 * received, which a per-app locale change updates in place.
 */
export function activityConfiguration(dumpsys, component) {
  // A record starts on a `* ... ActivityRecord{... <component> ...}` line and runs to the
  // next `* ` line; other lines (topResumedActivity=, Resumed:) only mention the component.
  const lines = String(dumpsys).split('\n')
  const start = lines.findIndex(
    (line) => /^\s*\* .*ActivityRecord\{/.test(line) && line.includes(` ${component} `)
  )
  if (start < 0) return undefined
  const end = lines.findIndex((line, index) => index > start && /^\s*\* /.test(line))
  const record = lines.slice(start, end < 0 ? undefined : end).join('\n')
  const match = /CurrentConfiguration=\{[^[]*\[([^\]]*)\]\s+(ld(?:rtl|ltr))/.exec(record)
  if (!match) return undefined
  return { locales: match[1].split(','), rtl: match[2] === 'ldrtl' }
}

/** The resumed MainActivity's token from `dumpsys activity top -a`. */
export function activityToken(dumpsys, component) {
  const pattern = new RegExp(
    `ACTIVITY ${component.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} ([0-9a-f]+) pid=(\\d+)`,
    'g'
  )
  const matches = [...String(dumpsys).matchAll(pattern)]
  if (matches.length !== 1) return undefined
  return matches[0][1]
}

/**
 * MainActivity onCreate calls in the Android event log. The platform logs
 * `wm_on_create_called: [token,<fully qualified class>,<reason>,<ms>]`, the class from
 * getComponentName().getClassName(), so a match is on that field, never on the flattened
 * `package/.Activity` component (Codex R4-05). The count is `undefined` when the log is
 * unavailable or its ring buffer is full enough to have dropped entries, which the caller must
 * not read as zero. `bufferStats` is `adb logcat -b events -g` output.
 */
export function countOnCreate(eventLog, className, bufferStats) {
  if (typeof eventLog !== 'string' || typeof bufferStats !== 'string') return undefined
  const ring =
    /ring buffer is (\d+(?:\.\d+)?) ?([KMG]i?B)? .*?\((\d+(?:\.\d+)?) ?([KMG]i?B)? consumed/.exec(
      bufferStats
    )
  if (!ring) return undefined
  const bytes = (value, unit) =>
    Number(value) * ({ KiB: 1024, KB: 1024, MiB: 1048576, MB: 1048576 }[unit] ?? 1)
  if (bytes(ring[3], ring[4]) >= 0.9 * bytes(ring[1], ring[2])) return undefined
  let count = 0
  for (const line of eventLog.split('\n')) {
    const match = /wm_on_create_called: \[([^\]]*)\]/.exec(line)
    if (match && match[1].split(',').map((field) => field.trim())[1] === className)
      count += 1
  }
  return count
}

function edges(node) {
  const match =
    /^\[(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)\]\[(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)\]/.exec(
      String(node.bounds)
    )
  return match ? [Number(match[2]), Number(match[4])] : [0, 0]
}
const top = (node) => edges(node)[0]

const identityOf = (node) => JSON.stringify([node.id ?? '', node.text])

const median = (values) =>
  [...values].sort((x, y) => x - y)[Math.floor(values.length / 2)]

/**
 * The step for two pages that share no moving text (a page of only a tall image): the median
 * of every step measured in this stitch, since every drag is the same length, or the drag's own
 * length when none was measured.
 */
function fallbackStep(steps, expectedShift) {
  if (steps.length) return median(steps)
  if (expectedShift > 0) return expectedShift
  throw new Error('live_font_scroll_pages_disjoint')
}

const SYSTEM_UI = /^com\.android\.systemui:/
/** A probe record as a stitch node: its text and its viewRect as bounds. */
const asNode = (record) => {
  const [left, top, right, bottom] = record.viewRect
  return { id: '', text: record.text, bounds: `[${left},${top}][${right},${bottom}]` }
}
/** How far a measured shift may sit from the drag's own length and still count: 10 percent. */
const SHIFT_SPREAD = 0.1

/**
 * The shifts from page `a` to page `b` of the moving identities shown once on both (Android
 * 6c85bbb4 Community): never a system UI node (the status-bar clock changes on its own) and
 * only a node of the same height on both pages (the hierarchy clamps a box the viewport cuts,
 * so its top moves less).
 */
function anchorShifts(a, b, { tolerance }) {
  const height = (node) => edges(node)[1] - edges(node)[0]
  return [...a.keys()]
    .filter((key) => b.has(key) && !SYSTEM_UI.test(a.get(key).id ?? ''))
    .filter((key) => Math.abs(height(a.get(key)) - height(b.get(key))) <= tolerance)
    .map((key) => ({ text: a.get(key).text, shift: top(a.get(key)) - top(b.get(key)) }))
}

/**
 * Given the drag's length, only a shift within SHIFT_SPREAD of it measures the drag truly: an
 * id-less text each card repeats, such as "Comments", pairs with another card's copy.
 */
const measuresDrag = (shift, expectedShift) =>
  !(expectedShift > 0) || Math.abs(shift - expectedShift) <= SHIFT_SPREAD * expectedShift

/**
 * How far a shift read off whole-unit bounds may sit from the true one: the hierarchy rounds
 * each edge of a fractional layout (iOS points) to a whole unit, so the difference of two edges
 * is off by under one unit. Android's whole pixels are exact, and a text placed twice moves by a
 * line or more, far beyond it.
 */
const WHOLE_UNIT = 1

/**
 * The step of the drag that reaches the bottom when no anchor measured a whole drag (r48
 * P2-1, r49 P2-4): that drag moves only the travel left. Its anchors are the shifts a drag can
 * make, above `tolerance` (a fixed node, such as a sticky chip's record, shifts by 0) and at
 * most a whole drag (a repeated text paired with a lower copy shifts backwards). With none, the
 * drag either barely moved (settledStep) or shares no moving text, and the step stays
 * unmeasured (null). The step is the median of
 * the exact anchors (probe records), or of every anchor when none is exact. Anchors that do not
 * all sit within SHIFT_SPREAD of it, plus their own `rounding` (WHOLE_UNIT for a hierarchy
 * anchor, iOS run 43773613293 Settings: records 5.4, the same cards' nodes 5 and 6), fail as
 * live_font_scroll_short_drag_ambiguous, since any one step would place some text twice; agreeing
 * anchors of fewer than two texts fail as live_font_scroll_short_drag_unconfirmed, since one
 * repeated label can pair with another copy by chance.
 */
function shortFinalStep(entries, { tolerance, expectedShift, moved }) {
  const anchors = entries.filter(
    ({ shift }) => shift > tolerance && shift <= (1 + SHIFT_SPREAD) * expectedShift
  )
  if (!anchors.length) return settledStep(entries, { tolerance, moved })
  const shifts = anchors.map(({ shift }) => shift)
  const exact = anchors.filter(({ rounding }) => rounding === 0)
  const step = median((exact.length ? exact : anchors).map(({ shift }) => shift))
  if (
    !anchors.every(
      ({ shift, rounding = 0 }) =>
        Math.abs(shift - step) <= SHIFT_SPREAD * step + rounding
    )
  )
    throw new Error(
      `live_font_scroll_short_drag_ambiguous: final drag anchors ${shifts.join(', ')} px disagree`
    )
  const texts = new Set(anchors.map(({ text }) => text))
  if (texts.size < 2)
    throw new Error(
      `live_font_scroll_short_drag_unconfirmed: final drag of ${step} px measured by ${texts.size} text`
    )
  return step
}

/**
 * The step of a drag that reaches the bottom by under `tolerance` (iOS dispatch 43852018196,
 * Settings: the last drag moved under a point): every anchor stayed within the tolerance, so the
 * step is the median of the anchors an earlier drag `moved`, from the exact ones when there are
 * any. A text no drag moved may be fixed on screen (a sticky chip's record, which nothing marks
 * fixed on two pages; CodeRabbit on PR 242), so it confirms nothing. Fewer than two moved texts,
 * or an anchor that moved farther, leave the step unmeasured: null.
 */
function settledStep(entries, { tolerance, moved }) {
  if (!entries.every(({ shift }) => Math.abs(shift) <= tolerance)) return null
  const confirmed = entries.filter(({ text }) => moved.has(text))
  if (new Set(confirmed.map(({ text }) => text)).size < 2) return null
  const exact = confirmed.filter(({ rounding }) => rounding === 0)
  return median((exact.length ? exact : confirmed).map(({ shift }) => shift))
}

/**
 * The step of each drag, by its index: the median of the shifts that measure it (`measured`),
 * else, for the last drag of a scroll-through the capture records reached the bottom
 * (`reachedBottom`, scrollPages: the next drag showed the same page), shortFinalStep over its
 * `anchors`, else fallbackStep (r49 P2-4: a last page not known to be the bottom is never short).
 */
function dragSteps(measured, anchors, { tolerance, expectedShift, reachedBottom }) {
  const last = measured.length - 1
  // The texts an earlier drag moved by its whole length: moving content, never a sticky record.
  const moved = new Set(
    anchors
      .slice(0, Math.max(last, 0))
      .flatMap((list) =>
        list.filter(
          ({ shift }) => shift > tolerance && measuresDrag(shift, expectedShift)
        )
      )
      .map(({ text }) => text)
  )
  const short =
    reachedBottom === true && expectedShift > 0 && last >= 0 && !measured[last].length
      ? shortFinalStep(anchors[last], { tolerance, expectedShift, moved })
      : null
  const steps = measured.filter((shifts) => shifts.length).map(median)
  return (at) => {
    if (measured[at].length) return median(measured[at])
    if (at === last && short !== null) return short
    return fallbackStep(steps, expectedShift)
  }
}

/**
 * The identities shown once on, and at one place across, every page but the last (r49 P2-4):
 * fixed chrome,
 * whatever they do on the last page (a sticky header that jitters 6 px there). Only a list of
 * three pages or more has two earlier pages to show it, since every drag moves the content.
 */
function stillBeforeLast(list, tolerance) {
  if (list.length < 3) return new Set()
  const earlier = list.slice(0, -1)
  return new Set(
    list[0]
      .filter((node) =>
        earlier.every((page) => {
          // Shown once on the page, so a repeated label's other copy never stands for it.
          const copies = page.filter((other) => identityOf(other) === identityOf(node))
          return copies.length === 1 && Math.abs(top(copies[0]) - top(node)) <= tolerance
        })
      )
      .map(identityOf)
  )
}

/**
 * Joins scrolled pages into one text multiset. A node at the same identity and position on
 * every page is fixed chrome (tab bar, sticky header) and counts once. Each page is offset from
 * the previous one by the median shift of the moving identities that appear exactly once on
 * both pages; a node whose identity and shifted top or bottom match one already taken is the
 * same node seen again. Either edge counts because the hierarchy clips a node cut by the
 * viewport, so a node half off screen keeps only its visible edge. Only shifts that measure the
 * drag truly count (measuresDrag); the drag that reaches the bottom may be shorter
 * (shortFinalStep); pages that share none take the step from fallbackStep.
 */
export function stitchPages(pages, options = {}) {
  return stitchPlaces(pages, options).taken.map(({ key }) => key)
}

/**
 * The stitch behind stitchPages, with where each page node went (F-00i, every page probed):
 * `taken` is the stitched text in order (page 0's own text first, then each later page's new
 * text), `offsets` each page's shift from page 0, and `places[p][i]` the index in `taken` of
 * node i of page p. A chrome node on a later page takes the place of its page 0 copy; a volatile
 * node, or a chrome node page 0 does not show, has none (-1). Given the drag's length, each
 * page's probe `records` (their viewRect, which the probe never cuts to the window) measure
 * the step beside the nodes: a card whose every hierarchy box the viewport clamps still moves
 * its records by the true step (Android 6c85bbb4 Community before 1.0, pages 4 to 5: 837 px
 * where the drags before were 847).
 */
export function stitchPlaces(
  pages,
  { tolerance = 4, expectedShift, records, reachedBottom = false } = {}
) {
  if (!pages.length) return { taken: [], offsets: [], places: [] }
  const at = (page, node) =>
    page.some(
      (other) =>
        identityOf(other) === identityOf(node) &&
        Math.abs(top(other) - top(node)) <= tolerance
    )
  const still = stillBeforeLast(pages, tolerance)
  // On the last page a still identity is chrome in one node only, the one nearest its still
  // place (CodeRabbit on PR 230): another node of that text there is new content.
  const last = pages.at(-1)
  const stillOnLast = new Set(
    [...still].flatMap((identity) => {
      const place = top(pages[0].find((node) => identityOf(node) === identity))
      const nearest = last
        .filter((node) => identityOf(node) === identity)
        .sort((a, b) => Math.abs(top(a) - place) - Math.abs(top(b) - place))[0]
      return nearest ? [nearest] : []
    })
  )
  const heldStill = (node) =>
    still.has(identityOf(node)) && (!last.includes(node) || stillOnLast.has(node))
  const chrome = (node) =>
    pages.length > 1 && (heldStill(node) || pages.every((page) => at(page, node)))
  // A chrome node's page 0 copy: the same identity, nearest top (chrome held still before the
  // last page may stand elsewhere on it); -1 when page 0 shows none there.
  const firstCopy = (node) => {
    const copies = pages[0]
      .map((first, index) => ({ first, index }))
      .filter(({ first }) => identityOf(first) === identityOf(node))
      .sort(
        (a, b) => Math.abs(top(a.first) - top(node)) - Math.abs(top(b.first) - top(node))
      )
    if (!copies.length) return -1
    const near = Math.abs(top(copies[0].first) - top(node)) <= tolerance
    return near || heldStill(node) ? copies[0].index : -1
  }
  const taken = []
  const places = [
    pages[0].map((node) => {
      if (node.volatile) return -1
      const [y, bottom] = edges(node)
      taken.push({ key: identityOf(node), y, bottom })
      return taken.length - 1
    }),
  ]
  const once = (page, fixed) => {
    const counts = new Map()
    for (const node of page)
      counts.set(identityOf(node), (counts.get(identityOf(node)) ?? 0) + 1)
    return new Map(
      page
        .filter((node) => counts.get(identityOf(node)) === 1 && !fixed(node))
        .map((node) => [identityOf(node), node])
    )
  }
  const shifts = (list, fixed) =>
    list
      .slice(1)
      .map((page, at) =>
        anchorShifts(once(list[at], fixed), once(page, fixed), { tolerance })
      )
  const recordPages =
    expectedShift > 0 && Array.isArray(records) && records.length === pages.length
      ? records.map((list) =>
          (list ?? []).filter((record) => record.text !== '').map(asNode)
        )
      : null
  // A record fixed on screen (a sticky chip) shifts by 0, never within SHIFT_SPREAD of a drag;
  // one fixed on every page but the last is chrome there too.
  const stillRecords = recordPages ? stillBeforeLast(recordPages, tolerance) : new Set()
  const byRecords = recordPages
    ? shifts(recordPages, (node) => stillRecords.has(identityOf(node)))
    : []
  // Every page's measured shifts first, so a page that shares no moving text takes the median
  // of all measured steps, the later ones too.
  // A hierarchy anchor's shift is read off whole-unit bounds (one unit of rounding), a record's
  // off the probe's exact rects (none).
  const anchors = shifts(pages, chrome).map((own, at) => [
    ...own.map((anchor) => ({ ...anchor, rounding: WHOLE_UNIT })),
    ...(byRecords[at] ?? []).map((anchor) => ({ ...anchor, rounding: 0 })),
  ])
  const measured = anchors.map((list) =>
    list.map(({ shift }) => shift).filter((shift) => measuresDrag(shift, expectedShift))
  )
  const stepOf = dragSteps(measured, anchors, { tolerance, expectedShift, reachedBottom })
  const offsets = [0]
  let offset = 0
  for (let index = 1; index < pages.length; index += 1) {
    offset += stepOf(index - 1)
    offsets.push(offset)
    const place = []
    places.push(place)
    for (const node of pages[index]) {
      place.push(-1)
      if (node.volatile) continue
      if (chrome(node)) {
        place[place.length - 1] = firstCopy(node)
        if (place.at(-1) >= 0) place[place.length - 1] = places[0][place.at(-1)]
        continue
      }
      const key = identityOf(node)
      const [y, bottom] = edges(node).map((edge) => edge + offset)
      // The same text whose box shares an edge with, or overlaps, one already taken is that node
      // again: a viewport edge or a sticky header clips a tall text differently on each page,
      // so the taken box grows to everything any page has shown of it.
      const seen = taken.find(
        (entry) =>
          entry.key === key &&
          (Math.abs(entry.y - y) <= tolerance ||
            Math.abs(entry.bottom - bottom) <= tolerance ||
            (y < entry.bottom - tolerance && bottom > entry.y + tolerance))
      )
      if (seen) {
        seen.y = Math.min(seen.y, y)
        seen.bottom = Math.max(seen.bottom, bottom)
        place[place.length - 1] = taken.indexOf(seen)
      } else {
        taken.push({ key, y, bottom })
        place[place.length - 1] = taken.length - 1
      }
    }
  }
  return { taken, offsets, places }
}

/**
 * Two hierarchies show the same layout when their app text nodes and bounds are identical.
 * System UI (the status-bar clock) is ignored, since it changes on its own.
 */
export function sameLayout(a, b) {
  const shape = (nodes) =>
    JSON.stringify(
      nodes
        .filter((node) => !/^com\.android\.systemui:/.test(node.id ?? ''))
        .map((node) => [node.id, node.text, node.bounds])
    )
  return shape(a) === shape(b)
}

/** iOS content-size categories and the multiplier React Native applies to text for each. */
export const IOS_CONTENT_SIZES = {
  'extra-small': 0.823,
  small: 0.882,
  medium: 0.941,
  large: 1,
  'extra-large': 1.118,
  'extra-extra-large': 1.235,
  'extra-extra-extra-large': 1.353,
  'accessibility-medium': 1.786,
  'accessibility-large': 2.143,
  'accessibility-extra-large': 2.643,
  'accessibility-extra-extra-large': 3.143,
  'accessibility-extra-extra-extra-large': 3.571,
}

const near = (a, b) => Math.abs(Number(a) - Number(b)) <= 0.01

function assertCaptureScale(capture, platform) {
  const os =
    platform === 'ios' ? IOS_CONTENT_SIZES[capture.osScale] : Number(capture.osScale)
  if (!near(os, capture.fontScale))
    throw new Error(`live_font_provenance_os_scale:${capture.stage}`)
  if (!near(capture.jsFontScale, capture.fontScale))
    throw new Error(`live_font_provenance_js_scale:${capture.stage}`)
}

function assertColdIdentity(platform, live, cold, coldUpdated) {
  const coldPid = String(cold.pid)
  if (
    !/^[1-9]\d*$/.test(coldPid) ||
    live.some((capture) => String(capture.pid) === coldPid)
  )
    throw new Error('live_font_provenance_cold_pid')
  if (coldUpdated && String(coldUpdated.pid) !== coldPid)
    throw new Error('live_font_provenance_cold_pid_changed')
  if (platform !== 'ios') return
  for (const field of ['scene', 'window']) {
    const value = cold.identity?.[field]
    if (!value || live.some((capture) => capture.identity?.[field] === value))
      throw new Error(`live_font_provenance_cold_${field}`)
    if (coldUpdated && coldUpdated.identity?.[field] !== value)
      throw new Error(`live_font_provenance_cold_${field}_changed`)
  }
}

/**
 * The continuity and provenance of a live change, checked before the oracle judges it (R2-05,
 * R2-03). `before`, `immediate` and `settled` must come from one launch and `cold` from
 * another, so a cold capture relabeled as a live stage is refused. The OS setting and the
 * scale JavaScript reports must both match the declared scale at each end, so a scale change
 * the app never received cannot pass.
 */
export function assertLiveProvenance({
  before,
  immediate,
  settled,
  cold,
  updated,
  coldUpdated,
  platform,
}) {
  const live = { before, immediate, settled, ...(updated && { updated }) }
  const fresh = { cold, ...(coldUpdated && { coldUpdated }) }
  for (const [name, capture] of Object.entries({ ...live, ...fresh })) {
    const stage = name === 'coldUpdated' ? 'cold' : name
    if (capture?.stage !== stage) throw new Error(`live_font_provenance_stage:${name}`)
  }
  const launches = Object.values(live).map((capture) => capture.launch)
  if (launches.some((launch) => launch == null) || new Set(launches).size !== 1)
    throw new Error('live_font_provenance_launch_changed')
  if (cold.launch == null || cold.launch === before.launch)
    throw new Error('live_font_provenance_cold_is_live')
  if (coldUpdated && coldUpdated.launch !== cold.launch)
    throw new Error('live_font_provenance_cold_launch_changed')
  assertColdIdentity(platform, Object.values(live), cold, coldUpdated)
  for (const capture of [
    before,
    settled,
    cold,
    ...(updated ? [updated] : []),
    ...(coldUpdated ? [coldUpdated] : []),
  ])
    assertCaptureScale(capture, platform)
  return { launch: before.launch, coldLaunch: cold.launch }
}

/**
 * The configuration the app reports through its test-build marker:
 * `live-font-env-<scope>~<react native>~<scheme>~<ltr|rtl>~<density>~<language>`.
 */
export function parseEnvironment(id) {
  const [, reactNativeVersion, scheme, direction, density, language] =
    String(id).split('~')
  if (!language) return undefined
  return { reactNativeVersion, scheme, direction, density: Number(density), language }
}

/** The installed app's configuration from a flattened hierarchy, or an empty reading. */
export function readEnvironment(flat) {
  return flat.environment ?? {}
}

/**
 * The window's bounds. Maestro's root node carries none, so this is the largest node anchored
 * at the window's origin: the full-screen root view on Android, the application element on iOS,
 * whose subtree also lists content scrolled off screen. Without one, the union of every node.
 */
export function windowBounds(tree) {
  let union
  let window
  const walk = (node) => {
    const match = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(
      node?.attributes?.bounds ?? ''
    )
    const box = match?.slice(1).map(Number)
    // An empty box (iOS lists the status bar's container at [0,0][0,0]) is no window.
    if (box && box[2] > box[0] && box[3] > box[1]) {
      const [l, t, r, b] = box
      union = union
        ? [
            Math.min(union[0], l),
            Math.min(union[1], t),
            Math.max(union[2], r),
            Math.max(union[3], b),
          ]
        : [l, t, r, b]
      const area = (box) => (box[2] - box[0]) * (box[3] - box[1])
      if (l === 0 && t === 0 && (!window || area([l, t, r, b]) > area(window)))
        window = [l, t, r, b]
    }
    for (const child of node?.children ?? []) walk(child)
  }
  walk(tree)
  const found = window ?? union
  return found ? `[${found[0]},${found[1]}][${found[2]},${found[3]}]` : undefined
}

/**
 * The same layout up to one vertical shift of at most `maxShift` for the scrolled app nodes,
 * with fixed chrome unmoved. Returning
 * to the top of a scroll view on Android can leave the content a few pixels off after the
 * stretch overscroll, with nothing else changed.
 */
export function sameLayoutShifted(a, b, maxShift = 12) {
  const app = (nodes) =>
    nodes.filter((node) => !/^com\.android\.systemui:/.test(node.id ?? ''))
  const [left, right] = [app(a), app(b)]
  if (left.length !== right.length || !left.length) return false
  const box = (node) =>
    /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(node.bounds)?.slice(1).map(Number)
  let shift
  for (let index = 0; index < left.length; index += 1) {
    const [x, y] = [left[index], right[index]]
    if (x.id !== y.id || x.text !== y.text) return false
    const [p, q] = [box(x), box(y)]
    if (!p || !q || p[0] !== q[0] || p[2] !== q[2]) return false
    // Fixed chrome (header, chips, tab bar) does not move; scrolled content moves together.
    const top = q[1] - p[1]
    if (top === 0) continue
    shift ??= top
    if (top !== shift) return false
  }
  return shift === undefined || Math.abs(shift) <= maxShift
}

/**
 * Why the screen did not come back to the capture after the scroll-through. When a text the
 * capture shows changed height, the scroll made the screen measure its text again: the settled
 * capture was stale until an interaction (a relayout on scroll). Otherwise the content only
 * moved: the scroll position was lost.
 */
export function restoreFailure(captured, after, tolerance = 2) {
  const heights = new Map()
  for (const node of captured) {
    const [y, bottom] = edges(node)
    heights.set(identityOf(node), bottom - y)
  }
  const relaid = after.some((node) => {
    const before = heights.get(identityOf(node))
    const [y, bottom] = edges(node)
    return before !== undefined && Math.abs(bottom - y - before) > tolerance
  })
  return relaid ? 'live_font_relayout_on_scroll' : 'live_font_scroll_not_restored'
}

/**
 * The device timezone of the approved residual runs (Android release and debug, 2026-11-13).
 * Their reports record none; the status bar clock in their captures matches the host's Central
 * time stamps (7:41 at 19:41 CST, 9:23 at 21:24 CST), so the emulator ran on America/Chicago.
 */
export const LIVE_FONT_TIMEZONE = 'America/Chicago'

function timezoneFailure(detail) {
  const error = new Error(`live_font_timezone_pin_failed:${detail}`)
  error.code = 'live_font_timezone_pin_failed'
  return error
}

/**
 * The device timezone a run captures in, set before its first capture (TEA, 2026-11-13: an
 * approved residual's stale keys hold time labels, so they are exact only in one timezone).
 * Android pins `requested` (default LIVE_FONT_TIMEZONE) with `cmd alarm set-timezone` and reads
 * `persist.sys.timezone` back; `adb(...args)` runs one adb command on the device and returns its
 * stdout. `previous` is the timezone to put back when the run ends. `onPrevious(previous)` hears it
 * as soon as it is read, before the device is changed, so a pin that fails after the change (a
 * readback that differs, an adb failure) still leaves the caller what to restore. An iOS
 * simulator follows the host, so the run records `hostTimezone`, and a `requested` timezone other
 * than the host's fails since nothing can pin it.
 */
export function runTimezone({
  platform,
  requested,
  hostTimezone,
  adb,
  onPrevious = () => undefined,
}) {
  if (platform === 'ios') {
    if (!hostTimezone) throw timezoneFailure('host timezone unknown')
    if (requested && requested !== hostTimezone)
      throw timezoneFailure(
        `${requested} requested, the simulator follows the host's ${hostTimezone}`
      )
    return { timezone: hostTimezone }
  }
  const timezone = requested || LIVE_FONT_TIMEZONE
  let previous
  let read
  try {
    previous = adb('shell', 'getprop', 'persist.sys.timezone').trim()
    onPrevious(previous)
    adb('shell', 'cmd', 'alarm', 'set-timezone', timezone)
    read = adb('shell', 'getprop', 'persist.sys.timezone').trim()
  } catch (error) {
    throw timezoneFailure(`${timezone}: ${error.message}`)
  }
  if (read !== timezone)
    throw timezoneFailure(`${timezone} set, ${read || 'nothing'} read`)
  return { timezone, previous }
}

/**
 * Keep the percentage exact across the supported status-bar arithmetic. Run 43962043900
 * observed 56% after setting 57%; the iOS 18.5 Settings leg in run 46400033417
 * observed 0% after setting 1%, with both bar counts matching. A Float-stored fraction
 * displayed using Double arithmetic reproduces the latter result.
 */
const BATTERY_LEVELS = Array.from({ length: 99 }, (_, index) => index + 1).filter(
  (level) => {
    const fraction = level / 100
    const floatFraction = Math.fround(fraction)
    return (
      Math.floor(fraction * 100) === level &&
      Math.floor(floatFraction * 100) === level &&
      Math.floor(Math.fround(floatFraction * 100)) === level
    )
  }
)

/**
 * A status bar the proof sets on the simulator under test (`xcrun simctl status_bar override`),
 * derived from its UDID: a battery level from BATTERY_LEVELS, 0 to 4 cellular bars, 0 to 2 Wi-Fi bars, so an
 * unmarked simulator (100%, three Wi-Fi bars) never matches. Maestro 2.8 serves `hierarchy` for
 * every iOS simulator through the one port 22087, so with a driver already up for another
 * booted simulator a read returns that simulator's screen; the status bar names the device.
 */
export function deviceFingerprint(udid) {
  let hash = 2166136261
  for (const character of String(udid)) {
    hash ^= character.charCodeAt(0)
    hash = Math.imul(hash, 16777619) >>> 0
  }
  return {
    battery: BATTERY_LEVELS[hash % BATTERY_LEVELS.length],
    cellular: Math.floor(hash / 99) % 5,
    wifi: Math.floor(hash / 495) % 3,
  }
}

function statusTexts(tree) {
  const texts = []
  const walk = (node) => {
    const attrs = attributes(node)
    for (const value of [
      attrs.accessibilityText,
      attrs.text,
      attrs.value,
      attrs['resource-id'],
    ])
      if (value) texts.push(String(value))
    for (const child of node?.children ?? []) walk(child)
  }
  // The status bar is the root's window with empty bounds (see flattenHierarchy).
  for (const child of tree?.children ?? [])
    if (/^\[0,0\]\[0,0\]$/.test(attributes(child).bounds ?? '[0,0][0,0]')) walk(child)
  return texts
}

/**
 * Fails closed on a hierarchy that came from another device or another build: on iOS the status
 * bar must carry the device's fingerprint, and on both platforms an environment marker must name
 * the React Native version the run read from the installed build.
 */
export function assertHierarchySource(
  tree,
  { platform, fingerprint, reactNativeVersion }
) {
  if (platform === 'ios' && fingerprint) {
    const texts = statusTexts(tree)
    // Each number stands on its own: 5% must not match 85% on another simulator.
    const expected = [
      `${fingerprint.battery}% battery power`,
      `${fingerprint.cellular} of 4 bars`,
      `${fingerprint.wifi} of 3 Wi-Fi bars`,
    ]
    // The parts hold only digits, letters, spaces, % and -, none of them special in a pattern.
    const whole = (part) => new RegExp(`(^|\\D)${part}`)
    const missing = expected.filter(
      (part) => !texts.some((text) => whole(part).test(text))
    )
    if (missing.length)
      throw new Error(
        `live_font_hierarchy_wrong_device:${missing.join('|')} seen ${JSON.stringify(texts)}`
      )
  }
  if (reactNativeVersion) {
    // A dump without the environment marker cannot show the build, and on Android this is the
    // only source check, so it fails closed.
    const seen = flattenHierarchy(tree, { platform }).environment?.reactNativeVersion
    if (seen !== reactNativeVersion)
      throw new Error(`live_font_hierarchy_wrong_build:${seen ?? 'missing'}`)
  }
}

/** The source failure a fresh read can clear: a window change between mounts drops the marker. */
const REREAD = /^live_font_hierarchy_wrong_build:missing$/

/**
 * Reads a hierarchy and checks its source (assertHierarchySource), reading again up to
 * `attempts` times only when the environment marker is missing, which a window change between
 * mounts causes. Another device or build fails at once. `onRetry` hears each failure read again.
 */
export function readCheckedHierarchy({ read, check, attempts = 3, onRetry }) {
  for (let attempt = 1; ; attempt += 1) {
    const tree = read()
    try {
      check(tree)
      return tree
    } catch (error) {
      if (attempt >= attempts || !REREAD.test(error.message)) throw error
      onRetry?.(error)
    }
  }
}

/**
 * Waits for two identical hierarchies at least `stableMs` apart, within `timeoutMs`, then takes
 * the capture. `read` returns a flattened hierarchy ({ nodes, markers }); every read feeds the
 * mount tracker, so a scope one dump of a before settle drops (iOS loses a 1x1 marker view now
 * and then) is still reread for when `capture` is taken. Throws `deadlineError` when the screen
 * never settles.
 */
export async function settleCapture({
  read,
  capture,
  mounts,
  stage,
  pause,
  now,
  deadlineError,
  timeoutMs = 60_000,
  stableMs = 1000,
  intervalMs = 500,
}) {
  const nodes = () => {
    const flat = read()
    mounts.captured(stage, flat.markers)
    return flat.nodes
  }
  const deadline = now() + timeoutMs
  let previous = nodes()
  let since = now()
  while (now() < deadline) {
    await pause(intervalMs)
    const current = nodes()
    if (!sameLayout(current, previous)) {
      previous = current
      since = now()
    } else if (now() - since >= stableMs) return capture()
  }
  throw new Error(deadlineError)
}
