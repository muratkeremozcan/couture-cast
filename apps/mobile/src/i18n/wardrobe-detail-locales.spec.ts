// Learning path Step 63: Garment detail and tag edit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-63-garment-detail-and-tag-edit
// Learning path Step 64: Garment delete (wardrobe.detail.delete* keys).
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-64-garment-delete
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-120-count-plural-forms-in-every-locale
import {
  emptyKeys,
  flattenCatalog,
  keyTreeDiff,
  untranslatedKeys,
} from '@couture/utils/testing/locale-parity'
import { describe, expect, it } from 'vitest'
import webDeDe from '../../../web/src/i18n/locales/de-DE.json'
import webEnCa from '../../../web/src/i18n/locales/en-CA.json'
import webEnUs from '../../../web/src/i18n/locales/en-US.json'
import webEs419 from '../../../web/src/i18n/locales/es-419.json'
import webFrCa from '../../../web/src/i18n/locales/fr-CA.json'
import webFrFr from '../../../web/src/i18n/locales/fr-FR.json'
import webItIt from '../../../web/src/i18n/locales/it-IT.json'
import webPtBr from '../../../web/src/i18n/locales/pt-BR.json'
import webPtPt from '../../../web/src/i18n/locales/pt-PT.json'
import webTrTr from '../../../web/src/i18n/locales/tr-TR.json'

import { LOCALE_CATALOGS as CATALOGS, type Catalog } from './testing/locale-catalogs'

const detailOf = (catalog: Catalog) => (catalog.wardrobe as { detail: unknown }).detail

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

/** The required key set as a flat catalog, so the key-tree diff names missing and extra keys. */
const REQUIRED = new Map<string, string>(REQUIRED_KEYS.map((key) => [key, key]))

const catalogs = [
  {
    locale: 'de-DE',
    mobile: detailOf(CATALOGS['de-DE']),
    web: webDeDe.wardrobe.detail,
  },
  {
    locale: 'en-CA',
    mobile: detailOf(CATALOGS['en-CA']),
    web: webEnCa.wardrobe.detail,
  },
  {
    locale: 'en-US',
    mobile: detailOf(CATALOGS['en-US']),
    web: webEnUs.wardrobe.detail,
  },
  {
    locale: 'es-419',
    mobile: detailOf(CATALOGS['es-419']),
    web: webEs419.wardrobe.detail,
  },
  {
    locale: 'fr-CA',
    mobile: detailOf(CATALOGS['fr-CA']),
    web: webFrCa.wardrobe.detail,
  },
  {
    locale: 'fr-FR',
    mobile: detailOf(CATALOGS['fr-FR']),
    web: webFrFr.wardrobe.detail,
  },
  {
    locale: 'it-IT',
    mobile: detailOf(CATALOGS['it-IT']),
    web: webItIt.wardrobe.detail,
  },
  {
    locale: 'pt-BR',
    mobile: detailOf(CATALOGS['pt-BR']),
    web: webPtBr.wardrobe.detail,
  },
  {
    locale: 'pt-PT',
    mobile: detailOf(CATALOGS['pt-PT']),
    web: webPtPt.wardrobe.detail,
  },
  {
    locale: 'tr-TR',
    mobile: detailOf(CATALOGS['tr-TR']),
    web: webTrTr.wardrobe.detail,
  },
] as const

const baseline = catalogs.find((item) => item.locale === 'en-US')!

describe('wardrobe.detail catalog parity (mobile)', () => {
  it('covers all 10 supported locales', () => {
    expect(catalogs).toHaveLength(10)
  })

  it.each(catalogs)(
    '$locale matches web and has non-empty localized copy for every wardrobe.detail key',
    ({ locale, mobile, web }) => {
      const mobileMap = mobile as Record<string, string>
      const webMap = web as Record<string, string>
      const mobileFlat = flattenCatalog(mobile)
      expect(keyTreeDiff(REQUIRED, mobileFlat)).toEqual({ missing: [], extra: [] })
      expect(mobileMap).toEqual(webMap)
      expect(emptyKeys(mobileFlat), `${locale} empty values`).toEqual([])

      for (const key of REQUIRED_KEYS) {
        expect(mobileMap[key]).not.toContain('wardrobe.detail.')
      }

      if (!locale.startsWith('en-')) {
        expect(
          untranslatedKeys(flattenCatalog(baseline.mobile), mobileFlat, locale),
          `${locale} untranslated keys`
        ).toEqual([])
      }
    }
  )
})
