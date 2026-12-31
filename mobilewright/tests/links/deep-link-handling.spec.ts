// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import { SIGNED_IN_HOME_MS } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'
import { browserAddress, closeBrowserAt, openLink } from '../../support/os/system-screens'

const link = (query: Record<string, string>) =>
  `couturecast-story68:///?${new URLSearchParams(query)}`
const alertLink = (alertId: string) =>
  link({ source: 'notification', type: 'severe_weather', alertId })
/** The alert's badge ends with its id, in capitals. */
const naming = (alertId: string) => new RegExp(`\\(#${alertId}\\)$`, 'i')
const PARTNER_HOST = 'partner.couturecast.test'

test.describe('Links into and out of the app', () => {
  test(
    'links open an alert and explain a link that is not valid',
    {
      tag: '@P1',
      annotation: [
        { type: 'replaces', description: 'maestro/deep-link-handling.yaml' },
        { type: 'evidence', description: 'deep-link-severe-weather' },
        { type: 'evidence', description: 'deep-link-invalid-banner' },
      ],
    },
    async ({ screen, device, phone, member, signIn, saveScreenshot }) => {
      const id = (name: string) => screen.getByTestId(name)
      const alert = id('severe-weather-alert-focused')
      const banner = id('deep-link-info-banner')
      await signIn()

      await log.step('Today shows no alert and no banner before the links')
      await id('tab-home').tap()
      await expect(id('hero-experience-scrollview')).toBeVisible()
      await expect(id('outfit-recommendation-card')).toBeVisible({
        timeout: SIGNED_IN_HOME_MS,
      })
      await expect(alert).not.toBeVisible()
      await expect(banner).not.toBeVisible()

      await log.step('Open a link to the alert of this member')
      await openLink({ screen, phone }, device, alertLink(member.weatherAlertId), alert)
      await expect(alert.getByText(naming(member.weatherAlertId))).toBeVisible()
      await expect(
        alert.getByText('Severe winter storm warning for the Chicago area.')
      ).toBeVisible()
      await expect(banner).not.toBeVisible()
      saveScreenshot(
        'deep-link-severe-weather',
        await screen.screenshot({ format: 'png' })
      )

      await log.step('Open a link the app does not know')
      await openLink(
        { screen, phone },
        device,
        link({ source: 'invalid_src', slot: 'bad_slot' }),
        banner
      )
      await expect(
        banner.getByText('This link is invalid, expired, or no longer available.')
      ).toBeVisible()
      await expect(alert).not.toBeVisible()
      saveScreenshot(
        'deep-link-invalid-banner',
        await screen.screenshot({ format: 'png' })
      )
    }
  )

  test(
    'a link starts the closed app on the alert it names',
    { tag: '@P1' },
    async ({ screen, device, phone, bundleId, member, signIn, recurse }) => {
      const id = (name: string) => screen.getByTestId(name)
      await signIn()
      await device.terminateApp(bundleId!)
      await recurse(
        async () => (await device.getForegroundApp()).bundleId,
        (front) => front !== bundleId,
        { timeout: 10_000, interval: 250, error: 'The app did not close' }
      )

      const alert = id('severe-weather-alert-focused')
      await openLink({ screen, phone }, device, alertLink(member.weatherAlertId), alert)
      await expect(alert.getByText(naming(member.weatherAlertId))).toBeVisible()
      await expect(id('deep-link-info-banner')).not.toBeVisible()
      expect((await device.getForegroundApp()).bundleId).toBe(bundleId!)
    }
  )

  test(
    'a partner link opens in the in-app browser and comes back to the outfit',
    { tag: '@P1' },
    async ({ screen, platform, signIn, phone }) => {
      const id = (name: string) => screen.getByTestId(name)
      await phone.readyBrowser()
      await signIn()
      await id('tab-home').tap()
      await expect(id('outfit-recommendation-card')).toBeVisible({
        timeout: SIGNED_IN_HOME_MS,
      })
      await id('today-outfit-details').scrollIntoViewIfNeeded({ maxSwipes: 5 })
      await id('today-outfit-details').tap()
      const shop = id('shop-this-look-cta')
      await shop.scrollIntoViewIfNeeded({ maxSwipes: 8 })
      await expect(browserAddress(screen, platform!)).not.toBeVisible()

      await shop.tap()
      await closeBrowserAt({ screen, phone }, platform!, PARTNER_HOST)
      await expect(shop).toBeVisible()
    }
  )
})
