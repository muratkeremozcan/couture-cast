// Story CC-9.1: picks looks from the member's own closet. Rules decide every piece; the request
// only supplies constraints. A constraint the closet cannot meet comes back as an issue.
import type { ComfortRange } from '../comfort-rules'
import { colorFamilyFromHex, type GarmentColorFamily } from '../garment-color'
import { SAMPLE_CATALOG } from '../sample-wardrobe/catalog'
import type { GarmentSubtype } from '../sample-wardrobe/garment-subtypes'
import {
  buildSampleContext,
  DEFAULT_SAMPLE_COMFORT,
  garmentSuitsRange,
  sampleSwapCandidates,
  type SampleContext,
  type SampleWeather,
} from '../sample-wardrobe/selector'
import { isStylePieceTagged } from '../sample-wardrobe/style-one-piece'
import type {
  SampleGarment,
  SampleGarmentCategory,
  SampleGarmentMaterial,
} from '../sample-wardrobe/types'
import type { ClosetForecast } from './forecast'
import {
  CLOSET_WEATHER,
  closetClearedKey,
  closetTermKey,
  type ClosetConstraints,
  type ClosetTerm,
  type ClosetWeatherKey,
} from './request'
import { closetGarmentRule, type ClosetGarmentWord } from './vocabulary'

const MAX_LOOKS = 3
/** Pieces weighed per slot. Four slots stay under 1,300 combinations. */
const MAX_PER_SLOT = 6

export const CLOSET_SLOT_ORDER = [
  'outerwear',
  'top',
  'dress',
  'bottom',
  'shoes',
  'accessory',
] as const satisfies readonly SampleGarmentCategory[]

/** A wearable outfit: shoes with a dress, or shoes with a top and a bottom. */
export function isCompleteClosetOutfit(
  categories: ReadonlySet<SampleGarmentCategory>
): boolean {
  const separates = [categories.has('top'), categories.has('bottom')]
  return (
    categories.has('shoes') &&
    (categories.has('dress') ? !separates.includes(true) : !separates.includes(false))
  )
}

export type ClosetPhoto = { url: string; expiresAt: string }

export type ClosetInventoryItem = {
  id: string
  status: string
  retentionStatus: string
  category: SampleGarmentCategory | null
  comfortRange: ComfortRange | null
  subtype?: GarmentSubtype | null
  material?: SampleGarmentMaterial | null
  colorFamily?: GarmentColorFamily | null
  imageAccess: ClosetPhoto | null
}

export type ClosetOwnedPiece = {
  kind: 'garment'
  id: string
  category: SampleGarmentCategory
  comfortRange: ComfortRange
  subtype: GarmentSubtype | null
  material: SampleGarmentMaterial | null
  colorFamily: GarmentColorFamily | null
  photo: ClosetPhoto | null
}
export type ClosetCatalogPiece = {
  kind: 'catalog'
  id: string
  category: SampleGarmentCategory
  garment: SampleGarment
}
export type ClosetPiece = ClosetOwnedPiece | ClosetCatalogPiece

export type ClosetLookReason = 'requested' | 'preferred' | 'weather' | 'closet'

export type ClosetLook = {
  /** Stable for the same pieces in the same order. */
  key: string
  pieces: readonly ClosetPiece[]
  /** Slots the request pinned. They cannot be swapped. */
  pinned: readonly SampleGarmentCategory[]
  missing: readonly SampleGarmentCategory[]
  reason: ClosetLookReason
}

export type ClosetIssue =
  /** Several pieces may be the one requested, or tags cannot confirm the only one. */
  | { kind: 'choose'; term: ClosetTerm; candidates: readonly ClosetOwnedPiece[] }
  | { kind: 'not-owned'; term: ClosetTerm }
  | { kind: 'contradiction'; term: ClosetTerm; excluded: ClosetTerm }
  | { kind: 'same-slot'; terms: readonly ClosetTerm[] }
  | { kind: 'weather-conflict'; term: ClosetTerm; reason: 'comfort' | 'protection' }
  | { kind: 'not-understood' }
  | { kind: 'empty-closet' }

