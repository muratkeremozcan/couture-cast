// The phone's own share sheet on Android.
// Learning path Step 136: Debug client, share sheet and image export.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-136-debug-client-share-sheet-and-image-export
import { poll } from '../poll.mjs'

/** @typedef {{ device: import('@mobilewright/core').Device, screen: import('@mobilewright/core').Screen, phone: Pick<import('./phone').Phone, 'waitForTouch'>, bundleId: string }} AppOnScreen */

/** `android` draws the sheet on older versions, its own app does on newer ones. */
const SHEET_APPS = ['com.android.intentresolver', 'android']
const CLOSE_MS = 20_000

/** Waits until the app in front is one that `wanted` accepts. A failed read counts as no answer. */
const waitForFront = (device, wanted, error) =>
  poll(
    async () => {
      try {
        return (await device.getForegroundApp()).bundleId
      } catch {
        return ''
      }
    },
    wanted,
    { timeout: CLOSE_MS, interval: 250, error }
  )

/**
 * Taps the button that opens the share sheet and waits until the sheet takes touches. Until it is
 * drawn, a touch goes to the app below.
 * @param {AppOnScreen} app
 * @param {() => Promise<void>} tap
 */
export async function openShareSheet({ device, phone, bundleId }, tap) {
  const { bundleId: front } = await device.getForegroundApp()
  if (front !== bundleId) throw new Error(`share_sheet_app_not_in_front: ${front}`)
  await tap()
  await waitForFront(
    device,
    (name) => SHEET_APPS.includes(name),
    'share_sheet_did_not_open'
  )
  await phone.waitForTouch()
}

const waitForApp = ({ device, bundleId }) =>
  waitForFront(device, (name) => name === bundleId, 'share_sheet_did_not_close')

/** Closes the open share sheet with Back. @param {AppOnScreen} app */
export async function closeShareSheet(app) {
  await app.screen.goBack()
  await waitForApp(app)
}

/**
 * Picks an app in the open share sheet by its name and waits until our app is in front again. The
 * sheet starts half open, so an app further down needs a swipe.
 * @param {AppOnScreen} app
 * @param {string} name
 */
export async function chooseInShareSheet(app, name) {
  const target = app.screen.getByText(name, { exact: true })
  await target.scrollIntoViewIfNeeded({ maxSwipes: 5 })
  await target.tap()
  await waitForApp(app)
}
