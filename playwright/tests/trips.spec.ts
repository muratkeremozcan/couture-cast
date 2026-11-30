// Learning path Step 99: Make weekly Plan easier to use.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-99-make-weekly-plan-easier-to-use
// Learning path Step 90: Trips.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-90-trips
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-91-packing-list
import { expect, test } from '../support/fixtures/merged-fixtures'
import type { Page, Request, Route } from '@playwright/test'
import {
  plannerResponseSchema,
  TRIPS_PATH,
  tripListResponseSchema,
  tripPackingResponseSchema,
  tripResponseSchema,
  type TripPackingItem,
} from '@couture/api-client/contracts/http'
import { waitForShellSettled } from '../support/helpers/app-shell'
import { expectInFold } from '../support/helpers/five-tab'
import { bodies, fixtureOwner } from '../support/helpers/shell-fixtures'
import { openLooksFixture } from '../support/helpers/looks-fixtures'

const TRIPS = TRIPS_PATH
const TRIP_ID = 'chicago-weekend'
const FIRST_DATE = '2026-11-28'
const NEXT_DATE = '2026-11-29'
const LOOK = { id: 'gallery-look', title: 'Gallery Sunday', created: 20 } as const
const PLAN_DATE = '2026-11-20'

async function servePlanWithOneReadyDate(page: Page, memberId: string) {
  const week = plannerResponseSchema.parse(bodies(memberId, true).json.planner)
  week.data.days[0] = {
    status: 'ready',
    planDate: PLAN_DATE,
    version: 1,
    weather: {
      confidence: 'unavailable',
      freshness: null,
      condition: null,
      temperatureLow: null,
      temperatureHigh: null,
    },
    isStarterWardrobe: true,
    outfits: (['morning', 'midday', 'evening'] as const).map((scenario) => ({
      id: `${PLAN_DATE}-${scenario}`,
      scenario,
      garmentIds: ['default-dress', 'default-shoes'],
      reasoningBadges: [],
      comfortNotes: 'The forecast is missing.',
      displayGarments: [],
      shopThisLook: null,
    })),
  }
  week.data.daysReady = 1
  const body = plannerResponseSchema.parse(week)
  await page.route('**/api/v1/commerce/premium/planner', (route) =>
    route.fulfill({ json: body })
  )
}

test.use({
  authSessionEnabled: false,
  viewport: { width: 390, height: 844 },
  locale: 'en-US',
  timezoneId: 'America/Los_Angeles',
})

