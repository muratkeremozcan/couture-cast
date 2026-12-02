// Learning path Step 32: Wardrobe onboarding and silhouette setup.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-32-wardrobe-onboarding-and-silhouette-setup
// Story 4.4 Task 6 owner: locale parity for the new wardrobe.onboarding /
// wardrobe.silhouette key trees, mirroring wardrobe-capsules-locales.spec.ts's
// pattern for Story 4.3's capsule keys.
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
 * "Silhouette" is a French loanword also used unchanged in German and Italian,
 * so those locales legitimately keep the English spelling for that one title.
 */
const APPROVED_COGNATES: Record<string, readonly SupportedLocale[]> = {
  'silhouette.title': ['de-DE', 'fr-CA', 'fr-FR', 'it-IT'],
}

function onboardingSilhouetteTree(catalog: Catalog): Record<string, unknown> {
  const wardrobe = (catalog.wardrobe ?? {}) as Record<string, unknown>
  return {
    onboarding: wardrobe.onboarding ?? {},
    silhouette: wardrobe.silhouette ?? {},
  }
}

const reference = flattenCatalog(onboardingSilhouetteTree(ENGLISH_CATALOG))

describe('4.4 mobile wardrobe onboarding/silhouette locale parity', () => {
  // Step 58 round 5 adds wardrobe.silhouette.errors.session_changed (32 to 33); Story CC-7.9 D9
  // adds wardrobe.silhouette.sign_in_required, the signed-out line that was hard-coded (34).
  it('4.4-I18N-MOB-01 ships 34 onboarding + silhouette keys in the reference catalog', () => {
    expect(reference.size).toBe(34)
  })

  it('4.4-I18N-MOB-02 uses an identical key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(onboardingSilhouetteTree(CATALOGS[locale]))
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  it('4.4-I18N-MOB-03 keeps interpolation placeholders identical across locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(onboardingSilhouetteTree(CATALOGS[locale]))
      expect(placeholderMismatches(reference, catalog), `${locale} placeholders`).toEqual(
        []
      )
    }
  })

  it('4.4-I18N-MOB-04 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(onboardingSilhouetteTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(reference, catalog, locale, APPROVED_COGNATES),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })

  it('4.4-I18N-MOB-05 never ships an empty string', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(
        emptyKeys(flattenCatalog(onboardingSilhouetteTree(CATALOGS[locale]))),
        `${locale} empty values`
      ).toEqual([])
    }
  })

  it('4.4-I18N-MOB-06 uses the snake_case convention already established on Mobile', () => {
    for (const key of reference.keys()) {
      const segments = key.split('.')
      for (const segment of segments) {
        expect(segment, key).toMatch(/^[a-z][a-z0-9_]*$/)
      }
    }
  })
})
