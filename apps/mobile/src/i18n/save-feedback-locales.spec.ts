// Learning path Step 59: Shared save, undo and status feedback.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-59-shared-save-undo-and-status-feedback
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
  'save',
  'saving',
  'stillSaving',
  'saved',
  'failed',
  'retry',
  'undo',
  'view',
  'dismiss',
  'savedToLooks',
  'saveFailed',
  'offlineBanner',
  'offlineAction',
  'removed',
  'undone',
  'lookUpdated',
  'pieceSwapped',
  'close',
] as const

const BUTTON_LABEL_KEYS = [
  'save',
  'saving',
  'stillSaving',
  'saved',
  'failed',
  'retry',
  'undo',
  'view',
  'dismiss',
  'close',
] as const

/** The required key set as a flat catalog, so the key-tree diff names missing and extra keys. */
const REQUIRED = new Map<string, string>(REQUIRED_KEYS.map((key) => [key, key]))

const catalogs = [
  { locale: 'de-DE', mobile: CATALOGS['de-DE'].feedback, web: webDeDe.feedback },
  { locale: 'en-CA', mobile: CATALOGS['en-CA'].feedback, web: webEnCa.feedback },
  { locale: 'en-US', mobile: CATALOGS['en-US'].feedback, web: webEnUs.feedback },
  { locale: 'es-419', mobile: CATALOGS['es-419'].feedback, web: webEs419.feedback },
  { locale: 'fr-CA', mobile: CATALOGS['fr-CA'].feedback, web: webFrCa.feedback },
  { locale: 'fr-FR', mobile: CATALOGS['fr-FR'].feedback, web: webFrFr.feedback },
  { locale: 'it-IT', mobile: CATALOGS['it-IT'].feedback, web: webItIt.feedback },
  { locale: 'pt-BR', mobile: CATALOGS['pt-BR'].feedback, web: webPtBr.feedback },
  { locale: 'pt-PT', mobile: CATALOGS['pt-PT'].feedback, web: webPtPt.feedback },
  { locale: 'tr-TR', mobile: CATALOGS['tr-TR'].feedback, web: webTrTr.feedback },
] as const

const baseline = catalogs.find((item) => item.locale === 'en-US')!

describe('save-feedback catalog parity (mobile)', () => {
  it('covers all 10 supported locales', () => {
    expect(catalogs).toHaveLength(10)
  })

  it.each(catalogs)(
    '$locale matches web and provides non-empty localized copy for all feedback keys',
    ({ locale, mobile, web }) => {
      const mobileMap = mobile as Record<string, string>
      const webMap = web as Record<string, string>
      const mobileFlat = flattenCatalog(mobile)
      expect(keyTreeDiff(REQUIRED, mobileFlat)).toEqual({ missing: [], extra: [] })
      expect(mobileMap).toEqual(webMap)
      expect(emptyKeys(mobileFlat), `${locale} empty values`).toEqual([])

      for (const key of REQUIRED_KEYS) {
        expect(mobileMap[key]).not.toContain('feedback.')
      }

      if (!locale.startsWith('en-')) {
        expect(
          untranslatedKeys(flattenCatalog(baseline.mobile), mobileFlat, locale),
          `${locale} untranslated keys`
        ).toEqual([])
      }
    }
  )

  it('keeps English button labels concise (<= 3 words) and exact required copy', () => {
    const baselineMap = baseline.mobile as Record<string, string>
    for (const key of BUTTON_LABEL_KEYS) {
      const words = baselineMap[key]!.trim().split(/\s+/)
      expect(words.length, `en-US feedback.${key}`).toBeLessThanOrEqual(3)
    }
    expect(baselineMap.save).toBe('Save')
    expect(baselineMap.stillSaving).toBe('Still saving')
    expect(baselineMap.saved).toBe('Saved')
    expect(baselineMap.failed).toBe('Failed')
    expect(baselineMap.retry).toBe('Retry')
    expect(baselineMap.undo).toBe('Undo')
    expect(baselineMap.view).toBe('View')
    expect(baselineMap.saveFailed).toBe('Could not save. Try again.')
    expect(baselineMap.offlineBanner).toBe('You are offline')
    expect(baselineMap.offlineAction).toBe('You are offline. Save when you reconnect.')
    expect(baselineMap.removed).toBe('Removed')
  })
})
