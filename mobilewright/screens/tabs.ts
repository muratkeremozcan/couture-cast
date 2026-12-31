// The five tabs and the top bar above them.
// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
import type { Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'

/** Left to right, as the app shows them. */
export const TABS = [
  'tab-home',
  'tab-wardrobe',
  'tab-looks',
  'tab-community',
  'tab-settings',
] as const

export type Tab = (typeof TABS)[number]

/** This tab is selected and no other one is. */
export async function expectSelectedTab(screen: Screen, selected: Tab) {
  await expect(screen.getByTestId(selected)).toBeSelected()
  for (const tab of TABS.filter((other) => other !== selected))
    await expect(screen.getByTestId(tab)).not.toBeSelected()
}

/** The tab ids from left to right, read from where each one is on the screen. */
export async function measuredTabOrder(screen: Screen) {
  const places: { tab: Tab; x: number; width: number }[] = []
  for (const tab of TABS) {
    const button = screen.getByTestId(tab)
    await expect(button).toBeVisible()
    const { x, width } = await button.boundingBox()
    places.push({ tab, x, width })
  }
  places.sort((a, b) => a.x - b.x)
  // Tabs that are stacked or overlap have no order, and the sort would keep the listed one.
  let end = 0
  for (const { tab, x, width } of places) {
    expect(x, `${tab} starts right of the tab before it`).toBeGreaterThanOrEqual(end)
    end = x + width
  }
  return places.map(({ tab }) => tab)
}

export async function expectTitle(screen: Screen, title: string) {
  await expect(screen.getByTestId('app-top-bar-title')).toHaveText(title)
}
