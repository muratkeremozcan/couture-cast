import type { Device, Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import { launchApp } from '../launch.mjs'

/** Opens a tab and waits for its screen. */
export async function openTab(
  screen: Screen,
  tab: 'wardrobe' | 'looks' | 'community' | 'settings'
) {
  await screen.getByTestId(`tab-${tab}`).tap()
  await expect(screen.getByTestId(`${tab}-screen`)).toBeVisible()
}

/** Fails by name when the app still holds the session of an earlier test. */
export async function expectSignedOutHome(screen: Screen) {
  await expect(screen.getByTestId('tab-home')).toBeVisible()
  try {
    await expect(screen.getByTestId('home-signed-out-welcome')).toBeVisible()
  } catch (cause) {
    // Home is up without the welcome, so the app kept a session of an earlier member.
    throw new Error('stale_session: the app did not start signed out', { cause })
  }
}

/** A cold start restores the session and loads the outfit before Home is complete. */
export const SIGNED_IN_HOME_MS = 30_000

/** Launches the app without animations and waits until its root is on screen. */
export async function openApp(screen: Screen, device: Device, bundleId: string) {
  await launchApp(device, bundleId)
  await device.applyDeviceSettings({ animations: 'off' })
  await expect(screen.getByTestId('app-root-mounted')).toBeVisible()
}

/** Closes the app, opens it again and waits for the signed-in Home. */
export async function relaunchToHome(screen: Screen, device: Device, bundleId: string) {
  await device.terminateApp(bundleId)
  await openApp(screen, device, bundleId)
  await expect(screen.getByTestId('tab-home')).toBeVisible({ timeout: SIGNED_IN_HOME_MS })
  await expect(screen.getByTestId('outfit-recommendation-card')).toBeVisible({
    timeout: SIGNED_IN_HOME_MS,
  })
  await expect(screen.getByTestId('home-signed-out-welcome')).not.toBeVisible()
}
