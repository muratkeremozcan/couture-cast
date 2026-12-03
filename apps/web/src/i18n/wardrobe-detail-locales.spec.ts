// Learning path Step 63: Garment detail and tag edit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-63-garment-detail-and-tag-edit
// Learning path Step 64: Garment delete (wardrobe.detail.delete* keys).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-64-garment-delete
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-120-count-plural-forms-in-every-locale
import fs from 'node:fs'
import {
  emptyKeys,
  flattenCatalog,
  untranslatedKeys,
} from '@couture/utils/testing/locale-parity'
import { describe, expect, it } from 'vitest'
import { supportedLocales } from '@couture/api-client/contracts/http'
import { DEFAULT_LOCALE } from './index'
import { LOCALE_CATALOGS, SUPPORTED_LOCALES } from './testing/locale-catalogs'

type DetailCatalog = Record<string, string>

const REQUIRED_KEYS = [
  'back',
  'category',
  'material',
  'comfort',
  'noMaterial',
  'editTags',
  'done',
  'cancel',
  'noChanges',
  'conflict',
  'notAllowed',
  'undoFailed',
  'missing',
  'loading',
  'loadFailed',
  'delete',
  'deleteConfirmTitle_one',
  'deleteConfirmTitle_many',
  'deleteConfirmTitle_other',
  'deleteConfirmAccept',
  'deleteCancel',
  'deleteSucceeded',
  'deleteUndone',
  'deleteFailed',
  'deleteUsageFailed',
] as const

const PLURAL_KEYS = REQUIRED_KEYS.filter((key) => /_(one|many|other)$/.test(key))
const PLAIN_KEYS = REQUIRED_KEYS.filter((key) => !PLURAL_KEYS.includes(key))

const json = (relative: string) =>
  JSON.parse(fs.readFileSync(new URL(relative, import.meta.url), 'utf8')) as {
    wardrobe?: { detail?: DetailCatalog }
  }

const catalogs = SUPPORTED_LOCALES.map((locale) => ({
  locale,
  web: (LOCALE_CATALOGS[locale].wardrobe as { detail?: DetailCatalog } | undefined)
    ?.detail,
  mobile: json(`../../../mobile/assets/locales/${locale}.json`).wardrobe?.detail,
}))

const baseline = catalogs.find((item) => item.locale === DEFAULT_LOCALE)!

describe('wardrobe.detail catalog parity (web)', () => {
  it('covers all 10 supported locales', () => {
    expect([...SUPPORTED_LOCALES].sort()).toEqual([...supportedLocales].sort())
    expect(catalogs).toHaveLength(10)
  })

  it.each(catalogs)(
    '$locale has every wardrobe.detail key, matching web and mobile',
    ({ locale, web, mobile }) => {
      expect(web).toBeDefined()
      expect(mobile).toBeDefined()
      expect(Object.keys(web!).sort()).toEqual([...REQUIRED_KEYS].sort())
      expect(web).toEqual(mobile)

      for (const key of REQUIRED_KEYS) {
        const value = web![key]
        expect(typeof value).toBe('string')
        expect(value).not.toContain('wardrobe.detail.')
      }
      expect(emptyKeys(flattenCatalog(web)), `${locale} empty values`).toEqual([])
      for (const key of PLAIN_KEYS) {
        expect(web![key]).not.toMatch(/\{\{|\}\}/)
      }
      // Plural forms interpolate the count and nothing else.
      for (const key of PLURAL_KEYS) {
        expect(web![key]).toContain('{{count}}')
        expect(web![key]!.replace('{{count}}', '')).not.toMatch(/\{\{|\}\}/)
      }

      if (!locale.startsWith('en-')) {
        expect(
          untranslatedKeys(flattenCatalog(baseline.web), flattenCatalog(web), locale),
          `${locale} should be translated`
        ).toEqual([])
      }
    }
  )
})
