// Learning path Step 120: Count plural forms in every locale.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-120-count-plural-forms-in-every-locale
import {
  COMMUNITY_COUNT_PLURAL_KEYS,
  COUNT_PLURAL_SAMPLES,
  countPluralCatalogIssues,
  countPluralKeys,
  flattenCatalog,
} from '@couture/utils/testing/locale-parity'
import { createInstance } from 'i18next'
import { beforeAll, describe, expect, it } from 'vitest'

import {
  ENGLISH_CATALOG,
  LOCALE_CATALOGS,
  SUPPORTED_LOCALES,
} from './testing/locale-catalogs'

const keys = [
  ...new Set([
    ...countPluralKeys(flattenCatalog(ENGLISH_CATALOG)),
    ...COMMUNITY_COUNT_PLURAL_KEYS,
  ]),
]
const i18n = createInstance()

beforeAll(async () => {
  await i18n.init({
    lng: 'en-US',
    fallbackLng: 'en-US',
    resources: Object.fromEntries(
      SUPPORTED_LOCALES.map((locale) => [
        locale,
        { translation: LOCALE_CATALOGS[locale] },
      ])
    ),
    interpolation: { escapeValue: false },
  })
})

describe.each(SUPPORTED_LOCALES)('CC-8.16 count plurals in %s', (locale) => {
  it('ships every required count form and removes bare community strings', () => {
    expect(
      countPluralCatalogIssues(flattenCatalog(LOCALE_CATALOGS[locale]), locale, keys)
    ).toEqual([])
  })

  it('resolves and interpolates each cardinal category in the selected locale', () => {
    const pluralRules = new Intl.PluralRules(locale)
    expect(Intl.PluralRules.supportedLocalesOf(locale), locale).toEqual([locale])
    expect(COUNT_PLURAL_SAMPLES.map((count) => pluralRules.select(count))).toEqual(
      expect.arrayContaining(pluralRules.resolvedOptions().pluralCategories)
    )

    for (const key of keys) {
      for (const count of COUNT_PLURAL_SAMPLES) {
        const category = pluralRules.select(count)
        const context = `${locale} ${key} [${category}], count ${count}`
        const values = { count, author: 'Sam', label: 'Spotlight' }
        const result = i18n.t(key, { ...values, lng: locale, returnDetails: true })
        expect(result, context).toMatchObject({
          usedLng: locale,
          exactUsedKey: `${key}_${category}`,
        })
        expect(result.res, context).toContain(String(count))
        expect(result.res, context).not.toContain('{{count}}')
        if (!locale.startsWith('en-')) {
          expect(result.res, context).not.toBe(i18n.t(key, { ...values, lng: 'en-US' }))
        }
      }
    }
  })
})

const INFLECTING_LOCALES = SUPPORTED_LOCALES.filter((locale) => locale !== 'tr-TR')
it.each(INFLECTING_LOCALES)(
  'uses distinct community singular and plural wording in %s',
  (lng) => {
    const catalog = flattenCatalog(LOCALE_CATALOGS[lng])
    const pluralCategories = new Intl.PluralRules(lng)
      .resolvedOptions()
      .pluralCategories.filter((category) => category !== 'one')
    for (const key of COMMUNITY_COUNT_PLURAL_KEYS) {
      const singular = catalog.get(`${key}_one`)
      for (const category of pluralCategories) {
        expect(
          catalog.get(`${key}_${category}`),
          `${lng} ${key} [one/${category}]`
        ).not.toBe(singular)
      }
    }
  }
)
