// Learning path Step 143: Spotlight, sponsor and shopping specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-143-spotlight-sponsor-and-shopping-specs
import { openPartnerLink } from '../../screens/shop'
import {
  openSpotlight,
  scrollToHomeTeaser,
  scrollToSpotlightElement,
} from '../../screens/spotlight'
import { openToday } from '../../screens/today'
import { isAbove } from '../../support/actions/position'
import { expect, log, test } from '../../support/merged-fixtures'

const SPONSORED_TEASER_LABEL =
  /^Standout look in Chicago by Style Explorer [0-9A-F]{8}, 6 reactions\. Opens the City Spotlight\. Partnered with Sample Partner$/
const SHOP_CTA_LABEL = 'Shop this look at Sample Partner. Opens in an in-app browser'

test(
  'sponsored highlights disclose the partner and open the partner host from Home and City Spotlight',
  {
    tag: '@P1',
    annotation: [
      { type: 'replaces', description: 'maestro/community-sponsored-highlights.yaml' },
      { type: 'evidence', description: 'community-sponsored-teaser' },
      { type: 'evidence', description: 'community-sponsored-teaser-browser' },
      { type: 'evidence', description: 'community-sponsored-spotlight-card' },
    ],
  },
  async ({
    screen,
    device,
    phone,
    platform,
    recurse,
    signIn,
    saveScreenshot,
    backend,
    member,
    beforeRemoval,
  }) => {
    const scrollCtx = { screen, device, recurse }
    const browserCtx = { screen, phone, platform: platform ?? 'android' }
    const id = (name: string) => screen.getByTestId(name)

    const readClicks = () =>
      backend.withPrisma((db) =>
        db.affiliateClick.findMany({
          where: { user_id: member.userId, recommendation_id: 'seed-spotlight-1' },
          orderBy: { created_at: 'asc' },
          select: { surface: true, recommendation_id: true },
        })
      )

    beforeRemoval(async () => {
      const clicks = await readClicks()
      // Within the same UTC minute, the second tap replays the first click under the
      // (user_id, offer_id, recommendation_id, minute) dedupe index; across a minute
      // boundary, both surfaces mint distinct rows.
      expect(clicks.length).toBeGreaterThanOrEqual(1)
      expect(clicks.length).toBeLessThanOrEqual(2)
      expect(clicks[0]?.surface).toBe('home_teaser')
      if (clicks.length === 2) {
        expect(clicks[1]?.surface).toBe('community_spotlight')
      }
    })

    await phone.readyBrowser()
    await signIn()

    await log.step(
      'Verify the sponsored Home teaser disclosure and open the partner link'
    )
    await openToday(screen)
    await scrollToHomeTeaser(scrollCtx, 'home-spotlight-teaser-shop')
    await expect(id('home-spotlight-teaser-image-loaded')).toBeVisible({
      timeout: 20_000,
    })

    const teaserLink = id('home-spotlight-teaser-link')
    const teaserPartnered = id('home-spotlight-teaser-partnered')
    const teaserShop = id('home-spotlight-teaser-shop')
    await expect(teaserLink).toHaveText(SPONSORED_TEASER_LABEL)
    await expect(teaserPartnered).toBeVisible()
    await expect(teaserShop).toHaveText(SHOP_CTA_LABEL)
    expect(
      await isAbove(teaserLink, teaserShop),
      'Teaser shop CTA renders below the teaser link'
    ).toBe(true)
    expect(
      await isAbove(teaserPartnered, teaserShop),
      'Teaser Partnered disclosure renders above the shop CTA'
    ).toBe(true)
    saveScreenshot(
      'community-sponsored-teaser',
      await screen.screenshot({ format: 'png' })
    )

    await openPartnerLink(
      browserCtx,
      teaserShop,
      id('home-spotlight-teaser-shop-error'),
      async () => {
        saveScreenshot(
          'community-sponsored-teaser-browser',
          await screen.screenshot({ format: 'png' })
        )
      }
    )
    await expect(teaserShop).toHaveText(SHOP_CTA_LABEL)
    await expect(id('home-spotlight-teaser-shop-error')).not.toBeVisible()

    await recurse(
      readClicks,
      (clicks) => clicks.length === 1 && clicks[0]?.surface === 'home_teaser',
      { error: 'Home teaser tap did not record an AffiliateClick row' }
    )

    await log.step('Verify the sponsored City Spotlight card and open the partner link')
    await openSpotlight(screen)

    const cardPartnered = id('community-card-partnered-seed-spotlight-1')
    const cardShop = id('community-card-shop-seed-spotlight-1')
    await scrollToSpotlightElement(scrollCtx, cardPartnered)
    await expect(cardPartnered).toHaveText('Partnered with Sample Partner')

    await scrollToSpotlightElement(scrollCtx, cardShop, { center: true })
    await expect(cardPartnered).toBeVisible()
    await expect(cardShop).toHaveText(SHOP_CTA_LABEL)
    expect(
      await isAbove(cardPartnered, cardShop),
      'Spotlight card Partnered disclosure renders above the shop CTA'
    ).toBe(true)
    saveScreenshot(
      'community-sponsored-spotlight-card',
      await screen.screenshot({ format: 'png' })
    )

    await openPartnerLink(
      browserCtx,
      cardShop,
      id('community-card-shop-error-seed-spotlight-1')
    )
    await expect(cardShop).toHaveText(SHOP_CTA_LABEL)
    await expect(id('community-card-shop-error-seed-spotlight-1')).not.toBeVisible()
    await expect(id('community-spotlight-detail-rank')).not.toBeVisible()
  }
)
