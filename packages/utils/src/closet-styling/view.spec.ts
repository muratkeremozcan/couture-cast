// Story CC-9.1: the wording and edits web and native share.
import { describe, expect, it } from 'vitest'
import * as root from '../index'
import { SAMPLE_CATALOG } from '../sample-wardrobe/catalog'
import * as closetStyling from './index'
import {
  closetClearedKey,
  closetTermKey,
  emptyClosetConstraints,
  parseClosetRequest,
  type ClosetConstraints,
  type ClosetTerm,
} from './request'
import type {
  ClosetIssue,
  ClosetLook,
  ClosetNotice,
  ClosetOwnedPiece,
  ClosetStyleResult,
} from './select'
import {
  addClosetTerm,
  clearClosetPiece,
  closetDayOptions,
  closetIssueTerms,
  closetIssueText,
  closetLookTitle,
  closetMissingText,
  closetNoticeText,
  closetOccasionLabel,
  closetPieceName,
  closetResultSummary,
  closetTermOptions,
  closetTermText,
  closetWeatherLabel,
  pickClosetPiece,
  removeClosetTerm,
  type ClosetTermGroup,
} from './view'

const EN = 'en-US'
const TODAY = '2026-12-25'
const jacket: ClosetTerm = { garment: 'jacket', color: 'black' }
const heels: ClosetTerm = { garment: 'heels' }
const owned = (change: Partial<ClosetOwnedPiece> = {}): ClosetOwnedPiece => ({
  kind: 'garment',
  id: 'piece',
  category: 'shoes',
  comfortRange: 'mild',
  subtype: null,
  material: null,
  colorFamily: null,
  photo: null,
  ...change,
})

it('reaches both clients through the package root', () => {
  expect(root.parseClosetRequest).toBe(closetStyling.parseClosetRequest)
  expect(root.styleCloset).toBe(closetStyling.styleCloset)
  expect(root.closetIssueText).toBe(closetStyling.closetIssueText)
})

describe('labels', () => {
  it('names occasions and titles a look without the request', () => {
    expect(closetOccasionLabel('work', EN)).toBe('Work')
    expect(closetOccasionLabel('goingOut', EN)).toBe('Going out')
    expect(closetLookTitle('goingOut', EN)).toBe('Going out')
    expect(closetLookTitle(null, EN)).toBe('Style my closet')
  })

  it('names weather, including the condition only this flow has', () => {
    expect(closetWeatherLabel('cool-dry', EN)).toBe('Cool and dry')
    expect(closetWeatherLabel('mild-dry', EN)).toBe(
      root.getGuestPreviewStrings(EN).values.weather['mild-dry']
    )
  })

  it.each([
    [{}, 'Shoes'],
    [{ colorFamily: 'red' as const }, 'Red shoes'],
    [{ subtype: 'ankle-boots' as const }, 'Ankle boots'],
    [
      { subtype: 'ankle-boots' as const, colorFamily: 'black' as const },
      'Ankle boots (black)',
    ],
  ])('names an owned piece from its tags: %o', (tags, name) => {
    expect(closetPieceName(owned(tags), EN)).toBe(name)
  })

  it('names an example piece from the catalog', () => {
    const garment = SAMPLE_CATALOG.garments[0]!
    expect(
      closetPieceName(
        { kind: 'catalog', id: garment.id, category: garment.category, garment },
        EN
      )
    ).toBe(root.sampleGarmentText(garment, root.getGuestPreviewStrings(EN)).name)
  })

  it('names terms by category, own word, tag label and details', () => {
    expect(closetTermText(heels, EN)).toBe('heels')
    expect(closetTermText({ garment: 'ankle-boots' }, EN)).toBe('Ankle boots')
    expect(closetTermText({ color: 'blue', material: 'linen' }, EN)).toBe('blue, linen')
    expect(closetTermText(jacket, EN)).toMatch(/ \(black\)$/)
  })
})

describe('issues', () => {
  const cases: [ClosetIssue, RegExp, string[]][] = [
    [
      { kind: 'choose', term: jacket, candidates: [owned()] },
      /^Which one is it: .*black/,
      ['include'],
    ],
    [{ kind: 'not-owned', term: jacket }, /could not find.*black/, ['include']],
    [
      { kind: 'contradiction', term: jacket, excluded: { color: 'black' } },
      /leave out black/,
      ['include', 'exclude'],
    ],
    [
      { kind: 'same-slot', terms: [{ garment: 'jeans' }, { garment: 'skirt' }] },
      /jeans, skirt/,
      ['include', 'include'],
    ],
    [
      { kind: 'weather-conflict', term: jacket, reason: 'comfort' },
      /uncomfortable/,
      ['include'],
    ],
    [
      { kind: 'weather-conflict', term: jacket, reason: 'protection' },
      /wind or rain/,
      ['include'],
    ],
    [{ kind: 'not-understood' }, /could not read/, []],
    [{ kind: 'empty-closet' }, /no tagged pieces/, []],
  ]

  it.each(cases)('explains %o and offers what to drop', (issue, text, groups) => {
    expect(closetIssueText(issue, EN)).toMatch(text)
    expect(closetIssueTerms(issue).map(({ group }) => group)).toEqual(groups)
  })
})