export type ClosetNotice =
  | { kind: 'forecast-unavailable' }
  | { kind: 'forecast-differs' }
  | { kind: 'held-out'; term: ClosetTerm; pieces: readonly ClosetOwnedPiece[] }
  | { kind: 'layer-unconfirmed' }
  /** The member's own exclusions empty a slot every look needs. */
  | {
      kind: 'slot-excluded'
      category: SampleGarmentCategory
      terms: readonly ClosetTerm[]
    }

export type ClosetWeatherUsed =
  | { source: 'forecast'; forecast: ClosetForecast }
  | { source: 'example'; key: ClosetWeatherKey }
  | { source: 'none' }

export type ClosetStyleResult = {
  state: 'ready' | 'partial' | 'blocked'
  weather: ClosetWeatherUsed
  /** Questions the member must settle before any look shows. */
  issues: readonly ClosetIssue[]
  notices: readonly ClosetNotice[]
  looks: readonly ClosetLook[]
}

type Match = 'yes' | 'maybe' | 'no'

function ownedPieces(
  inventory: readonly ClosetInventoryItem[],
  now: number
): ClosetOwnedPiece[] {
  return inventory.flatMap((item) => {
    if (!isStylePieceTagged(item)) return []
    const photo = item.imageAccess
    return [
      {
        kind: 'garment' as const,
        id: item.id,
        category: item.category,
        comfortRange: item.comfortRange,
        subtype: item.subtype ?? null,
        material: (item as ClosetInventoryItem).material ?? null,
        colorFamily: (item as ClosetInventoryItem).colorFamily ?? null,
        photo: photo && Date.parse(photo.expiresAt) > now ? photo : null,
      },
    ]
  })
}

function tagMatch<T>(wanted: T | undefined, tag: T | null): Match {
  if (wanted === undefined || wanted === tag) return 'yes'
  return tag === null ? 'maybe' : 'no'
}

function weakest(matches: readonly Match[]): Match {
  if (matches.includes('no')) return 'no'
  return matches.includes('maybe') ? 'maybe' : 'yes'
}

function garmentMatch(term: ClosetTerm, piece: ClosetOwnedPiece): Match {
  if (!term.garment) return 'yes'
  const rule = closetGarmentRule(term.garment)
  if (rule.category !== piece.category) return 'no'
  if (rule.confirmedBy === 'category') return 'yes'
  if (piece.subtype) return rule.confirmedBy.includes(piece.subtype) ? 'yes' : 'no'
  return rule.material && piece.material && rule.material !== piece.material
    ? 'no'
    : 'maybe'
}

/** How far the closet's tags confirm that `piece` is what `term` names. */
export function matchClosetTerm(term: ClosetTerm, piece: ClosetOwnedPiece): Match {
  return weakest([
    garmentMatch(term, piece),
    tagMatch(term.color, piece.colorFamily),
    tagMatch(term.material, piece.material),
  ])
}

function matchesCatalogPiece(term: ClosetTerm, garment: SampleGarment): boolean {
  if (term.garment) {
    const rule = closetGarmentRule(term.garment)
    if (rule.category !== garment.category) return false
    if (rule.art !== 'category' && !rule.art.includes(garment.art.key)) return false
  }
  return (
    (!term.color || colorFamilyFromHex(garment.art.primary) === term.color) &&
    (!term.material || !garment.material || garment.material === term.material)
  )
}

const SAMPLE_INPUT = {
  weather: 'mild-dry',
  collection: 'all',
  comfort: DEFAULT_SAMPLE_COMFORT,
} as const

function contextFor(weather: ClosetWeatherUsed): SampleContext | null {
  if (weather.source === 'none') return null
  const conditions: SampleWeather =
    weather.source === 'forecast' ? weather.forecast : CLOSET_WEATHER[weather.key]
  return buildSampleContext(SAMPLE_INPUT, conditions)
}

