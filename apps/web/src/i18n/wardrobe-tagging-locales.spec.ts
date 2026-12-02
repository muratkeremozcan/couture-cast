// Learning path Step 58: Hosted wardrobe workers and manual tagging.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#hosted-wardrobe-workers-and-manual-tagging
import {
  flattenCatalog,
  keyTreeDiff,
  untranslatedKeys,
} from '@couture/utils/testing/locale-parity'
import { describe, expect, it } from 'vitest'
import {
  LOCALE_CATALOGS,
  NON_ENGLISH_LOCALES,
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from './testing/locale-catalogs'

/** What the tag step shows before the API names the mode, and in manual mode. */
const KEYS = ['loading', 'pending_desc', 'manual_desc'] as const

/** The `wardrobe.tagging` strings of one locale, as dotted key to value. */
function tagging(locale: SupportedLocale): Map<string, string> {
  const wardrobe = LOCALE_CATALOGS[locale].wardrobe as { tagging?: unknown } | undefined
  return flattenCatalog(wardrobe?.tagging)
}

const reference = tagging('en-US')

describe('web tagging copy that must not promise suggestions', () => {
  it('has the same keys in all ten locales', () => {
    const expected = new Map(KEYS.map((key) => [key, key]))
    for (const locale of SUPPORTED_LOCALES) {
      expect(keyTreeDiff(expected, tagging(locale)), locale).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  it.each(KEYS)('has %s translated outside English', (key) => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(tagging(locale).get(key), `${key} in ${locale}`).toBeTruthy()
    }
    for (const locale of NON_ENGLISH_LOCALES) {
      expect(
        untranslatedKeys(reference, tagging(locale), locale),
        `${key} in ${locale}`
      ).not.toContain(key)
    }
  })

  it('words the English copy without smart, suggest or AI', () => {
    for (const locale of ['en-US', 'en-CA'] as const) {
      for (const key of KEYS) {
        expect(tagging(locale).get(key), `${key} in ${locale}`).not.toMatch(
          /\bsmart\b|\bsuggest|\bAI\b/i
        )
      }
    }
  })
})
