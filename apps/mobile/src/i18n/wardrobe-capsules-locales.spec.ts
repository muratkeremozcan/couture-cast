// Learning path Step 31: Outfit capsule builder.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-31-outfit-capsule-builder
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-120-count-plural-forms-in-every-locale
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
  type SupportedLocale,
} from './testing/locale-catalogs'

/**
 * Cognates that are legitimately spelled identically in some target languages.
 * Listing the expected locales keeps an unlisted match failing as a suspected
 * English fallback.
 */
const APPROVED_COGNATES: Record<string, readonly SupportedLocale[]> = {
  descriptionLabel: ['fr-FR', 'fr-CA'],
  occasionsLabel: ['fr-FR', 'fr-CA'],
  'occasions.casual': ['it-IT', 'es-419', 'pt-PT', 'pt-BR'],
  'occasions.formal': ['es-419', 'pt-PT', 'pt-BR'],
  'occasions.sport': ['fr-FR', 'fr-CA', 'it-IT', 'de-DE'],
  // Story CC-7.9: German says "warm" too (the web catalog approves the same cognate).
  'comfort.warm': ['de-DE'],
}

function capsuleTree(catalog: Catalog): Record<string, unknown> {
  const wardrobe = catalog.wardrobe as Record<string, unknown> | undefined
  return (wardrobe?.capsules ?? {}) as Record<string, unknown>
}

const reference = flattenCatalog(capsuleTree(ENGLISH_CATALOG))

describe('4.3 mobile wardrobe capsule locale parity', () => {
  // 52, not 49. Three keys were added while localizing the capsule builder
  // modal, all of which had been hardcoded English rendering untranslated on
  // every non-English device: `garmentsSelected` (the garment count),
  // `garmentOrder` (the ordering heading) and `garmentsRange` (the selection
  // bounds hint).
  //
  // `garmentsRange` is rendered by web and not by mobile. The mobile modal
  // already surfaces the same sentence through `errors.garmentCount`, so
  // rendering both put the identical string on screen twice, caught by
  // 4.3-MOB-MODAL-04 and -15, which then matched two elements. The key stays in
  // the mobile catalogs because 4.3-I18N-MOB-06 requires one key tree across
  // both surfaces.
  //
  // 92, not 52. Story CC-7.9 D9 moved the last hard-coded capsule copy into the catalogs: on
  // mobile the sign-in error, the card status and garment count, the truncation notice and, in
  // the builder, the garment fallbacks, the close label, the repair banner, the favorite toggle
  // and the saving label (14 keys); on web the page subtitle, filter, card actions, delete
  // confirmation and builder garment labels (26 keys). Both surfaces carry all 40 for
  // 4.3-I18N-MOB-06.
  // CC-8.16 adds the many forms for unavailableCount, garmentCount and repairRemoved.
  it('4.3-I18N-MOB-01 ships 95 capsule keys in the reference catalog', () => {
    expect(reference.size).toBe(95)
  })

  it('4.3-I18N-MOB-02 uses an identical key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(capsuleTree(CATALOGS[locale]))
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  it('4.3-I18N-MOB-03 keeps interpolation placeholders identical across locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(capsuleTree(CATALOGS[locale]))
      expect(placeholderMismatches(reference, catalog), `${locale} placeholders`).toEqual(
        []
      )
    }
  })

  it('4.3-I18N-MOB-04 provides both plural forms wherever English does', () => {
    const pluralKeys = [...reference.keys()].filter((key) => key.endsWith('_one'))
    expect(pluralKeys.length).toBeGreaterThan(0)

    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(capsuleTree(CATALOGS[locale]))
      for (const oneKey of pluralKeys) {
        expect(catalog.has(oneKey), `${locale}.${oneKey}`).toBe(true)
        expect(
          catalog.has(oneKey.replace(/_one$/, '_other')),
          `${locale} plural other`
        ).toBe(true)
      }
    }
  })

  it('4.3-I18N-MOB-05 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(capsuleTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(reference, catalog, locale, APPROVED_COGNATES),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })

  it('4.3-I18N-MOB-06 matches the web catalogs key for key', async () => {
    const web = (await import('../../../web/src/i18n/locales/en-US.json')) as {
      default: Catalog
    }
    expect(keyTreeDiff(reference, flattenCatalog(capsuleTree(web.default)))).toEqual({
      missing: [],
      extra: [],
    })
  })

  it('4.3-I18N-MOB-07 never ships an empty string', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(
        emptyKeys(flattenCatalog(capsuleTree(CATALOGS[locale]))),
        `${locale} empty values`
      ).toEqual([])
    }
  })
})
