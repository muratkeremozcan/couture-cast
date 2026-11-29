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
const SECOND_DAY = '2026-11-21'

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

test.use({ authSessionEnabled: false, viewport: FOLD_VIEWPORT, locale: 'en-US' })

test('[P0] [FIGURE-WEB-PLAN] the chosen Plan scenario follows its reshuffled date @local-lane', async ({
  page,
  interceptNetworkCall,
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
            readyDay(SECOND_DAY, 1),
            ...[22, 23, 24, 25, 26].map((date) => ({
              status: 'error',
              planDate: `2026-11-${date}`,
              errorCode: 'generation_failed',
              retryable: true,
            })),
          ],
        },
      }),
    },
  })
  const reshuffleRequest = interceptNetworkCall({
    method: 'POST',
    url: `**/api/v1/commerce/premium/planner/${FIRST_DAY}/reshuffle`,
    handler: (route, request) => {
      expect(plannerReshuffleInputSchema.parse(request.postDataJSON())).toEqual({
        expectedVersion: 1,
      })
      return route.fulfill({
        json: plannerReshuffleResponseSchema.parse({
          data: { day: readyDay(FIRST_DAY, 2), unchanged: false },
        }),
      })
    },
  })

  await page.goto('/looks?segment=plan')
  await waitForShellSettled(page, fixture.router)
  const firstDay = page.getByTestId(`planner-day-${FIRST_DAY}`)
  const secondDay = page.getByTestId(`planner-day-${SECOND_DAY}`)
  const reshuffle = firstDay.getByTestId(`planner-reshuffle-${FIRST_DAY}`)
  const firstPreview = firstDay.getByTestId(`planner-preview-outfit-${FIRST_DAY}`)
  const secondPreview = secondDay.getByTestId(`planner-preview-outfit-${SECOND_DAY}`)
  const figure = page.getByTestId('outfit-figure')

  await expectInFold(page, reshuffle, 'First date Reshuffle')
  await testInfo.attach('plan-first-fold-browser-geometry', {
    body: JSON.stringify({
      viewport: FOLD_VIEWPORT,
      reshuffle: await reshuffle.boundingBox(),
      preview: await firstPreview.boundingBox(),
    }),
    contentType: 'application/json',
  })
  await expect(figure).toHaveCount(0)
  await expect(firstPreview).toHaveAccessibleName(/preview outfit/i)
  await firstPreview.click()
  const dialog = page.getByRole('dialog', { name: 'Preview outfit' })
  await expect(dialog).toBeVisible()
  await expectFigurePieces(figure, [`${FIRST_DAY}-morning-v1`])
  await page.keyboard.press('Escape')
  await expect(figure).toHaveCount(0)
  await expect(firstPreview).toBeFocused()

  const density = page.getByRole('combobox', { name: 'Looks per day' })
  await density.selectOption('2')
  await firstPreview.click()
  await dialog.getByTestId('planner-preview-scenario-midday').click()
  await expectFigurePieces(figure, [`${FIRST_DAY}-midday-v1`])
  const untagged = dialog.getByTestId('planner-preview-piece-1')
  await expect(untagged).toHaveText('Garment')
  await expect(untagged).toHaveAttribute(
    'data-garment-id',
    `${FIRST_DAY}-midday-v1-untagged`
  )
  await page.keyboard.press('Escape')
  await expect(figure).toHaveCount(0)

  await reshuffle.click()
  await reshuffleRequest
  await expect(
    firstDay.getByTestId(`planner-garment-${FIRST_DAY}-morning-v2`)
  ).toBeVisible()
  await firstPreview.click()
  await dialog.getByTestId('planner-preview-scenario-morning').click()
  await expectFigurePieces(figure, [`${FIRST_DAY}-morning-v2`])
  await page.keyboard.press('Escape')
  await secondPreview.click()
  await dialog.getByTestId('planner-preview-scenario-morning').click()
  await expectFigurePieces(figure, [`${SECOND_DAY}-morning-v1`])
  await testInfo.attach('opened-plan-outfit-figure', {
    body: await page.screenshot({ animations: 'disabled' }),
    contentType: 'image/png',
  })
})
