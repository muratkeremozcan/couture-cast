// Learning path Step 37: Premium 7-day outfit planner.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-37-premium-7-day-outfit-planner
// Learning path Step 97: Choose which times of day Plan shows.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-97-choose-which-times-of-day-plan-shows
// Story 5.5 Task 7 owner: ten-locale parity for the `commerce.premium.planner.*` tree.
//
// A new feature area gets its own dedicated parity spec rather than an extension of
// `premium-locales.spec.ts` (Decision 15, the same reasoning 5.4's palette advisor and
// 5.3's theme switcher recorded before it). The two specs are siblings:
// `premium-locales.spec.ts` filters this `planner` child out alongside `theme` and
// `palette`, so its pinned key list keeps meaning exactly what it meant before, and this
// file owns the planner keys outright.
//
// All non-English values are machine-translation drafts pending human review before
// release (AC 7 / PRD NFR Localization 1). The parity checks hold the tree together
// until that review lands.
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
} from './testing/locale-catalogs'

function plannerTree(catalog: Catalog): Record<string, unknown> {
  const commerce = (catalog.commerce ?? {}) as Record<string, unknown>
  const premium = (commerce.premium ?? {}) as Record<string, unknown>
  return (premium.planner ?? {}) as Record<string, unknown>
}

const reference = flattenCatalog(plannerTree(ENGLISH_CATALOG))

describe('5.5 planner locale parity (web)', () => {
  it('5.5-I18N-WEB-01 ships a planner tree for every supported locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(Object.keys(plannerTree(CATALOGS[locale])).length, locale).toBeGreaterThan(0)
    }
  })

  it('5.5-I18N-WEB-02 uses an identical key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(plannerTree(CATALOGS[locale]))
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  /**
   * Pins the exact key set Decision 8 enumerates: section and day labels, conditions,
   * weather confidence and freshness, scenario labels, starter wardrobe, open, close,
   * loading, retry, reshuffle states, the disabled state, the error state, and live
   * announcements. A later rename or a quiet drop of any of these fails here rather
   * than in a released build.
   */
  it('5.5-I18N-WEB-03 carries exactly the keys Decision 8 specifies for web', () => {
    expect([...reference.keys()].sort()).toEqual(
      [
        'announce.dayFailed',
        'announce.opened',
        'announce.ready',
        'checking',
        'close',
        'condition.clear',
        'condition.cloudy',
        'condition.drizzle',
        'condition.fog',
        'condition.partly_cloudy',
        'condition.rain',
        'condition.sleet',
        'condition.snow',
        'condition.thunderstorm',
        'condition.unknown',
        'condition.wind',
        'confidence.daily',
        'confidence.hourly',
        'dayError',
        'disabled',
        'errorTitle',
        'freshness.cached',
        'freshness.fresh',
        'freshness.stale',
        'garmentCategory.accessory',
        'garmentCategory.bottom',
        'garmentCategory.dress',
        'garmentCategory.outerwear',
        'garmentCategory.shoes',
        'garmentCategory.top',
        'loading',
        'timesOfDay',
        'allThree',
        'chooseAtLeastOneTimeOfDay',
        'selectedTimesUnavailable',
        'openControl',
        // Story CC-7.9 D9: the rail's landmark name, from the catalog.
        'railLabel',
        'reshuffle.action',
        'reshuffle.conflict',
        'reshuffle.error',
        'reshuffle.hiddenUpdated',
        'reshuffle.loading',
        'reshuffle.unchanged',
        'reshuffle.updated',
        'retry',
        'scenario.evening',
        'scenario.midday',
        'scenario.morning',
        'sectionTitle',
        'starterWardrobe',
        'today',
        'tomorrow',
        'weatherUnavailable',
      ].sort()
    )
  })

  it('5.5-I18N-WEB-04 keeps interpolation placeholders identical across locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(plannerTree(CATALOGS[locale]))
      expect(placeholderMismatches(reference, catalog), `${locale} placeholders`).toEqual(
        []
      )
    }
  })

  /**
   * An untranslated value means the catalog silently fell back to English.
   *
   * `en-CA` is deliberately excluded from this check (as `NON_ENGLISH_LOCALES`
   * already excludes it): unlike 5.4's "colour"-heavy palette copy, nothing in this
   * tree (outfit/planner/reshuffle/weather/category) has a Canadian/American spelling
   * divergence, so `en-CA.json`'s planner block is a literal copy of `en-US.json`'s
   * rather than an independent draft.
   */
  it('5.5-I18N-WEB-05 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(plannerTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(reference, catalog, locale),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })

  it('5.5-I18N-WEB-06 never ships an empty string', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(emptyKeys(flattenCatalog(plannerTree(CATALOGS[locale]))), locale).toEqual([])
    }
  })
})
