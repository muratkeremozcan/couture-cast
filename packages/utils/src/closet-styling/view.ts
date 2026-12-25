// Story CC-9.1: the wording and edits both clients share, so web and native say the same thing.
import { GARMENT_COLOR_FAMILIES } from '../garment-color'
import { getGuestPreviewStrings, sampleGarmentText } from '../sample-wardrobe/format'
import { formatGarmentAlt } from '../sample-wardrobe/garment-alt'
import { garmentSubtypeStrings } from '../sample-wardrobe/garment-subtype-strings'
import { getStylePieceStrings } from '../sample-wardrobe/style-one-piece-strings'
import {
  SAMPLE_GARMENT_MATERIALS,
  type SampleGarmentCategory,
} from '../sample-wardrobe/types'
import {
  addClosetDays,
  closetClearedKey,
  CLOSET_FORECAST_DAYS,
  closetTermKey,
  type ClosetConstraints,
  type ClosetOccasion,
  type ClosetTerm,
  type ClosetWeatherKey,
} from './request'
import type { ClosetIssue, ClosetNotice, ClosetPiece, ClosetStyleResult } from './select'
import { closetTermLabel, formatClosetString, getClosetStylingStrings } from './strings'
import { CLOSET_GARMENTS, closetGarmentRule, type ClosetGarmentWord } from './vocabulary'

export const CLOSET_TERM_GROUPS = ['include', 'exclude', 'prefer'] as const
export type ClosetTermGroup = (typeof CLOSET_TERM_GROUPS)[number]

const termLabel = (term: ClosetTerm, locale: string) =>
  closetTermLabel(term, locale, getGuestPreviewStrings(locale).values.category)

export function closetOccasionLabel(occasion: ClosetOccasion, locale: string): string {
  return occasion === 'work'
    ? getClosetStylingStrings(locale).work
    : getStylePieceStrings(locale).occasions[occasion]
}

export function closetWeatherLabel(key: ClosetWeatherKey, locale: string): string {
  return key === 'cool-dry'
    ? getClosetStylingStrings(locale).coolDry
    : getGuestPreviewStrings(locale).values.weather[key]
}

/** The saved look's name. It never repeats the request. */
export function closetLookTitle(occasion: ClosetOccasion | null, locale: string): string {
  return occasion
    ? closetOccasionLabel(occasion, locale)
    : getClosetStylingStrings(locale).title
}

export function closetPieceName(piece: ClosetPiece, locale: string): string {
  if (piece.kind === 'catalog')
    return sampleGarmentText(piece.garment, getGuestPreviewStrings(locale)).name
  if (!piece.subtype) return formatGarmentAlt(locale, piece)
  const name = garmentSubtypeStrings(locale).values[piece.subtype]
  return piece.colorFamily
    ? `${name} (${getClosetStylingStrings(locale).colors[piece.colorFamily]})`
    : name
}

export function closetIssueText(issue: ClosetIssue, locale: string): string {
  const labels = getClosetStylingStrings(locale)
  const name = (term: ClosetTerm) => termLabel(term, locale)
  switch (issue.kind) {
    case 'choose':
      return formatClosetString(labels.choose, { item: name(issue.term) })
    case 'not-owned':
      return formatClosetString(labels.notOwned, { item: name(issue.term) })
    case 'contradiction':
      return formatClosetString(labels.contradiction, {
        item: name(issue.term),
        excluded: name(issue.excluded),
      })
    case 'same-slot':
      return formatClosetString(labels.sameSlot, {
        items: issue.terms.map(name).join(', '),
      })
    case 'weather-conflict':
      return formatClosetString(labels[issue.reason], { item: name(issue.term) })
    case 'not-understood':
      return labels.notUnderstood
    case 'empty-closet':
      return labels.emptyCloset
  }
}

/** The requests an issue asks the member to drop, one button each. */
export function closetIssueTerms(
  issue: ClosetIssue
): readonly { group: ClosetTermGroup; term: ClosetTerm }[] {
  switch (issue.kind) {
    case 'choose':
    case 'not-owned':
    case 'weather-conflict':
      return [{ group: 'include', term: issue.term }]
    case 'contradiction':
      return [
        { group: 'include', term: issue.term },
        { group: 'exclude', term: issue.excluded },
      ]
    case 'same-slot':
      return issue.terms.map((term) => ({ group: 'include' as const, term }))
    default:
      return []
  }
}

export function closetNoticeText(notice: ClosetNotice, locale: string): string {
  const labels = getClosetStylingStrings(locale)
  switch (notice.kind) {
    case 'forecast-unavailable':
      return labels.forecastUnavailable
    case 'forecast-differs':
      return labels.forecastDiffers
    case 'layer-unconfirmed':
      return labels.layerUnconfirmed
    case 'held-out':
      return formatClosetString(labels.heldOut, { item: termLabel(notice.term, locale) })
    case 'slot-excluded':
      return formatClosetString(labels.slotExcluded, {
        items: getGuestPreviewStrings(locale).values.category[notice.category],
      })
  }
}

