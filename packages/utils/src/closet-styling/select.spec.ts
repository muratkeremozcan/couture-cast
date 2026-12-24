import { describe, expect, it } from 'vitest'
import type { ComfortRange } from '../comfort-rules'
import type { GarmentColorFamily } from '../garment-color'
import type { GarmentSubtype } from '../sample-wardrobe/garment-subtypes'
import { SAMPLE_WEATHER } from '../sample-wardrobe/selector'
import { isStylePieceTagged } from '../sample-wardrobe/style-one-piece'
import type {
  SampleGarmentCategory,
  SampleGarmentMaterial,
} from '../sample-wardrobe/types'
import type { ClosetForecast } from './forecast'
import {
  closetClearedKey,
  closetTermKey,
  emptyClosetConstraints,
  parseClosetRequest,
  type ClosetConstraints,
  type ClosetTerm,
} from './request'
import { buildClosetSavedLookInput, isClosetLookId } from './saved'
import {
  closetSwapOptions,
  editedClosetLooks,
  isClosetLookCurrent,
  isCompleteClosetOutfit,
  matchClosetTerm,
  styleCloset,
  swapClosetPiece,
  type ClosetInventoryItem,
  type ClosetOwnedPiece,
} from './select'

const TODAY = '2026-12-25'
const NOW = Date.parse('2026-12-25T12:00:00Z')
const FUTURE_EXPIRY = '2026-12-25T18:00:00Z'
const PAST_EXPIRY = '2026-12-25T11:00:00Z'

const MILD_DRY_FORECAST: ClosetForecast = {
  ...SAMPLE_WEATHER['mild-dry'],
  temperature: SAMPLE_WEATHER['mild-dry'].feelsLike,
  condition: 'Clear',
}

const COOL_RAINY_FORECAST: ClosetForecast = {
  ...SAMPLE_WEATHER['cool-rainy'],
  temperature: SAMPLE_WEATHER['cool-rainy'].feelsLike,
  condition: 'Rain',
}

function item(
  id: string,
  category: SampleGarmentCategory | null,
  overrides: Partial<ClosetInventoryItem> = {}
): ClosetInventoryItem {
  return {
    id,
    status: 'ready',
    retentionStatus: 'active',
    category,
    comfortRange: 'mild',
    subtype: null,
    material: null,
    colorFamily: null,
    imageAccess: { url: `https://cdn.example/${id}.jpg`, expiresAt: FUTURE_EXPIRY },
    ...overrides,
  }
}

function baseCloset(): ClosetInventoryItem[] {
  return [
    item('g-jacket-black', 'outerwear', {
      colorFamily: 'black',
      subtype: 'moto-jacket',
      material: 'leather',
    }),
    item('g-top-1', 'top', { colorFamily: 'white', material: 'cotton' }),
    item('g-top-2', 'top', { colorFamily: 'blue', material: 'silk' }),
    item('g-bottom-1', 'bottom', { colorFamily: 'black', material: 'denim' }),
    item('g-bottom-2', 'bottom', { colorFamily: 'blue', material: 'cotton' }),
    item('g-boots', 'shoes', { colorFamily: 'black', subtype: 'ankle-boots' }),
    item('g-heels-untagged', 'shoes', { colorFamily: 'black', subtype: null }),
  ]
}

