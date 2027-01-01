// Learning path Step 141: Capsule and closet styling specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-141-capsule-and-closet-styling-specs
import { openCapsules } from '../../screens/capsules'
import { chooseLocale } from '../../support/actions/locale'
import { openTab } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'

test(
  'Turkish reaches the capsule builder and English is restored',
  {
    tag: '@P1',
    annotation: [
      { type: 'replaces', description: 'maestro/garment-capsule-localization-flow.yaml' },
      { type: 'evidence', description: 'capsule-localization' },
    ],
  },
  async ({ screen, member, backend, recurse, signIn, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    const locale = () =>
      backend.withPrisma(async (prisma) => {
        const profile = await prisma.userProfile.findUniqueOrThrow({
          where: { user_id: member.userId },
          select: { preferences: true },
        })
        return (profile.preferences as { locale?: string } | null)?.locale
      })

    await signIn()
    await openTab(screen, 'settings')
    await log.step('Choose Turkish and open the capsule builder')
    await chooseLocale(screen, 'tr-TR')
    await expect(screen.getByLabel('Görünüm ve sıcaklık, Dil · Türkçe')).toBeVisible()
    await recurse(locale, (value) => value === 'tr-TR', {
      error: 'Turkish did not persist',
    })
    await openCapsules(screen)
    await expect(id('app-top-bar-title')).toHaveText('Kombin kapsülleri')
    await id('create-capsule-button').tap()
    await expect(screen.getByText('Kapsül adı', { exact: true })).toBeVisible()
    const garments = screen.getByText('Parçalar (10 parçadan 0 tanesi seçildi)', {
      exact: true,
    })
    await garments.scrollIntoViewIfNeeded()
    await expect(garments).toBeVisible()

    await log.step('Submit the empty form and read the Turkish validation')
    await expect(id('capsule-error-box')).not.toBeVisible()
    await id('save-capsule-button').tap()
    await expect(
      id('capsule-error-box').getByText('Bir kapsül adı gir.', { exact: true })
    ).toBeVisible()
    saveScreenshot('capsule-localization', await screen.screenshot({ format: 'png' }))
    await id('close-modal-button').tap()
    await expect(id('create-capsule-button')).toBeVisible()
    await id('app-top-bar-back').tap()
    await expect(id('looks-first-content')).toBeVisible()

    await log.step('Restore English in the app and the member profile')
    await openTab(screen, 'settings')
    await chooseLocale(screen, 'en-US')
    await expect(
      screen.getByLabel('Appearance and temperature, Language · English (US)')
    ).toBeVisible()
    await recurse(locale, (value) => value === 'en-US', {
      error: 'English did not persist',
    })
  }
)