export function closetTermText(term: ClosetTerm, locale: string): string {
  return termLabel(term, locale)
}

export function closetMissingText(
  missing: readonly SampleGarmentCategory[],
  locale: string
): string {
  const { category } = getGuestPreviewStrings(locale).values
  return formatClosetString(getClosetStylingStrings(locale).missing, {
    items: missing.map((slot) => category[slot]).join(', '),
  })
}

/** Every member edit settles a request the parser could not read. */
export function editClosetConstraints(
  constraints: ClosetConstraints,
  change: Partial<ClosetConstraints>
): ClosetConstraints {
  return { ...constraints, ...change, understood: true }
}

export function addClosetTerm(
  constraints: ClosetConstraints,
  group: ClosetTermGroup,
  term: ClosetTerm,
  /** The wider term this one narrows, as "shoes (red)" narrows "shoes". */
  narrows?: ClosetTerm
): ClosetConstraints {
  const key = closetTermKey(term)
  if (constraints[group].some((item) => closetTermKey(item) === key)) return constraints
  const wider = narrows && closetTermKey(narrows)
  const kept = constraints[group].filter((item) => closetTermKey(item) !== wider)
  return editClosetConstraints(constraints, { [group]: [...kept, term] })
}

export function removeClosetTerm(
  constraints: ClosetConstraints,
  group: ClosetTermGroup,
  term: ClosetTerm
): ClosetConstraints {
  const key = closetTermKey(term)
  return editClosetConstraints(constraints, {
    [group]: constraints[group].filter((item) => closetTermKey(item) !== key),
  })
}

export function pickClosetPiece(
  constraints: ClosetConstraints,
  term: ClosetTerm,
  pieceId: string
): ClosetConstraints {
  return editClosetConstraints(constraints, {
    picks: { ...constraints.picks, [closetTermKey(term)]: pieceId },
  })
}

/** The next seven days, plus the requested day when it is further out. */
export function closetDayOptions(today: string, selected: string, locale: string) {
  const days = Array.from({ length: CLOSET_FORECAST_DAYS }, (_, offset) =>
    addClosetDays(today, offset)
  )
  const format = new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
  return (days.includes(selected) ? days : [...days, selected]).map((value) => ({
    value,
    label: format.format(new Date(`${value}T00:00:00Z`)),
  }))
}

export type ClosetTermOption = {
  key: string
  label: string
  term: ClosetTerm
  narrows?: ClosetTerm
}

/**
 * What a member can add to a group by hand. A garment already in the group comes first with each
 * color and fabric it could be narrowed to; bare colors and fabrics only fit a wish or a rule.
 */
export function closetTermOptions(
  constraints: ClosetConstraints,
  group: ClosetTermGroup,
  locale: string
): readonly ClosetTermOption[] {
  const garments = (Object.keys(CLOSET_GARMENTS) as ClosetGarmentWord[]).map(
    (garment): ClosetTerm => ({ garment })
  )
  const colors = GARMENT_COLOR_FAMILIES.map((color) => ({ color }))
  const materials = SAMPLE_GARMENT_MATERIALS.map((material) => ({ material }))
  const narrowed = constraints[group].flatMap((narrows) =>
    narrows.garment
      ? [
          ...(narrows.color ? [] : colors),
          ...(narrows.material || closetGarmentRule(narrows.garment).material
            ? []
            : materials),
        ].map((detail) => ({ term: { ...narrows, ...detail }, narrows }))
      : []
  )
  const bare = [...garments, ...(group === 'include' ? [] : [...colors, ...materials])]
  const used = new Set(constraints[group].map(closetTermKey))
  return [...narrowed, ...bare.map((term): Pick<ClosetTermOption, 'term'> => ({ term }))]
    .map((option) => ({
      ...option,
      key: closetTermKey(option.term),
      label: termLabel(option.term, locale),
    }))
    .filter(({ key }) => !used.has(key))
}

/** Lets one held-out piece through one exclusion. */
export function clearClosetPiece(
  constraints: ClosetConstraints,
  term: ClosetTerm,
  pieceId: string
): ClosetConstraints {
  return editClosetConstraints(constraints, {
    cleared: [...constraints.cleared, closetClearedKey(term, pieceId)],
  })
}

/** One line for assistive technology whenever the answer changes. */
export function closetResultSummary(result: ClosetStyleResult, locale: string): string {
  const labels = getClosetStylingStrings(locale)
  if (result.state === 'blocked')
    return result.issues.map((issue) => closetIssueText(issue, locale)).join(' ')
  const [look] = result.looks
  if (!look) return labels.noLook
  return result.state === 'partial'
    ? `${closetMissingText(look.missing, locale)} ${labels.partial}`
    : formatClosetString(labels.found, { count: result.looks.length })
}
