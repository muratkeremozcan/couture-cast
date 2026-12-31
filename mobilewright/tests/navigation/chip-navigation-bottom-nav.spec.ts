// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
import { expect, log, test } from '../../support/merged-fixtures'
import { expectSelectedTab, TABS } from '../../screens/tabs'
import { openToday } from '../../screens/today'

test(
  'the tab bar stays at the bottom and opens Community',
  {
    tag: '@P1',
    annotation: [
      { type: 'replaces', description: 'maestro/chip-navigation-bottom-nav.yaml' },
      { type: 'evidence', description: 'chip-navigation-bottom-nav' },
    ],
  },
  async ({ screen, signIn, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    await signIn()

    await log.step('Today has the five tabs and no category chips')
    await openToday(screen)
    for (const tab of TABS) await expect(id(tab)).toBeVisible()
    await expectSelectedTab(screen, 'tab-home')
    await expect(id('mobile-chip-navigation')).toHaveCount(0)

    await log.step('Community opens from the tab bar')
    await expect(id('community-screen')).toHaveCount(0)
    await id('tab-community').tap()
    await expect(id('community-screen')).toBeVisible()
    await expectSelectedTab(screen, 'tab-community')
    saveScreenshot(
      'chip-navigation-bottom-nav',
      await screen.screenshot({ format: 'png' })
    )
  }
)
