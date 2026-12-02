// Learning path Step 45: Client location capture.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-45-client-location-capture
// Story 1.2b: every locations key ships in all ten mobile locales.
import {
  emptyKeys,
  flattenCatalog,
  keyTreeDiff,
  placeholderMismatches,
  untranslatedKeys,
} from '@couture/utils/testing/locale-parity'
import { describe, expect, it } from 'vitest'

import {
  ENGLISH_CATALOG,
  LOCALE_CATALOGS as CATALOGS,
  NON_ENGLISH_LOCALES,
  SUPPORTED_LOCALES,
  type Catalog,
} from './testing/locale-catalogs'

function locationsTree(catalog: Catalog): unknown {
  return catalog.locations ?? {}
}

const reference = flattenCatalog(locationsTree(ENGLISH_CATALOG))

describe('1.2b locations locale parity (mobile)', () => {
  it('1.2b-I18N-MOB-01 ships a locations tree for every supported locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(flattenCatalog(locationsTree(CATALOGS[locale])).size, locale).toBe(
        reference.size
      )
    }
    expect(reference.size).toBeGreaterThan(30)
  })

  it('1.2b-I18N-MOB-02 uses an identical key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(locationsTree(CATALOGS[locale]))
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  it('1.2b-I18N-MOB-03 keeps interpolation placeholders identical across locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(locationsTree(CATALOGS[locale]))
      expect(placeholderMismatches(reference, catalog), `${locale} placeholders`).toEqual(
        []
      )
    }
  })

  /** An untranslated value means the catalog silently fell back to English. */
  it('1.2b-I18N-MOB-04 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(locationsTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(reference, catalog, locale),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })

  it('1.2b-I18N-MOB-05 never ships an empty string', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(
        emptyKeys(flattenCatalog(locationsTree(CATALOGS[locale]))),
        `${locale} empty values`
      ).toEqual([])
    }
  })

  it('1.2b-I18N-MOB-06 matches the canonical en-US strings', () => {
    expect(reference.get('title')).toBe('Locations')
    expect(reference.get('limit')).toBe(
      'You have saved three locations. Delete one to add another.'
    )
    expect(reference.get('guided.add')).toBe('Add a location')
    expect(reference.get('errors.provider_unavailable')).toBe(
      'City search is temporarily unavailable. Try again.'
    )
  })
})
