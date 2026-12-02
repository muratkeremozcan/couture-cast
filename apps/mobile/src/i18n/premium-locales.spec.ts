// Story 5.2 Task 6: premium subscription locale parity (Decision 12a).
// All non-English values are machine-translation drafts pending human review
// before release (AC 7); this spec guards structure, not translation quality.
import {
  emptyKeys,
  flattenCatalog,
  keyTreeDiff,
  placeholderMismatches,
  placeholderTokens,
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
 * "Premium" is the product's name and a cognate in every shipped language, so
 * the bare section title is legitimately identical outside English. Budgeted
 * up front, as the story requires; every other key must actually translate.
 */
const APPROVED_COGNATES: Record<string, readonly SupportedLocale[]> = {
  sectionTitle: ['de-DE', 'es-419', 'fr-CA', 'fr-FR', 'it-IT', 'pt-BR', 'pt-PT', 'tr-TR'],
}

function premiumTree(catalog: Catalog): Record<string, unknown> {
  // Story 5.3 nests its `theme` namespace under `commerce.premium.*` (Decision 13) but
  // audits it in `premium-theme-locales.spec.ts`; this spec keeps pinning the 5.2 key
  // set exactly, so the subtree is excluded rather than absorbed. Same treatment
  // `commerce-locales.spec.ts` gives this tree one level up, and the same one the web
  // sibling of this file already applies.
  const commerce = (catalog.commerce ?? {}) as Record<string, unknown>
  const premium = (commerce.premium ?? {}) as Record<string, unknown>
  // Story 5.4 adds `palette` the same way and audits it in
  // `palette-advisor-locales.spec.ts`. Story 5.5 adds `planner` the same way again and
  // audits it in `planner-locales.spec.ts`. The rule Decision 15 states: a new feature area
  // gets its own spec AND the parent gets an exclusion. Story CC-7.12 D10 removed
  // `plannerLocked`, so its exclusion is gone too: a lock string that came back would grow
  // the pinned key count below (7.12-UNIT-071).
  return Object.fromEntries(
    Object.entries(premium).filter(
      ([key]) => key !== 'theme' && key !== 'palette' && key !== 'planner'
    )
  )
}

const reference = flattenCatalog(premiumTree(ENGLISH_CATALOG))

describe('5.2 mobile premium locale parity', () => {
  it('5.2-I18N-MOB-01 ships the 26 mobile premium keys in the reference catalog', () => {
    // Story 6.14 adds `status.complimentary` and `complimentaryNote`; mobile has no checkout
    // refusal key, because purchases go through the store SDK there.
    // 21 shared keys, the mobile-only `unavailableInBuild`, and `signedOutHint`: the
    // settings tab is reachable signed out, so it says what signing in unlocks
    // instead of a load failure. Story CC-7.12 D10 removed `plannerLocked.*` with the lock
    // panel; it is no longer excluded, so the count and the check below catch its return.
    // Story CC-8.5 review F1 adds `status.activeEnding`: a plan that will not renew.
    expect(reference.size).toBe(26)
    expect(
      [...reference.keys()].filter((key) => key.startsWith('plannerLocked'))
    ).toEqual([])
    expect(reference.has('status.complimentary')).toBe(true)
    expect(reference.has('status.activeEnding')).toBe(true)
    expect(reference.has('complimentaryNote')).toBe(true)
    expect(reference.has('unavailableInBuild')).toBe(true)
    expect(reference.has('signedOutHint')).toBe(true)
  })

  it('5.2-I18N-MOB-02 uses an identical key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(premiumTree(CATALOGS[locale]))
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  it('5.2-I18N-MOB-03 keeps interpolation placeholders identical across locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(premiumTree(CATALOGS[locale]))
      expect(placeholderMismatches(reference, catalog), `${locale} placeholders`).toEqual(
        []
      )
    }
  })

  it('5.2-I18N-MOB-04 interpolates plan and date into both entitled status lines', () => {
    // The entitled render is "plan name + period-end line" (Decision 11); a
    // locale that dropped either placeholder would show a dangling sentence.
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(premiumTree(CATALOGS[locale]))
      for (const key of ['status.active', 'status.gracePeriod']) {
        expect(placeholderTokens(catalog.get(key) ?? ''), `${locale}.${key}`).toEqual([
          'date',
          'plan',
        ])
      }
    }
  })

  it('5.2-I18N-MOB-05 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(premiumTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(reference, catalog, locale, APPROVED_COGNATES),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })

  it('5.2-I18N-MOB-06 never ships an empty string', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(
        emptyKeys(flattenCatalog(premiumTree(CATALOGS[locale]))),
        `${locale} empty values`
      ).toEqual([])
    }
  })

  it('5.2-I18N-MOB-07 keeps the processor disclosure substantive and names both processors', () => {
    // AC 7's compliance surface: the disclosure must name RevenueCat and
    // Stripe and say what is shared. Brand names are locale-invariant, so
    // this is assertable across all ten catalogs.
    for (const locale of SUPPORTED_LOCALES) {
      const disclosure =
        flattenCatalog(premiumTree(CATALOGS[locale])).get('disclosure') ?? ''
      expect(disclosure.length, `${locale} disclosure length`).toBeGreaterThan(80)
      expect(disclosure, `${locale} disclosure names RevenueCat`).toContain('RevenueCat')
      expect(disclosure, `${locale} disclosure names Stripe`).toContain('Stripe')
    }
  })
})
