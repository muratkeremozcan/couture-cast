// Learning path Step 143: Spotlight, sponsor and shopping specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-143-spotlight-sponsor-and-shopping-specs
import type { Device, Locator, Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import { firstLaunch } from '../support/actions/first-launch'
import { scrollDownTo, scrollInTab } from '../support/actions/scroll'
import { signIn, type SignInContext } from '../support/actions/sign-in'
import type { Recurse } from '../support/actions/text'
import type { Phone } from '../support/os/phone'
import { browserAddress, closeBrowserAt } from '../support/os/system-screens'
import { openProfileTopic } from './profile'

export const PARTNER_HOST = 'partner.couturecast.test'

export interface ShopScrollContext {
  screen: Screen
  device: Device
  recurse: Recurse
}

export interface PartnerBrowserContext {
  screen: Screen
  phone: Phone
  platform: string
}

export interface ClearedSignInContext extends SignInContext {
  device: Device
  bundleId: string
}

/** The last line of the offer and the bottom of the details both follow the garment tiles.
 * Stop as soon as the bottom edge clears the viewport so a rendered offer stays on screen.
 */
async function scrollToEnd(context: ShopScrollContext, target: string) {
  const { screen } = context
  await scrollInTab(
    context,
    screen.getByTestId('hero-experience-scrollview'),
    screen.getByTestId(target),
    { align: 'end' }
  )
}

export async function scrollToShopBlock(context: ShopScrollContext) {
  await scrollToEnd(context, 'shop-this-look-opens-in-browser')
}

export async function scrollToCardBottom(context: ShopScrollContext) {
  const { screen, device, recurse } = context
  const notes = screen.getByTestId('outfit-comfort-notes')
  await scrollDownTo(device, recurse, notes)
  await expect(notes).toBeVisible()
  await scrollToEnd(context, 'outfit-recommendation-details')
}

export async function openShoppingSettings(screen: Screen) {
  await openProfileTopic(screen, 'about')
  const toggle = screen.getByTestId('commerce-opt-out-toggle')
  await toggle.scrollIntoViewIfNeeded({ maxSwipes: 5 })
  await expect(screen.getByTestId('commerce-settings-section')).toBeVisible()
  await expect(toggle).toBeVisible()
  await expect(toggle).toBeEnabled({ timeout: 15_000 })
}

export async function toggleAffiliateSuggestions(
  screen: Screen,
  expectedEnabled: boolean
) {
  const toggle = screen.getByTestId('commerce-opt-out-toggle')
  await toggle.tap()
  await expect(screen.getByTestId('commerce-settings-status')).toHaveText(
    'Shopping preferences updated',
    { timeout: 15_000 }
  )
  await expect(screen.getByTestId('commerce-settings-error')).not.toBeVisible()
  if (expectedEnabled) await expect(toggle).toBeChecked()
  else await expect(toggle).not.toBeChecked()
}

export async function openPartnerLink(
  context: PartnerBrowserContext,
  cta: Locator,
  errorLocator: Locator,
  onBrowserOpen?: () => Promise<void>
) {
  await expect(browserAddress(context.screen, context.platform)).not.toBeVisible()
  await cta.tap()
  await closeBrowserAt(context, context.platform, PARTNER_HOST, onBrowserOpen)
  await expect(cta).toBeVisible({ timeout: 15_000 })
  await expect(errorLocator).not.toBeVisible()
}

export { signIn as signInMember }

export async function clearAppAndSignIn(context: ClearedSignInContext) {
  await firstLaunch(context.device, context.bundleId, context.platform)
  await signIn(context)
}
