import type { Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'

export type Locale =
  | 'en-US'
  | 'en-CA'
  | 'de-DE'
  | 'es-419'
  | 'fr-CA'
  | 'fr-FR'
  | 'it-IT'
  | 'pt-BR'
  | 'pt-PT'
  | 'tr-TR'

/** From Profile: chooses the app language and comes back to Profile. */
export async function chooseLocale(screen: Screen, locale: Locale) {
  const id = (name: string) => screen.getByTestId(name)
  await id('profile-language-row').scrollIntoViewIfNeeded({ maxSwipes: 5 })
  await id('profile-language-row').tap()
  await expect(id('settings-language-screen')).toBeVisible()

  // The button of the current language is disabled, so there is nothing to tap.
  const chosen = id(`locale-btn-${locale}`)
  if (await chosen.isEnabled()) await chosen.tap()
  await expect(chosen).toBeDisabled()
  await expect(id(`locale-btn-${locale === 'fr-FR' ? 'en-US' : 'fr-FR'}`)).toBeEnabled()
  await expect(chosen).toBeDisabled()

  await id('app-top-bar-back').tap()
  await expect(id('settings-screen')).toBeVisible()
}
