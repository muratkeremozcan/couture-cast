import { describe, expect, it } from 'vitest'
import { SAMPLE_CATALOG } from '../sample-wardrobe/catalog'
import { SAMPLE_WEATHER } from '../sample-wardrobe/selector'
import {
  buildClosetSavedLookInput,
  closetSavedWeather,
  isClosetExampleWeather,
  isClosetLookId,
} from './saved'
import type { ClosetCatalogPiece, ClosetLook, ClosetOwnedPiece } from './select'

const ownedTop: ClosetOwnedPiece = {
  kind: 'garment',
  id: 'garment-top-1',
  category: 'top',
  comfortRange: 'mild',
  subtype: null,
  material: 'cotton',
  colorFamily: 'white',
  photo: null,
}

const ownedJacket: ClosetOwnedPiece = {
  kind: 'garment',
  id: 'garment-jacket-1',
  category: 'outerwear',
  comfortRange: 'cool',
  subtype: 'moto-jacket',
  material: 'leather',
  colorFamily: 'black',
  photo: null,
}

const catalogShoesGarment = SAMPLE_CATALOG.garments.find((g) => g.category === 'shoes')!
const catalogShoes: ClosetCatalogPiece = {
  kind: 'catalog',
  id: catalogShoesGarment.id,
  category: 'shoes',
  garment: catalogShoesGarment,
}

describe('closet saved look helpers', () => {
  it('validates closet UUID v4 look IDs strictly', () => {
    expect(isClosetLookId('closet:12345678-1234-4123-8123-123456789abc')).toBe(true)
    expect(isClosetLookId('closet:12345678-1234-1123-8123-123456789abc')).toBe(false)
    expect(isClosetLookId('closet:12345678-1234-4123-c123-123456789abc')).toBe(false)
    expect(isClosetLookId('closet:12345678-1234-4123-8123-123456789ABC')).toBe(false)
    expect(isClosetLookId('12345678-1234-4123-8123-123456789abc')).toBe(false)
    expect(isClosetLookId('')).toBe(false)
  })

  it('recognizes only own SAMPLE_WEATHER keys as example weather', () => {
    for (const key of Object.keys(SAMPLE_WEATHER)) {
      expect(isClosetExampleWeather(key)).toBe(true)
    }
    expect(isClosetExampleWeather('cool-dry')).toBe(true)
    expect(isClosetExampleWeather('unknown')).toBe(false)
    expect(isClosetExampleWeather('Clear')).toBe(false)
    expect(isClosetExampleWeather('toString')).toBe(false)
    expect(isClosetExampleWeather('constructor')).toBe(false)
    expect(isClosetExampleWeather('__proto__')).toBe(false)
  })

  it('maps weather sources to stored weather strings', () => {
    expect(
      closetSavedWeather({
        source: 'forecast',
        forecast: {
          temperature: 14,
          condition: 'Partly Cloudy',
          feelsLike: 13,
          windSpeed: 10,
          precipitationProbability: 15,
          precipitationAmount: 0,
        },
      })
    ).toBe('Partly Cloudy')

    expect(closetSavedWeather({ source: 'example', key: 'cool-rainy' })).toBe(
      'cool-rainy'
    )
    expect(closetSavedWeather({ source: 'none' })).toBe('unknown')
  })

  it('returns null for partial looks or looks with no owned piece', () => {
    const partial: ClosetLook = {
      key: 'top=garment:garment-top-1',
      pieces: [ownedTop],
      pinned: [],
      missing: ['bottom', 'shoes'],
      reason: 'closet',
    }
    expect(buildClosetSavedLookInput(partial, { source: 'none' }, 'Look 1')).toBeNull()

    const catalogOnly: ClosetLook = {
      key: `shoes=catalog:${catalogShoes.id}`,
      pieces: [catalogShoes],
      pinned: [],
      missing: [],
      reason: 'closet',
    }
    expect(
      buildClosetSavedLookInput(catalogOnly, { source: 'none' }, 'Look 1')
    ).toBeNull()
  })

  it('anchors the pinned owned piece at slot 0, preserves order and roles, and produces deterministic IDs without request text', () => {
    const look: ClosetLook = {
      key: `top=garment:garment-top-1|outerwear=garment:garment-jacket-1|shoes=catalog:${catalogShoes.id}`,
      pieces: [ownedTop, ownedJacket, catalogShoes],
      pinned: ['outerwear'],
      missing: [],
      reason: 'requested',
    }

    const payloadA = buildClosetSavedLookInput(
      look,
      { source: 'example', key: 'mild-dry' },
      'Look 1'
    )
    const payloadB = buildClosetSavedLookInput(
      look,
      { source: 'example', key: 'mild-dry' },
      'Look 1'
    )

    expect(payloadA).not.toBeNull()
    expect(payloadA).toEqual(payloadB)
    expect(isClosetLookId(payloadA!.lookId)).toBe(true)
    expect(payloadA).toMatchObject({
      source: 'style_piece',
      weather: 'mild-dry',
      title: 'Look 1',
      anchorGarmentId: 'garment-jacket-1',
      anchorSnapshot: {
        garmentId: 'garment-jacket-1',
        category: 'outerwear',
        comfortRange: 'cool',
      },
      composition: [
        {
          slotIndex: 0,
          category: 'outerwear',
          kind: 'garment',
          itemId: 'garment-jacket-1',
        },
        { slotIndex: 1, category: 'top', kind: 'garment', itemId: 'garment-top-1' },
        { slotIndex: 2, category: 'shoes', kind: 'catalog', itemId: catalogShoes.id },
      ],
      swaps: {},
    })

    // Strict payload keys: never carries raw prompt or request metadata
    expect(Object.keys(payloadA!).sort()).toEqual([
      'anchorGarmentId',
      'anchorSnapshot',
      'composition',
      'lookId',
      'source',
      'swaps',
      'title',
      'weather',
    ])

    // Without a pinned slot, falls back to the first owned piece as anchor
    const unpinned = buildClosetSavedLookInput(
      { ...look, pinned: [], key: `${look.key}|unpinned` },
      { source: 'none' },
      'Look 2'
    )
    expect(unpinned?.anchorGarmentId).toBe('garment-top-1')
    expect(unpinned?.composition[0]?.itemId).toBe('garment-top-1')
    // The id names the pieces, so a different anchor keeps it.
    expect(unpinned?.lookId).toBe(payloadA!.lookId)
  })
})