describe('styleCloset', () => {
  it('ST-A1: keeps unique black jacket, uses tagged boots, holds out untagged shoes under no heels', () => {
    const constraints = parseClosetRequest(
      'Dinner outside, use my black jacket, no heels',
      TODAY
    )
    const input = {
      constraints,
      inventory: baseCloset(),
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    }

    const result = styleCloset(input)

    expect(result.state).toBe('ready')
    expect(result.issues).toEqual([])
    expect(result.looks.length).toBeGreaterThanOrEqual(1)
    expect(result.looks.length).toBeLessThanOrEqual(3)

    for (const look of result.looks) {
      expect(look.pinned).toEqual(['outerwear'])
      expect(look.missing).toEqual([])
      expect(look.pieces.every((p) => p.kind === 'garment')).toBe(true)
      expect(look.pieces.some((p) => p.id === 'g-jacket-black')).toBe(true)
      expect(look.pieces.some((p) => p.id === 'g-boots')).toBe(true)
      expect(look.pieces.some((p) => p.id === 'g-heels-untagged')).toBe(false)
    }

    expect(result.notices).toContainEqual({
      kind: 'held-out',
      term: { garment: 'heels' },
      pieces: [expect.objectContaining({ id: 'g-heels-untagged' })],
    })

    // Untagged shoe stays out of swap options until cleared
    expect(
      closetSwapOptions(input, result.looks[0]!, 'shoes').some(
        (p) => p.id === 'g-heels-untagged'
      )
    ).toBe(false)

    // Clearing the untagged shoe removes the held-out notice and makes it swappable
    const clearedInput = {
      ...input,
      constraints: {
        ...constraints,
        cleared: [closetClearedKey({ garment: 'heels' }, 'g-heels-untagged')],
      },
    }
    const clearedResult = styleCloset(clearedInput)
    expect(clearedResult.notices.some((n) => n.kind === 'held-out')).toBe(false)
    expect(
      closetSwapOptions(clearedInput, result.looks[0]!, 'shoes').some(
        (p) => p.id === 'g-heels-untagged'
      )
    ).toBe(true)
  })

  it('ST-A2: asks to choose when two active ready black jackets match, and resolves after pick', () => {
    const inventory = [
      ...baseCloset(),
      item('g-jacket-black-2', 'outerwear', {
        colorFamily: 'black',
        subtype: 'blazer',
      }),
    ]
    const constraints = parseClosetRequest('use my black jacket', TODAY)

    const blocked = styleCloset({
      constraints,
      inventory,
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    })

    expect(blocked.state).toBe('blocked')
    expect(blocked.looks).toEqual([])
    expect(blocked.issues).toEqual([
      {
        kind: 'choose',
        term: { garment: 'jacket', color: 'black' },
        candidates: [
          expect.objectContaining({ id: 'g-jacket-black' }),
          expect.objectContaining({ id: 'g-jacket-black-2' }),
        ],
      },
    ])

    const picked = styleCloset({
      constraints: {
        ...constraints,
        picks: {
          [closetTermKey({ garment: 'jacket', color: 'black' })]: 'g-jacket-black-2',
        },
      },
      inventory,
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    })
    expect(picked.state).toBe('ready')
    expect(
      picked.looks.every((look) => look.pieces.some((p) => p.id === 'g-jacket-black-2'))
    ).toBe(true)
  })

  it('ST-A2: reports not-owned when no eligible jacket exists and ignores pending/removed items', () => {
    const inventory = [
      item('g-jacket-pending', 'outerwear', {
        status: 'pending',
        colorFamily: 'black',
      }),
      item('g-jacket-removed', 'outerwear', {
        retentionStatus: 'deleted',
        colorFamily: 'black',
      }),
      item('g-top-1', 'top'),
      item('g-bottom-1', 'bottom'),
      item('g-boots', 'shoes', { subtype: 'ankle-boots' }),
    ]
    const constraints = {
      ...parseClosetRequest('use my black jacket', TODAY),
      allowCatalog: true,
    }

    const result = styleCloset({
      constraints,
      inventory,
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    })

    expect(result.state).toBe('blocked')
    expect(result.looks).toEqual([])
    expect(result.issues).toEqual([
      { kind: 'not-owned', term: { garment: 'jacket', color: 'black' } },
    ])
  })

  it('ST-A2: returns choose issue for sneaker, coat, or heel request even with one untagged candidate', () => {
    const inventory = [
      item('g-top-1', 'top'),
      item('g-bottom-1', 'bottom'),
      item('g-shoe-untagged', 'shoes', { subtype: null }),
      item('g-outer-untagged', 'outerwear', { subtype: null }),
    ]

    for (const phrase of ['use my sneakers', 'use my coat', 'use my heels']) {
      const result = styleCloset({
        constraints: parseClosetRequest(phrase, TODAY),
        inventory,
        forecast: MILD_DRY_FORECAST,
        now: NOW,
      })

      expect(result.state).toBe('blocked')
      expect(result.issues).toHaveLength(1)
      expect(result.issues[0]!.kind).toBe('choose')
      if (result.issues[0]!.kind === 'choose') {
        expect(result.issues[0]!.candidates).toHaveLength(1)
      }
    }
  })

  it('ST-A3: returns partial look with missing shoes when catalog is off, and labeled catalog shoes when on', () => {
    const noShoesCloset = baseCloset().filter((p) => p.category !== 'shoes')
    const base = emptyClosetConstraints(TODAY)

    const off = styleCloset({
      constraints: { ...base, allowCatalog: false },
      inventory: noShoesCloset,
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    })
    expect(off.state).toBe('partial')
    expect(off.looks).toHaveLength(1)
    expect(off.looks[0]!.missing).toEqual(['shoes'])
    expect(off.looks[0]!.pieces.every((p) => p.kind === 'garment')).toBe(true)

    const on = styleCloset({
      constraints: { ...base, allowCatalog: true },
      inventory: noShoesCloset,
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    })
    expect(on.state).toBe('ready')
    expect(on.looks.length).toBeGreaterThanOrEqual(1)
    for (const look of on.looks) {
      expect(look.missing).toEqual([])
      const shoes = look.pieces.find((p) => p.category === 'shoes')
      expect(shoes?.kind).toBe('catalog')
      expect(look.pieces.find((p) => p.category === 'top')?.kind).toBe('garment')
      expect(look.pieces.find((p) => p.category === 'bottom')?.kind).toBe('garment')
    }
  })

  it('ST-A4: flags comfort conflict, wind/rain protection conflict on owned outerwear, and missing/differing forecasts', () => {
    // Comfort conflict
    const hotInventory = [
      item('g-tank-hot', 'top', { comfortRange: 'hot', subtype: 'tank' }),
      item('g-bottom-1', 'bottom', { comfortRange: 'cool' }),
      item('g-boots', 'shoes', { comfortRange: 'cool', subtype: 'ankle-boots' }),
    ]
    const comfortBlocked = styleCloset({
      constraints: parseClosetRequest('use my tank', TODAY),
      inventory: hotInventory,
      forecast: COOL_RAINY_FORECAST,
      now: NOW,
    })
    expect(comfortBlocked.state).toBe('blocked')
    expect(comfortBlocked.issues).toContainEqual({
      kind: 'weather-conflict',
      term: { garment: 'tank' },
      reason: 'comfort',
    })

    // Protection conflict on owned outerwear in wind/rain (CC-7.30 rule)
    const coolCloset = baseCloset().map((p) => ({ ...p, comfortRange: 'cool' as const }))
    const protectionBlocked = styleCloset({
      constraints: parseClosetRequest('use my black jacket', TODAY),
      inventory: coolCloset,
      forecast: COOL_RAINY_FORECAST,
      now: NOW,
    })
    expect(protectionBlocked.state).toBe('blocked')
    expect(protectionBlocked.issues).toContainEqual({
      kind: 'weather-conflict',
      term: { garment: 'jacket', color: 'black' },
      reason: 'protection',
    })

    // Unrequested owned outerwear in rain -> partial with layer-unconfirmed notice
    const layerUnconfirmed = styleCloset({
      constraints: emptyClosetConstraints(TODAY),
      inventory: coolCloset,
      forecast: COOL_RAINY_FORECAST,
      now: NOW,
    })
    expect(layerUnconfirmed.state).toBe('partial')
    expect(layerUnconfirmed.looks[0]?.missing).toContain('outerwear')
    expect(layerUnconfirmed.notices).toContainEqual({ kind: 'layer-unconfirmed' })

    // Missing forecast -> forecast-unavailable, no fabricated forecast
    const noForecast = styleCloset({
      constraints: emptyClosetConstraints(TODAY),
      inventory: baseCloset(),
      forecast: null,
      now: NOW,
    })
    expect(noForecast.state).toBe('ready')
    expect(noForecast.weather).toEqual({ source: 'none' })
    expect(noForecast.notices).toContainEqual({ kind: 'forecast-unavailable' })

    // Forecast differs from stated weather -> forecast wins + forecast-differs notice
    const differs = styleCloset({
      constraints: parseClosetRequest('warm dinner', TODAY),
      inventory: coolCloset,
      forecast: COOL_RAINY_FORECAST,
      now: NOW,
    })
    expect(differs.weather).toEqual({ source: 'forecast', forecast: COOL_RAINY_FORECAST })
    expect(differs.notices).toContainEqual({ kind: 'forecast-differs' })
  })

  it('ST-A5 & issues: blocks on not-understood, empty closet, contradictions, and same-slot clashes', () => {
    const notUnderstood = styleCloset({
      constraints: parseClosetRequest('blorb zqxj', TODAY),
      inventory: baseCloset(),
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    })
    expect(notUnderstood.state).toBe('blocked')
    expect(notUnderstood.issues).toEqual([{ kind: 'not-understood' }])

    const empty = styleCloset({
      constraints: emptyClosetConstraints(TODAY),
      inventory: [item('g-pending', 'top', { status: 'pending' })],
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    })
    expect(empty.state).toBe('blocked')
    expect(empty.issues).toEqual([{ kind: 'empty-closet' }])

    const directContradiction = styleCloset({
      constraints: parseClosetRequest('use my black jacket, no outerwear', TODAY),
      inventory: baseCloset(),
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    })
    expect(directContradiction.state).toBe('blocked')
    expect(directContradiction.issues[0]?.kind).toBe('contradiction')

    const sameSlot = styleCloset({
      constraints: parseClosetRequest('use my dress and black mini skirt', TODAY),
      inventory: [
        ...baseCloset(),
        item('g-dress', 'dress', { colorFamily: 'red' }),
        item('g-mini-skirt', 'bottom', {
          colorFamily: 'black',
          subtype: 'mini-skirt',
        }),
      ],
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    })
    expect(sameSlot.state).toBe('blocked')
    expect(sameSlot.issues[0]?.kind).toBe('same-slot')
  })

  it('enforces swap rules, strips expired photos, and tracks currency via isClosetLookCurrent', () => {
    const inventory = [
      ...baseCloset(),
      item('g-top-expired', 'top', {
        colorFamily: 'red',
        imageAccess: { url: 'https://cdn.example/expired.jpg', expiresAt: PAST_EXPIRY },
      }),
    ]
    const constraints = parseClosetRequest('use my black jacket, no heels', TODAY)
    const input = {
      constraints,
      inventory,
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    }
    const result = styleCloset(input)
    const look = result.looks[0]!

    // Pinned outerwear cannot be swapped
    expect(closetSwapOptions(input, look, 'outerwear')).toEqual([])
    expect(swapClosetPiece(input, look, 'outerwear', 'g-top-1')).toBeNull()

    // Non-pinned top can be swapped; expired photo becomes null on piece
    const topOptions = closetSwapOptions(input, look, 'top')
    const expiredOption = topOptions.find((p) => p.id === 'g-top-expired')
    expect(expiredOption).toBeDefined()
    if (expiredOption?.kind === 'garment') {
      expect(expiredOption.photo).toBeNull()
    }

    const swapped = swapClosetPiece(input, look, 'top', 'g-top-expired')
    expect(swapped).not.toBeNull()
    expect(swapped!.key).not.toBe(look.key)
    expect(isClosetLookCurrent(input, swapped!)).toBe(true)

    // Deleting the swapped garment invalidates currency
    const afterDelete = {
      ...input,
      inventory: inventory.filter((p) => p.id !== 'g-top-expired'),
    }
    expect(isClosetLookCurrent(afterDelete, swapped!)).toBe(false)

    // Foreign or excluded piece swap is rejected
    expect(swapClosetPiece(input, look, 'shoes', 'g-heels-untagged')).toBeNull()
    expect(swapClosetPiece(input, look, 'top', 'foreign-garment-999')).toBeNull()

    // Ununderstood constraints invalidate look currency just as styleCloset blocks them
    expect(
      isClosetLookCurrent(
        { ...input, constraints: parseClosetRequest('blorb zqxj', TODAY) },
        swapped!
      )
    ).toBe(false)
  })

  it('never swaps away the last owned piece even when allowCatalog is true', () => {
    const oneOwnedCloset = [item('g-top-only', 'top', { colorFamily: 'white' })]
    const input = {
      constraints: { ...emptyClosetConstraints(TODAY), allowCatalog: true },
      inventory: oneOwnedCloset,
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    }
    const result = styleCloset(input)
    expect(result.state).toBe('ready')
    const look = result.looks[0]!
    const catalogTops = closetSwapOptions(input, look, 'top').filter(
      (p) => p.kind === 'catalog'
    )
    expect(catalogTops.length).toBeGreaterThan(0)
    expect(swapClosetPiece(input, look, 'top', catalogTops[0]!.id)).toBeNull()
  })

  it('editedClosetLooks hides a look recreated by a swap and reverts a swap no longer allowed', () => {
    const inventory = [
      item('g-top-1', 'top', { colorFamily: 'white' }),
      item('g-top-2', 'top', { colorFamily: 'blue' }),
      item('g-bottom-1', 'bottom', { colorFamily: 'black' }),
      item('g-boots', 'shoes', { colorFamily: 'black', subtype: 'ankle-boots' }),
    ]
    const input = {
      constraints: emptyClosetConstraints(TODAY),
      inventory,
      forecast: MILD_DRY_FORECAST,
      now: NOW,
    }
    const result = styleCloset(input)
    expect(result.looks).toHaveLength(2)
    const [first, second] = result.looks as [
      (typeof result.looks)[number],
      (typeof result.looks)[number],
    ]
    const secondTop = second.pieces.find((piece) => piece.category === 'top')!

    // Swapping Look 1's top to Look 2's top recreates Look 2 -> Look 2 is hidden (deduped)
    const swapped = swapClosetPiece(input, first, 'top', secondTop.id)!
    expect(swapped.key).toBe(second.key)
    const deduped = editedClosetLooks(input, result.looks, { [first.key]: swapped })
    expect(deduped).toEqual([{ baseKey: first.key, look: swapped }])

    // When the swapped piece is deleted from the closet, editedClosetLooks falls back to original
    const afterDelete = {
      ...input,
      inventory: inventory.filter((entry) => entry.id !== secondTop.id),
    }
    const reverted = editedClosetLooks(afterDelete, [first], { [first.key]: swapped })
    expect(reverted).toEqual([{ baseKey: first.key, look: first }])
  })

  it('property-style: no look, swap option, or saved payload ever holds an excluded, foreign, not-ready, or unopted catalog piece', () => {
    const rng = createSeededRng(0x91c0_5e71)
    const totals = { looks: 0, swaps: 0, saved: 0 }

    for (let trial = 0; trial < 150; trial += 1) {
      const scenario = buildTrialScenario(trial, rng)
      const result = styleCloset(scenario.input)

      for (const issue of result.issues) {
        if (issue.kind !== 'choose') continue
        for (const candidate of issue.candidates) {
          expect(scenario.eligibleById.has(candidate.id)).toBe(true)
        }
      }

      for (const look of result.looks) {
        totals.looks += 1
        expect(look.pieces.some((p) => p.kind === 'garment')).toBe(true)
        for (const piece of look.pieces) {
          assertTrialPieceLegal(scenario, piece)
        }
        totals.swaps += assertTrialLookSwaps(scenario, look)
        totals.saved += assertTrialLookSaved(scenario, look, result.weather)
      }
    }

    expect(totals.looks).toBeGreaterThan(20)
    expect(totals.swaps).toBeGreaterThan(10)
    expect(totals.saved).toBeGreaterThan(10)
  })
})

