// Learning path Step 143: Spotlight, sponsor and shopping specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-143-spotlight-sponsor-and-shopping-specs
import { scrollToHomeTeaser } from '../../screens/spotlight'
import { openToday } from '../../screens/today'
import { expect, log, test } from '../../support/merged-fixtures'

const TEASER_LINK_LABEL =
  /^Standout look in Chicago by Style Explorer [0-9A-F]{8}, 6 reactions\. Opens the City Spotlight\.( Partnered with Sample Partner)?$/

test(
  'Home spotlight teaser opens City Spotlight and requests return focus by tab and Android back',
  {
    tag: '@P1',
    annotation: [
      { type: 'replaces', description: 'maestro/home-spotlight-teaser.yaml' },
      { type: 'evidence', description: 'home-spotlight-teaser' },
    ],
  },
  async ({ screen, device, platform, recurse, signIn, saveScreenshot }) => {
    const context = { screen, device, recurse }
    const id = (name: string) => screen.getByTestId(name)
    const link = id('home-spotlight-teaser-link')
    const nearYou = id('community-card-near-you-seed-spotlight-1')

    await signIn()

    await log.step('Open Today and verify the loaded spotlight teaser')
    await openToday(screen)
    await scrollToHomeTeaser(context)
    await expect(id('home-spotlight-teaser-image-loaded')).toBeVisible({
      timeout: 20_000,
    })
    await expect(link).toHaveText(TEASER_LINK_LABEL)
    saveScreenshot('home-spotlight-teaser', await screen.screenshot({ format: 'png' }))

    await log.step('Open the teaser entry in City Spotlight without an info banner')
    await link.tap()
    await expect(id('community-screen')).toBeVisible({ timeout: 15_000 })
    await expect(nearYou).toBeVisible({ timeout: 20_000 })
    await expect(nearYou).toHaveText('Near you')
    await expect(id('deep-link-info-banner')).not.toBeVisible()

    await log.step('Return via the Home tab and verify one accessibility focus request')
    await id('tab-home').tap()
    await expect(link).toBeVisible({ timeout: 15_000 })
    const firstFocus = id('home-spotlight-teaser-focus-requested-link-1')
    await scrollToHomeTeaser(context, 'home-spotlight-teaser-focus-requested-link-1')
    await expect(firstFocus).toBeVisible({ timeout: 15_000 })

    // Android hardware back is a second, separate return path with its own focus request.
    if (platform !== 'ios') {
      await log.step('Reopen the teaser and return via Android back')
      await scrollToHomeTeaser(context)
      await link.tap()
      await expect(nearYou).toBeVisible({ timeout: 20_000 })
      await screen.goBack()
      await expect(link).toBeVisible({ timeout: 15_000 })
      const secondFocus = id('home-spotlight-teaser-focus-requested-link-2')
      await scrollToHomeTeaser(context, 'home-spotlight-teaser-focus-requested-link-2')
      await expect(secondFocus).toBeVisible({ timeout: 15_000 })
    }
  }
)
