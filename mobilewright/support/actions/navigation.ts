import type { Device, Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'

/** Opens a tab and waits for its screen. */
export async function openTab(
  screen: Screen,
  tab: 'wardrobe' | 'looks' | 'community' | 'settings'
) {
  await screen.getByTestId(`tab-${tab}`).tap()
  await expect(screen.getByTestId(`${tab}-screen`)).toBeVisible()
}

/** A cold start restores the session and loads the outfit before Home is complete. */
const HOME_READY_MS = 30_000

/** Closes the app, opens it again and waits for the signed-in Home. */
export async function relaunchToHome(screen: Screen, device: Device, bundleId: string) {
  await device.terminateApp(bundleId)
  await device.launchApp(bundleId)
  await expect(screen.getByTestId('tab-home')).toBeVisible({ timeout: HOME_READY_MS })
  await expect(screen.getByTestId('outfit-recommendation-card')).toBeVisible({
    timeout: HOME_READY_MS,
  })
  await expect(screen.getByTestId('home-signed-out-welcome')).not.toBeVisible()
}