export function closetWeatherUsed(
  { weather, statedWeather }: ClosetConstraints,
  forecast: ClosetForecast | null
): ClosetWeatherUsed {
  if (weather === 'unchecked') return { source: 'none' }
  if (weather !== 'forecast') return { source: 'example', key: weather }
  if (forecast) return { source: 'forecast', forecast }
  return statedWeather ? { source: 'example', key: statedWeather } : { source: 'none' }
}

/** Owned tags cannot establish wind or rain protection (Story CC-7.30). */
const needsProtection = (context: SampleContext | null) =>
  context !== null && (context.windLayer || context.rainReady)

function weatherConflict(
  piece: ClosetOwnedPiece,
  context: SampleContext | null
): 'comfort' | 'protection' | null {
  if (!context) return null
  if (!garmentSuitsRange({ comfortRanges: [piece.comfortRange] }, context.range))
    return 'comfort'
  return piece.category === 'outerwear' && needsProtection(context) ? 'protection' : null
}

type Exclusions = {
  allows: (piece: ClosetOwnedPiece) => boolean
  allowsCatalog: (garment: SampleGarment) => boolean
  heldOut: ClosetNotice[]
}

function readExclusions(
  { exclude, cleared }: ClosetConstraints,
  owned: readonly ClosetOwnedPiece[]
): Exclusions {
  const uncertain = (term: ClosetTerm, piece: ClosetOwnedPiece) =>
    matchClosetTerm(term, piece) === 'maybe' &&
    !cleared.includes(closetClearedKey(term, piece.id))
  return {
    allows: (piece) =>
      exclude.every(
        (term) => matchClosetTerm(term, piece) !== 'yes' && !uncertain(term, piece)
      ),
    allowsCatalog: (garment) =>
      exclude.every((term) => !matchesCatalogPiece(term, garment)),
    heldOut: exclude.flatMap((term) => {
      const pieces = owned.filter((piece) => uncertain(term, piece))
      return pieces.length ? [{ kind: 'held-out' as const, term, pieces }] : []
    }),
  }
}

/** True when everything `term` names is also ruled out by `excluded`. */
function isRuledOutBy(term: ClosetTerm, excluded: ClosetTerm): boolean {
  if (excluded.color && excluded.color !== term.color) return false
  if (excluded.material && excluded.material !== term.material) return false
  if (!excluded.garment) return true
  if (!term.garment) return false
  if (excluded.garment === term.garment) return true
  const outer = closetGarmentRule(excluded.garment)
  const inner = closetGarmentRule(term.garment)
  if (outer.category !== inner.category) return false
  if (outer.confirmedBy === 'category') return true
  const covered = outer.confirmedBy
  return (
    inner.confirmedBy !== 'category' &&
    inner.confirmedBy.length > 0 &&
    inner.confirmedBy.every((subtype) => covered.includes(subtype))
  )
}

type Requested = { term: ClosetTerm; piece: ClosetOwnedPiece }

function resolveTerm(
  term: ClosetTerm,
  constraints: ClosetConstraints,
  owned: readonly ClosetOwnedPiece[],
  exclusions: Exclusions
): Requested | ClosetIssue {
  const excluded = constraints.exclude.find((item) => isRuledOutBy(term, item))
  if (excluded) return { kind: 'contradiction', term, excluded }
  const matches = owned.filter((piece) => matchClosetTerm(term, piece) !== 'no')
  const picked = matches.find(({ id }) => id === constraints.picks[closetTermKey(term)])
  if (picked && exclusions.allows(picked)) return { term, piece: picked }
  const allowed = matches.filter(exclusions.allows)
  if (matches.length > 0 && allowed.length === 0) {
    // Every match is held out by a rule the member also gave, so they decide which one gives.
    const clash = constraints.exclude.find((item) =>
      matches.some((piece) => matchClosetTerm(item, piece) !== 'no')
    )
    if (clash) return { kind: 'contradiction', term, excluded: clash }
  }
  const confirmed = allowed.filter((piece) => matchClosetTerm(term, piece) === 'yes')
  if (confirmed.length === 1) return { term, piece: confirmed[0]! }
  const candidates = confirmed.length > 0 ? confirmed : allowed
  return candidates.length > 0
    ? { kind: 'choose', term, candidates }
    : { kind: 'not-owned', term }
}