type TrialRng = {
  next: () => number
  pick: <T>(list: readonly T[]) => T
}

function createSeededRng(initial: number): TrialRng {
  let seed = initial
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 0x1_0000_0000
  }
  return {
    next,
    pick: (list) => list[Math.floor(next() * list.length)]!,
  }
}

const TRIAL_CATEGORIES: readonly SampleGarmentCategory[] = [
  'outerwear',
  'top',
  'dress',
  'bottom',
  'shoes',
  'accessory',
]
const TRIAL_RANGES: readonly ComfortRange[] = ['cold', 'cool', 'mild', 'warm', 'hot']
const TRIAL_COLORS: readonly (GarmentColorFamily | null)[] = [
  'black',
  'white',
  'blue',
  'red',
  'green',
  null,
]
const TRIAL_MATERIALS: readonly (SampleGarmentMaterial | null)[] = [
  'cotton',
  'denim',
  'leather',
  'wool',
  'linen',
  null,
]
const TRIAL_SUBTYPES: Record<SampleGarmentCategory, readonly (GarmentSubtype | null)[]> =
  {
    outerwear: ['blazer', 'moto-jacket', null],
    top: ['tank', 'camisole', null],
    dress: [null],
    bottom: ['mini-skirt', 'midi-skirt', 'leggings', null],
    shoes: ['ankle-boots', 'knee-boots', null],
    accessory: ['tights', null],
  }
