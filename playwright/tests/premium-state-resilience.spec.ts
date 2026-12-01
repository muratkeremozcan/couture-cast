// Learning path Step 108: Premium state resilience.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-108-premium-state-resilience
//
// Story CC-8.5, the browser half:
// - AC1: a failed premium theme or subscription GET shows the session retry control, and the
//   retry re-issues the GET and reaches the ready state, on both sections.
// - AC4: an entitlement the server records reaches an open settings page over the real
//   `/premium` socket, and both sections refresh without a reload or a poll.
// - AC5: the Winter Metallic card paints the two-stop 135deg gradient in the light scheme and the
//   solid card in the dark scheme.
//
// READ ONLY. The seeded 'active' subscriber is shared across parallel workers; nothing here
// writes. Faults are injected on the first GET only and every later request passes through to
// the real API, so the recovery is the real read.
//
// playwright-utils deviation: `interceptNetworkCall` with `fulfillResponse` answers every
// matching call, so it cannot fail only the first read. `page.route` with a counter and
// `route.fallback()` can.
import type { Page } from '@playwright/test'
import { log } from '@seontechnologies/playwright-utils/log'
import enUS from '../../apps/web/src/i18n/locales/en-US.json'
import { waitForAccessibilityReady } from '../support/helpers/accessibility'
import { closeCommunitySocket } from '../support/helpers/shell-fixtures'
import {
  expect,
  premiumFreshTest,
  premiumSeededTest,
  REVENUECAT_WEBHOOK_PATH,
} from '../support/helpers/premium-session'
import { buildUniqueId } from '../support/helpers/api-test'
// The PURE secrets module, never the Nest service (see premium-subscription.api.spec.ts).
import { buildTestOnlyRevenueCatWebhookAuth } from '../../apps/api/src/modules/commerce/billing-webhook-secrets'

const THEME_URL = '**/api/v1/commerce/premium/theme'
const SUBSCRIPTION_URL = '**/api/v1/commerce/subscription'
const RETRY_LABEL = 'Try again'

/** Fails the first GET to `url` with a 503 and passes every later request through; counts GETs. */
async function failFirstRead(page: Page, url: string): Promise<{ reads: () => number }> {
  let reads = 0
  await page.route(url, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    reads += 1
    if (reads === 1) {
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 503, message: 'Injected outage' }),
      })
    }
    return route.fallback()
  })
  return { reads: () => reads }
}

