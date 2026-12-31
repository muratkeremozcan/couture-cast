// Mobilewright as a library: one device connection that a Node script keeps open between its steps.
// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import { execFileSync } from 'node:child_process'
import { connectDevice } from 'mobilewright'
import { MobilecliDriver } from '@mobilewright/driver-mobilecli'
import { story68DevClientUrl } from '../../scripts/lib/story68-dev-client-url.mjs'
import { foreignNotRespondingDialog, shownScreen } from '../support/os/driver.mjs'
import { androidPhone } from '../support/os/phones.mjs'
import { hostPorts } from '../support/ports.mjs'
import { adbFor } from './evidence.mjs'

const APP_LABEL = 'CoutureCast'
const BUNDLE_ID = 'com.couturecast.story68'

/**
 * The driver of `support/os/driver.mjs` for a script. That one notes an answered dialog on the
 * running Playwright test, and a script has none, so this one hands the title to `onDialog`.
 */
export class NativeDriver extends MobilecliDriver {
  /** @param {{ port: number, onDialog: (title: string) => void }} options */
  constructor({ port, onDialog }) {
    super({ url: `ws://localhost:${port}/ws` })
    this.onDialog = onDialog
  }

  /**
   * mobilecli asks every 54 seconds whether the script is still there, and hangs up when it hears
   * nothing for 6 more. A script that waits in `spawnSync` cannot answer. The next call fails then,
   * and the one after it connects again. Every tap and assertion reads the screen first, so the loss
   * shows here, where reading again changes nothing on the phone.
   */
  async readScreen() {
    try {
      return await super.getViewHierarchy()
    } catch (error) {
      if (!/^WebSocket connection closed/.test(error.message)) throw error
      return super.getViewHierarchy()
    }
  }

  /** @returns {ReturnType<MobilecliDriver['getViewHierarchy']>} */
  async getViewHierarchy() {
    const read = () => shownScreen(() => this.readScreen())
    const roots = await read()
    const dialog = foreignNotRespondingDialog(roots, APP_LABEL)
    if (!dialog) return roots
    await this.tap(dialog.x, dialog.y)
    this.onDialog(dialog.title)
    return read()
  }
}

/** The name mobilecli knows an emulator by. adb knows it as `emulator-NNNN`. */
function avdName(serial) {
  const [name] = execFileSync('adb', ['-s', serial, 'emu', 'avd', 'name'], {
    encoding: 'utf8',
    timeout: 15_000,
  }).split(/\r?\n/)
  if (!name || name === 'OK') throw new Error(`native_avd_name_missing: ${serial}`)
  return name
}

/**
 * Connects to a booted emulator (`emulator-NNNN`) or simulator (its id). The connection stays open
 * until `close()`, so a script can run `adb` or `simctl` between two steps.
 * @param {string} target
 * @param {{ connect?: typeof connectDevice, nameOf?: (serial: string) => string }} [deps]
 */
export async function connectNativeDevice(
  target,
  { connect = connectDevice, nameOf = avdName } = {}
) {
  if (!target) throw new Error('native_device_required')
  const android = /^emulator-\d{4}$/.test(target)
  const platform = android ? 'android' : 'ios'
  /** The titles of other apps' "isn't responding" dialogs that were answered with Wait. */
  const answeredDialogs = []
  const { driver: port } = hostPorts(android ? target : 'ios')
  const device = await connect({
    platform,
    deviceId: android ? nameOf(target) : target,
    deviceType: android ? 'emulator' : 'simulator',
    driver: new NativeDriver({ port, onDialog: (title) => answeredDialogs.push(title) }),
    timeout: 30_000,
    actionTimeout: 15_000,
    expectTimeout: 15_000,
    appLaunchTimeout: 30_000,
    deviceSettings: { animations: 'off' },
  })
  const adb = android ? adbFor(target) : undefined
  const phone = android
    ? androidPhone(async (...args) => (await adb(...args)).toString(), [], {
        app: BUNDLE_ID,
      })
    : { waitForTouch: async () => undefined }
  return {
    device,
    screen: device.screen,
    /** Waits until a screen of another app takes touches. iOS needs no wait. */
    phone: { waitForTouch: () => phone.waitForTouch() },
    platform,
    bundleId: BUNDLE_ID,
    answeredDialogs,
    /**
     * Opens the debug app by its development link. The developer menu cannot be turned off this way
     * on Android, so the `open-app` step closes it.
     */
    async openDevClient() {
      // Finds a lost connection, which opening the link would only fail on.
      await device.screen.viewTree()
      await device.openUrl(story68DevClientUrl({ disableMenuAutoLaunch: !android }))
    },
    close: () => device.close(),
  }
}
