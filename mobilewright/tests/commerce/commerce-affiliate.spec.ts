// Learning path Step 143: Spotlight, sponsor and shopping specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-143-spotlight-sponsor-and-shopping-specs
import {
  clearAppAndSignIn,
  openShoppingSettings,
  scrollToCardBottom,
  scrollToShopBlock,
  signInMember,
  toggleAffiliateSuggestions,
} from '../../screens/shop'
import { openOutfitDetails, openToday } from '../../screens/today'
import { relaunchToHome } from '../../support/actions/navigation'
import { isAbove } from '../../support/actions/position'
import { expect, log, test } from '../../support/merged-fixtures'

const DISCLOSURE_TEXT = 'Paid partnership. CoutureCast may earn a commission.'
const PARTNER_TEXT = 'Presented by Sample Partner'
const OPENS_TEXT = 'Opens in an in-app browser'
const CTA_LABEL =
  'Shop this look. Presented by Sample Partner. Opens in an in-app browser'
const SETTINGS_DISCLOSURE =
  'When affiliate suggestions are on, tapping one opens a partner site and tells that partner the visit came from CoutureCast. CoutureCast may earn a commission. No wardrobe photos or personal details are shared.'

test(
  'affiliate shop block discloses before the CTA, stays hidden after opt-out across restarts, and returns on opt-in',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/commerce-affiliate.yaml' },
      { type: 'evidence', description: 'commerce-affiliate-cta-disclosed' },
      { type: 'evidence', description: 'commerce-affiliate-settings-disclosure' },
      { type: 'evidence', description: 'commerce-affiliate-opted-out' },
      { type: 'evidence', description: 'commerce-affiliate-cta-hidden' },
      { type: 'evidence', description: 'commerce-affiliate-cta-restored' },
    ],
  },
  async ({
    screen,
    device,
    phone,
    platform,
    bundleId,
    recurse,
    backend,
    member,
    beforeRemoval,
    saveScreenshot,
  }) => {
    const scrollCtx = { screen, device, recurse }
    const signInCtx = {
      screen,
      recurse,
      backend,
      member,
      platform: platform ?? 'android',
      phone,
      beforeRemoval,
    }
    const id = (name: string) => screen.getByTestId(name)

    const waitPreference = (expected: boolean) =>
      recurse(
        () =>
          backend.withPrisma((db) =>
            db.commercePreference.findUnique({
              where: { user_id: member.userId },
              select: { affiliate_ctas_enabled: true },
            })
          ),
        (row) => row?.affiliate_ctas_enabled === expected,
        { error: `CommercePreference did not persist affiliate_ctas_enabled=${expected}` }
      )

    await signInMember(signInCtx)

    await log.step('Verify the disclosed affiliate CTA and reading order on Today')
    await openToday(screen)
    await openOutfitDetails(scrollCtx)
    await scrollToShopBlock(scrollCtx)

    const block = id('shop-this-look-block')
    const disclosure = id('shop-this-look-disclosure')
    const partner = id('shop-this-look-partner')
    const cta = id('shop-this-look-cta')
    const opens = id('shop-this-look-opens-in-browser')

    await expect(block).toBeVisible()
    await expect(disclosure).toHaveText(DISCLOSURE_TEXT)
    await expect(partner).toHaveText(PARTNER_TEXT)
    await expect(opens).toHaveText(OPENS_TEXT)
    await expect(cta).toBeVisible()
    await expect(cta).toHaveText(CTA_LABEL)
    expect(
      await isAbove(disclosure, cta),
      'Disclosure renders above the affiliate CTA in reading order'
    ).toBe(true)
    expect(
      await isAbove(disclosure, partner),
      'Disclosure renders above the partner label'
    ).toBe(true)
    saveScreenshot(
      'commerce-affiliate-cta-disclosed',
      await screen.screenshot({ format: 'png' })
    )

    await log.step('Verify third-party disclosure in Settings and opt out')
    await openShoppingSettings(screen)
    const heading = screen.getByText('Shopping and partners', { exact: true })
    const settingsDisclosure = id('commerce-settings-disclosure')
    const toggle = id('commerce-opt-out-toggle')

    await expect(heading).toBeVisible()
    await expect(settingsDisclosure).toHaveText(SETTINGS_DISCLOSURE)
    expect(
      await isAbove(heading, toggle),
      'Shopping heading precedes the opt-out toggle'
    ).toBe(true)
    expect(
      await isAbove(settingsDisclosure, toggle),
      'Third-party disclosure precedes the opt-out toggle'
    ).toBe(true)
    await expect(toggle).toBeChecked()
    saveScreenshot(
      'commerce-affiliate-settings-disclosure',
      await screen.screenshot({ format: 'png' })
    )

    await toggleAffiliateSuggestions(screen, false)
    await waitPreference(false)
    saveScreenshot(
      'commerce-affiliate-opted-out',
      await screen.screenshot({ format: 'png' })
    )

    await log.step('Restart without clearing cache and verify the offer stays hidden')
    const sessionsBeforeCacheRestart = await backend.sessions(member)
    await relaunchToHome(screen, device, bundleId!)
    expect(
      await backend.sessions(member),
      'Non-cleared relaunch reuses the existing session'
    ).toEqual(sessionsBeforeCacheRestart)
    await openOutfitDetails(scrollCtx)
    await scrollToCardBottom(scrollCtx)
    await expect(block).not.toBeVisible()
    await expect(disclosure).not.toBeVisible()
    await expect(partner).not.toBeVisible()
    await expect(cta).not.toBeVisible()

    await log.step('Restart with cleared data and verify the server withholds the offer')
    await clearAppAndSignIn({ ...signInCtx, device, bundleId: bundleId! })
    await openToday(screen)
    await openOutfitDetails(scrollCtx)
    await scrollToCardBottom(scrollCtx)
    await expect(block).not.toBeVisible()
    await expect(disclosure).not.toBeVisible()
    await expect(cta).not.toBeVisible()
    saveScreenshot(
      'commerce-affiliate-cta-hidden',
      await screen.screenshot({ format: 'png' })
    )

    await log.step('Opt back in, restart with cleared data, and verify the offer returns')
    await openShoppingSettings(screen)
    await expect(toggle).not.toBeChecked()
    await toggleAffiliateSuggestions(screen, true)
    await waitPreference(true)

    await clearAppAndSignIn({ ...signInCtx, device, bundleId: bundleId! })
    await openToday(screen)
    await openOutfitDetails(scrollCtx)
    await scrollToShopBlock(scrollCtx)
    await expect(block).toBeVisible()
    await expect(disclosure).toHaveText(DISCLOSURE_TEXT)
    await expect(cta).toBeVisible()
    saveScreenshot(
      'commerce-affiliate-cta-restored',
      await screen.screenshot({ format: 'png' })
    )
  }
)
