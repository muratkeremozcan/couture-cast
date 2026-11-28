// Learning path Step 89: Closet insights.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-89-closet-insights
// Test design: _bmad-output/test-artifacts/test-design-7-32-closet-insights.md.
import { expect, test } from '../support/fixtures/merged-fixtures'
import {
  FIXED_NOW,
  openFixtureShell,
  waitForShellSettled,
} from '../support/helpers/app-shell'
import { bodies, type ShellClosetFixture } from '../support/helpers/shell-fixtures'

const MEMBER_ID = 'closet-insights-member'
const SUMMARY = 'You wore 40% of your closet in the last 30 days'

function populatedCloset(): ShellClosetFixture {
  const { json } = bodies(MEMBER_ID, true)
  const garments = json.garments as ShellClosetFixture['garments']
  return {
    garments: { data: garments.data.slice(0, 5) },
    onboarding: json.onboarding as ShellClosetFixture['onboarding'],
    insights: {
      data: {
        activeGarmentCount: 5,
        wornGarmentCount: 2,
        usagePercent: 40,
        mostWorn: [
          { garmentId: 'shell-garment-1', label: 'Cotton top', wearCount: 3 },
          { garmentId: 'shell-garment-2', label: 'Cotton bottoms', wearCount: 1 },
        ],
        notWorn: [
          { garmentId: 'shell-garment-3', label: 'Cotton jacket' },
          { garmentId: 'shell-garment-4', label: 'Cotton shoes' },
          { garmentId: 'shell-garment-5', label: 'Cotton tee' },
        ],
      },
    },
  }
}

test.use({
  authSessionEnabled: false,
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'en-US',
  timezoneId: 'America/Chicago',
})

test.describe('CC-7.32 Closet insights @local-lane', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_NOW)
  })

  test('[P0] [7.32-WEB] the summary stays in Closet and opens a screen with both lists', async ({
    page,
    interceptNetworkCall,
  }) => {
    const { router, setScreen } = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
      memberId: MEMBER_ID,
      closet: populatedCloset(),
    })
    await page.goto('/')
    await waitForShellSettled(page, router)
    await expect(page.getByTestId('today-first-content')).toBeVisible()
    const summary = page.getByTestId('closet-insights-link')
    await expect(summary).toHaveCount(0)
    await expect(
      page.getByText(/of your closet in the last 30 days|most worn|not worn in 30 days/i)
    ).toHaveCount(0)
    expect(router.calls('closet-insights')).toBe(0)

    setScreen('closet')
    await page.getByTestId('bottom-nav-wardrobe').click()
    await expect(page).toHaveURL(/\/wardrobe$/)
    await waitForShellSettled(page, router)
    await expect(summary).toHaveCount(1)
    await expect(summary).toHaveText(SUMMARY)
    const filters = page.getByTestId('closet-category-filters')
    await expect(filters).toBeVisible()
    const summaryBox = (await summary.boundingBox())!
    expect(summaryBox.y + summaryBox.height).toBeLessThanOrEqual(
      (await filters.boundingBox())!.y + 1
    )
    await expect(page.getByTestId('closet-insights-most-worn')).toHaveCount(0)

    await summary.click()
    await expect(page).toHaveURL(/\/wardrobe\/insights$/)
    await expect(page.getByTestId('app-top-bar-title')).toHaveText('Closet insights')
    const details = page.getByTestId('closet-insights-screen')
    const mostWorn = details.getByTestId('closet-insights-most-worn')
    await expect(mostWorn.getByText('Most worn', { exact: true })).toBeVisible()
    await expect(mostWorn.getByText('Cotton top', { exact: true })).toBeVisible()
    await expect(mostWorn.getByText('Cotton bottoms', { exact: true })).toBeVisible()
    const notWorn = details.getByTestId('closet-insights-not-worn')
    await expect(notWorn.getByText('Not worn in 30 days', { exact: true })).toBeVisible()
    await expect(notWorn.getByText('Cotton jacket', { exact: true })).toBeVisible()
    await expect(notWorn.getByText('Cotton top', { exact: true })).toHaveCount(0)

    await page.getByTestId('app-top-bar-back').click()
    await expect(page).toHaveURL(/\/wardrobe$/)
    await expect(summary).toHaveText(SUMMARY)
    expect(router.unauthenticated()).toEqual([])
  })

  test('[P0] [7.32-WEB] an empty closet shows No garments yet in the row and the detail', async ({
    page,
    interceptNetworkCall,
  }) => {
    const { router } = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'empty',
      screen: 'closet',
    })
    await page.goto('/wardrobe')
    await waitForShellSettled(page, router)
    const summary = page.getByTestId('closet-insights-link')
    await expect(summary).toHaveText('No garments yet')
    await summary.click()
    const details = page.getByTestId('closet-insights-screen')
    await expect(details.getByText('No garments yet', { exact: true })).toBeVisible()
    await expect(
      details.getByText('You wore 0% of your closet in the last 30 days')
    ).toHaveCount(0)
  })
})
