// Profile and the screens its rows open.
// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
import type { Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import { openTab } from '../support/actions/navigation'

/** From any tab: opens Profile and then one of its rows. */
export async function openProfileTopic(
  screen: Screen,
  topic: 'account' | 'about' | 'style'
) {
  await openTab(screen, 'settings')
  const row = screen.getByTestId(`profile-${topic}-row`)
  await row.scrollIntoViewIfNeeded({ maxSwipes: 5 })
  await row.tap()
  await expect(screen.getByTestId(`settings-${topic}-screen`)).toBeVisible()
}

/** The top bar Back of a pushed screen. */
export async function goBack(screen: Screen) {
  await screen.getByTestId('app-top-bar-back').tap()
}