/** Slots that cannot be worn together with `category`. */
function competesWith(a: SampleGarmentCategory, b: SampleGarmentCategory): boolean {
  if (a === b) return true
  const separates = (slot: SampleGarmentCategory) => slot === 'top' || slot === 'bottom'
  return (a === 'dress' && separates(b)) || (b === 'dress' && separates(a))
}

const CATEGORY_WORD = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'jacket',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const satisfies Record<SampleGarmentCategory, ClosetGarmentWord>

const OCCASION_SUBTYPES: Readonly<
  Record<NonNullable<ClosetConstraints['occasion']>, readonly GarmentSubtype[]>
> = {
  school: ['leggings', 'midi-skirt'],
  work: ['blazer', 'midi-skirt', 'ankle-boots'],
  weekend: ['leggings', 'tank', 'moto-jacket'],
  goingOut: [
    'blazer',
    'moto-jacket',
    'camisole',
    'mini-skirt',
    'ankle-boots',
    'knee-boots',
  ],
}

function pieceScore(
  piece: ClosetOwnedPiece,
  { prefer, occasion }: ClosetConstraints,
  context: SampleContext | null
): number {
  const preferred = prefer.some((term) => matchClosetTerm(term, piece) === 'yes')
  const suitsOccasion =
    occasion !== null &&
    ((piece.subtype !== null && OCCASION_SUBTYPES[occasion].includes(piece.subtype)) ||
      (occasion === 'goingOut' && piece.category === 'dress'))
  return (
    Number(preferred) * 4 +
    Number(context !== null && piece.comfortRange === context.range) * 2 +
    Number(suitsOccasion)
  )
}

const compareText = (a: string, b: string) => (a < b ? -1 : Number(a > b))

type SlotPool = Partial<Record<SampleGarmentCategory, readonly ClosetPiece[]>>
type Selection = {
  constraints: ClosetConstraints
  context: SampleContext | null
  exclusions: Exclusions
  requested: ReadonlyMap<SampleGarmentCategory, ClosetOwnedPiece>
  owned: readonly ClosetOwnedPiece[]
}

function ownedCandidates(category: SampleGarmentCategory, selection: Selection) {
  const { constraints, context, exclusions, owned } = selection
  return owned
    .filter(
      (piece) =>
        piece.category === category &&
        exclusions.allows(piece) &&
        weatherConflict(piece, context) === null
    )
    .map((piece) => ({ piece, score: pieceScore(piece, constraints, context) }))
    .sort((a, b) => b.score - a.score || compareText(a.piece.id, b.piece.id))
    .map(({ piece }) => piece)
}

function catalogCandidates(category: SampleGarmentCategory, selection: Selection) {
  const { constraints, context, exclusions } = selection
  if (!constraints.allowCatalog) return []
  const garments = context
    ? sampleSwapCandidates(SAMPLE_CATALOG, category, SAMPLE_INPUT, context)
    : SAMPLE_CATALOG.garments.filter((garment) => garment.category === category)
  return garments
    .filter(exclusions.allowsCatalog)
    .map((garment) => ({ kind: 'catalog' as const, id: garment.id, category, garment }))
}

/** Every piece the slot may hold, owned first. A requested piece is the only choice. */
function slotCandidates(
  category: SampleGarmentCategory,
  selection: Selection
): readonly ClosetPiece[] {
  const pinned = selection.requested.get(category)
  if (pinned) return [pinned]
  return [
    ...ownedCandidates(category, selection),
    ...catalogCandidates(category, selection),
  ]
}

