// Learning path Step 41: Curated reactions.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-41-curated-reactions
import { afterAll, describe, expect, it, vi } from 'vitest'

const NativePluralRules = vi.hoisted(() => {
  const original = Intl.PluralRules
  // Reproduce the Hermes gap before evaluating the app's bootstrap.
  Reflect.deleteProperty(Intl, 'PluralRules')
  return original
})

import './intl-polyfills'

afterAll(() => {
  Object.assign(Intl, { PluralRules: NativePluralRules })
})

const LOCALES = [
  'en-US',
  'en-CA',
  'fr-FR',
  'fr-CA',
  'es-419',
  'tr-TR',
  'de-DE',
  'it-IT',
  'pt-BR',
  'pt-PT',
]
const NUMBERS = [
  ...Array.from({ length: 201 }, (_, value) => value),
  0.5,
  1.5,
  2.25,
  0.9996,
  1.0001,
  1.0004,
  1.0006,
  1.9999,
  1000,
  1_000_000,
  2_000_000,
  1_000_001,
  -1,
  -2,
  Number.NaN,
  Number.POSITIVE_INFINITY,
]

describe('native plural-rule bootstrap', () => {
  it('supports every shipped locale without native Intl plural APIs', () => {
    expect(Intl.PluralRules).not.toBe(NativePluralRules)
    expect(Intl.PluralRules.supportedLocalesOf([...LOCALES, 'xx-XX'])).toEqual(LOCALES)
  })

  it.each(
    LOCALES.flatMap(
      (locale) =>
        [
          [locale, 'cardinal'],
          [locale, 'ordinal'],
        ] as const
    )
  )('agrees with the platform rules: %s %s', (locale, type) => {
    const shipped = new Intl.PluralRules(locale, { type })
    const native = new NativePluralRules(locale, { type })
    expect(NUMBERS.map((value) => shipped.select(value))).toEqual(
      NUMBERS.map((value) => native.select(value))
    )
    expect(shipped.resolvedOptions().pluralCategories.toSorted()).toEqual(
      native.resolvedOptions().pluralCategories.toSorted()
    )
  })

  it('falls back to English for a language the app does not ship', () => {
    expect(new Intl.PluralRules('xx').select(1)).toBe('one')
  })
})
