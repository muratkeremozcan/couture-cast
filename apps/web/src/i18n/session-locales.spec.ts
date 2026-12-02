// Learning path Step 58: Production follow-ups after the project close.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#production-follow-ups-after-the-project-close
// Production follow-up after the project close (2026-11-19): when the session check fails (a
// timeout, a 5xx from the profile check), Shopping and partners, Premium, Interface palettes and
// the Palette advisor show their load error with one shared Try again control, which verifies the
// session again. Its one string ships in all ten web locales. Story CC-7.7 adds the screen gate
// placeholder's one visually hidden label, `session.loading`.
import {
  emptyKeys,
  flattenCatalog,
  untranslatedKeys,
} from '@couture/utils/testing/locale-parity'
import { describe, expect, it } from 'vitest'
import {
  LOCALE_CATALOGS as CATALOGS,
  NON_ENGLISH_LOCALES,
  SUPPORTED_LOCALES,
  type Catalog,
} from './testing/locale-catalogs'

function sessionStrings(catalog: Catalog): Map<string, string> {
  return flattenCatalog(catalog.session)
}

const reference = sessionStrings(CATALOGS['en-US'])

/** The Locations section's own retry, which says the same thing in every locale. */
function locationsRetry(catalog: Catalog): string {
  return (catalog as { locations: { loadRetry: string } }).locations.loadRetry
}

describe('Session outage locale parity (web)', () => {
  it('SESSION-I18N-WEB-01 matches the canonical en-US strings', () => {
    expect(Object.fromEntries(reference)).toEqual({
      retry: 'Try again',
      loading: 'Loading',
    })
  })

  it('SESSION-I18N-WEB-02 ships the same keys, non-empty, in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const strings = sessionStrings(CATALOGS[locale])
      expect([...strings.keys()], locale).toEqual(['retry', 'loading'])
      expect(emptyKeys(strings), locale).toEqual([])
    }
  })

  it('SESSION-I18N-WEB-03 translates the retry outside English', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      expect(
        untranslatedKeys(reference, sessionStrings(CATALOGS[locale]), locale),
        locale
      ).not.toContain('retry')
    }
  })

  it('7.7 SESSION-I18N-WEB-05 translates the screen placeholder label outside English', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      expect(
        untranslatedKeys(reference, sessionStrings(CATALOGS[locale]), locale),
        locale
      ).not.toContain('loading')
    }
  })

  it('SESSION-I18N-WEB-04 words the retry as the Locations section does on the same page', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(sessionStrings(CATALOGS[locale]).get('retry'), locale).toBe(
        locationsRetry(CATALOGS[locale])
      )
    }
  })
})
