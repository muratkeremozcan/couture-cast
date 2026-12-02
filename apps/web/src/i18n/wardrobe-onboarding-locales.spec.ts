// Learning path Step 32: Wardrobe onboarding and silhouette setup.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-32-wardrobe-onboarding-and-silhouette-setup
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
 * Cognates that are legitimately spelled identically in some target languages,
 * reviewed and approved rather than left as an English fallback.
 *
 * Each entry lists the locales where the match is expected, so a new identical
 * value in an unlisted locale still fails as a suspected fallback.
 */
const APPROVED_COGNATES: Record<string, readonly SupportedLocale[]> = {
  'silhouette.title': ['de-DE', 'fr-FR', 'fr-CA', 'it-IT'],
}

function onboardingSilhouetteTree(catalog: Catalog): Record<string, unknown> {
  const wardrobe = catalog.wardrobe as Record<string, unknown> | undefined
  return {
    onboarding: wardrobe?.onboarding ?? {},
    silhouette: wardrobe?.silhouette ?? {},
  }
}

const reference = flattenCatalog(onboardingSilhouetteTree(ENGLISH_CATALOG))

describe('4.4 wardrobe onboarding & silhouette locale parity', () => {
  it('4.4-I18N-WEB-01 ships an onboarding and silhouette tree for every supported locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const tree = flattenCatalog(onboardingSilhouetteTree(CATALOGS[locale]))
      expect(tree.size, locale).toBeGreaterThan(0)
    }
  })

  it('4.4-I18N-WEB-02 uses an identical key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(onboardingSilhouetteTree(CATALOGS[locale]))
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  it('4.4-I18N-WEB-03 keeps interpolation placeholders identical across locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(onboardingSilhouetteTree(CATALOGS[locale]))
      expect(placeholderMismatches(reference, catalog), `${locale} placeholders`).toEqual(
        []
      )
    }
  })

  /** An untranslated value means the catalog silently fell back to English. */
  it('4.4-I18N-WEB-04 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(onboardingSilhouetteTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(reference, catalog, locale, APPROVED_COGNATES),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })

  it('4.4-I18N-WEB-05 never ships an empty string', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(
        emptyKeys(flattenCatalog(onboardingSilhouetteTree(CATALOGS[locale]))),
        locale
      ).toEqual([])
    }
  })

  it('4.4-I18N-WEB-06 matches the canonical en-US source strings from the story', () => {
    const onboarding = ENGLISH_CATALOG.wardrobe as Record<string, unknown>
    const tree = onboarding.onboarding as Record<string, unknown>
    expect(tree.title).toBe('Set up your closet')
    expect(tree.checklistTagged).toBe('{{garment}}: tags confirmed')
    const errors = tree.errors as Record<string, unknown>
    expect(errors.stale).toBe('This step changed. Check the new details and try again.')
  })
})
