// Learning path Step 97: Choose which times of day Plan shows.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-97-choose-which-times-of-day-plan-shows
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-95-see-an-outfit-on-a-figure
import {
  plannerReshuffleInputSchema,
  plannerReshuffleResponseSchema,
  plannerResponseSchema,
  type PlannerReadyDay,
} from '@couture/api-client/contracts/http'
import { expect, test } from '../support/fixtures/merged-fixtures'
import { waitForShellSettled } from '../support/helpers/app-shell'
import { expectInFold, FOLD_VIEWPORT } from '../support/helpers/five-tab'
import { openLooksFixture } from '../support/helpers/looks-fixtures'
import { expectFigurePieces } from '../support/helpers/outfit-figure'

const FIRST_DAY = '2026-11-20'
const FAILED_DAY = '2026-11-21'
const NEXT_READY_DAY = '2026-11-22'

function readyDay(planDate: string, version: number): PlannerReadyDay {
  return {
    status: 'ready',
    planDate,
    version,
    weather: {
      confidence: 'hourly',
      freshness: 'fresh',
      condition: 'clear',
      temperatureLow: 12,
      temperatureHigh: 20,
    },
    isStarterWardrobe: false,
    outfits: (['morning', 'midday', 'evening'] as const).map((scenario) => {
      const id = `${planDate}-${scenario}-v${version}`
      const untagged = `${id}-untagged`
      return {
        id: `outfit-${id}`,
        scenario,
        garmentIds: scenario === 'midday' ? [id, untagged] : [id],
        reasoningBadges: [],
        comfortNotes: 'A light layer.',
        displayGarments: [
          { id, category: 'outerwear', imageAccess: null },
          ...(scenario === 'midday'
            ? [{ id: untagged, category: null, imageAccess: null }]
            : []),
        ],
        shopThisLook: null,
      }
    }),
  }
}

function failedDay(planDate: string) {
  return { status: 'error', planDate, errorCode: 'generation_failed', retryable: true }
}

test.use({ authSessionEnabled: false, viewport: FOLD_VIEWPORT, locale: 'en-US' })