premiumSeededTest.describe(
  'Story 8.5 premium sections recover from a failed read (AC1)',
  () => {
    premiumSeededTest.use({ premiumSeedUser: 'active' })

    premiumSeededTest(
      '[P0] 8.5-E2E-001 the palette section retries a failed read and reaches the gallery',
      // The injected 503 is the scenario under test, so the global monitor stands aside; the test
      // asserts the recovered state and the exact read count instead.
      { annotation: [{ type: 'skipNetworkMonitoring' }] },
      async ({ premiumSession: _premiumSession, page }) => {
        const theme = await failFirstRead(page, THEME_URL)
        // AC1 is the retry control alone. With the /premium socket up, its connect bell re-reads a
        // failed section by itself (review F2), so the socket is closed to leave the control as the
        // only way back; the bell's own recovery is proven in premium-sections.realtime.test.tsx.
        await closeCommunitySocket(page)

        await log.step('Load settings with the first theme read failing')
        await page.goto('/settings/premium')
        await waitForAccessibilityReady(page)

        const section = page.getByTestId('premium-theme-section')
        await expect(section.getByTestId('premium-theme-error')).toBeVisible()
        await expect(page.getByTestId('premium-theme-gallery')).toHaveCount(0)
        const retry = section.getByRole('button', { name: RETRY_LABEL })
        await expect(retry).toBeVisible()

        await log.step('Retry and assert the gallery from the real second read')
        await retry.click()
        await expect(page.getByTestId('premium-theme-gallery')).toBeVisible()
        await expect(section.getByTestId('premium-theme-error')).toHaveCount(0)
        await expect(section.getByRole('button', { name: RETRY_LABEL })).toHaveCount(0)
        expect(theme.reads()).toBe(2)
      }
    )

    premiumSeededTest(
      '[P0] 8.5-E2E-002 the Premium section retries a failed status read and shows the plan',
      // The injected 503 is the scenario under test, so the global monitor stands aside; the test
      // asserts the recovered state and the exact read count instead.
      { annotation: [{ type: 'skipNetworkMonitoring' }] },
      async ({ premiumSession: _premiumSession, page }) => {
        const subscription = await failFirstRead(page, SUBSCRIPTION_URL)
        // AC1 is the retry control alone. With the /premium socket up, its connect bell re-reads a
        // failed section by itself (review F2), so the socket is closed to leave the control as the
        // only way back; the bell's own recovery is proven in premium-sections.realtime.test.tsx.
        await closeCommunitySocket(page)

        await log.step('Load settings with the first subscription read failing')
        await page.goto('/settings/premium')
        await waitForAccessibilityReady(page)

        const section = page.getByTestId('premium-subscription-section')
        await expect(section.getByTestId('premium-error')).toBeVisible()
        await expect(section.getByTestId('premium-status-line')).toHaveCount(0)
        const retry = section.getByRole('button', { name: RETRY_LABEL })
        await expect(retry).toBeVisible()

        await log.step('Retry and assert the active plan from the real second read')
        await retry.click()
        await expect(section.getByTestId('premium-status-line')).toBeVisible()
        await expect(section.getByTestId('premium-error')).toHaveCount(0)
        await expect(section.getByRole('button', { name: RETRY_LABEL })).toHaveCount(0)
        expect(subscription.reads()).toBe(2)
      }
    )
  }
)

premiumSeededTest.describe('Story 8.5 Winter Metallic card gradient (AC5)', () => {
  premiumSeededTest.use({ premiumSeedUser: 'active' })

  async function winterCardBackground(page: Page) {
    await page.goto('/settings/premium')
    await waitForAccessibilityReady(page)
    const card = page.getByTestId('premium-theme-option-winter_metallic')
    await expect(card).toBeVisible()
    return card.evaluate((element) => {
      const style = getComputedStyle(element)
      return { image: style.backgroundImage, color: style.backgroundColor }
    })
  }

  premiumSeededTest(
    '[P1] 8.5-E2E-010 light scheme paints linear-gradient(135deg, Glacier, Ice) over the Ice fallback',
    async ({ premiumSession: _premiumSession, page }) => {
      await page.emulateMedia({ colorScheme: 'light' })
      const background = await winterCardBackground(page)
      expect(background.image).toBe(
        'linear-gradient(135deg, rgb(247, 251, 255), rgb(233, 237, 246))'
      )
      expect(background.color).toBe('rgb(233, 237, 246)')
    }
  )

  premiumSeededTest(
    '[P1] 8.5-E2E-011 dark scheme paints the solid dark card with no gradient',
    async ({ premiumSession: _premiumSession, page }) => {
      await page.emulateMedia({ colorScheme: 'dark' })
      const background = await winterCardBackground(page)
      expect(background.image).toBe('none')
      expect(background.color).toBe('rgb(30, 34, 42)')
    }
  )

  premiumSeededTest(
    '[P2] 8.5-E2E-012 every other palette card stays solid in the light scheme',
    async ({ premiumSession: _premiumSession, page }) => {
      await page.emulateMedia({ colorScheme: 'light' })
      await page.goto('/settings/premium')
      await waitForAccessibilityReady(page)
      for (const key of ['default', 'jewel_radiance', 'autumn_umber']) {
        const card = page.getByTestId(`premium-theme-option-${key}`)
        await expect(card).toBeVisible()
        expect(
          await card.evaluate((element) => getComputedStyle(element).backgroundImage),
          key
        ).toBe('none')
      }
    }
  )
})

