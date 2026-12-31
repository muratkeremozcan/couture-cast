// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
import { expectTitle } from '../../screens/tabs'
import { openOutfitDetails, openPeriodPicker, openToday } from '../../screens/today'
import { chooseLocale } from '../../support/actions/locale'
import { openTab } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'

test(
  'Turkish reaches Profile and Today, and English comes back',
  {
    tag: '@P1',
    annotation: [
      { type: 'replaces', description: 'maestro/localization.yaml' },
      { type: 'evidence', description: 'localization-tr-TR' },
    ],
  },
  async ({ screen, device, member, backend, recurse, signIn, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    /** The app sends the choice to the member's profile. */
    const profileLocale = (expected: string) =>
      recurse(
        () =>
          backend.withPrisma(async (prisma) => {
            const profile = await prisma.userProfile.findUnique({
              where: { user_id: member.userId },
            })
            return (profile?.preferences as { locale?: string } | null)?.locale
          }),
        (locale) => locale === expected,
        { timeout: 15_000, interval: 500, error: `The profile is not ${expected}` }
      )
    await signIn()

    await log.step('Choose Turkish')
    await openTab(screen, 'settings')
    await chooseLocale(screen, 'tr-TR')
    await expectTitle(screen, 'Profil')
    await expect(screen.getByLabel('Görünüm ve sıcaklık, Dil · Türkçe')).toBeVisible()
    await profileLocale('tr-TR')

    await log.step('Today is in Turkish')
    await openToday(screen)
    await expectTitle(screen, 'Bugün')
    await openOutfitDetails({ screen, device, recurse })
    await openPeriodPicker({ screen, recurse })
    await expect(id('scenario-toggle-morning').getByText('Okuldan önce')).toBeVisible()
    const header = id('weather-header')
    // The header is the first thing on the page, flush with its top. `scrollWhole` wants a gap there.
    await header.scrollIntoViewIfNeeded({ direction: 'down', maxSwipes: 8 })
    await expect(screen.getByText('Saatlik hava durumu')).toHaveCount(0)
    await header.tap()
    await expect(screen.getByText('Saatlik hava durumu')).toBeVisible()
    saveScreenshot('localization-tr-TR', await screen.screenshot({ format: 'png' }))

    await log.step('Choose English again')
    await openTab(screen, 'settings')
    await chooseLocale(screen, 'en-US')
    await expectTitle(screen, 'Profile')
    await expect(
      screen.getByLabel('Appearance and temperature, Language · English (US)')
    ).toBeVisible()
    await profileLocale('en-US')
  }
)
