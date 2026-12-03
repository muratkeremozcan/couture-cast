// Learning path Step 69: Looks tab for saved looks, ideas and plans.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-120-count-plural-forms-in-every-locale
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-69-looks-tab-for-saved-looks-ideas-and-plans
// Story CC-7.12 test owner (TEA): 7.12-UNIT-070 and 071 for the mobile catalogs (D12). The
// `looks.*` tree the segments, filters, tiles, saved look screen and free Plan preview read is
// the same in all 10 locales, every value is non-empty, and placeholders match en-US; the
// CC-7.11 `looks.capsules` and `looks.plan` rows are gone with the rows they named.
// Test design: _bmad-output/test-artifacts/test-design-7-12-looks-tab-saved-looks-ideas-plans.md.
import {
  emptyKeys,
  flattenCatalog,
  keyTreeDiff,
  placeholderMismatches,
} from '@couture/utils/testing/locale-parity'
import { describe, expect, it } from 'vitest'

import {
  ENGLISH_CATALOG,
  LOCALE_CATALOGS as CATALOGS,
  type Catalog,
} from './testing/locale-catalogs'

const looksOf = (catalog: Catalog) => flattenCatalog(catalog.looks)

/** Every key the native Looks screens read (D1 to D5, D9, D10), in the reference catalog. */
const LOOKS_KEYS = [
  'empty',
  'segments.label',
  'segments.saved',
  'segments.ideas',
  'segments.plan',
  'filters.label',
  'filters.all',
  'filters.today',
  'filters.capsules',
  'filterEmpty.today',
  'filterEmpty.capsules',
  'manageCapsules',
  'state.missing_one',
  'state.missing_many',
  'state.missing_other',
  'state.needsReview',
  'state.savedOn',
  'detail.gone',
  'detail.signIn',
  'detail.signInAction',
  'freePlan.week',
  'freePlan.line',
  'freePlan.upgrade',
  'loadMore',
  'outfitPreview',
  'dayOutfitPreview',
  'unnamedGarment',
] as const

const reference = looksOf(ENGLISH_CATALOG)

describe('CC-7.12 mobile looks locale parity', () => {
  it('[P1] [7.12-UNIT-070] the reference catalog holds exactly the Looks keys, with the D2 and D10 words', () => {
    expect([...reference.keys()].sort()).toEqual([...LOOKS_KEYS].sort())
    expect(reference.get('state.missing_one')).toBe('{{count}} piece missing')
    expect(reference.get('state.missing_other')).toBe('{{count}} pieces missing')
    expect(reference.get('state.needsReview')).toBe('Needs review')
    expect(reference.get('state.savedOn')).toBe('Saved {{date}}')
    expect(reference.get('detail.gone')).toBe('This look is no longer saved')
    expect(reference.get('freePlan.line')).toBe(
      'With Premium, you can plan what to wear all week.'
    )
    expect(reference.get('filterEmpty.today')).toBe('No looks from Today yet')
    expect(reference.get('filterEmpty.capsules')).toBe('No capsules yet')
    expect(reference.get('empty')).toBe('Save a look to see it here')
    expect(reference.get('outfitPreview')).toBe('Preview outfit')
    expect(reference.get('dayOutfitPreview')).toBe('Preview outfit for {{day}}')
    expect(reference.get('unnamedGarment')).toBe('Garment')
  })

  it('[P1] [7.12-UNIT-070] every locale has the same looks tree, non-empty, with matching placeholders', () => {
    for (const [locale, catalog] of Object.entries(CATALOGS)) {
      const looks = looksOf(catalog)
      expect(keyTreeDiff(reference, looks), `${locale} looks key tree`).toEqual({
        missing: [],
        extra: [],
      })
      for (const key of reference.keys()) {
        // The string type is also checked on the raw value reached by the dotted path.
        const raw = key
          .split('.')
          .reduce<unknown>(
            (node, segment) => (node as Record<string, unknown> | undefined)?.[segment],
            catalog.looks
          )
        expect(typeof raw, `${locale} looks.${key}`).toBe('string')
      }
      expect(emptyKeys(looks), `${locale} looks empty values`).toEqual([])
      expect(
        placeholderMismatches(reference, looks),
        `${locale} looks placeholders`
      ).toEqual([])
    }
  })

  it('[P1] [7.12-UNIT-071] the CC-7.11 Capsules and Plan row keys are gone from every locale', () => {
    for (const [locale, catalog] of Object.entries(CATALOGS)) {
      const looks = (catalog.looks ?? {}) as Record<string, unknown>
      // `looks.plan` and `looks.capsules` were strings; `segments.plan` and `filters.capsules`
      // name the segment and the filter now.
      expect(looks, `${locale} looks.capsules`).not.toHaveProperty('capsules')
      expect(looks, `${locale} looks.plan`).not.toHaveProperty('plan')
      const premium = (
        (catalog.commerce ?? {}) as Record<string, Record<string, unknown>>
      ).premium
      expect(premium, `${locale} commerce.premium.plannerLocked`).not.toHaveProperty(
        'plannerLocked'
      )
    }
  })
})