const TRIAL_TERMS: readonly ClosetTerm[] = [
  { garment: 'jacket', color: 'black' },
  { garment: 'heels' },
  { garment: 'boots' },
  { garment: 'sneakers' },
  { garment: 'skirt' },
  { garment: 'dress' },
  { garment: 'top', color: 'blue' },
  { color: 'red' },
  { material: 'denim' },
  { material: 'leather' },
]
const TRIAL_WEATHERS: readonly ClosetConstraints['weather'][] = [
  'forecast',
  'unchecked',
  'mild-dry',
  'cool-dry',
  'cool-rainy',
  'warm-dry',
]

function buildTrialInventory(trial: number, rng: TrialRng): ClosetInventoryItem[] {
  const size = 4 + Math.floor(rng.next() * 12)
  return Array.from({ length: size }, (_, i) => {
    const category = rng.next() < 0.08 ? null : rng.pick(TRIAL_CATEGORIES)
    const expiresAt = rng.next() < 0.8 ? FUTURE_EXPIRY : PAST_EXPIRY
    return {
      id: `t${trial}-g${i}`,
      status: rng.next() < 0.8 ? 'ready' : rng.pick(['pending', 'failed', 'draft']),
      retentionStatus: rng.next() < 0.85 ? 'active' : rng.pick(['deleted', 'archived']),
      category,
      comfortRange: rng.next() < 0.08 ? null : rng.pick(TRIAL_RANGES),
      subtype: category ? rng.pick(TRIAL_SUBTYPES[category]) : null,
      material: rng.pick(TRIAL_MATERIALS),
      colorFamily: rng.pick(TRIAL_COLORS),
      imageAccess:
        rng.next() < 0.7
          ? { url: `https://cdn.example/t${trial}-g${i}.jpg`, expiresAt }
          : null,
    }
  })
}