function lookOf(
  pieces: readonly ClosetPiece[],
  missing: readonly SampleGarmentCategory[],
  { constraints, context, requested }: Selection
): ClosetLook {
  const ordered = CLOSET_SLOT_ORDER.flatMap((category) =>
    pieces.filter((piece) => piece.category === category)
  )
  const preferred = ordered.some(
    (piece) =>
      piece.kind === 'garment' &&
      constraints.prefer.some((term) => matchClosetTerm(term, piece) === 'yes')
  )
  return {
    key: ordered.map(({ category, kind, id }) => `${category}=${kind}:${id}`).join('|'),
    pieces: ordered,
    pinned: [...requested.keys()],
    missing,
    reason: requested.size
      ? 'requested'
      : preferred
        ? 'preferred'
        : context
          ? 'weather'
          : 'closet',
  }
}

type Draft = { pieces: ClosetPiece[]; score: number; missing: SampleGarmentCategory[] }

function draftsFor(
  slots: readonly SampleGarmentCategory[],
  pool: SlotPool,
  selection: Selection
): Draft[] {
  const { constraints, context } = selection
  let drafts: Draft[] = [{ pieces: [], score: 0, missing: [] }]
  for (const slot of slots) {
    const choices = pool[slot] ?? []
    drafts = drafts.flatMap((draft) =>
      choices.length === 0
        ? [{ ...draft, missing: [...draft.missing, slot] }]
        : choices.slice(0, MAX_PER_SLOT).map((piece) => ({
            ...draft,
            pieces: [...draft.pieces, piece],
            score:
              draft.score +
              // An owned piece always beats an example.
              (piece.kind === 'garment'
                ? 10 + pieceScore(piece, constraints, context)
                : 0),
          }))
    )
  }
  return drafts
}

const draftKey = ({ pieces }: Draft) =>
  pieces
    .map(({ id }) => id)
    .sort(compareText)
    .join('|')

/** Best first, then the best look that repeats the fewest pieces already shown. */
function pickDistinct(drafts: readonly Draft[], isPinned: (id: string) => boolean) {
  const ranked = drafts
    .map((draft) => ({ draft, key: draftKey(draft) }))
    .sort((a, b) => b.draft.score - a.draft.score || compareText(a.key, b.key))
  const picked: typeof ranked = []
  while (picked.length < MAX_LOOKS) {
    const shown = new Set(picked.flatMap(({ draft }) => draft.pieces.map(({ id }) => id)))
    const cost = ({ draft }: (typeof ranked)[number]) =>
      draft.pieces.filter(({ id }) => shown.has(id) && !isPinned(id)).length * 5
    let best: (typeof ranked)[number] | undefined
    for (const entry of ranked) {
      if (picked.some(({ key }) => key === entry.key)) continue
      if (!best || entry.draft.score - cost(entry) > best.draft.score - cost(best))
        best = entry
    }
    if (!best) break
    picked.push(best)
  }
  return picked.map(({ draft }) => draft)
}

function buildLooks(selection: Selection): ClosetLook[] {
  const { context, requested } = selection
  const has = (category: SampleGarmentCategory) => requested.has(category)
  const wantsLayer =
    has('outerwear') ||
    (context !== null && (context.coldLayer || context.windLayer || context.rainReady))
  const extras: SampleGarmentCategory[] = [
    'shoes',
    ...(wantsLayer ? (['outerwear'] as const) : []),
    ...(has('accessory') ? (['accessory'] as const) : []),
  ]
  const pool: SlotPool = Object.fromEntries(
    CLOSET_SLOT_ORDER.map((category) => [category, slotCandidates(category, selection)])
  )
  const separates = has('dress')
    ? []
    : draftsFor(['top', 'bottom', ...extras], pool, selection)
  const dress =
    has('top') || has('bottom') || !pool.dress?.length
      ? []
      : // A dress fills two slots, so it scores for both.
        draftsFor(['dress', ...extras], pool, selection).map((draft) => ({
          ...draft,
          score:
            draft.score +
            (draft.pieces.some(
              ({ category, kind }) => category === 'dress' && kind === 'garment'
            )
              ? 11
              : 0),
        }))
  const drafts = [...separates, ...dress].filter(({ pieces }) =>
    pieces.some(({ kind }) => kind === 'garment')
  )
  const complete = drafts.filter(({ missing }) => missing.length === 0)
  const pinnedIds = new Set([...requested.values()].map(({ id }) => id))
  if (complete.length > 0)
    return pickDistinct(complete, (id) => pinnedIds.has(id)).map((draft) =>
      lookOf(draft.pieces, [], selection)
    )
  const fewest = Math.min(...drafts.map(({ missing }) => missing.length))
  const partial = pickDistinct(
    drafts.filter(({ missing }) => missing.length === fewest),
    () => true
  )[0]
  return partial ? [lookOf(partial.pieces, partial.missing, selection)] : []
}

