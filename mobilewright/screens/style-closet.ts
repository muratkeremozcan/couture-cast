import type { Screen } from '@mobilewright/core'
import { openTab } from '../support/actions/navigation'
import { expect } from '../support/merged-fixtures'

/** Opens the styling panel from the Ideas segment. */
export async function openStyleCloset(screen: Screen) {
  const id = (name: string) => screen.getByTestId(name)
  await openTab(screen, 'looks')
  await id('looks-segment-ideas').tap()
  await expect(id('looks-segment-ideas')).toBeSelected()
  const open = id('style-closet-open')
  await open.scrollIntoViewIfNeeded()
  await open.tap()
  await expect(id('style-closet-panel')).toBeVisible()
}