function buildTrialScenario(trial: number, rng: TrialRng) {
  const inventory = buildTrialInventory(trial, rng)
  const eligibleById = new Map<string, ClosetOwnedPiece>(
    inventory.flatMap((entry): [string, ClosetOwnedPiece][] =>
      isStylePieceTagged(entry)
        ? [
            [
              entry.id,
              {
                kind: 'garment',
                id: entry.id,
                category: entry.category,
                comfortRange: entry.comfortRange,
                subtype: entry.subtype ?? null,
                material: entry.material ?? null,
                colorFamily: entry.colorFamily ?? null,
                photo: null,
              },
            ],
          ]
        : []
    )
  )
  const include = Array.from({ length: Math.floor(rng.next() * 3) }, () =>
    rng.pick(TRIAL_TERMS)
  )
  const exclude = Array.from({ length: Math.floor(rng.next() * 3) }, () =>
    rng.pick(TRIAL_TERMS)
  )
  const cleared = [
    'foreign-cleared-id',
    ...exclude.flatMap((term) =>
      inventory
        .filter(() => rng.next() < 0.15)
        .map((entry) => closetClearedKey(term, entry.id))
    ),
  ]
  const picks: Record<string, string> = {}
  for (const term of include) {
    if (rng.next() < 0.3) {
      picks[closetTermKey(term)] =
        rng.next() < 0.5 ? 'foreign-picked-id' : rng.pick(inventory).id
    }
  }
  const constraints: ClosetConstraints = {
    ...emptyClosetConstraints(TODAY),
    weather: rng.pick(TRIAL_WEATHERS),
    include,
    exclude,
    picks,
    cleared,
    allowCatalog: rng.next() < 0.45,
  }
  const forecast =
    rng.next() < 0.35 ? null : rng.next() < 0.5 ? MILD_DRY_FORECAST : COOL_RAINY_FORECAST
  return {
    eligibleById,
    input: { constraints, inventory, forecast, now: NOW },
  }
}