export type ClosetStyleInput = {
  constraints: ClosetConstraints
  inventory: readonly ClosetInventoryItem[]
  forecast: ClosetForecast | null
  now?: number
}

function prepare({
  constraints,
  inventory,
  forecast,
  now = Date.now(),
}: ClosetStyleInput) {
  const owned = ownedPieces(inventory, now)
  const weather = closetWeatherUsed(constraints, forecast)
  const context = contextFor(weather)
  const exclusions = readExclusions(constraints, owned)
  const issues: ClosetIssue[] = []
  const found: Requested[] = []
  for (const term of constraints.include) {
    const resolved = resolveTerm(term, constraints, owned, exclusions)
    if ('kind' in resolved) issues.push(resolved)
    else found.push(resolved)
  }
  for (const { term, piece } of found) {
    const reason = weatherConflict(piece, context)
    if (reason) issues.push({ kind: 'weather-conflict', term, reason })
  }
  const clashing = found.filter(({ piece }) =>
    found.some(
      (other) =>
        other.piece.id !== piece.id && competesWith(other.piece.category, piece.category)
    )
  )
  if (clashing.length > 0)
    issues.push({ kind: 'same-slot', terms: clashing.map(({ term }) => term) })
  const selection: Selection = {
    constraints,
    context,
    exclusions,
    owned,
    requested: new Map(found.map(({ piece }) => [piece.category, piece])),
  }
  return { selection, weather, issues }
}

function sameRange(a: SampleContext, b: SampleContext) {
  return (
    garmentSuitsRange({ comfortRanges: [a.range] }, b.range) &&
    a.rainReady === b.rainReady
  )
}

function readNotices(
  { constraints, context, exclusions }: Selection,
  weather: ClosetWeatherUsed
): ClosetNotice[] {
  const notices: ClosetNotice[] = [...exclusions.heldOut]
  const { statedWeather } = constraints
  if (constraints.weather === 'forecast' && weather.source !== 'forecast')
    notices.push({ kind: 'forecast-unavailable' })
  if (
    weather.source === 'forecast' &&
    context &&
    statedWeather &&
    !sameRange(buildSampleContext(SAMPLE_INPUT, CLOSET_WEATHER[statedWeather]), context)
  )
    notices.push({ kind: 'forecast-differs' })
  return notices
}

/** The exclusions that keep an open slot empty, so the member knows which one to relax. */
function readExcludedSlots(
  missing: readonly SampleGarmentCategory[],
  { constraints, context, owned }: Selection
): ClosetNotice[] {
  return missing.flatMap((category) => {
    const usable = owned.filter(
      (piece) => piece.category === category && weatherConflict(piece, context) === null
    )
    const terms = constraints.exclude.filter(
      (term) =>
        isRuledOutBy({ garment: CATEGORY_WORD[category] }, term) ||
        usable.some(
          (piece) =>
            matchClosetTerm(term, piece) !== 'no' &&
            !constraints.cleared.includes(closetClearedKey(term, piece.id))
        )
    )
    return terms.length ? [{ kind: 'slot-excluded' as const, category, terms }] : []
  })
}

