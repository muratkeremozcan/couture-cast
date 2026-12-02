// Learning path Step 38: Community feed by climate band.
// Learning path Step 40: Community screening release gate and hosted worker.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-40-community-screening-release-gate-and-hosted-worker
// Story 6.1 owner: ten-locale parity for the `community.*` tree on Web.
//
// Nothing audits a new key tree by default in this repo: every parity spec is
// subtree-scoped, so a namespace with no spec of its own can ship English in
// all ten catalogs without a single test going red. This file is the community
// namespace's copy of that harness, following `commerce-locales.spec.ts`.
//
// Three of the checks below derive their expected key set from the contract.
// `community.status.*`, `community.report.reason.*` and
// `community.band.unresolved.*` each render one member of a zod enum, and
// `community.band.*` renders one member of the `CLIMATE_BANDS` tuple. A hand-pinned
// list would have to be edited in lockstep with the enum by the same person who
// forgot to edit the catalogs. Deriving it means a seventh climate band, or a new
// report reason, turns this spec red before a raw `temperate_wet` reaches a pill in
// front of a member.
//
// The cross-surface check (mobile and web ship the same `community` subtree) lives
// in `apps/mobile/src/i18n/community-locales.spec.ts`. The mobile vitest project can
// reach the web catalogs by relative path and already does so in
// `wardrobe-capsules-locales.spec.ts`; the web project cannot see
// `apps/mobile/assets`.
//
// All non-English values are machine-translation drafts pending human review before
// release (PRD NFR Localization 1). The parity checks hold the tree together until
// that review lands.
import {
  emptyKeys,
  flattenCatalog,
  keyTreeDiff,
  placeholderMismatches,
  untranslatedKeys,
} from '@couture/utils/testing/locale-parity'
import { CLIMATE_BANDS } from '@couture/utils'
import {
  communityBandUnresolvedReasonSchema,
  communityModerationReasonCategorySchema,
  communityPostStatusSchema,
  communityReportReasonSchema,
} from '@couture/api-client/contracts/http'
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
 * Reviewed values that a target language legitimately spells the same as the English
 * source. Every entry is an admission, so the list stays short and each one is argued:
 *
 * - `title` in `de-DE` and `it-IT`: both catalogs already ship the English loanword
 *   for this exact word. The mobile `tabs.community` label reads "Community" in
 *   German and in Italian, so "Gemeinschaft" and "Comunità" would name the page
 *   something the tab bar underneath it does not call it.
 * - `compose.photoLabel` in `fr-CA` and `fr-FR`: "photo" is the French word.
 */
const APPROVED_COGNATES: Record<string, readonly SupportedLocale[]> = {
  title: ['de-DE', 'it-IT'],
  'compose.photoLabel': ['fr-CA', 'fr-FR'],
}

function communityTree(catalog: Catalog): Record<string, unknown> {
  return (catalog.community ?? {}) as Record<string, unknown>
}

function childKeys(catalog: Catalog, path: string): string[] {
  const node = path
    .split('.')
    .reduce<unknown>(
      (current, key) => (current as Record<string, unknown> | undefined)?.[key],
      communityTree(catalog)
    )
  return Object.keys((node ?? {}) as Record<string, unknown>).sort()
}

const reference = flattenCatalog(communityTree(ENGLISH_CATALOG))

describe('6.1 community locale parity', () => {
  it('6.1-I18N-WEB-01 ships a non-empty community tree for every supported locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(communityTree(CATALOGS[locale]))
      expect(catalog.size, `${locale} community tree`).toBeGreaterThan(0)
      expect(emptyKeys(catalog), `${locale} empty values`).toEqual([])
    }
  })

  it('6.1-I18N-WEB-02 uses an identical key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(communityTree(CATALOGS[locale]))
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  it('6.1-I18N-WEB-03 keeps interpolation placeholders identical across locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(communityTree(CATALOGS[locale]))
      expect(placeholderMismatches(reference, catalog), `${locale} placeholders`).toEqual(
        []
      )
    }
  })

  /** An untranslated value means the catalog silently fell back to English. */
  it('6.1-I18N-WEB-04 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(communityTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(reference, catalog, locale, APPROVED_COGNATES),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })

  it('6.1-I18N-WEB-05 labels every climate band in every locale', () => {
    const expectedBandKeys = [...CLIMATE_BANDS, 'unclassified', 'unresolved'].sort()
    const expectedModeKeys = [...CLIMATE_BANDS, 'auto', 'autoWithBand', 'all'].sort()

    for (const locale of SUPPORTED_LOCALES) {
      expect(childKeys(CATALOGS[locale], 'band'), `${locale} band labels`).toEqual(
        expectedBandKeys
      )
      expect(
        childKeys(CATALOGS[locale], 'filters.mode'),
        `${locale} filter pills`
      ).toEqual(expectedModeKeys)
    }
  })

  it('6.1-I18N-WEB-06 labels every community post status in every locale', () => {
    // `reason` is the "Reason: {{reason}}" suffix the flagged and consent states
    // append; every other child of `status` is one enum member.
    const expected = [...communityPostStatusSchema.options, 'reason'].sort()
    for (const locale of SUPPORTED_LOCALES) {
      expect(childKeys(CATALOGS[locale], 'status'), `${locale} status labels`).toEqual(
        expected
      )
    }
  })

  it('6.1-I18N-WEB-07 labels every report reason in every locale', () => {
    const expected = [...communityReportReasonSchema.options].sort()
    for (const locale of SUPPORTED_LOCALES) {
      expect(
        childKeys(CATALOGS[locale], 'report.reason'),
        `${locale} report reasons`
      ).toEqual(expected)
    }
  })

  it('6.1-I18N-WEB-08 explains every band-unresolved reason in every locale', () => {
    const expected = [...communityBandUnresolvedReasonSchema.options].sort()
    for (const locale of SUPPORTED_LOCALES) {
      expect(
        childKeys(CATALOGS[locale], 'band.unresolved'),
        `${locale} band-unresolved banners`
      ).toEqual(expected)
    }
  })

  it('6.2-I18N-WEB-09 explains every moderation reason category in every locale', () => {
    const expected = [...communityModerationReasonCategorySchema.options].sort()
    for (const locale of SUPPORTED_LOCALES) {
      expect(
        childKeys(CATALOGS[locale], 'moderationReason'),
        `${locale} moderation reasons`
      ).toEqual(expected)
    }
  })

  it('6.1-I18N-WEB-09 names the card open button with its visible pill text', () => {
    // WCAG 2.5.3 Label in Name: the button's aria-label (`openLabel`) must contain
    // the text the pill shows (`open`), or a speech-input user who says what they
    // see reaches nothing. axe enforces it as `label-content-name-mismatch`.
    for (const locale of SUPPORTED_LOCALES) {
      const card = (CATALOGS[locale].community as Catalog).card as {
        open: string
        openLabel: string
      }
      expect(
        card.openLabel.toLocaleLowerCase(locale),
        `${locale} openLabel contains "${card.open}"`
      ).toContain(card.open.toLocaleLowerCase(locale))
    }
  })
})