type TrialScenario = ReturnType<typeof buildTrialScenario>

function assertTrialPieceLegal(
  scenario: TrialScenario,
  piece: { kind: 'garment' | 'catalog'; id: string }
) {
  const { allowCatalog, exclude, cleared } = scenario.input.constraints
  if (piece.kind === 'catalog') {
    expect(allowCatalog).toBe(true)
    return
  }
  const owned = scenario.eligibleById.get(piece.id)
  expect(owned).toBeDefined()
  for (const term of exclude) {
    const match = matchClosetTerm(term, owned!)
    expect(match).not.toBe('yes')
    if (match === 'maybe') expect(cleared).toContain(closetClearedKey(term, piece.id))
  }
}

function assertTrialLookSwaps(
  scenario: TrialScenario,
  look: ReturnType<typeof styleCloset>['looks'][number]
): number {
  let swaps = 0
  const { input, eligibleById } = scenario
  const ineligible = input.inventory.find((entry) => !eligibleById.has(entry.id))
  for (const piece of look.pieces) {
    const slot = piece.category
    expect(swapClosetPiece(input, look, slot, 'foreign-garment-id')).toBeNull()
    if (ineligible) {
      expect(swapClosetPiece(input, look, slot, ineligible.id)).toBeNull()
    }
    const options = closetSwapOptions(input, look, slot)
    if (look.pinned.includes(slot)) expect(options).toEqual([])
    for (const option of options) {
      assertTrialPieceLegal(scenario, option)
      const swapped = swapClosetPiece(input, look, slot, option.id)
      if (!swapped) continue
      swaps += 1
      expect(swapped.pieces.some((p) => p.kind === 'garment')).toBe(true)
      for (const nextPiece of swapped.pieces) assertTrialPieceLegal(scenario, nextPiece)
    }
  }
  return swaps
}

function assertTrialLookSaved(
  scenario: TrialScenario,
  look: ReturnType<typeof styleCloset>['looks'][number],
  weather: ReturnType<typeof styleCloset>['weather']
): number {
  const saved = buildClosetSavedLookInput(look, weather, 'Look 1')
  if (look.missing.length > 0) {
    expect(saved).toBeNull()
    return 0
  }
  if (!saved) return 0
  expect(isClosetLookId(saved.lookId)).toBe(true)
  expect(saved.anchorGarmentId).toBeTruthy()
  expect(scenario.eligibleById.has(saved.anchorGarmentId!)).toBe(true)
  expect(saved.composition[0]?.itemId).toBe(saved.anchorGarmentId)
  expect(saved.composition[0]?.kind).toBe('garment')
  for (const entry of saved.composition) {
    assertTrialPieceLegal(scenario, { kind: entry.kind, id: entry.itemId })
  }
  return 1
}

