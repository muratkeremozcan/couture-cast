// Story CC-7.9 D9 owner: the native Wardrobe hub strings that were hard-coded English (the
// loading label, the Saved Looks fallback error, the garment status words and the signed-out
// error) ship in all ten mobile catalogs, with the garment detail title the web catalog uses.
// Learning path Step 66: One app shell and visual system.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-66-one-app-shell-and-visual-system
import {
  emptyKeys,
  flattenCatalog,
  keyTreeDiff,
  untranslatedKeys,
} from '@couture/utils/testing/locale-parity'
import { describe, expect, it } from 'vitest'

import webDeDE from '../../../web/src/i18n/locales/de-DE.json'
import webEnCA from '../../../web/src/i18n/locales/en-CA.json'
import webEnUS from '../../../web/src/i18n/locales/en-US.json'
import webEs419 from '../../../web/src/i18n/locales/es-419.json'
import webFrCA from '../../../web/src/i18n/locales/fr-CA.json'
import webFrFR from '../../../web/src/i18n/locales/fr-FR.json'
import webItIT from '../../../web/src/i18n/locales/it-IT.json'
import webPtBR from '../../../web/src/i18n/locales/pt-BR.json'
import webPtPT from '../../../web/src/i18n/locales/pt-PT.json'
import webTrTR from '../../../web/src/i18n/locales/tr-TR.json'

import {
  ENGLISH_CATALOG,
  LOCALE_CATALOGS as CATALOGS,
  NON_ENGLISH_LOCALES,
  SUPPORTED_LOCALES,
  type Catalog,
  type SupportedLocale,
} from './testing/locale-catalogs'

const WEB_CATALOGS: Record<SupportedLocale, Catalog> = {
  'en-US': webEnUS as Catalog,
  'en-CA': webEnCA as Catalog,
  'de-DE': webDeDE as Catalog,
  'es-419': webEs419 as Catalog,
  'fr-CA': webFrCA as Catalog,
  'fr-FR': webFrFR as Catalog,
  'it-IT': webItIT as Catalog,
  'pt-BR': webPtBR as Catalog,
  'pt-PT': webPtPT as Catalog,
  'tr-TR': webTrTR as Catalog,
}

/** Every garment status the contract names today, plus the open-set fallback. */
const STATUS_KEYS = [
  'pending_upload',
  'bytes_uploaded',
  'processing',
  'awaiting_tags',
  'ready',
  'failed',
  'unknown',
] as const

function hubTree(catalog: Catalog): Record<string, unknown> {
  const wardrobe = (catalog.wardrobe ?? {}) as Record<string, Record<string, unknown>>
  const signInRequired = wardrobe.error?.sign_in_required
  return {
    hub: wardrobe.hub ?? {},
    // Left out when absent, so a locale that dropped the key fails the key-tree check by
    // name (the harness throws on a non-string leaf).
    ...(signInRequired === undefined ? {} : { 'error.sign_in_required': signInRequired }),
  }
}

const reference = flattenCatalog(hubTree(ENGLISH_CATALOG))

describe('7.9 mobile Wardrobe hub locale parity', () => {
  it('7.9-I18N-MOB-01 ships the Closet controls and status labels', () => {
    expect(reference.size).toBe(14)
    for (const status of STATUS_KEYS) {
      expect(reference.has(`hub.status.${status}`), status).toBe(true)
    }
    for (const key of [
      'categoryAll',
      'categoryFilters',
      'detailTitle',
      'setupProgress',
    ]) {
      expect(reference.has(`hub.${key}`), key).toBe(true)
    }
  })

  it('7.9-I18N-MOB-06 titles garment detail with the web catalog words', () => {
    // A loading or missing garment has no name yet; its top bar shows this title on both hosts.
    for (const locale of SUPPORTED_LOCALES) {
      const wardrobe = CATALOGS[locale].wardrobe as { hub: { detailTitle: string } }
      const web = WEB_CATALOGS[locale].wardrobe as { hub: { detailTitle: string } }
      expect(wardrobe.hub.detailTitle, locale).toBe(web.hub.detailTitle)
    }
  })

  it('7.9-I18N-MOB-02 uses an identical key tree in every locale', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const catalog = flattenCatalog(hubTree(CATALOGS[locale]))
      expect(keyTreeDiff(reference, catalog), `${locale} key tree`).toEqual({
        missing: [],
        extra: [],
      })
    }
  })

  it('7.9-I18N-MOB-03 does not leave English values in non-English catalogs', () => {
    for (const locale of NON_ENGLISH_LOCALES) {
      const catalog = flattenCatalog(hubTree(CATALOGS[locale]))
      expect(
        untranslatedKeys(reference, catalog, locale),
        `${locale} untranslated keys`
      ).toEqual([])
    }
  })

  it('7.9-I18N-MOB-04 never ships an empty string', () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(
        emptyKeys(flattenCatalog(hubTree(CATALOGS[locale]))),
        `${locale} empty values`
      ).toEqual([])
    }
  })

  it('7.9-I18N-MOB-05 gives the combined badge and action the product wording', () => {
    expect(reference.get('hub.status.awaiting_tags')).toBe('Needs tags')
    expect(reference.get('hub.status.failed')).toBe('Failed')
    expect(reference.get('hub.status.processing')).toBe('Processing')
  })
})
