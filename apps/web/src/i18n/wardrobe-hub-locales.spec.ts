// Story CC-7.9 D9: the web Wardrobe tab's member-facing strings (wardrobe.hub.*), moved out of
// apps/web/src/app/wardrobe/page.tsx into all 10 web catalogs.
// Learning path Step 66: One app shell and visual system.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-66-one-app-shell-and-visual-system
import {
  emptyKeys,
  flattenCatalog,
  placeholderTokens,
  untranslatedKeys,
} from '@couture/utils/testing/locale-parity'
import { describe, expect, it } from 'vitest'
import { supportedLocales } from '@couture/api-client/contracts/http'
import { DEFAULT_LOCALE } from './index'
import {
  LOCALE_CATALOGS,
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from './testing/locale-catalogs'

type HubCatalog = Record<string, unknown> & { status?: Record<string, string> }

const REQUIRED_KEYS = [
  'loading',
  'emptyTitle',
  'emptyBody',
  'emptyAction',
  'accountFailed',
  'accountFailedShort',
  'setupFailed',
  'addGarment',
  'closetTitle',
  'closetBody',
  'needsTags',
  'taggingSlow',
  'statusRefreshFailed',
  'refreshFailed',
  'silhouetteSaving',
  'detailTitle',
  'categoryAll',
  'categoryFilters',
  'setupProgress',
] as const

/**
 * Every garment status the contract lists today, plus `unknown`: the status list is an open set,
 * and a status the catalogs do not name reads as that localized label (review P2-11).
 */
const STATUS_KEYS = [
  'pending_upload',
  'bytes_uploaded',
  'processing',
  'awaiting_tags',
  'ready',
  'failed',
  'unknown',
] as const

const hubOf = (locale: SupportedLocale) =>
  (LOCALE_CATALOGS[locale].wardrobe as { hub?: HubCatalog } | undefined)?.hub

const catalogs = SUPPORTED_LOCALES.map((locale) => ({ locale, hub: hubOf(locale) }))
const baseline = catalogs.find((item) => item.locale === DEFAULT_LOCALE)!.hub!

describe('wardrobe.hub catalog (web)', () => {
  it('covers all 10 supported locales', () => {
    expect([...SUPPORTED_LOCALES].sort()).toEqual([...supportedLocales].sort())
    expect(catalogs).toHaveLength(10)
  })

  it.each(catalogs)(
    '$locale has every wardrobe.hub key, non-empty',
    ({ locale, hub }) => {
      expect(hub).toBeDefined()
      expect(Object.keys(hub!).sort()).toEqual([...REQUIRED_KEYS, 'status'].sort())
      expect(Object.keys(hub!.status!).sort()).toEqual([...STATUS_KEYS].sort())

      const values = [
        ...REQUIRED_KEYS.map((key) => [key, hub![key]] as const),
        ...STATUS_KEYS.map((key) => [key, hub!.status![key]] as const),
      ]
      for (const [key, value] of values) {
        expect(typeof value).toBe('string')
        expect(value).not.toContain('wardrobe.hub.')
        if (key === 'setupProgress') {
          expect(placeholderTokens(value as string)).toEqual(
            placeholderTokens(baseline.setupProgress as string)
          )
        } else {
          expect(value).not.toMatch(/\{\{|\}\}/)
        }
      }
      expect(emptyKeys(flattenCatalog(hub)), `${locale} empty values`).toEqual([])
    }
  )

  it.each(catalogs.filter(({ locale }) => !locale.startsWith('en-')))(
    '$locale translates every wardrobe.hub string',
    ({ locale, hub }) => {
      expect(
        untranslatedKeys(flattenCatalog(baseline), flattenCatalog(hub), locale),
        `${locale}.wardrobe.hub untranslated keys`
      ).toEqual([])
    }
  )
})
