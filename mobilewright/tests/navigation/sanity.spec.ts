// Learning path Step 130: Native tests with Mobilewright.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-130-native-tests-with-mobilewright
// Learning path Step 131: Shared Mobilewright test kit.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-131-shared-mobilewright-test-kit
import { relaunchToHome } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'

test(
  'a signed-in member reopens the app and reaches Profile',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/sanity.yaml' },
      { type: 'evidence', description: 'tab-navigation' },
    ],
  },
  async ({ screen, device, bundleId, signIn, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    await signIn()

    await log.step('Relaunch the app and open Profile')
    await relaunchToHome(screen, device, bundleId!)
    await id('tab-settings').tap()
    await expect(id('settings-screen')).toBeVisible()
    await id('profile-account-row').scrollIntoViewIfNeeded({
      direction: 'down',
      maxSwipes: 5,
    })
    await expect(id('profile-account-row')).toBeVisible()
    await expect(id('app-top-bar-title')).toHaveText('Profile')
    saveScreenshot('tab-navigation', await screen.screenshot({ format: 'png' }))
  }
)