premiumFreshTest.describe('Story 8.5 premium:update reaches an open page (AC4)', () => {
  premiumFreshTest(
    '[P0] 8.5-E2E-020 a purchase recorded by the server refreshes both sections over the socket, with no reload and no poll',
    async ({ premiumFreshSession, page, request }, testInfo) => {
      // Network first (review F9): every realtime frame and every premium GET lands in one
      // ordered log from the moment it happens, so no one-shot frame can arrive before a waiter
      // exists, and "re-read after the bell" is an ordering fact, not a count taken at a guess.
      const events: { kind: 'frame' | 'read'; name: string }[] = []
      page.on('websocket', (socket) => {
        if (!socket.url().includes('/api/realtime')) return
        socket.on('framereceived', (frame) => {
          const payload = String(frame.payload)
          for (const name of [
            'premium:connected',
            'premium:update',
            'premium:availability',
          ])
            if (payload.includes(`"${name}"`)) events.push({ kind: 'frame', name })
        })
      })
      page.on('request', (sent) => {
        if (sent.method() !== 'GET') return
        const path = new URL(sent.url()).pathname
        if (/\/api\/v1\/commerce\/subscription$/.test(path))
          events.push({ kind: 'read', name: 'subscription' })
        if (path === '/api/v1/commerce/premium/theme')
          events.push({ kind: 'read', name: 'theme' })
      })
      const frames = (name: string) =>
        events.filter((event) => event.kind === 'frame' && event.name === name).length
      const readsAfter = (frameName: string, read: string) => {
        const at = events.findIndex(
          (event) => event.kind === 'frame' && event.name === frameName
        )
        return at < 0
          ? 0
          : events
              .slice(at + 1)
              .filter((event) => event.kind === 'read' && event.name === read).length
      }

      await log.step('Open settings as a member with no Premium')
      await page.goto('/settings/premium')
      await waitForAccessibilityReady(page)
      const plan = page.getByTestId('premium-subscription-section')
      await expect(plan.getByTestId('premium-status-line')).toHaveText(
        enUS.commerce.premium.status.none
      )
      await expect(page.getByTestId('premium-theme-locked')).toBeVisible()

      await log.step('Wait for the /premium socket to be accepted')
      await expect.poll(() => frames('premium:connected'), { timeout: 15_000 }).toBe(1)
      expect(frames('premium:availability')).toBe(0)
      expect(frames('premium:update')).toBe(0)

      await log.step(
        'Record a purchase server-side through the signed RevenueCat webhook'
      )
      const delivered = await request.post(
        `${premiumFreshSession.apiBaseUrl}${REVENUECAT_WEBHOOK_PATH}`,
        {
          headers: {
            'content-type': 'application/json',
            authorization: buildTestOnlyRevenueCatWebhookAuth(),
          },
          data: JSON.stringify({
            api_version: '1.0',
            event: {
              id: `e2e-85-${buildUniqueId('web', testInfo)}`,
              type: 'INITIAL_PURCHASE',
              app_user_id: premiumFreshSession.userId,
              product_id: 'premium_monthly',
              store: 'STRIPE',
              period_type: 'NORMAL',
              environment: 'SANDBOX',
              purchased_at_ms: Date.now() - 1_000,
              expiration_at_ms: Date.now() + 30 * 24 * 60 * 60 * 1_000,
              event_timestamp_ms: Date.now(),
            },
          }),
        }
      )
      expect(delivered.status()).toBe(200)

      await log.step(
        'The bell rings once and both sections show Premium without a reload'
      )
      await expect.poll(() => frames('premium:update'), { timeout: 10_000 }).toBe(1)
      await expect(plan.getByTestId('premium-manage-button')).toBeVisible()
      await expect(page.getByTestId('premium-theme-gallery')).toBeVisible()
      await expect(page.getByTestId('premium-theme-locked')).toHaveCount(0)
      expect(readsAfter('premium:update', 'subscription')).toBeGreaterThanOrEqual(1)
      expect(readsAfter('premium:update', 'theme')).toBeGreaterThanOrEqual(1)
      // The page never navigated: the change arrived on the open document.
      expect(page.url()).toMatch(/\/settings\/premium$/)
    }
  )
})
