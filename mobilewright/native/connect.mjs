// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import { execFileSync } from 'node:child_process'
import { connectDevice } from 'mobilewright'
import { MobilecliDriver } from '@mobilewright/driver-mobilecli'
import { foreignNotRespondingDialog } from '../support/os/driver.mjs'
import { hostPorts } from '../support/ports.mjs'

export const DEFAULT_APP_LABEL = 'CoutureCast'
export const DEFAULT_BUNDLE_ID = 'com.couturecast.story68'
export const DEFAULT_METRO_URL = 'http://127.0.0.1:8089'

/** Builds the Story 6.8 Expo development-client link for a loopback Metro server. */
export function devClientUrl(
  metroUrl = DEFAULT_METRO_URL,
  { disableMenuAutoLaunch = false } = {}
) {
  const link = `couturecast-story68://expo-development-client/?url=${encodeURIComponent(metroUrl)}`
  return disableMenuAutoLaunch ? `${link}&__expo_disable_auto_launch=1` : link
}

/**
 * Mobilewright driver for plain Node scripts. Answers another app's "isn't responding" dialog
 * with Wait without requiring a Playwright test context.
 */
export class NativeDriver extends MobilecliDriver {
  /**
   * @param {{
   *   url?: string
   *   appLabel?: string
   *   onDialog?: (title: string) => void
   * }} [options]
   */
  constructor({ url, appLabel = DEFAULT_APP_LABEL, onDialog } = {}) {
    super(url ? { url } : {})
    this.appLabel = appLabel
    this.onDialog = onDialog
  }

  /** @returns {ReturnType<MobilecliDriver['getViewHierarchy']>} */
  async getViewHierarchy() {
    const roots = await super.getViewHierarchy()
    const dialog = foreignNotRespondingDialog(roots, this.appLabel)
    if (!dialog) return roots
    await this.tap(dialog.x, dialog.y)
    this.onDialog?.(dialog.title)
    return super.getViewHierarchy()
  }
}

/** Resolves an Android emulator serial (`emulator-NNNN`) to the AVD name mobilecli expects. */
export function resolveAndroidAvdName(serial, adb = 'adb') {
  const output = execFileSync(adb, ['-s', serial, 'emu', 'avd', 'name'], {
    encoding: 'utf8',
    timeout: 15_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const name = output.split(/\r?\n/)[0]?.trim()
  if (!name || name === 'OK') throw new Error(`native_avd_name_unavailable:${serial}`)
  return name
}

/** Resolves the mobilecli WebSocket URL for a device target. */
export function resolveDriverUrl({ deviceId, serial, port, url }) {
  if (url) return url
  if (port !== undefined) return `ws://localhost:${port}/ws`
  const emulatorTarget = serial ?? deviceId
  if (/^emulator-\d{4}$/.test(emulatorTarget))
    return `ws://localhost:${hostPorts(emulatorTarget).driver}/ws`
  return `ws://localhost:${hostPorts('ios').driver}/ws`
}

/**
 * Opens one Mobilewright device connection that a Node script keeps across multiple steps,
 * with adb or simctl work between them.
 */
export async function connectNativeDevice({
  platform,
  deviceId,
  serial,
  deviceType,
  bundleId = DEFAULT_BUNDLE_ID,
  adb = 'adb',
  port,
  url,
  appLabel = DEFAULT_APP_LABEL,
  timeout = 30_000,
  actionTimeout = 15_000,
  expectTimeout = 15_000,
  appLaunchTimeout = 30_000,
  animations = 'off',
  onDialog,
  driver,
  connect = connectDevice,
  resolveAvdName = resolveAndroidAvdName,
}) {
  if (!['android', 'ios'].includes(platform)) throw new Error('native_platform_required')
  if (typeof deviceId !== 'string' || !deviceId.trim())
    throw new Error('native_device_id_required')
  const androidSerial =
    serial ??
    (platform === 'android' && /^emulator-\d{4}$/.test(deviceId) ? deviceId : undefined)
  const targetDeviceId =
    platform === 'android' && /^emulator-\d{4}$/.test(deviceId)
      ? resolveAvdName(deviceId, adb)
      : deviceId
  const answeredDialogs = []
  const recordDialog = (title) => {
    answeredDialogs.push(title)
    onDialog?.(title)
  }
  const activeDriver =
    driver ??
    new NativeDriver({
      url: resolveDriverUrl({
        deviceId: targetDeviceId,
        serial: androidSerial,
        port,
        url,
      }),
      appLabel,
      onDialog: recordDialog,
    })
  const device = await connect({
    platform,
    deviceId: targetDeviceId,
    deviceType: deviceType ?? (platform === 'android' ? 'emulator' : 'simulator'),
    driver: activeDriver,
    timeout,
    actionTimeout,
    expectTimeout,
    appLaunchTimeout,
    deviceSettings: { animations },
  })
  let closed = false
  return {
    device,
    screen: device.screen,
    driver: activeDriver,
    platform,
    deviceId: targetDeviceId,
    serial: androidSerial,
    bundleId,
    answeredDialogs,
    /** Opens the development client by its Expo development link on this same connection. */
    async openDevClient(link = devClientUrl(), options = {}) {
      const disableMenu = options.disableMenuAutoLaunch ?? platform === 'ios'
      const targetUrl =
        disableMenu &&
        link.startsWith('couturecast-story68://expo-development-client/') &&
        !link.includes('__expo_disable_auto_launch=')
          ? `${link}&__expo_disable_auto_launch=1`
          : link
      await device.openUrl(targetUrl)
      if (animations === 'off') await device.applyDeviceSettings({ animations: 'off' })
      return targetUrl
    },
    /** Closes the device connection once. Calling close again is a no-op. */
    async close() {
      if (closed) return
      closed = true
      await device.close()
    },
  }
}

/** Runs `work` with one open Mobilewright device connection and always closes it. */
export async function withNativeDevice(options, work) {
  const session = await connectNativeDevice(options)
  try {
    return await work(session)
  } finally {
    await session.close()
  }
}