/** Answers a request from the current closet. The same input always gives the same looks. */
export function styleCloset(input: ClosetStyleInput): ClosetStyleResult {
  const { selection, weather, issues } = prepare(input)
  const notices = readNotices(selection, weather)
  const blocked = (blocking: readonly ClosetIssue[]): ClosetStyleResult => ({
    state: 'blocked',
    weather,
    issues: blocking,
    notices,
    looks: [],
  })
  if (!input.constraints.understood) return blocked([{ kind: 'not-understood' }])
  if (selection.owned.length === 0) return blocked([{ kind: 'empty-closet' }])
  if (issues.length > 0) return blocked(issues)
  const looks = buildLooks(selection)
  const partial = looks.length === 0 || looks[0]!.missing.length > 0
  notices.push(...readExcludedSlots(looks[0]?.missing ?? [], selection))
  if (
    needsProtection(selection.context) &&
    looks[0]?.missing.includes('outerwear') &&
    selection.owned.some(({ category }) => category === 'outerwear')
  )
    notices.push({ kind: 'layer-unconfirmed' })
  return { state: partial ? 'partial' : 'ready', weather, issues: [], notices, looks }
}

/** Other pieces the slot may hold under the same constraints. A pinned slot has none. */
export function closetSwapOptions(
  input: ClosetStyleInput,
  look: ClosetLook,
  category: SampleGarmentCategory
): readonly ClosetPiece[] {
  const current = look.pieces.find((piece) => piece.category === category)
  if (!current) return []
  const { selection } = prepare(input)
  return slotCandidates(category, selection).filter(({ id }) => id !== current.id)
}

/** Returns the look with one slot changed, or null when the piece is not allowed there. */
export function swapClosetPiece(
  input: ClosetStyleInput,
  look: ClosetLook,
  category: SampleGarmentCategory,
  pieceId: string
): ClosetLook | null {
  const next = closetSwapOptions(input, look, category).find(({ id }) => id === pieceId)
  if (!next) return null
  const pieces = look.pieces.map((piece) => (piece.category === category ? next : piece))
  if (!pieces.some(({ kind }) => kind === 'garment')) return null
  return lookOf(pieces, look.missing, prepare(input).selection)
}

/**
 * The look rebuilt from the closet as it is now, so its photos are the freshly signed ones. Null
 * when the closet no longer allows one of its pieces. An open slot stays open.
 */
function refreshClosetLook(input: ClosetStyleInput, look: ClosetLook): ClosetLook | null {
  if (!input.constraints.understood) return null
  if (!look.pieces.some(({ kind }) => kind === 'garment')) return null
  const { selection, issues } = prepare(input)
  if (issues.length > 0) return null
  const held = new Set(look.pieces.map(({ id }) => id))
  if (![...selection.requested.values()].every(({ id }) => held.has(id))) return null
  const pieces = look.pieces.flatMap(
    (piece) =>
      slotCandidates(piece.category, selection).find(
        ({ id, kind }) => id === piece.id && kind === piece.kind
      ) ?? []
  )
  return pieces.length === look.pieces.length
    ? lookOf(pieces, look.missing, selection)
    : null
}

/** True when the look is complete and the current closet still allows every piece of it. */
export function isClosetLookCurrent(input: ClosetStyleInput, look: ClosetLook): boolean {
  return look.missing.length === 0 && refreshClosetLook(input, look) !== null
}

/** Swapped looks by the key of the look they started from. */
export type ClosetLookEdits = Readonly<Record<string, ClosetLook>>

/**
 * The looks to show once the member's swaps are applied. A swap the closet no longer allows falls
 * back to its original, and a look another swap already recreates is left out.
 */
export function editedClosetLooks(
  input: ClosetStyleInput,
  looks: readonly ClosetLook[],
  edits: ClosetLookEdits
): readonly { baseKey: string; look: ClosetLook }[] {
  const shown = looks.map((base) => {
    const edit = edits[base.key]
    const current = edit ? refreshClosetLook(input, edit) : null
    return { baseKey: base.key, look: current ?? base, isEdited: current !== null }
  })
  const edited = new Set(
    shown.filter(({ isEdited }) => isEdited).map(({ look }) => look.key)
  )
  const seen = new Set<string>()
  return shown.flatMap(({ baseKey, look, isEdited }) => {
    if ((!isEdited && edited.has(look.key)) || seen.has(look.key)) return []
    seen.add(look.key)
    return [{ baseKey, look }]
  })
}
