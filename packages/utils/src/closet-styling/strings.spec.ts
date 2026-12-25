import { describe, expect, it } from 'vitest'
import type { SampleGarmentCategory } from '../sample-wardrobe/types'
import {
  closetRequestTextSupported,
  closetTermLabel,
  formatClosetString,
  getClosetStylingStrings,
} from './strings'

const ALL_LOCALES = [
  'en-US',
  'en-CA',
  'es-419',
  'fr-CA',
  'fr-FR',
  'tr-TR',
  'de-DE',
  'it-IT',
  'pt-BR',
  'pt-PT',
] as const

const EN_CATEGORIES: Record<SampleGarmentCategory, string> = {
  outerwear: 'Jacket',
  top: 'Top',
  dress: 'Dress',
  bottom: 'Bottom',
  shoes: 'Shoes',
  accessory: 'Accessory',
}

describe('closet styling strings', () => {
  it('supports English text input only for English locales and hides examples elsewhere', () => {
    expect(closetRequestTextSupported('en-US')).toBe(true)
    expect(closetRequestTextSupported('en-CA')).toBe(true)
    expect(closetRequestTextSupported('en')).toBe(true)

    for (const locale of ALL_LOCALES.filter((l) => !l.startsWith('en-'))) {
      expect(closetRequestTextSupported(locale)).toBe(false)
      expect(getClosetStylingStrings(locale).examples).toEqual([])
    }

    expect(getClosetStylingStrings('en-US').examples.length).toBeGreaterThan(0)
    expect(getClosetStylingStrings('en-CA').examples.length).toBeGreaterThan(0)
    expect(getClosetStylingStrings('en-US').colors.gray).toBe('gray')
    expect(getClosetStylingStrings('en-CA').colors.gray).toBe('grey')
  })

  it('provides non-empty strings and intact placeholders across all ten app locales', () => {
    for (const locale of ALL_LOCALES) {
      const bundle = getClosetStylingStrings(locale)
      for (const [key, value] of Object.entries(bundle)) {
        if (key === 'examples') continue
        if (typeof value === 'string') {
          expect(value.trim().length, `${locale}.${key}`).toBeGreaterThan(0)
        } else {
          for (const [nestedKey, nestedValue] of Object.entries(value)) {
            expect(
              nestedValue.trim().length,
              `${locale}.${key}.${nestedKey}`
            ).toBeGreaterThan(0)
          }
        }
      }

      expect(bundle.remove).toContain('{item}')
      expect(bundle.choose).toContain('{item}')
      expect(bundle.notOwned).toContain('{item}')
      expect(bundle.comfort).toContain('{item}')
      expect(bundle.protection).toContain('{item}')
      expect(bundle.heldOut).toContain('{item}')
      expect(bundle.contradiction).toContain('{item}')
      expect(bundle.contradiction).toContain('{excluded}')
      expect(bundle.missing).toContain('{items}')
      expect(bundle.sameSlot).toContain('{items}')
      expect(bundle.look).toContain('{number}')
      expect(bundle.unused).toContain('{words}')
    }
  })

  it('formats category, extra-word, subtype, and bare attribute terms', () => {
    expect(
      closetTermLabel(
        { garment: 'jacket', color: 'black', material: 'leather' },
        'en-US',
        EN_CATEGORIES
      )
    ).toBe('Jacket (black, leather)')

    expect(
      closetTermLabel({ garment: 'heels', color: 'red' }, 'en-US', EN_CATEGORIES)
    ).toBe('heels (red)')

    expect(
      closetTermLabel({ garment: 'blazer', color: 'gray' }, 'en-CA', EN_CATEGORIES)
    ).toContain('grey')

    expect(closetTermLabel({ color: 'blue' }, 'en-US', EN_CATEGORIES)).toBe('blue')
    expect(closetTermLabel({ material: 'linen' }, 'en-US', EN_CATEGORIES)).toBe('linen')
    expect(closetTermLabel({}, 'en-US', EN_CATEGORIES)).toBe('')
  })

  it('interpolates template placeholders via formatClosetString', () => {
    const en = getClosetStylingStrings('en-US')
    expect(formatClosetString(en.look, { number: 2 })).toBe('Look 2')
    expect(
      formatClosetString(en.contradiction, { item: 'Jacket (black)', excluded: 'Jacket' })
    ).toBe('You asked to use Jacket (black) and to leave out Jacket. Remove one.')
  })
})