describe('notices', () => {
  it.each<[ClosetNotice, RegExp]>([
    [{ kind: 'forecast-unavailable' }, /No forecast/],
    [{ kind: 'forecast-differs' }, /follow the forecast/],
    [{ kind: 'layer-unconfirmed' }, /none was added/],
    [{ kind: 'held-out', term: heels, pieces: [owned()] }, /if these are heels/],
    [{ kind: 'slot-excluded', category: 'shoes', terms: [heels] }, /left out: shoes/i],
  ])('%o', (notice, text) => expect(closetNoticeText(notice, EN)).toMatch(text))
})

describe('result summary', () => {
  const look: ClosetLook = {
    key: 'k',
    pieces: [owned()],
    pinned: [],
    missing: [],
    reason: 'closet',
  }
  const result = (change: Partial<ClosetStyleResult>): ClosetStyleResult => ({
    state: 'ready',
    weather: { source: 'none' },
    issues: [],
    notices: [],
    looks: [look, look],
    ...change,
  })

  it('says how many looks, what is missing, or what to settle', () => {
    expect(closetResultSummary(result({}), EN)).toBe('Looks found: 2')
    expect(
      closetResultSummary(
        result({ state: 'partial', looks: [{ ...look, missing: ['shoes'] }] }),
        EN
      )
    ).toContain(closetMissingText(['shoes'], EN))
    expect(closetResultSummary(result({ state: 'partial', looks: [] }), EN)).toMatch(
      /No pieces/
    )
    expect(
      closetResultSummary(
        result({ state: 'blocked', looks: [], issues: [{ kind: 'not-understood' }] }),
        EN
      )
    ).toMatch(/could not read/)
  })
})

describe('edits', () => {
  const start = emptyClosetConstraints(TODAY)

  it('adds a term once and removes it by meaning', () => {
    const added = addClosetTerm(start, 'exclude', heels)
    expect(added.exclude).toEqual([heels])
    expect(addClosetTerm(added, 'exclude', { garment: 'heels' })).toBe(added)
    expect(removeClosetTerm(added, 'exclude', { garment: 'heels' }).exclude).toEqual([])
  })

  it('keeps a pick and a cleared piece with the term they answer', () => {
    expect(pickClosetPiece(start, jacket, 'a').picks).toEqual({
      [closetTermKey(jacket)]: 'a',
    })
    expect(clearClosetPiece(start, heels, 'b').cleared).toEqual([
      closetClearedKey(heels, 'b'),
    ])
  })

  it('settles a request the parser could not read', () => {
    const unread = parseClosetRequest('blorb zqxj', TODAY)
    expect(unread.understood).toBe(false)
    expect(addClosetTerm(unread, 'prefer', { color: 'blue' }).understood).toBe(true)
  })

  it('offers seven days, plus a later requested day', () => {
    const days = closetDayOptions(TODAY, TODAY, EN)
    expect(days.map(({ value }) => value)).toEqual([
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
    ])
    expect(days[0]!.label).toBe('Fri, Dec 25')
    expect(closetDayOptions(TODAY, '2027-01-11', EN).at(-1)?.value).toBe('2027-01-11')
  })

  it('offers unused terms, with colors only where a color alone means something', () => {
    const constraints = addClosetTerm(start, 'exclude', heels)
    const keys = closetTermOptions(constraints, 'exclude', EN).map(({ key }) => key)
    expect(keys).not.toContain(closetTermKey(heels))
    expect(keys).toContain(closetTermKey({ color: 'black' }))
    expect(closetTermOptions(start, 'include', EN).some(({ term }) => term.color)).toBe(
      false
    )
  })
})

describe('narrowing a term by hand', () => {
  const start = emptyClosetConstraints(TODAY)
  const pick = (constraints: ClosetConstraints, group: ClosetTermGroup, key: string) => {
    const option = closetTermOptions(constraints, group, EN).find(
      (item) => item.key === key
    )!
    return addClosetTerm(constraints, group, option.term, option.narrows)
  }

  it('turns "shoes" into "shoes (red, leather)" one detail at a time', () => {
    const shoes = pick(start, 'exclude', closetTermKey({ garment: 'shoes' }))
    const red = pick(shoes, 'exclude', closetTermKey({ garment: 'shoes', color: 'red' }))
    expect(red.exclude).toEqual([{ garment: 'shoes', color: 'red' }])
    const full: ClosetTerm = { garment: 'shoes', color: 'red', material: 'leather' }
    expect(pick(red, 'exclude', closetTermKey(full)).exclude).toEqual([full])
  })

  it('offers a bare fabric as a wish or a rule, and none for a garment that has one', () => {
    const leather = closetTermKey({ material: 'leather' })
    const keys = (constraints: ClosetConstraints, group: ClosetTermGroup) =>
      closetTermOptions(constraints, group, EN).map(({ key }) => key)
    expect(keys(start, 'exclude')).toContain(leather)
    expect(keys(start, 'prefer')).toContain(leather)
    expect(keys(start, 'include')).not.toContain(leather)
    const jeans = keys(addClosetTerm(start, 'include', { garment: 'jeans' }), 'include')
    expect(jeans).toContain(closetTermKey({ garment: 'jeans', color: 'blue' }))
    expect(jeans).not.toContain(closetTermKey({ garment: 'jeans', material: 'wool' }))
  })
})
