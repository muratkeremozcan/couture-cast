// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
import { goBack, openProfileTopic } from '../../screens/profile'
import { expectSelectedTab, expectTitle, TABS } from '../../screens/tabs'
import { openToday } from '../../screens/today'
import { expect, log, test } from '../../support/merged-fixtures'

test(
  'tabs, the swap dialog and a pushed screen report their state',
  {
    tag: '@P1',
    annotation: [
      { type: 'replaces', description: 'maestro/accessibility-hardening.yaml' },
      { type: 'evidence', description: 'accessibility-hardening' },
    ],
  },
  async ({ screen, signIn, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    const slot = id('today-outfit-slot-0')
    const dialog = id('today-outfit-swap')
    const option = (index: number) => id(`today-outfit-swap-option-${index}`)
    await signIn()

    await log.step('Visit Community and come back to Today')
    await openToday(screen)
    for (const tab of TABS) await expect(id(tab)).toBeVisible()
    await id('tab-community').tap()
    await expect(id('community-screen')).toBeVisible()
    await expectSelectedTab(screen, 'tab-community')
    await openToday(screen)
    await expectSelectedTab(screen, 'tab-home')

    await log.step('Swap the first piece of the outfit')
    await slot.scrollIntoViewIfNeeded({ maxSwipes: 5 })
    await expect(dialog).toHaveCount(0)
    await slot.tap()
    await expect(dialog).toBeVisible()
    await expect(option(0)).toBeChecked()
    await expect(option(1)).not.toBeChecked()
    const chosen = await option(1).getText()
    expect(chosen, 'the name of the second option').not.toBe('')
    expect(await option(0).getText(), 'the first option is another piece').not.toContain(
      chosen
    )
    await option(1).tap()
    await expect(dialog).toHaveCount(0)
    await expect(slot).toBeVisible()

    // The list starts with the current piece, so the chosen one is now first and checked.
    await slot.tap()
    await expect(option(0)).toBeChecked()
    expect(await option(0).getText()).toContain(chosen)
    await option(0).tap()
    await expect(dialog).toHaveCount(0)

    await log.step('About and privacy, and Back')
    await openProfileTopic(screen, 'about')
    await expectTitle(screen, 'About and privacy')
    await goBack(screen)
    await expect(id('settings-screen')).toBeVisible()
    await expectSelectedTab(screen, 'tab-settings')
    saveScreenshot('accessibility-hardening', await screen.screenshot({ format: 'png' }))
  }
)
