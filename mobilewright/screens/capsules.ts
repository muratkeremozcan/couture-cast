import type { Screen } from '@mobilewright/core'
import { openTab } from '../support/actions/navigation'
import { expect } from '../support/merged-fixtures'

/** Opens the library through the Saved Capsules filter. */
export async function openCapsules(screen: Screen) {
  const id = (name: string) => screen.getByTestId(name)
  await openTab(screen, 'looks')
  await id('looks-segment-saved').tap()
  await expect(id('looks-segment-saved')).toBeSelected()
  await id('looks-filter-capsules').tap()
  const manage = id('looks-manage-capsules')
  await manage.scrollIntoViewIfNeeded()
  await expect(manage).toBeVisible()
  await manage.tap()
  await expect(id('create-capsule-button')).toBeVisible()
}
