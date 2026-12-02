// Learning path Step 66: One app shell and visual system.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-66-one-app-shell-and-visual-system
// Story CC-7.9 D9: the shell's strings (the top bar's back label and the error and not-found
// screens) ship in all ten mobile locales, translated, with the same placeholders.
import {
  emptyKeys,
  flattenCatalog,
  keyTreeDiff,
  placeholderMismatches,
  untranslatedKeys,
} from '@couture/utils/testing/locale-parity'
import { describe, expect, it } from 'vitest'

import {
  LOCALE_CATALOGS as CATALOGS,
  NON_ENGLISH_LOCALES,
  SUPPORTED_LOCALES,
} from './testing/locale-catalogs'

/** Every `shell.*` string, keyed by its dotted path under `shell`. */
const shellStrings = (locale: (typeof SUPPORTED_LOCALES)[number]) =>
  flattenCatalog(CATALOGS[locale].shell)

const reference = shellStrings('en-US')

describe('7.9 shell strings (mobile)', () => {
  it('7.9-I18N-MOB-SHELL-01 holds the back label in en-US', () => {
    expect(reference.get('back')).toBe('Back')
  })

  it.each(SUPPORTED_LOCALES)(
    '7.9-I18N-MOB-SHELL-02 %s carries every shell key, non-empty, with the same placeholders',
    (locale) => {
      const catalog = shellStrings(locale)
      expect(keyTreeDiff(reference, catalog)).toEqual({ missing: [], extra: [] })
      expect(emptyKeys(catalog), `${locale}.shell empty values`).toEqual([])
      expect(
        placeholderMismatches(reference, catalog, { ordered: true }),
        `${locale}.shell placeholders`
      ).toEqual([])
    }
  )

  it.each(NON_ENGLISH_LOCALES)(
    '7.9-I18N-MOB-SHELL-03 %s translates every shell string',
    (locale) => {
      expect(untranslatedKeys(reference, shellStrings(locale), locale)).toEqual([])
    }
  )
})
