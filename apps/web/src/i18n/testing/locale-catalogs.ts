/**
 * Story CC-8.7 AC4: the web locale catalogs every `*-locales.spec.ts` audits with
 * `@couture/utils/testing/locale-parity`. Test-only: nothing in the app imports this module.
 */
import { SUPPORTED_LOCALES, type SupportedLocale } from '../index'

import deDE from '../locales/de-DE.json'
import enCA from '../locales/en-CA.json'
import enUS from '../locales/en-US.json'
import es419 from '../locales/es-419.json'
import frCA from '../locales/fr-CA.json'
import frFR from '../locales/fr-FR.json'
import itIT from '../locales/it-IT.json'
import ptBR from '../locales/pt-BR.json'
import ptPT from '../locales/pt-PT.json'
import trTR from '../locales/tr-TR.json'

export { SUPPORTED_LOCALES, type SupportedLocale }

export type Catalog = Record<string, unknown>

export const LOCALE_CATALOGS: Readonly<Record<SupportedLocale, Catalog>> = {
  'en-US': enUS as Catalog,
  'en-CA': enCA as Catalog,
  'de-DE': deDE as Catalog,
  'es-419': es419 as Catalog,
  'fr-CA': frCA as Catalog,
  'fr-FR': frFR as Catalog,
  'it-IT': itIT as Catalog,
  'pt-BR': ptBR as Catalog,
  'pt-PT': ptPT as Catalog,
  'tr-TR': trTR as Catalog,
}

/** The reference catalog every other locale is compared against. */
export const ENGLISH_CATALOG: Catalog = LOCALE_CATALOGS['en-US']

export const NON_ENGLISH_LOCALES: readonly SupportedLocale[] = SUPPORTED_LOCALES.filter(
  (locale) => !locale.startsWith('en-')
)