describe('review findings', () => {
  const constraintsFor = (change: Partial<ClosetConstraints>): ClosetConstraints => ({
    ...emptyClosetConstraints(TODAY),
    weather: 'unchecked',
    ...change,
  })
  const closet = [
    item('shoe', 'shoes'),
    item('top', 'top', { colorFamily: 'white' }),
    item('bottom', 'bottom', { colorFamily: 'blue' }),
  ]
  const style = (constraints: ClosetConstraints) =>
    styleCloset({ constraints, inventory: closet, forecast: null, now: NOW })

  it('clears a piece for one exclusion only', () => {
    const heels: ClosetTerm = { garment: 'heels' }
    const black: ClosetTerm = { color: 'black' }
    const cleared = [closetClearedKey(heels, 'shoe')]
    expect(style(constraintsFor({ exclude: [heels], cleared })).state).toBe('ready')
    const both = style(constraintsFor({ exclude: [heels, black], cleared }))
    expect(both.state).toBe('partial')
    expect(both.notices).toContainEqual(
      expect.objectContaining({ kind: 'held-out', term: black })
    )
  })

  it('names the exclusion that empties a slot every look needs', () => {
    const shoes: ClosetTerm = { garment: 'shoes' }
    const result = style(constraintsFor({ exclude: [shoes] }))
    expect(result.looks[0]?.missing).toEqual(['shoes'])
    expect(result.notices).toEqual([
      { kind: 'slot-excluded', category: 'shoes', terms: [shoes] },
    ])
  })

  it('gives no exclusion notice when the closet has nothing for the slot', () => {
    const result = styleCloset({
      constraints: constraintsFor({ exclude: [{ garment: 'heels' }] }),
      inventory: closet.filter(({ id }) => id !== 'shoe'),
      forecast: null,
      now: NOW,
    })
    expect(result.looks[0]?.missing).toEqual(['shoes'])
    expect(result.notices).toEqual([])
  })
})

describe('selection rules', () => {
  const heelsTerm: ClosetTerm = { garment: 'heels' }
  const free = (change: Partial<ClosetConstraints>): ClosetConstraints => ({
    ...emptyClosetConstraints(TODAY),
    weather: 'unchecked',
    ...change,
  })
  const run = (
    constraints: ClosetConstraints,
    inventory: ClosetInventoryItem[] = baseCloset(),
    forecast: ClosetForecast | null = null
  ) => styleCloset({ constraints, inventory, forecast, now: NOW })

  it.each<[SampleGarmentCategory[], boolean]>([
    [['top', 'bottom', 'shoes'], true],
    [['dress', 'shoes', 'outerwear'], true],
    [['top', 'bottom'], false],
    [['top', 'shoes'], false],
    [['dress', 'top', 'shoes'], false],
  ])('isCompleteClosetOutfit %o is %s', (categories, complete) => {
    expect(isCompleteClosetOutfit(new Set(categories))).toBe(complete)
  })

  it('rules denim out of jeans when the tag names another fabric', () => {
    const jeans: ClosetTerm = { garment: 'jeans' }
    const bottom = (material: SampleGarmentMaterial | null): ClosetOwnedPiece => ({
      kind: 'garment',
      id: 'b',
      category: 'bottom',
      comfortRange: 'mild',
      subtype: null,
      material,
      colorFamily: null,
      photo: null,
    })
    expect(matchClosetTerm(jeans, bottom('wool'))).toBe('no')
    expect(matchClosetTerm(jeans, bottom('denim'))).toBe('maybe')
    expect(matchClosetTerm(jeans, bottom(null))).toBe('maybe')
  })

  it('reports a contradiction when another rule holds out every match', () => {
    const closet = [
      item('shoe', 'shoes', { colorFamily: 'red' }),
      item('top', 'top', { colorFamily: 'red' }),
      item('bottom', 'bottom', { colorFamily: 'red' }),
    ]
    const wanted: ClosetTerm = { garment: 'shoes', color: 'red' }
    const result = run(free({ include: [wanted], exclude: [heelsTerm] }), closet)
    expect(result.issues).toEqual([
      { kind: 'contradiction', term: wanted, excluded: heelsTerm },
    ])
  })

  it('blocks a dress together with jeans, and a jacket ruled out by its category', () => {
    const closet = [
      item('dress', 'dress'),
      item('jeans', 'bottom', { material: 'denim' }),
      item('shoe', 'shoes'),
      item('blazer', 'outerwear', { subtype: 'blazer' }),
    ]
    const dress: ClosetTerm = { garment: 'dress' }
    const bottom: ClosetTerm = { garment: 'bottom' }
    expect(run(free({ include: [dress, bottom] }), closet).issues).toEqual([
      { kind: 'same-slot', terms: [dress, bottom] },
    ])
    const blazer: ClosetTerm = { garment: 'blazer' }
    const outer: ClosetTerm = { garment: 'jacket' }
    expect(run(free({ include: [blazer], exclude: [outer] }), closet).issues).toEqual([
      { kind: 'contradiction', term: blazer, excluded: outer },
    ])
  })

  it('leads with a preferred color and says so', () => {
    const closet = [
      item('a-white', 'top', { colorFamily: 'white' }),
      item('z-blue', 'top', { colorFamily: 'blue' }),
      item('bottom', 'bottom'),
      item('shoe', 'shoes'),
    ]
    const [look] = run(free({ prefer: [{ color: 'blue' }] }), closet).looks
    expect(look?.reason).toBe('preferred')
    expect(look?.pieces.map(({ id }) => id)).toContain('z-blue')
  })

  it('adds an accessory only when asked', () => {
    const closet = [
      item('top', 'top'),
      item('bottom', 'bottom'),
      item('shoe', 'shoes'),
      item('socks', 'accessory', { subtype: 'socks' }),
    ]
    const ids = (constraints: ClosetConstraints) =>
      run(constraints, closet).looks[0]?.pieces.map(({ id }) => id)
    expect(ids(free({}))).not.toContain('socks')
    expect(ids(free({ include: [{ garment: 'socks' }] }))).toContain('socks')
  })

  it('uses described weather without a forecast, and flags a forecast that differs', () => {
    const described = free({ weather: 'forecast', statedWeather: 'warm-dry' })
    expect(run(described).weather).toEqual({ source: 'example', key: 'warm-dry' })
    const differs = run(described, baseCloset(), COOL_RAINY_FORECAST)
    expect(differs.weather.source).toBe('forecast')
    expect(differs.notices).toContainEqual({ kind: 'forecast-differs' })
    const agrees = run(
      free({ weather: 'forecast', statedWeather: 'mild-dry' }),
      baseCloset(),
      MILD_DRY_FORECAST
    )
    expect(agrees.notices).not.toContainEqual({ kind: 'forecast-differs' })
  })

  it('refuses a stale look: no owned piece, a new conflict, or an empty slot to swap', () => {
    const input = {
      constraints: free({}),
      inventory: baseCloset(),
      forecast: null,
      now: NOW,
    }
    const look = styleCloset(input).looks[0]!
    expect(isClosetLookCurrent(input, look)).toBe(true)
    expect(isClosetLookCurrent(input, { ...look, pieces: [] })).toBe(false)
    const conflicting = {
      ...input,
      constraints: free({ include: [{ garment: 'dress', color: 'purple' }] }),
    }
    expect(isClosetLookCurrent(conflicting, look)).toBe(false)
    expect(closetSwapOptions(input, look, 'accessory')).toEqual([])
  })
})

