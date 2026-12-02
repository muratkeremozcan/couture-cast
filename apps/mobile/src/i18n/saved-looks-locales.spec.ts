// Learning path Step 60: Saved looks follow the account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-60-saved-looks-follow-the-account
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

import { LOCALE_CATALOGS as CATALOGS } from './testing/locale-catalogs'

const REQUIRED_KEYS = [
  'title',
  'count',
  'empty',
  'reopen',
  'remove',
  'missingPiece',
  'missingPieceDetail',
  'needsReview',
  'needsReviewDetail',
  'photoUnavailable',
  'loadFailed',
  'retry',
  'detailTitle',
  'sourceStylePiece',
  'sourceHomeSample',
  'slotOrderLabel',
  'close',
  'showList',
  'hideList',
] as const

/** The required key set as a flat catalog, so the key-tree diff names missing and extra keys. */
const REQUIRED = new Map<string, string>(REQUIRED_KEYS.map((key) => [key, key]))

const catalogs = [
  { locale: 'de-DE', mobile: CATALOGS['de-DE'].savedLooks, web: webDeDe.savedLooks },
  { locale: 'en-CA', mobile: CATALOGS['en-CA'].savedLooks, web: webEnCa.savedLooks },
  { locale: 'en-US', mobile: CATALOGS['en-US'].savedLooks, web: webEnUs.savedLooks },
  { locale: 'es-419', mobile: CATALOGS['es-419'].savedLooks, web: webEs419.savedLooks },
  { locale: 'fr-CA', mobile: CATALOGS['fr-CA'].savedLooks, web: webFrCa.savedLooks },
  { locale: 'fr-FR', mobile: CATALOGS['fr-FR'].savedLooks, web: webFrFr.savedLooks },
  { locale: 'it-IT', mobile: CATALOGS['it-IT'].savedLooks, web: webItIt.savedLooks },
  { locale: 'pt-BR', mobile: CATALOGS['pt-BR'].savedLooks, web: webPtBr.savedLooks },
  { locale: 'pt-PT', mobile: CATALOGS['pt-PT'].savedLooks, web: webPtPt.savedLooks },
  { locale: 'tr-TR', mobile: CATALOGS['tr-TR'].savedLooks, web: webTrTr.savedLooks },
] as const

const baseline = catalogs.find((item) => item.locale === 'en-US')!

describe('saved-looks catalog parity (mobile)', () => {
  it('covers all 10 supported locales', () => {
    expect(catalogs).toHaveLength(10)
  })

  it.each(catalogs)(
    '$locale matches web and provides non-empty localized copy for all savedLooks keys',
    ({ locale, mobile, web }) => {
      const mobileMap = mobile as Record<string, string>
      const webMap = web as Record<string, string>
      const mobileFlat = flattenCatalog(mobile)
      expect(keyTreeDiff(REQUIRED, mobileFlat)).toEqual({ missing: [], extra: [] })
      expect(mobileMap).toEqual(webMap)
      expect(emptyKeys(mobileFlat), `${locale} empty values`).toEqual([])

      for (const key of REQUIRED_KEYS) {
        expect(mobileMap[key]).not.toContain('savedLooks.')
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