test.describe('CC-7.33 Trips @local-lane', () => {
  test('[P0] [7.33-WEB] [STEP-99] jumps to Trips on a phone and reopens with its saved look', async ({
    page,
    interceptNetworkCall,
  }, testInfo) => {
    await page.setViewportSize({ width: 360, height: 640 })
    await page.clock.setFixedTime(new Date('2026-11-27T21:00:00Z'))
    const fixture = await openLooksFixture(page, interceptNetworkCall, { looks: [LOOK] })
    await servePlanWithOneReadyDate(page, fixture.memberId)
    const summary = {
      id: TRIP_ID,
      destination: { label: 'Chicago home', timeZone: 'America/Chicago' },
      startDate: FIRST_DATE,
      endDate: NEXT_DATE,
    }
    let created = false
    let selection: string | null = null
    let detailReads = 0
    const detail = () => ({
      ...summary,
      days: [
        {
          date: FIRST_DATE,
          forecast: null,
          savedLookId: selection,
          ...(selection && { savedLook: { title: LOOK.title, lookId: 'office-oxford' } }),
        },
        {
          date: NEXT_DATE,
          forecast: { condition: 'rain', highC: 15, lowC: 8 },
          savedLookId: null,
        },
      ],
    })
    const handleTrips = async (route: Route, request: Request) => {
      const { pathname } = new URL(request.url())
      const method = request.method()
      expect(fixtureOwner(request.headers()['authorization'])).toBe(fixture.memberId)
      if (pathname === TRIPS && method === 'GET') {
        await route.fulfill({
          json: tripListResponseSchema.parse({ data: created ? [summary] : [] }),
        })
        return
      }
      if (pathname === TRIPS && method === 'POST') {
        expect(request.postDataJSON()).toEqual({
          locationId: 'shell-home',
          startDate: FIRST_DATE,
          endDate: NEXT_DATE,
        })
        created = true
        await route.fulfill({
          status: 201,
          json: tripResponseSchema.parse({ data: detail() }),
        })
        return
      }
      if (pathname === `${TRIPS}/${TRIP_ID}` && method === 'GET') {
        detailReads += 1
        await route.fulfill({ json: tripResponseSchema.parse({ data: detail() }) })
        return
      }
      if (pathname === `${TRIPS}/${TRIP_ID}/days` && method === 'PUT') {
        const body = request.postDataJSON() as { date: string; savedLookId: string }
        expect(body).toEqual({ date: FIRST_DATE, savedLookId: LOOK.id })
        selection = body.savedLookId
        await route.fulfill({ json: tripResponseSchema.parse({ data: detail() }) })
        return
      }
      await route.fallback()
    }
    void interceptNetworkCall({ url: `**${TRIPS}`, handler: handleTrips })
    void interceptNetworkCall({ url: `**${TRIPS}/**`, handler: handleTrips })

    await page.goto('/looks?segment=saved')
    await waitForShellSettled(page, fixture.router)
    await expect(page.getByTestId('trips-section')).toHaveCount(0)
    await page.getByRole('tab', { name: 'Plan' }).click()
    await expect(page).toHaveURL(/segment=plan/)
    const week = page.getByTestId('planner-days')
    const trips = page.getByTestId('trips-section')
    await expect(week).toBeVisible()
    const entry = page.getByRole('link', { name: 'Trips', exact: true })
    const heading = trips.getByRole('heading', { name: 'Trips', exact: true })
    const returnToPlan = trips.getByRole('link', { name: 'Back to Plan' })
    await expectInFold(page, entry, 'Trips entry before scrolling')
    expect((await entry.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    await expect(heading).not.toBeInViewport()
    await expect(page.getByTestId('trips-section')).toHaveCount(1)
    const tripsFollowWeek = await week.evaluate((element) => {
      const tripsSection = document.querySelector('[data-testid="trips-section"]')
      return Boolean(
        tripsSection &&
          element.compareDocumentPosition(tripsSection) & Node.DOCUMENT_POSITION_FOLLOWING
      )
    })
    expect(tripsFollowWeek).toBe(true)

    await page.getByTestId('planner-time-of-day').focus()
    await page.keyboard.press('Tab')
    await expect(entry).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/segment=plan#trips-heading$/)
    await expect(heading).toBeFocused()
    await expectInFold(page, heading, 'focused Trips destination')
    await testInfo.attach('phone-trips-destination', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })

    await page.goBack()
    await expect(page).toHaveURL('/looks?segment=plan')
    await expect(entry).toBeFocused()
    await expectInFold(page, entry, 'Trips entry after browser Back')

    await page.goForward()
    await expect(page).toHaveURL(/segment=plan#trips-heading$/)
    await expect(heading).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(returnToPlan).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(entry).toBeFocused()
    await expectInFold(page, entry, 'Trips entry after Back to Plan')
    await testInfo.attach('phone-trips-return', {
      body: await page.screenshot(),
      contentType: 'image/png',
    })

    await entry.click()
    await expect(heading).toBeFocused()

    await trips.getByTestId('trips-new').click()
    await trips.getByLabel('Destination').selectOption({ label: 'Chicago home' })
    await trips.getByLabel('Start date').fill(FIRST_DATE)
    await trips.getByLabel('End date').fill(NEXT_DATE)
    await trips.getByTestId('trip-create').click()

    const first = trips.getByTestId(`trip-date-${FIRST_DATE}`)
    const next = trips.getByTestId(`trip-date-${NEXT_DATE}`)
    await expect(first.getByText('Forecast unavailable')).toBeVisible()
    await expect(next.getByText('Forecast unavailable')).toHaveCount(0)
    await expect(next.getByText(/rain/i)).toBeVisible()
    await first.getByTestId(`trip-choose-look-${FIRST_DATE}`).click()
    await trips.getByTestId(`trip-look-${LOOK.id}`).click()
    await expect(first.getByText(LOOK.title, { exact: true })).toBeVisible()
    await expect(next.getByText(LOOK.title, { exact: true })).toHaveCount(0)
    expect(selection).toBe(LOOK.id)

    const readsBeforeReload = detailReads
    await page.reload()
    const tripSummary = trips.getByRole('button', { name: 'Chicago home', exact: true })
    await expect(tripSummary).toHaveAccessibleDescription('Nov 28, 2026 – Nov 29, 2026')
    await tripSummary.click()
    await expect(first.getByText(LOOK.title, { exact: true })).toBeVisible()
    expect(detailReads).toBeGreaterThan(readsBeforeReload)
    expect(fixture.router.unauthenticated()).toEqual([])
  })

  test.describe('free Plan', () => {
    test.use({ allowPremiumPlannerRefusal: true })
    test('[P0] [7.33-GATE] the free Plan preview makes no Trips request', async ({
      page,
      interceptNetworkCall,
    }) => {
      const fixture = await openLooksFixture(page, interceptNetworkCall, {
        planner: 'free',
      })
      const tripRequests: string[] = []
      page.on('request', (request) => {
        const { pathname } = new URL(request.url())
        if (pathname.startsWith(TRIPS)) tripRequests.push(pathname)
      })
      await page.goto('/looks?segment=plan')
      await expect(page.getByTestId('plan-free-preview')).toBeVisible()
      await waitForShellSettled(page, fixture.router)
      await expect(page.getByTestId('trips-section')).toHaveCount(0)
      await expect(page.getByTestId('planner-trips-entry')).toHaveCount(0)
      expect(tripRequests).toEqual([])
    })
  })

  test(
    '[P0] [STEP-99] private Trips refusal hides the entry and leaves the week usable',
    {
      annotation: [{ type: 'skipNetworkMonitoring' }],
    },
    async ({ page, interceptNetworkCall }) => {
      const fixture = await openLooksFixture(page, interceptNetworkCall)
      await servePlanWithOneReadyDate(page, fixture.memberId)
      await page.route(`**${TRIPS}`, (route, request) => {
        expect(request.method()).toBe('GET')
        expect(fixtureOwner(request.headers().authorization)).toBe(fixture.memberId)
        return route.fulfill({ status: 403, json: { message: 'Forbidden' } })
      })
      const denied = page.waitForResponse(
        (response) => new URL(response.url()).pathname === TRIPS
      )

      await page.goto('/looks?segment=plan')
      expect((await denied).status()).toBe(403)
      await waitForShellSettled(page, fixture.router)
      const week = page.getByTestId('planner-days')
      await expect(week.getByTestId('planner-outfit-morning')).toHaveCount(1)
      await expect(week.getByTestId(`planner-reshuffle-${PLAN_DATE}`)).toBeEnabled()
      await expect(page.getByTestId('planner-trips-entry')).toHaveCount(0)
      await expect(page.getByTestId('trips-section')).toHaveCount(0)
    }
  )

  test('[P0] [STEP-99] a Trips access refresh preserves focus in the week with the same fragment', async ({
    page,
    interceptNetworkCall,
  }) => {
    const fixture = await openLooksFixture(page, interceptNetworkCall)
    await servePlanWithOneReadyDate(page, fixture.memberId)
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    let holdRefresh = false
    await page.route(`**${TRIPS}`, async (route, request) => {
      expect(fixtureOwner(request.headers().authorization)).toBe(fixture.memberId)
      if (holdRefresh) await pending
      return route.fulfill({ json: tripListResponseSchema.parse({ data: [] }) })
    })

    await page.goto('/looks?segment=plan')
    const entry = page.getByTestId('planner-trips-entry')
    const heading = page.getByTestId('trips-heading')
    await entry.click()
    await expect(heading).toBeFocused()
    await expect(page).toHaveURL(/segment=plan#trips-heading$/)
    const reshuffle = page.getByTestId(`planner-reshuffle-${PLAN_DATE}`)
    await reshuffle.focus()
    await expectInFold(page, reshuffle, 'focused daily action before Trips refresh')
    holdRefresh = true
    const refreshed = page.waitForResponse(
      (response) => new URL(response.url()).pathname === TRIPS
    )

    try {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await expect(heading).toHaveCount(0)
    } finally {
      release()
    }

    expect((await refreshed).status()).toBe(200)
    await expect(heading).toBeVisible()
    await expect(page).toHaveURL(/segment=plan#trips-heading$/)
    await expect(reshuffle).toBeFocused()
    await expectInFold(page, reshuffle, 'focused daily action after Trips refresh')
  })
})

test('[P0] [7.34-WEB] keeps the server-confirmed packing checkbox through Back, reopen, and reload @local-lane', async ({
  page,
  interceptNetworkCall,
}) => {
  await page.clock.setFixedTime(new Date('2026-11-27T21:00:00Z'))
  const fixture = await openLooksFixture(page, interceptNetworkCall)
  const summary = {
    id: TRIP_ID,
    destination: { label: 'Chicago home', timeZone: 'America/Chicago' },
    startDate: FIRST_DATE,
    endDate: FIRST_DATE,
  }
  const closetItem: TripPackingItem = {
    kind: 'garment',
    itemId: 'member-linen-shirt',
    category: 'top',
    label: 'Linen shirt',
    checked: false,
    revision: 0,
  }
  const catalogItem: TripPackingItem = {
    kind: 'catalog',
    itemId: 'sample:g:loafers',
    category: 'shoes',
    label: 'Loafers',
    checked: false,
    revision: 0,
  }
  const packingPath = `${TRIPS}/${TRIP_ID}/packing`
  let saved = closetItem
  const packingReadRevisions: number[] = []
  let packingWrites = 0
  let releaseWrite!: () => void
  const pendingWrite = new Promise<void>((resolve) => {
    releaseWrite = resolve
  })
  const reply = (route: Route, json: unknown) =>
    route.fulfill({ headers: { 'cache-control': 'private, no-store' }, json })
  void interceptNetworkCall({
    url: `**${TRIPS}`,
    handler: (route) => reply(route, tripListResponseSchema.parse({ data: [summary] })),
  })
  void interceptNetworkCall({
    url: `**${TRIPS}/${TRIP_ID}`,
    handler: (route) =>
      reply(
        route,
        tripResponseSchema.parse({
          data: {
            ...summary,
            days: [{ date: FIRST_DATE, forecast: null, savedLookId: LOOK.id }],
          },
        })
      ),
  })
  void interceptNetworkCall({
    url: `**${packingPath}`,
    handler: async (route, request) => {
      expect(fixtureOwner(request.headers().authorization)).toBe(fixture.memberId)
      if (request.method() === 'GET') {
        packingReadRevisions.push(saved.revision)
      } else {
        expect(request.method()).toBe('PUT')
        packingWrites += 1
        expect(request.postDataJSON()).toEqual({
          kind: closetItem.kind,
          itemId: closetItem.itemId,
          checked: true,
          revision: 0,
        })
        await pendingWrite
        saved = { ...closetItem, checked: true, revision: 1 }
      }
      return reply(
        route,
        tripPackingResponseSchema.parse({ data: { items: [saved, catalogItem] } })
      )
    },
  })

  await page.goto('/looks?segment=plan')
  await waitForShellSettled(page, fixture.router)
  const trips = page.getByTestId('trips-section')
  await page.getByTestId('planner-trips-entry').click()
  await expect(trips.getByRole('heading', { name: 'Trips' })).toBeFocused()
  const openPacking = async () => {
    await trips.getByRole('button', { name: summary.destination.label }).click()
    await trips.getByRole('button', { name: 'Packing list', exact: true }).click()
  }
  await openPacking()
  const packing = trips.getByTestId('trip-packing')
  await expect(packing.getByRole('heading', { name: 'Packing list' })).toBeVisible()
  await expect(packing.getByRole('checkbox')).toHaveCount(2)
  const closet = packing.getByRole('group', { name: 'From your closet' })
  const catalog = packing.getByRole('group', { name: 'Catalog suggestion' })
  const shirt = closet.getByRole('checkbox', { name: 'Linen shirt' })
  const shoes = catalog.getByRole('checkbox', { name: 'Loafers' })
  await expect(shirt).not.toBeChecked()
  const isPackingPut = (request: Request) =>
    new URL(request.url()).pathname === packingPath && request.method() === 'PUT'
  const [write] = await Promise.all([
    page.waitForResponse((response) => isPackingPut(response.request())),
    (async () => {
      try {
        await Promise.all([page.waitForRequest(isPackingPut), shirt.press('Space')])
        await expect(packing.getByRole('status')).toHaveText('Saving packing list…')
        await expect(shirt).toHaveAttribute('aria-disabled', 'true')
        await expect(shirt).not.toBeChecked()
        await shirt.press('Space')
        await expect(shirt).not.toBeChecked()

        await trips.getByRole('button', { name: 'Back to trip' }).click()
        await trips.getByRole('button', { name: 'Packing list', exact: true }).click()
        await expect(packing.getByRole('status')).toHaveText('Loading packing list…')
        await expect(shirt).toHaveCount(0)
        expect(packingReadRevisions).toEqual([0])
      } finally {
        releaseWrite()
      }
    })(),
  ])
  expect(write.status()).toBe(200)
  await expect(shirt).toBeChecked()
  expect(packingWrites).toBe(1)
  expect(packingReadRevisions).toEqual([0, 1])
  await expect(shoes).not.toBeChecked()

  await trips.getByRole('link', { name: 'Back to Plan' }).click()
  const entry = page.getByTestId('planner-trips-entry')
  await expect(entry).toBeFocused()
  await entry.click()
  await expect(shirt).toBeChecked()
  expect(packingWrites).toBe(1)

  await page.reload()
  await openPacking()
  await expect(shirt).toBeChecked()
  await expect(shoes).not.toBeChecked()
  expect(packingReadRevisions).toEqual([0, 1, 1])
  expect(fixture.router.unauthenticated()).toEqual([])
})
