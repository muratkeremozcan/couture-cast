// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
// Story 8.17 AC16: the deletion copy in ten locales, one key set, with every value it fills in.
import { describe, expect, it } from 'vitest'
import { SUPPORTED_SIGNIN_LOCALES } from '../federated-signin'
import {
  ACCOUNT_DELETION_STRINGS,
  accountDeletionStatusUrl,
  fillAccountDeletionText,
  formatDeletionDate,
  getAccountDeletionStrings,
  type AccountDeletionStrings,
} from './strings'

const english = ACCOUNT_DELETION_STRINGS['en-US']
const keys = Object.keys(english) as (keyof AccountDeletionStrings)[]
const texts = (value: string | readonly string[]) =>
  typeof value === 'string' ? [value] : [...value]
const placeholders = (value: string | readonly string[]) =>
  [...new Set(texts(value).flatMap((text) => text.match(/\{\w+\}/g) ?? []))].sort()

describe('account deletion strings (Story 8.17)', () => {
  it('[8.17-I18N-01] ships exactly the ten supported locales', () => {
    expect(Object.keys(ACCOUNT_DELETION_STRINGS).sort()).toEqual(
      [...SUPPORTED_SIGNIN_LOCALES].sort()
    )
  })

  it.each(SUPPORTED_SIGNIN_LOCALES)(
    '[8.17-I18N-02] %s has every key, filled, with the same values to insert',
    (locale) => {
      const strings = ACCOUNT_DELETION_STRINGS[locale]
      expect(Object.keys(strings).sort()).toEqual([...keys].sort())
      for (const key of keys) {
        expect(texts(strings[key]), key).toHaveLength(texts(english[key]).length)
        for (const text of texts(strings[key])) expect(text.trim(), key).not.toBe('')
        expect(placeholders(strings[key]), key).toEqual(placeholders(english[key]))
      }
    }
  )

  it.each(SUPPORTED_SIGNIN_LOCALES.filter((locale) => !locale.startsWith('en-')))(
    '[8.17-I18N-03] %s leaves no sentence in English',
    (locale) => {
      const sentences = (strings: AccountDeletionStrings) =>
        keys.flatMap((key) => texts(strings[key])).filter((text) => text.includes(' '))
      const untranslated = new Set(sentences(english))
      expect(
        sentences(ACCOUNT_DELETION_STRINGS[locale]).filter((text) =>
          untranslated.has(text)
        )
      ).toEqual([])
    }
  )

  // C3: the copy may promise only what every deletion keeps.
  it.each(SUPPORTED_SIGNIN_LOCALES)(
    '[8.17-I18N-04] %s states the 7-day limit',
    (locale) => {
      expect(ACCOUNT_DELETION_STRINGS[locale].timing).toContain('7')
    }
  )

  it.each(SUPPORTED_SIGNIN_LOCALES)(
    '[8.17-I18N-08] %s says that security records keep an account id, and gives a late date',
    (locale) => {
      const { kept, overdue } = ACCOUNT_DELETION_STRINGS[locale]
      expect(kept[0]).toMatch(/\b(?:IP|ID|id|identificador|identifiant|kimliği)\b/u)
      expect(kept[0]).toMatch(/random|aleat|aléat|rastgele|zufällig|casuale/iu)
      expect(overdue).toContain('{date}')
    }
  )

  it('[8.17-I18N-05] falls back by base language and formats dates in it', () => {
    expect(getAccountDeletionStrings('de-AT').row).toBe('Konto löschen')
    expect(getAccountDeletionStrings('ja').row).toBe('Delete account')
    expect(formatDeletionDate('2026-12-26T12:00:00.000Z', 'de-AT')).toBe(
      '26. Dezember 2026'
    )
  })

  it('[8.17-I18N-06] fills named values and leaves an unknown one visible', () => {
    expect(fillAccountDeletionText('{a} and {b}', { a: 'one' })).toBe('one and {b}')
  })

  it('[8.17-I18N-07] keeps the reference in the fragment', () => {
    const url = new URL(accountDeletionStatusUrl('https://web.test/', 'ref-1'))
    expect(url.pathname).toBe('/account-deletion/status')
    expect(url.search).toBe('')
    expect(url.hash).toBe('#ref-1')
  })
})
