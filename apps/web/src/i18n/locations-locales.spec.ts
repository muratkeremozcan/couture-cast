// Learning path Step 45: Client location capture.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-45-client-location-capture
// Learning path Step 58: Production follow-ups after the project close.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#production-follow-ups-after-the-project-close
// Story 1.2b: every locations key ships in all ten web locales.
import {
  emptyKeys,
  flattenCatalog,
  keyTreeDiff,
  placeholderMismatches,
  untranslatedKeys,
} from '@couture/utils/testing/locale-parity'
import { describe, expect, it } from 'vitest'
import type { LocationFailureReason } from '../lib/locations'
import {
  errorKey,
  locateErrorKey,
  type LocateFailure,
  type LocationFailureStep,
} from '../app/components/locations/location-format'
import {
  ENGLISH_CATALOG,
  LOCALE_CATALOGS as CATALOGS,
  NON_ENGLISH_LOCALES,
  SUPPORTED_LOCALES,
  type Catalog,
} from './testing/locale-catalogs'

function locationsTree(catalog: Catalog): unknown {
  return catalog.locations ?? {}
}

const reference = flattenCatalog(locationsTree(ENGLISH_CATALOG))

/** The value at a dotted catalog key, or `undefined` when any segment is missing. */
function lookup(catalog: Catalog, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, segment) =>
        typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[segment]
          : undefined,
      catalog
    )
}

// Records, so a reason or step added to the union fails to compile here until
// it is listed, and its catalog key is then checked below.
const FAILURE_REASONS: Record<LocationFailureReason, true> = {
  signed_out: true,
  invalid_query: true,
  invalid_candidate: true,
  limit_reached: true,
  duplicate: true,
  provider_unavailable: true,
  service_unavailable: true,
  rate_limited: true,
  not_found: true,
  unknown: true,
}
const FAILURE_STEPS: Record<LocationFailureStep, true> = {
  search: true,
  save: true,
  locate: true,
}
const LOCATE_FAILURES: Record<LocateFailure, true> = {
  location_denied: true,
  location_unavailable: true,
  no_city_nearby: true,
}

describe('1.2b locations locale parity (web)', () => {
  it('1.2b-I18N-WEB-01 ships a locations tree for every supported locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(flattenCatalog(locationsTree(CATALOGS[locale])).size, locale).toBe(
        reference.size
      )
    }
    expect(reference.size).toBeGreaterThan(30)
  })

  it('1.2b-I18N-WEB-02 uses an identical key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(locationsTree(CATALOGS[locale]))
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  it('1.2b-I18N-WEB-03 keeps interpolation placeholders identical across locales', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(locationsTree(CATALOGS[locale]))
      expect(placeholderMismatches(reference, catalog), `${locale} placeholders`).toEqual(
        []
      )
    }
  })

  /** An untranslated value means the catalog silently fell back to English. */
  it('1.2b-I18N-WEB-04 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(locationsTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(reference, catalog, locale),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })

  it('1.2b-I18N-WEB-05 never ships an empty string', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(emptyKeys(flattenCatalog(locationsTree(CATALOGS[locale]))), locale).toEqual(
        []
      )
    }
  })

  it('1.2b-I18N-WEB-06 matches the canonical en-US strings', () => {
    expect(reference.get('title')).toBe('Locations')
    expect(reference.get('limit')).toBe(
      'You have saved three locations. Delete one to add another.'
    )
    expect(reference.get('guided.add')).toBe('Add a location')
    expect(reference.get('errors.provider_unavailable')).toBe(
      'City search is temporarily unavailable. Try again.'
    )
  })

  // The settings page hosts the Locations section; its heading was English on
  // every locale before Story 1.2b. Since 2026-11-19 the page is the Profile.
  it('1.2b-I18N-WEB-07 ships a translated settings page title in every locale', () => {
    expect(lookup(CATALOGS['en-US'], 'settings.title')).toBe('Profile')
    for (const locale of SUPPORTED_LOCALES) {
      const title = lookup(CATALOGS[locale], 'settings.title')
      expect(typeof title, locale).toBe('string')
      expect(String(title).trim().length, locale).toBeGreaterThan(0)
      if (!locale.startsWith('en-')) expect(title, locale).not.toBe('Profile')
    }
  })

  // Production follow-up (2026-11-19), Use my location: the copy TEA's browser
  // spec (playwright/tests/location-use-my-location.spec.ts) reads.
  it('LOC-I18N-WEB-01 matches the canonical en-US Use my location strings', () => {
    expect(reference.get('useMyLocation')).toBe('Use my location')
    expect(reference.get('errors.location_denied')).toBe(
      'Location access is off. Search for your city instead.'
    )
    expect(reference.get('errors.location_unavailable')).toBe(
      'Your location is not available right now. Search for your city instead.'
    )
    expect(reference.get('errors.no_city_nearby')).toBe(
      'No city found near you. Search for your city instead.'
    )
  })

  it('LOC-I18N-WEB-02 ships every Use my location failure key in every locale', () => {
    for (const failure of Object.keys(LOCATE_FAILURES) as LocateFailure[]) {
      for (const locale of SUPPORTED_LOCALES) {
        const value = lookup(CATALOGS[locale], locateErrorKey(failure))
        expect(typeof value, `${locale} ${failure}`).toBe('string')
      }
    }
  })

  // Parity proves the catalogs agree with each other; this proves they hold the
  // keys the UI builds, so a key renamed in every catalog cannot render raw.
  it('1.2b-I18N-WEB-08 ships every error key the Locations UI builds in every locale', () => {
    const keys = new Set(
      Object.keys(FAILURE_REASONS).flatMap((reason) =>
        Object.keys(FAILURE_STEPS).map((step) =>
          errorKey(reason as LocationFailureReason, step as LocationFailureStep)
        )
      )
    )
    expect(keys.size).toBeGreaterThan(5)
    for (const locale of SUPPORTED_LOCALES) {
      for (const key of keys) {
        const value = lookup(CATALOGS[locale], key)
        expect(
          typeof value === 'string' && value.trim().length > 0,
          `${locale} ${key}`
        ).toBe(true)
      }
    }
  })
})
