// Learning path Step 33: Affiliate "Shop this look" CTA.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-33-affiliate-shop-this-look-cta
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
 * Nothing in the commerce tree qualifies today: every non-English value differs
 * from its English source. The map stays so that a future addition which does
 * collide has to be declared here rather than quietly weakening the rule below.
 */
const APPROVED_COGNATES: Record<string, readonly SupportedLocale[]> = {}

function commerceTree(catalog: Catalog): Record<string, unknown> {
  // Story 5.2 nests its keys under `commerce.premium` and ships its own parity
  // spec (`premium-locales.spec.ts`). Excluding the subtree here keeps this
  // file the 5.1 affiliate suite: one spec owns each key set.
  const commerce = (catalog.commerce ?? {}) as Record<string, unknown>
  return Object.fromEntries(Object.entries(commerce).filter(([key]) => key !== 'premium'))
}

const reference = flattenCatalog(commerceTree(ENGLISH_CATALOG))

describe('5.1 mobile commerce locale parity', () => {
  it('5.1-I18N-MOB-01 ships 14 commerce keys in the reference catalog', () => {
    // Twelve at story 5.1, plus `settings.loadError` and `settings.signedOutHint`,
    // matching web's fourteen. The settings tab is reachable signed out, so it says
    // what signing in unlocks instead of reporting a load failure.
    expect(reference.size).toBe(14)
  })

  it('5.1-I18N-MOB-02 uses an identical key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(commerceTree(CATALOGS[locale]))
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  it('5.1-I18N-MOB-03 keeps interpolation placeholders identical across locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(commerceTree(CATALOGS[locale]))
      expect(placeholderMismatches(reference, catalog), `${locale} placeholders`).toEqual(
        []
      )
    }
  })

  it('5.1-I18N-MOB-04 keeps the partner name interpolated rather than hard-coded', () => {
    // Every locale has to route the partner through the placeholder. A catalog
    // that dropped it would name whichever partner the translator happened to
    // see, on every card.
    for (const locale of SUPPORTED_LOCALES) {
      const value = flattenCatalog(commerceTree(CATALOGS[locale])).get(
        'shopThisLook.partnerLabel'
      )
      expect(value, `${locale} partnerLabel`).toContain('{{partner}}')
    }
  })

  it('5.1-I18N-MOB-05 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(commerceTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(reference, catalog, locale, APPROVED_COGNATES),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })

  it('5.1-I18N-MOB-06 never ships an empty string', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(
        emptyKeys(flattenCatalog(commerceTree(CATALOGS[locale]))),
        `${locale} empty values`
      ).toEqual([])
    }
  })

  it('5.1-I18N-MOB-07 keeps both disclosures present and substantive in every locale', () => {
    // These two strings are the compliance surface: PRD FR5.1 accepts only a
    // disclosure visible before the click, and NFR Security 4 requires the
    // settings paragraph. A locale that shipped a stub for either would pass
    // every other check in this file.
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(commerceTree(CATALOGS[locale]))
      expect(
        (catalog.get('shopThisLook.disclosure') ?? '').length,
        `${locale} CTA disclosure`
      ).toBeGreaterThan(20)
      expect(
        (catalog.get('settings.disclosure') ?? '').length,
        `${locale} settings disclosure`
      ).toBeGreaterThan(80)
    }
  })
})
