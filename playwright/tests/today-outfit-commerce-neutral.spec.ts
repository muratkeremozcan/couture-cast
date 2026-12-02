// Learning path Step 107: Affiliate catalog validation and the neutral outfit card.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-107-affiliate-catalog-validation-and-the-neutral-outfit-card
//
// Story 8.4 AC 2 to AC 4 on web: when the weekly validation marks an affiliate
// entry or partner unavailable, the ritual carries `shopThisLook: null` and the
// Today card renders whole without the shop action; a stale offer whose click
// now answers 404 shows the localized error line and never navigates; and the
// shop action returns when the next payload carries the offer again. The server
// side of the same journey runs against the real API in
// tests/api/commerce-affiliate.api.spec.ts (8.4-E2E-API-01).
import {
  COMMERCE_OFFER_NOT_FOUND_MESSAGE,
  type ShopThisLook,
} from '@couture/api-client/contracts/http'
import { expect, test } from '../support/fixtures/merged-fixtures'
import {
  FIXED_NOW,
  openFixtureShell,
  waitForShellSettled,
} from '../support/helpers/app-shell'

const OFFER: ShopThisLook = {
  partnerId: 'fixture-partner',
  partnerDisplayName: 'Fixture partner',
  offerId: 'fixture-offer',
  offerTitle: 'Warm layer',
  garmentCategory: 'top',
}

test.use({
  authSessionEnabled: false,
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  locale: 'en-US',
  timezoneId: 'America/Chicago',
})

test.describe('CC-8.4 neutral outfit card @local-lane', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_NOW)
  })

  test('[P0] [8.4-E2E-WEB-01] an unavailable partner leaves the whole card with no shop action and no error', async ({
    page,
    interceptNetworkCall,
  }) => {
    const { router } = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
    })
    await page.goto('/')
    await waitForShellSettled(page, router)

    const card = page.getByTestId('today-first-content')
    await expect(card.getByRole('heading', { level: 2 })).toHaveText('Warm-weather look')
    await expect(card.getByTestId('today-outfit-weather-reason')).toHaveCount(1)

    await card.getByTestId('today-outfit-details').click()
    await expect(card.getByText(/comfort note for shell-visual-member/)).toBeVisible()
    await expect(card.getByTestId('shop-this-look-block')).toHaveCount(0)
    await expect(card.getByTestId('shop-this-look-cta')).toHaveCount(0)
    await expect(card.getByRole('alert')).toHaveCount(0)
  })

  test(
    '[P0] [8.4-E2E-WEB-02] a stale offer whose click answers 404 shows the error line and opens no partner tab',
    // The click's 404 is the subject of this test and is asserted exactly below.
    { annotation: [{ type: 'skipNetworkMonitoring' }] },
    async ({ page, context, interceptNetworkCall }) => {
      const { router } = await openFixtureShell(page, interceptNetworkCall, {
        mode: 'populated',
        screen: 'home',
        todayOffer: OFFER,
      })
      const click = interceptNetworkCall({
        url: '**/api/v1/commerce/affiliate/clicks',
        method: 'POST',
        fulfillResponse: {
          status: 404,
          body: {
            statusCode: 404,
            message: COMMERCE_OFFER_NOT_FOUND_MESSAGE,
            error: 'Not Found',
          },
        },
      })
      await page.goto('/')
      await waitForShellSettled(page, router)
      const homeUrl = page.url()

      const card = page.getByTestId('today-first-content')
      await card.getByTestId('today-outfit-details').click()
      const offer = card.getByTestId('shop-this-look-block')
      await expect(offer.getByTestId('shop-this-look-cta')).toBeVisible()

      await offer.getByTestId('shop-this-look-cta').click()
      const { status, requestJson } = await click
      expect(status).toBe(404)
      expect(requestJson).toMatchObject({ offerId: OFFER.offerId, surface: 'web_hero' })

      const alert = offer.getByRole('alert')
      await expect(alert).toHaveText('Unable to open the partner site. Please try again.')
      // The tab claimed inside the gesture is closed again, and Home stays put.
      await expect.poll(() => context.pages().length).toBe(1)
      expect(page.url()).toBe(homeUrl)
      await expect(card.getByRole('heading', { level: 2 })).toHaveText(
        'Warm-weather look'
      )
    }
  )

  test('[P1] [8.4-E2E-WEB-03] the shop action returns when the next ritual carries the offer again', async ({
    page,
    interceptNetworkCall,
  }) => {
    const { router } = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
    })
    await page.goto('/')
    await waitForShellSettled(page, router)
    const card = page.getByTestId('today-first-content')
    await card.getByTestId('today-outfit-details').click()
    await expect(card.getByTestId('shop-this-look-block')).toHaveCount(0)

    // The next passing validation run: the same shell, now with the offer.
    const recovered = await openFixtureShell(page, interceptNetworkCall, {
      mode: 'populated',
      screen: 'home',
      todayOffer: OFFER,
    })
    await page.reload()
    await waitForShellSettled(page, recovered.router)
    await card.getByTestId('today-outfit-details').click()

    const offer = card.getByTestId('shop-this-look-block')
    await expect(offer.getByTestId('shop-this-look-offer-title')).toHaveText(
      OFFER.offerTitle
    )
    await expect(offer.getByTestId('shop-this-look-cta')).toBeVisible()
  })
})