test('[P0] [FIGURE-WEB-PLAN] the chosen Plan scenario follows its reshuffled date @local-lane', async ({
  page,
  interceptNetworkCall,
  recurse,
}, testInfo) => {
  const fixture = await openLooksFixture(page, interceptNetworkCall)
  void interceptNetworkCall({
    method: 'GET',
    url: '**/api/v1/commerce/premium/planner',
    fulfillResponse: {
      body: plannerResponseSchema.parse({
        data: {
          locationId: 'shell-home',
          timezone: 'America/Chicago',
          anchorDate: FIRST_DAY,
          daysReady: 2,
          days: [
            readyDay(FIRST_DAY, 1),
            failedDay(FAILED_DAY),
            readyDay(NEXT_READY_DAY, 1),
            ...[23, 24, 25, 26].map((date) => failedDay(`2026-11-${date}`)),
          ],
        },
      }),
    },
  })
  const requestedDates: string[] = []
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  void interceptNetworkCall({
    method: 'POST',
    url: '**/api/v1/commerce/premium/planner/*/reshuffle',
    handler: async (route, request) => {
      const date = new URL(request.url()).pathname.split('/').at(-2)!
      requestedDates.push(date)
      expect(plannerReshuffleInputSchema.parse(request.postDataJSON())).toEqual({
        expectedVersion: 1,
      })
      await held
      return route.fulfill({
        json: plannerReshuffleResponseSchema.parse({
          data: { day: readyDay(date, 2), unchanged: false },
        }),
      })
    },
  })

  await page.goto('/looks?segment=plan')
  await waitForShellSettled(page, fixture.router)
  const firstDay = page.getByTestId(`planner-day-${FIRST_DAY}`)
  const nextReadyDay = page.getByTestId(`planner-day-${NEXT_READY_DAY}`)
  const reshuffle = firstDay.getByTestId(`planner-reshuffle-${FIRST_DAY}`)
  const nextReshuffle = nextReadyDay.getByTestId(`planner-reshuffle-${NEXT_READY_DAY}`)
  const retry = page.getByTestId(`planner-retry-${FAILED_DAY}`)
  const preview = page.getByTestId(`planner-preview-outfit-${FIRST_DAY}`)
  const previewOpeners = page.getByTestId(/^planner-preview-outfit-/)
  const figure = page.getByTestId('outfit-figure')

  await expectInFold(page, reshuffle, 'First date Reshuffle')
  await testInfo.attach('outfit-plan-first-fold-browser-geometry', {
    body: JSON.stringify({
      viewport: FOLD_VIEWPORT,
      reshuffle: await reshuffle.boundingBox(),
      preview: await preview.boundingBox(),
    }),
    contentType: 'application/json',
  })
  await expect(figure).toHaveCount(0)
  await expect(previewOpeners).toHaveCount(1)
  await expect(preview).toHaveAccessibleName(/preview outfit/i)
  await page.getByTestId('planner-retry-2026-11-26').focus()
  await page.keyboard.press('Tab')
  await expect(preview).toBeFocused()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: /^Preview outfit for .+/i })
  const scenarios = dialog.getByTestId(/^planner-preview-scenario-/)
  const firstDate = dialog.getByTestId(`planner-preview-date-${FIRST_DAY}`)
  const nextDate = dialog.getByTestId(`planner-preview-date-${NEXT_READY_DAY}`)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByTestId(/^planner-preview-date-/)).toHaveCount(2)
  await expect(firstDate).toBeVisible()
  await expect(nextDate).toBeVisible()
  await expect(dialog.getByTestId(`planner-preview-date-${FAILED_DAY}`)).toHaveCount(0)
  await expect(scenarios).toHaveCount(0)
  await expectFigurePieces(figure, [`${FIRST_DAY}-morning-v1`])
  await page.keyboard.press('Escape')
  await expect(figure).toHaveCount(0)
  await expect(preview).toBeFocused()

  const chooser = page.getByTestId('planner-time-of-day')
  const choices = page.getByTestId('planner-time-of-day-options')
  const toggle = (name: string) => choices.getByRole('checkbox', { name }).press('Space')
  await chooser.click()
  await toggle('Midday')
  await chooser.click()
  await preview.click()
  await expect(scenarios).toHaveText(['Morning', 'Midday'])
  const midday = dialog.getByTestId('planner-preview-scenario-midday')
  await midday.click()
  await expect(midday).toBeFocused()
  await expect(midday).toHaveAttribute('aria-pressed', 'true')
  await expectFigurePieces(figure, [`${FIRST_DAY}-midday-v1`])
  const untagged = dialog.getByTestId('planner-preview-piece-1')
  await expect(untagged).toHaveText('Garment')
  await expect(untagged).toHaveAttribute(
    'data-garment-id',
    `${FIRST_DAY}-midday-v1-untagged`
  )
  await page.keyboard.press('Escape')
  await expect(figure).toHaveCount(0)
  await expect(preview).toBeFocused()
  expect(requestedDates).toEqual([])

  await chooser.click()
  await toggle('Evening')
  await toggle('Midday')
  await toggle('Morning')
  await chooser.click()
  await preview.click()
  await expect(scenarios).toHaveCount(0)
  await expectFigurePieces(figure, [`${FIRST_DAY}-evening-v1`])
  await page.keyboard.press('Escape')
  await expect(preview).toBeFocused()
  await chooser.click()
  await toggle('Morning')
  await chooser.click()
  await preview.click()
  await expect(scenarios).toHaveText(['Morning', 'Evening'])
  await page.keyboard.press('Escape')
  await expect(preview).toBeFocused()

  await reshuffle.focus()
  try {
    await page.keyboard.press('Enter')
    await recurse(
      () => Promise.resolve(requestedDates.length),
      (count) => count > 0
    )
    expect(requestedDates).toEqual([FIRST_DAY])
    await expect(reshuffle).toHaveAttribute('aria-busy', 'true')
    await expect(reshuffle).toHaveAttribute('aria-disabled', 'true')
    await expect(reshuffle).toBeFocused()
    await expect(nextReshuffle).toBeDisabled()
    await expect(preview).toBeEnabled()
    await expect(retry).toBeEnabled()

    await page.keyboard.press('Space')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    await expect(retry).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(reshuffle).toBeFocused()
  } finally {
    release()
  }

  await expect(
    firstDay.getByTestId(`planner-garment-${FIRST_DAY}-morning-v2`)
  ).toBeVisible()
  await expect(reshuffle).toBeEnabled()
  await expect(reshuffle).not.toHaveAttribute('aria-busy', 'true')
  await expect(reshuffle).toBeFocused()
  await expect(nextReshuffle).toBeEnabled()
  expect(requestedDates).toEqual([FIRST_DAY])
  await preview.click()
  await dialog.getByTestId('planner-preview-scenario-morning').click()
  await expectFigurePieces(figure, [`${FIRST_DAY}-morning-v2`])
  const firstDayName = (await firstDate.textContent())!.trim()
  await expect(dialog).toHaveAccessibleName(`Preview outfit for ${firstDayName}`)
  await nextDate.click()
  const nextDayName = (await nextDate.textContent())!.trim()
  await expect(dialog).toHaveAccessibleName(`Preview outfit for ${nextDayName}`)
  await dialog.getByTestId('planner-preview-scenario-morning').click()
  await expectFigurePieces(figure, [`${NEXT_READY_DAY}-morning-v1`])
  await testInfo.attach('opened-plan-outfit-figure', {
    body: await page.screenshot({ animations: 'disabled' }),
    contentType: 'image/png',
  })
  await page.keyboard.press('Escape')
  await expect(preview).toBeFocused()
  expect(requestedDates).toEqual([FIRST_DAY])
})