describe('editedClosetLooks PR 366 review findings', () => {
  const constraints: ClosetConstraints = {
    ...emptyClosetConstraints(TODAY),
    weather: 'unchecked',
  }
  const inputOf = (inventory: ClosetInventoryItem[]) => ({
    constraints,
    inventory,
    forecast: null,
    now: NOW,
  })
  const swapTop = (inventory: ClosetInventoryItem[]) => {
    const input = inputOf(inventory)
    const { looks } = styleCloset(input)
    const base = looks[0]!
    const [option] = closetSwapOptions(input, base, 'top')
    const edit = swapClosetPiece(input, base, 'top', option!.id)!
    return { looks: [base], base, edit, edits: { [base.key]: edit } }
  }

  it('keeps a swap on a look with an open slot, which still cannot be saved', () => {
    const inventory = baseCloset().filter(({ category }) => category !== 'shoes')
    const { looks, edit, edits } = swapTop(inventory)
    expect(edit.missing).toEqual(['shoes'])
    const input = inputOf(inventory)
    expect(editedClosetLooks(input, looks, edits)[0]!.look.key).toBe(edit.key)
    expect(isClosetLookCurrent(input, edit)).toBe(false)
  })

  it('shows a swapped look with the photos of the newest closet read', () => {
    const { looks, edit, edits } = swapTop(baseCloset())
    const resigned = baseCloset().map((garment) => ({
      ...garment,
      imageAccess: {
        url: `https://cdn.example/${garment.id}-new.jpg`,
        expiresAt: FUTURE_EXPIRY,
      },
    }))
    const [shown] = editedClosetLooks(inputOf(resigned), looks, edits)
    expect(shown!.look.key).toBe(edit.key)
    for (const piece of shown!.look.pieces)
      expect(piece.kind === 'garment' && piece.photo?.url).toBe(
        `https://cdn.example/${piece.id}-new.jpg`
      )
  })

  it('falls back to the first look when the swapped piece leaves the closet', () => {
    const { looks, base, edit, edits } = swapTop(baseCloset())
    const top = edit.pieces.find(({ category }) => category === 'top')!
    const rest = baseCloset().filter(({ id }) => id !== top.id)
    expect(editedClosetLooks(inputOf(rest), looks, edits)[0]!.look).toBe(base)
  })
})
