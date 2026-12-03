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
import { DEFAULT_LOCALE, resolveSupportedLocale, resolveWebLocale } from './index'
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
  descriptionLabel: ['fr-FR', 'fr-CA'],
  occasionsLabel: ['fr-FR', 'fr-CA'],
  'occasions.casual': ['it-IT', 'es-419', 'pt-PT', 'pt-BR'],
  'occasions.formal': ['es-419', 'pt-PT', 'pt-BR'],
  'occasions.sport': ['fr-FR', 'fr-CA', 'it-IT', 'de-DE'],
  // German says "warm" for the warm comfort range too.
  'comfort.warm': ['de-DE'],
}

function capsuleTree(catalog: Catalog): Record<string, unknown> {
  const wardrobe = catalog.wardrobe as Record<string, unknown> | undefined
  return (wardrobe?.capsules ?? {}) as Record<string, unknown>
}

const reference = flattenCatalog(capsuleTree(ENGLISH_CATALOG))

describe('4.3 wardrobe capsule locale parity', () => {
  it('4.3-I18N-WEB-01 ships a capsule tree for every supported locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(Object.keys(capsuleTree(CATALOGS[locale])).length, locale).toBeGreaterThan(0)
    }
  })

  it('4.3-I18N-WEB-02 uses an identical key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(capsuleTree(CATALOGS[locale]))
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  it('4.3-I18N-WEB-03 keeps interpolation placeholders identical across locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(capsuleTree(CATALOGS[locale]))
      expect(placeholderMismatches(reference, catalog), `${locale} placeholders`).toEqual(
        []
      )
    }
  })

  it('4.3-I18N-WEB-04 provides both plural forms wherever English does', () => {
    const pluralKeys = [...reference.keys()].filter((key) => key.endsWith('_one'))
    expect(pluralKeys.length).toBeGreaterThan(0)

    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(capsuleTree(CATALOGS[locale]))
      for (const oneKey of pluralKeys) {
        const otherKey = oneKey.replace(/_one$/, '_other')
        expect(catalog.has(oneKey), `${locale}.${oneKey}`).toBe(true)
        expect(catalog.has(otherKey), `${locale}.${otherKey}`).toBe(true)
      }
    }
  })

  /** An untranslated value means the catalog silently fell back to English. */
  it('4.3-I18N-WEB-05 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(capsuleTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(reference, catalog, locale, APPROVED_COGNATES),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })

  it('4.3-I18N-WEB-06 never ships an empty string', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(emptyKeys(flattenCatalog(capsuleTree(CATALOGS[locale]))), locale).toEqual([])
    }
  })
})

/**
 * Story CC-7.9 D9: the capsules screen, the capsule builder and the tag editor read every
 * member-facing string from the catalogs. These are the keys that replaced hard-coded English.
 */
const CC_7_9_CAPSULE_KEYS = [
  'signIn',
  'subtitle',
  'filterOccasionLabel',
  'loading',
  'favoriteCapsule',
  'garmentCount_one',
  'garmentCount_many',
  'garmentCount_other',
  'status.ready',
  'status.needsRepair',
  'editAction',
  'deleteAction',
  'truncation',
  'cancelDeletion',
  'cancel',
  'builderDescription',
  'repairRemoved_one',
  'repairRemoved_many',
  'repairRemoved_other',
  'reloadLatest',
  'garmentFallback',
  'garmentNoun',
  'untagged',
  'garmentLabel',
  'garmentLabelWithComfort',
  'category.top',
  'category.bottom',
  'category.outerwear',
  'category.dress',
  'category.shoes',
  'category.accessory',
  'comfort.cold',
  'comfort.cool',
  'comfort.mild',
  'comfort.warm',
  'comfort.hot',
] as const

/** Same-spelled words reviewed per locale, as for the capsule tree above. */
const TAG_EDITOR_COGNATES: Record<string, readonly SupportedLocale[]> = {
  'comfort.warm.name': ['de-DE'],
}

