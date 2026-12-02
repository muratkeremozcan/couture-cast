// Learning path Step 66: One app shell and visual system.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-66-one-app-shell-and-visual-system
// Story CC-7.9 D9: the shell's strings (the top bar's back label and the error and not-found
// screens) ship in all ten web locales, translated, with the same placeholders.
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
  type Catalog,
} from './testing/locale-catalogs'

/** Every `shell.*` string, keyed by its dotted path under `shell`. */
function shellStrings(catalog: Catalog): Map<string, string> {
  return flattenCatalog(catalog.shell)
}

const reference = shellStrings(CATALOGS['en-US'])

describe('7.9 shell strings (web)', () => {
  it('7.9-I18N-WEB-SHELL-01 holds the back label in en-US', () => {
    expect(reference.get('back')).toBe('Back')
  })

  it.each(SUPPORTED_LOCALES)(
    '7.9-I18N-WEB-SHELL-02 %s carries every shell key, non-empty, with the same placeholders',
    (locale) => {
      const catalog = shellStrings(CATALOGS[locale])
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
      expect(emptyKeys(catalog), `${locale} empty values`).toEqual([])
      expect(
        placeholderMismatches(reference, catalog, { ordered: true }),
        `${locale} placeholders`
      ).toEqual([])
    }
  )

  it.each(NON_ENGLISH_LOCALES)(
    '7.9-I18N-WEB-SHELL-03 %s translates every shell string',
    (locale) => {
      expect(untranslatedKeys(reference, shellStrings(CATALOGS[locale]), locale)).toEqual(
        []
      )
    }
  )
})
