// Learning path Step 140: Closet and onboarding specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-140-closet-and-onboarding-specs
import { openClosetMenu } from '../../screens/closet'
import { chooseLocale } from '../../support/actions/locale'
import { openTab } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'

test(
  'closet setup and the silhouette screens read in Turkish',
  {
    tag: '@P1',
    annotation: [
      {
        type: 'replaces',
        description: 'maestro/wardrobe-onboarding-localization-flow.yaml',
      },
      { type: 'evidence', description: 'wardrobe-onboarding-localization-flow' },
    ],
  },
  async ({ screen, signIn, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    const text = (value: string) => screen.getByText(value, { exact: true })
    const title = id('app-top-bar-title')
    // The app is cleared before the next test, so the language is not set back.
    await signIn()
    await openTab(screen, 'wardrobe')
    await expect(title).toHaveText('Closet')
    await openTab(screen, 'settings')
    await chooseLocale(screen, 'tr-TR')
    await openTab(screen, 'wardrobe')

    await log.step('The closet title and its menu')
    await expect(title).toHaveText('Dolap')
    await openClosetMenu(screen)
    await expect(id('closet-more-setup')).toHaveText('Dolap kurulumu')
    await expect(id('closet-more-silhouette')).toHaveText('Silüet')

    await log.step('The setup screen')
    await id('closet-more-setup').tap()
    await expect(id('wardrobe-onboarding-screen')).toBeVisible()
    await expect(title).toHaveText('Dolap kurulumu')
    await expect(id('onboarding-permission-step')).toBeVisible()
    await expect(
      text(
        'Parça eklemek için uygulamanın kamerana ya da fotoğraflarına erişmesine izin ver.'
      )
    ).toBeVisible()
    await id('app-top-bar-back').tap()
    await expect(id('wardrobe-screen')).toBeVisible()

    await log.step('The silhouette screen and My Form')
    await openClosetMenu(screen)
    await id('closet-more-silhouette').tap()
    await expect(id('wardrobe-silhouette-screen')).toBeVisible()
    const inside = (testId: string, value: string) =>
      id(testId).getByText(value, { exact: true })
    await expect(inside('silhouette-height-row', 'Boy')).toBeVisible()
    await expect(inside('silhouette-build-row', 'Yapı')).toBeVisible()
    await expect(inside('silhouette-tab-default', 'Ayarlanabilir silüet')).toBeVisible()
    await id('silhouette-tab-my-form').tap()
    await expect(inside('silhouette-tab-my-form', 'Formum fotoğrafı')).toBeVisible()
    await expect(
      text(
        'En temiz kaplama için düz beyaz veya siyah kıyafet giyip düz bir arka plan kullanın.'
      )
    ).toBeVisible()
    saveScreenshot(
      'wardrobe-onboarding-localization-flow',
      await screen.screenshot({ format: 'png' })
    )
  }
)
