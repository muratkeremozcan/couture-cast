// Learning path Step 48: Safe branded share-card export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-48-safe-branded-share-card-export
// Learning path Step 49: Native platform sharing.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-49-native-platform-sharing
// Learning path Step 93: Face privacy for shared photos.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-93-face-privacy-for-shared-photos
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { supportedLocales } from '@couture/api-client/contracts/http'
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from './index'
type Catalog = Record<string, unknown> & {
  title: string
  sourceOutfit: string
  sourceCommunity: string
  scenarios: unknown
  climateBands: unknown
}
const json = (relative: string) =>
  JSON.parse(fs.readFileSync(new URL(relative, import.meta.url), 'utf8')) as Record<
    string,
    unknown
  >
const catalogFiles = (relative: string) =>
  fs
    .readdirSync(new URL(relative, import.meta.url))
    .filter((name) => name.endsWith('.json'))
    .map((name) => name.slice(0, -'.json'.length))
    .sort()
// Every supported locale owns all three catalogs, so a new locale cannot skip parity.
const catalogs = SUPPORTED_LOCALES.map((locale) => {
  const web = json(`./locales/${locale}.json`)
  return {
    locale,
    client: web.shareCard as Catalog,
    privacy: web.shareCardPrivacy,
    render: json(
      `../../../api/src/modules/share-cards/assets/${locale}.json`
    ) as Catalog & {
      outfit: string
      community: string
    },
    other: json(`../../../mobile/assets/locales/${locale}.json`).shareCard as Catalog,
  }
})
const baseline = catalogs.find((item) => item.locale === DEFAULT_LOCALE)!
// Story 6.9 share keys. Web copy offers Download where the mobile copy offers Save, so
// these two keys are the only ones whose wording differs between the clients.
const SHARE_KEYS = [
  'share',
  'sharing',
  'shared',
  'sentToApp',
  'shareClosed',
  'shareFailed',
  'shareUnavailable',
  'shareTapAgain',
] as const
const SURFACE_KEYS = ['shareFailed', 'shareUnavailable'] as const
// U-SHARE-LOCALES truthfulness: the handoff, closed-sheet and tap-again copy never claims
// that a post was published, in the locale's own words.
const OUTCOME_KEYS = ['sentToApp', 'shareClosed', 'shareTapAgain'] as const
const PUBLISHED_CLAIM: Record<string, RegExp> = {
  en: /\b(posted|published)\b/i,
  de: /veröffentlicht|gepostet/i,
  fr: /publié/i,
  es: /publicad/i,
  pt: /publicad/i,
  it: /pubblicat/i,
  tr: /yayınlandı/i,
}
const withoutSurfaceKeys = (catalog: Catalog) =>
  Object.fromEntries(
    Object.entries(catalog).filter(
      ([key]) => !(SURFACE_KEYS as readonly string[]).includes(key)
    )
  )
function flatten(value: unknown, prefix = ''): Record<string, string> {
  if (typeof value === 'string') return { [prefix]: value }
  if (!value || typeof value !== 'object') return {}
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, child]) =>
      Object.entries(flatten(child, prefix ? `${prefix}.${key}` : key))
    )
  )
}
describe('share-card catalog parity', () => {
  it('U-LOCALES: the catalogs cover exactly the supported locales on every surface', () => {
    const expected = [...supportedLocales].sort()
    expect([...SUPPORTED_LOCALES].sort()).toEqual(expected)
    expect(catalogFiles('./locales/')).toEqual(expected)
    expect(catalogFiles('../../../api/src/modules/share-cards/assets/')).toEqual(expected)
    expect(catalogFiles('../../../mobile/assets/locales/')).toEqual(expected)
  })
  it.each(catalogs)(
    'U-LOCALES: $locale has render words, surface wording and no unresolved keys',
    ({ client, render, other }) => {
      expect(withoutSurfaceKeys(client)).toEqual(withoutSurfaceKeys(other))
      expect(render.outfit).toBe(client.sourceOutfit)
      expect(render.community).toBe(client.sourceCommunity)
      expect(render.scenarios).toEqual(client.scenarios)
      expect(render.climateBands).toEqual(client.climateBands)
      for (const text of Object.values(flatten(client))) {
        expect(text.trim().length).toBeGreaterThan(0)
        expect(text).not.toContain('shareCard.')
      }
    }
  )
  it.each(catalogs.filter(({ locale }) => locale !== DEFAULT_LOCALE))(
    'U-LOCALES: $locale matches the en-US keys and placeholders',
    ({ locale, client }) => {
      const values = flatten(client)
      const reference = flatten(baseline.client)
      expect(Object.keys(values).sort()).toEqual(Object.keys(reference).sort())
      for (const [key, text] of Object.entries(values))
        expect(text.match(/{{[^}]+}}/g) ?? []).toEqual(
          reference[key]!.match(/{{[^}]+}}/g) ?? []
        )
      if (!locale.startsWith('en')) expect(client.title).not.toBe(baseline.client.title)
    }
  )
  it.each(catalogs)(
    'U-SHARE-PRIVACY-LOCALES: $locale matches the web privacy keys and placeholders',
    ({ privacy }) => {
      const values = flatten(privacy)
      const reference = flatten(baseline.privacy)
      expect(Object.keys(values).sort()).toEqual(Object.keys(reference).sort())
      expect(values.markCorner?.trim()).toBeTruthy()
      expect(values.markerInstructions).toContain('{{markCorner}}')
      for (const [key, text] of Object.entries(values)) {
        expect(text.trim()).toBeTruthy()
        expect(text).not.toContain('shareCardPrivacy.')
        expect((text.match(/{{[^}]+}}/g) ?? []).sort()).toEqual(
          (reference[key]!.match(/{{[^}]+}}/g) ?? []).sort()
        )
      }
    }
  )
  it.each(catalogs)(
    'U-SHARE-LOCALES: $locale has every share key, truthful outcome copy and Download wording',
    ({ locale, client, other }) => {
      const values = flatten(client)
      for (const key of SHARE_KEYS) {
        expect(typeof values[key]).toBe('string')
        expect(values[key]!.trim().length).toBeGreaterThan(0)
        expect(values[key]!.match(/{{[^}]+}}/g) ?? []).toEqual(
          flatten(baseline.client)[key]!.match(/{{[^}]+}}/g) ?? []
        )
      }
      // A handoff or a closed sheet never reads as a finished post. The chosen app may be
      // Drive, Gmail or Files, so `sentToApp` is one sentence that claims only the handoff.
      expect(values.sentToApp!.match(/[.!?](\s|$)/g)).toHaveLength(1)
      expect(values.sentToApp).not.toBe(values.shared)
      expect(values.shareClosed).not.toBe(values.shared)
      expect(values.sentToApp).not.toBe(values.shareClosed)
      const claim = PUBLISHED_CLAIM[locale.slice(0, 2)]
      expect(claim).toBeDefined()
      for (const key of OUTCOME_KEYS) expect(values[key]).not.toMatch(claim!)
      // The tap-again prompt names the visible Share button.
      expect(values.shareTapAgain).toContain(values.share!)
      // Web offers Download where mobile offers Save.
      for (const key of SURFACE_KEYS) {
        expect(typeof flatten(other)[key]).toBe('string')
        expect(values[key]).not.toBe(flatten(other)[key])
      }
    }
  )
})
