// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
import { goBack, openProfileTopic } from '../../screens/profile'
import {
  expectSelectedTab,
  expectTitle,
  measuredTabOrder,
  TABS,
} from '../../screens/tabs'
import { openToday } from '../../screens/today'
import { openTab, SIGNED_IN_HOME_MS } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'

test(
  'five tabs in order, the Closet menu, and Back from the screens under Profile and Looks',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/five-tab-navigation.yaml' },
      { type: 'evidence', description: 'five-tab-navigation' },
    ],
  },
  async ({ screen, signIn, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    await signIn()

    await log.step('The five tabs from left to right')
    await expect(id('tab-home')).toBeVisible({ timeout: SIGNED_IN_HOME_MS })
    expect(await measuredTabOrder(screen), 'the tabs from left to right').toEqual([
      ...TABS,
    ])

    await log.step('Today')
    await openToday(screen)
    await expectTitle(screen, 'Today')
    await expectSelectedTab(screen, 'tab-home')

    await log.step('Closet and its More menu')
    await openTab(screen, 'wardrobe')
    await expect(id('closet-garment-grid')).toBeVisible()
    await expectTitle(screen, 'Closet')
    await expect(id('garment-capture-open')).toBeVisible()
    await expectSelectedTab(screen, 'tab-wardrobe')
    await expect(id('closet-more-setup')).toHaveCount(0)
    await id('closet-more-menu').tap()
    await expect(id('closet-more-setup')).toBeVisible()
    await expect(id('closet-more-silhouette')).toBeVisible()
    await id('closet-more-close').tap()
    await expect(id('closet-more-setup')).toHaveCount(0)
    await expect(id('wardrobe-screen')).toBeVisible()

    await log.step('Looks')
    await openTab(screen, 'looks')
    await expect(id('looks-first-content')).toBeVisible()
    await expectTitle(screen, 'Looks')
    await expectSelectedTab(screen, 'tab-looks')

    await log.step('Community')
    await openTab(screen, 'community')
    await expect(id('community-first-content')).toBeVisible()
    await expectTitle(screen, 'Community')
    await expectSelectedTab(screen, 'tab-community')

    await log.step('Profile')
    await openTab(screen, 'settings')
    await id('profile-account-row').scrollIntoViewIfNeeded({
      direction: 'down',
      maxSwipes: 5,
    })
    await expect(id('profile-account-row')).toBeVisible()
    await expectTitle(screen, 'Profile')
    await expectSelectedTab(screen, 'tab-settings')

    await log.step('Style under Profile, and Back')
    await openProfileTopic(screen, 'style')
    await expectTitle(screen, 'Style')
    await expect(id('style-row-silhouette')).toBeVisible()
    await expect(id('style-row-setup')).toBeVisible()
    await expect(id('style-row-palette')).toBeVisible()
    await goBack(screen)
    await expect(id('settings-screen')).toBeVisible()
    await expectSelectedTab(screen, 'tab-settings')

    await log.step('Outfit capsules under Looks, and Back')
    await openTab(screen, 'looks')
    await id('looks-segment-saved').tap()
    await id('looks-filter-capsules').tap()
    await id('looks-manage-capsules').scrollIntoViewIfNeeded({ maxSwipes: 5 })
    await id('looks-manage-capsules').tap()
    await expect(id('create-capsule-button')).toBeVisible()
    await expect(id('app-top-bar-back')).toBeVisible()
    await expectTitle(screen, 'Outfit capsules')
    await goBack(screen)
    await expect(id('looks-first-content')).toBeVisible()
    await expectSelectedTab(screen, 'tab-looks')
    saveScreenshot('five-tab-navigation', await screen.screenshot({ format: 'png' }))
  }
)
