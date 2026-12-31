import type { Device } from '@mobilewright/core'
import { resetIosKeychain } from '../ios-reset.mjs'
import { openApp } from './navigation'

/**
 * Opens the app as a new install would: no data, no permissions and no session. An iOS app keeps
 * its session in the keychain, which `clearAppData` leaves alone.
 */
export async function firstLaunch(device: Device, bundleId: string, platform?: string) {
  await device.clearAppData(bundleId)
  if (platform === 'ios') await resetIosKeychain(device.id)
  await openApp(device.screen, device, bundleId)
}
