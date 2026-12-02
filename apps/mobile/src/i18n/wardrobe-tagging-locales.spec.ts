// Learning path Step 30: Smart tagging and comfort metadata.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-30-smart-tagging-and-comfort-metadata
// Learning path Step 58: Hosted wardrobe workers and manual tagging.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#hosted-wardrobe-workers-and-manual-tagging
import { flattenCatalog, keyTreeDiff } from '@couture/utils/testing/locale-parity'
import { describe, expect, it } from 'vitest'

import {
  ENGLISH_CATALOG,
  LOCALE_CATALOGS,
  SUPPORTED_LOCALES,
  type Catalog,
} from './testing/locale-catalogs'

type TaggingCopy = Record<string, string>

const taggingOf = (catalog: Catalog) =>
  (catalog.wardrobe as { tagging: TaggingCopy }).tagging

describe('wardrobe smart-tagging locale parity', () => {
  it('keeps every smart-tagging key present in every supported locale', () => {
    const canonical = flattenCatalog(taggingOf(ENGLISH_CATALOG))

    for (const localeId of SUPPORTED_LOCALES.filter((id) => id !== 'en-US')) {
      expect(
        keyTreeDiff(canonical, flattenCatalog(taggingOf(LOCALE_CATALOGS[localeId]))),
        `tagging keys for ${localeId}`
      ).toEqual({ missing: [], extra: [] })
    }
  })
})

/** The copy shown before the API names the mode, in manual mode, and on the close control. */
const NEUTRAL_KEYS = [
  'loading',
  'pending_title',
  'pending_desc',
  'manual_title',
  'manual_desc',
  'close',
] as const

describe('wardrobe tagging copy that must not promise suggestions', () => {
  const locales = SUPPORTED_LOCALES.map((id) => [id, LOCALE_CATALOGS[id]] as const)

  it.each(NEUTRAL_KEYS)(
    'has %s in all ten locales, translated outside English',
    (key) => {
      for (const [localeId, locale] of locales) {
        const value = taggingOf(locale)[key]
        expect(value, `${key} in ${localeId}`).toBeTruthy()
        if (!localeId.startsWith('en-')) {
          expect(value, `${key} in ${localeId}`).not.toBe(taggingOf(ENGLISH_CATALOG)[key])
        }
      }
    }
  )

  it('words the English neutral copy without smart, suggest or AI', () => {
    for (const [localeId, locale] of locales.filter(([id]) => id.startsWith('en-'))) {
      for (const key of NEUTRAL_KEYS) {
        expect(taggingOf(locale)[key], `${key} in ${localeId}`).not.toMatch(
          /\bsmart\b|\bsuggest|\bAI\b/i
        )
      }
    }
  })

  it('has no key left from the retired suggestion-only loading line', () => {
    for (const [localeId, locale] of locales) {
      expect(taggingOf(locale), localeId).not.toHaveProperty('loading_suggestions')
    }
  })
})