function tagEditorTree(catalog: Catalog): Record<string, unknown> {
  const wardrobe = catalog.wardrobe as Record<string, unknown> | undefined
  return (wardrobe?.tagEditor ?? {}) as Record<string, unknown>
}

const tagEditorReference = flattenCatalog(tagEditorTree(ENGLISH_CATALOG))

describe('CC-7.9 capsules and tag editor strings in the catalogs', () => {
  it('7.9-I18N-WEB-01 ships every new capsule key non-empty in all ten locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(capsuleTree(CATALOGS[locale]))
      for (const key of CC_7_9_CAPSULE_KEYS) {
        expect(catalog.get(key)?.trim() ?? '', `${locale}.${key}`).not.toBe('')
      }
    }
  })

  it('7.9-I18N-WEB-02 translates every new capsule key for de-DE', () => {
    const german = flattenCatalog(capsuleTree(CATALOGS['de-DE']))
    const untranslated = untranslatedKeys(
      reference,
      german,
      'de-DE',
      APPROVED_COGNATES
    ).filter((key) => (CC_7_9_CAPSULE_KEYS as readonly string[]).includes(key))
    expect(untranslated).toEqual([])
  })

  it('7.9-I18N-WEB-03 ships the same tag editor key tree, non-empty, in every locale', () => {
    const expected = [...tagEditorReference.keys()]
    expect(expected).toContain('title')
    expect(expected).toContain('comfort.hot.label')
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(tagEditorTree(CATALOGS[locale]))
      expect(keyTreeDiff(tagEditorReference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
      expect(emptyKeys(catalog), `${locale} empty values`).toEqual([])
      expect(
        placeholderMismatches(tagEditorReference, catalog),
        `${locale} placeholders`
      ).toEqual([])
    }
  })

  it('7.9-I18N-WEB-04 leaves no English tag editor value in a non-English catalog', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(tagEditorTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(tagEditorReference, catalog, locale, TAG_EDITOR_COGNATES),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })
})

describe('web locale resolution', () => {
  it('4.3-I18N-WEB-07 prefers an exact supported locale', () => {
    expect(resolveSupportedLocale('pt-BR')).toBe('pt-BR')
    expect(resolveSupportedLocale('fr-CA')).toBe('fr-CA')
    expect(resolveSupportedLocale('en-CA')).toBe('en-CA')
  })

  it('4.3-I18N-WEB-08 normalizes separators and casing', () => {
    expect(resolveSupportedLocale('pt_br')).toBe('pt-BR')
    expect(resolveSupportedLocale('DE-de')).toBe('de-DE')
  })

  it('4.3-I18N-WEB-09 maps an unsupported region to its base language default', () => {
    expect(resolveSupportedLocale('fr-BE')).toBe('fr-FR')
    expect(resolveSupportedLocale('pt-AO')).toBe('pt-PT')
    expect(resolveSupportedLocale('es-MX')).toBe('es-419')
    expect(resolveSupportedLocale('en-GB')).toBe('en-US')
  })

  it('4.3-I18N-WEB-10 returns null for a language we do not ship', () => {
    expect(resolveSupportedLocale('ja-JP')).toBeNull()
  })

  it('4.3-I18N-WEB-11 prefers the saved profile locale over the browser', () => {
    expect(
      resolveWebLocale({ profileLocale: 'tr-TR', browserLanguages: ['fr-FR'] })
    ).toBe('tr-TR')
  })

  it('4.3-I18N-WEB-12 falls back through browser languages then to en-US', () => {
    expect(
      resolveWebLocale({ profileLocale: null, browserLanguages: ['ja-JP', 'it-IT'] })
    ).toBe('it-IT')
    expect(resolveWebLocale({ profileLocale: null, browserLanguages: ['ja-JP'] })).toBe(
      DEFAULT_LOCALE
    )
    expect(resolveWebLocale({})).toBe(DEFAULT_LOCALE)
  })
})
