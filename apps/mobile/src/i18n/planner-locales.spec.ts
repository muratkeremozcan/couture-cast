// Learning path Step 37: Premium 7-day outfit planner.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-37-premium-7-day-outfit-planner
// Learning path Step 97: Choose which times of day Plan shows.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-97-choose-which-times-of-day-plan-shows
// Story 5.5 Task 8/9 owner: ten-locale parity for the mobile
// `commerce.premium.planner.*` tree. Story CC-7.12 test owner (TEA): 7.12-UNIT-071 (D10, D12),
// the `commerce.premium.plannerLocked.*` tree left every catalog with the lock panel; the free
// Plan preview reads `looks.freePlan.*` (audited in `looks-locales.spec.ts`).
// Learning path Step 69: Looks tab for saved looks, ideas and plans.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-69-looks-tab-for-saved-looks-ideas-and-plans
// Test design: _bmad-output/test-artifacts/test-design-7-12-looks-tab-saved-looks-ideas-plans.md.
//
// A new feature area gets its own dedicated parity spec rather than an extension of
// `premium-locales.spec.ts` (Decision 15, the same reasoning 5.2 through 5.4 recorded).
// `premium-locales.spec.ts` filters both trees out of its own pinned key list, and this
// file owns them outright.
//
// All non-English values are machine-translation drafts pending human review before
// release (AC 7); the parity checks hold the tree together until that review lands.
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

function subtree(
  catalog: Catalog,
  key: 'planner' | 'plannerLocked'
): Record<string, unknown> {
  const commerce = (catalog.commerce ?? {}) as Record<string, unknown>
  const premium = (commerce.premium ?? {}) as Record<string, unknown>
  return (premium[key] ?? {}) as Record<string, unknown>
}

const plannerReference = flattenCatalog(subtree(ENGLISH_CATALOG, 'planner'))

describe('5.5 mobile planner locale parity', () => {
  it('5.5-I18N-MOB-01 ships 41 planner keys in the reference catalog', () => {
    expect(plannerReference.size).toBe(41)
    expect(plannerReference.get('timesOfDay')).toBe('Times of day')
    expect(plannerReference.get('allThree')).toBe('All three')
    expect(plannerReference.get('chooseAtLeastOneTimeOfDay')).toBe(
      'Choose at least one time of day.'
    )
    expect(plannerReference.get('selectedTimesUnavailable')).toBeTruthy()
  })

  it('5.5-I18N-MOB-02 uses an identical planner key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const planner = flattenCatalog(subtree(CATALOGS[locale], 'planner'))
      expect(
        keyTreeDiff(plannerReference, planner),
        `${locale} planner key tree`
      ).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  // Replaces 5.5-I18N-MOB-03 (the plannerLocked tree parity): CC-7.12 D10 removed the lock panel,
  // so no catalog may carry its strings, and nothing else reads them (7.12-NAT-032).
  it('[7.12-UNIT-071] 5.5-I18N-MOB-03 ships no plannerLocked tree in any locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const commerce = (CATALOGS[locale].commerce ?? {}) as Record<string, unknown>
      const premium = (commerce.premium ?? {}) as Record<string, unknown>
      expect(premium, `${locale} commerce.premium`).not.toHaveProperty('plannerLocked')
      expect(
        flattenCatalog(subtree(CATALOGS[locale], 'plannerLocked')).size,
        locale
      ).toBe(0)
    }
  })

  it('5.5-I18N-MOB-04 keeps interpolation placeholders identical across locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const planner = flattenCatalog(subtree(CATALOGS[locale], 'planner'))
      expect(
        placeholderMismatches(plannerReference, planner),
        `${locale} planner placeholders`
      ).toEqual([])
    }
  })

  it('5.5-I18N-MOB-05 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const planner = flattenCatalog(subtree(CATALOGS[locale], 'planner'))
      expect(
        untranslatedKeys(plannerReference, planner, locale),
        `${locale} untranslated planner keys`
      ).toEqual([])
    }
  })

  it('5.5-I18N-MOB-06 never ships an empty string', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(
        emptyKeys(flattenCatalog(subtree(CATALOGS[locale], 'planner'))),
        `${locale} planner empty values`
      ).toEqual([])
    }
  })

  /**
   * AC 7: weather confidence degradation must read as honest, not as full-precision
   * weather. The `unavailable` confidence label and the `daily` label must not collapse
   * onto the same string a translator might otherwise shorten to.
   */
  it('5.5-I18N-MOB-07 keeps the three weather confidence labels distinct in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const planner = flattenCatalog(subtree(CATALOGS[locale], 'planner'))
      const hourly = planner.get('weather.confidence.hourly')
      const daily = planner.get('weather.confidence.daily')
      const unavailable = planner.get('weather.confidence.unavailable')
      const labels = new Set([hourly, daily, unavailable])
      expect(labels.size, `${locale} weather confidence labels`).toBe(3)
    }
  })

  // CC-7.9 small-phone CI capture: the Home planner button showed the raw key
  // `commerce.premium.planner.openControl` because no mobile catalog had it. Each locale reads
  // the same words as web's catalog (apps/web/src/i18n/locales).
  it('7.9-I18N-MOB-PLAN-001 names the Home planner button in every locale with the web words', () => {
    const webWords: Record<SupportedLocale, string> = {
      'en-US': 'Plan week',
      'en-CA': 'Plan week',
      'de-DE': 'Woche planen',
      'es-419': 'Planificar la semana',
      'fr-CA': 'Planifier la semaine',
      'fr-FR': 'Planifier la semaine',
      'it-IT': 'Pianifica la settimana',
      'pt-BR': 'Planejar a semana',
      'pt-PT': 'Planear a semana',
      'tr-TR': 'Haftayı planla',
    }
    for (const locale of SUPPORTED_LOCALES) {
      expect(subtree(CATALOGS[locale], 'planner').openControl, locale).toBe(
        webWords[locale]
      )
    }
  })
})
