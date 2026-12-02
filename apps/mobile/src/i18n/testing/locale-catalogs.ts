/**
 * Story CC-8.7 AC4: the mobile locale catalogs every `*-locales.spec.ts` audits with
 * `@couture/utils/testing/locale-parity`. Test-only: nothing in the app imports this module.
 */
import deDE from '../../../assets/locales/de-DE.json'
import enCA from '../../../assets/locales/en-CA.json'
import enUS from '../../../assets/locales/en-US.json'
import es419 from '../../../assets/locales/es-419.json'
import frCA from '../../../assets/locales/fr-CA.json'
import frFR from '../../../assets/locales/fr-FR.json'
import itIT from '../../../assets/locales/it-IT.json'
import ptBR from '../../../assets/locales/pt-BR.json'
import ptPT from '../../../assets/locales/pt-PT.json'
import trTR from '../../../assets/locales/tr-TR.json'

export const SUPPORTED_LOCALES = [
  'en-US',
  'en-CA',
  'de-DE',
  'es-419',
  'fr-CA',
  'fr-FR',
  'it-IT',
  'pt-BR',
  'pt-PT',
  'tr-TR',
] as const

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number]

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
