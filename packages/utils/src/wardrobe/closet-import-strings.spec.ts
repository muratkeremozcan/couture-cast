// Learning path Step 128: Review and save imported pieces.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-128-review-and-save-imported-pieces
import { describe, expect, it } from 'vitest'
import { GUEST_PREVIEW_LOCALES } from '../sample-wardrobe/strings'
import { closetImportStrings } from './closet-import-strings'

function labels(value: unknown, path = ''): [path: string, text: string][] {
  if (typeof value === 'string') return [[path, value]]
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, child]) => labels(child, `${path}.${key}`))
}

const english = labels(closetImportStrings('en-US'))

describe('CC-9.2 closet import localization', () => {
  it.each(GUEST_PREVIEW_LOCALES)('[P1] [9.2-A11Y] has every label in %s', (locale) => {
    const localized = labels(closetImportStrings(locale))
    expect(localized.map(([path]) => path)).toEqual(english.map(([path]) => path))
    for (const [path, text] of localized) expect(text.trim(), path).not.toBe('')
  })

  it.each(GUEST_PREVIEW_LOCALES.filter((locale) => !locale.startsWith('en')))(
    '[P1] [9.2-A11Y] translates the review copy in %s',
    (locale) => {
      const copy = closetImportStrings(locale)
      const source = closetImportStrings('en-US')
      for (const key of [
        'entry',
        'review',
        'intro',
        'keep',
        'noImage',
        'addPhoto',
        'photoInvalid',
        'match',
        'saved',
        'unresolved',
        'failed',
        'finalFailure',
        'unavailable',
        'expired',
        'saveFailed',
      ] as const)
        expect(copy[key], key).not.toBe(source[key])
    }
  )

  it('[P1] [9.2-A11Y] names a color in the member language with a capital', () => {
    expect(closetImportStrings('en-US').color('blue')).toBe('Blue')
    const german = closetImportStrings('de-DE').color('blue')
    expect(german).not.toBe('Blue')
    expect(german[0]).toBe(german[0]?.toLocaleUpperCase('de-DE'))
  })

  it.each([undefined, 'xx-ZZ'])(
    '[P1] [9.2-A11Y] falls back to English for %s',
    (locale) => {
      expect(labels(closetImportStrings(locale))).toEqual(english)
    }
  )
})
