// Learning path Step 33: Affiliate "Shop this look" CTA.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-33-affiliate-shop-this-look-cta
// Story 5.1 Task 7 owner: ten-locale parity for the `commerce.*` tree.
//
// Nothing audits a new key tree by default in this repo: all the existing
// parity specs are subtree-scoped and hard-coded, so a namespace with no spec
// of its own can silently ship English everywhere. This file is the commerce
// namespace's copy of that harness, following
// `wardrobe-capsules-locales.spec.ts`.
//
// `commerce.settings.signedOutHint` is the one key here that decision 16 does
// not list. Decision 17 requires a localized "Sign in to change this" hint on
// the Web settings section, which is the only surface in this story that has to
// render with no session, so the key exists on Web and has no Mobile
// counterpart.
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
 * reviewed and approved rather than left as an English fallback. Empty today:
 * every commerce string has a genuine translation in all nine non-English
 * catalogs. An entry here is an admission, so keep it that way.
 */
const APPROVED_COGNATES: Record<string, readonly SupportedLocale[]> = {}

function commerceTree(catalog: Catalog): Record<string, unknown> {
  // Story 5.2 nests its `premium` namespace under `commerce.*` (Decision 12a)
  // but audits it in `premium-locales.spec.ts`; this spec keeps pinning the
  // 5.1 key set exactly, so the subtree is excluded rather than absorbed.
  const commerce = (catalog.commerce ?? {}) as Record<string, unknown>
  return Object.fromEntries(Object.entries(commerce).filter(([key]) => key !== 'premium'))
}

const reference = flattenCatalog(commerceTree(ENGLISH_CATALOG))

describe('5.1 commerce locale parity', () => {
  it('5.1-I18N-WEB-01 ships a commerce tree for every supported locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(Object.keys(commerceTree(CATALOGS[locale])).length, locale).toBeGreaterThan(
        0
      )
    }
  })

  it('5.1-I18N-WEB-02 uses an identical key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(commerceTree(CATALOGS[locale]))
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  /**
   * The story fixes this tree in decision 16, plus the Web-only signed-out
   * hint. Pinning the exact key set means a later rename or a quiet drop of the
   * disclosure copy fails here rather than in a released build.
   */
  it('5.1-I18N-WEB-03 carries exactly the keys decisions 16 and 17 specify', () => {
    expect([...reference.keys()].sort()).toEqual([
      'settings.disclosure',
      'settings.error',
      'settings.loadError',
      'settings.optOutHelp',
      'settings.optOutLabel',
      'settings.saved',
      'settings.sectionTitle',
      'settings.signedOutHint',
      'shopThisLook.cta',
      'shopThisLook.disclosure',
      'shopThisLook.error',
      'shopThisLook.loading',
      'shopThisLook.opensInBrowser',
      'shopThisLook.partnerLabel',
    ])
  })

  it('5.1-I18N-WEB-04 keeps interpolation placeholders identical across locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(commerceTree(CATALOGS[locale]))
      expect(placeholderMismatches(reference, catalog), `${locale} placeholders`).toEqual(
        []
      )
    }
  })

  /** An untranslated value means the catalog silently fell back to English. */
  it('5.1-I18N-WEB-05 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(commerceTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(reference, catalog, locale, APPROVED_COGNATES),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })

  it('5.1-I18N-WEB-06 never ships an empty string', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(emptyKeys(flattenCatalog(commerceTree(CATALOGS[locale]))), locale).toEqual(
        []
      )
    }
  })

  /**
   * The two disclosure strings are the compliance copy PRD FR5.1 and NFR
   * Security 4 turn on. A truncated translation is the realistic way this
   * regresses, so every locale has to name both the commission and the
   * partner-side sharing rather than only one of them.
   */
  it('5.1-I18N-WEB-07 keeps both disclosures substantive in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(commerceTree(CATALOGS[locale]))
      expect(
        (catalog.get('shopThisLook.disclosure') ?? '').length,
        `${locale} CTA disclosure`
      ).toBeGreaterThan(30)
      expect(
        (catalog.get('settings.disclosure') ?? '').length,
        `${locale} settings disclosure`
      ).toBeGreaterThan(120)
      expect(
        (catalog.get('settings.disclosure') ?? '').includes('CoutureCast'),
        `${locale} settings disclosure names the product`
      ).toBe(true)
    }
  })
})
