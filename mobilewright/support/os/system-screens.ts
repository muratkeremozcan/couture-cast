// The phone's own screens that open over the app: a permission question, the photo picker and the
// in-app browser. Each helper checks that the right one is there, and takes touches, before a tap.
import type { Device, Locator, Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import type { Phone } from './phone'

export interface PhoneScreens {
  screen: Screen
  phone: Pick<Phone, 'waitForTouch' | 'reportLocation'>
}

/** The system photo picker is another app, and its first start on a new phone is slow. */
const PICKER_OPENS_MS = 30_000
/** A cold start of the app, or a slow first position. */
const RESULT_MS = 30_000
/** Between two looks at the screen. */
const POLL_MS = 250
/** The in-app browser is another app too. */
const BROWSER_OPENS_MS = 30_000
/** A slow phone needs seconds to close a question. */
const QUESTION_CLOSES_MS = 30_000

/**
 * Runs the step that makes the phone ask for a permission, answers the question once, and waits until
 * it closes. Fails when no question comes, or when it is about something else.
 */
export async function answerPermission(
  { screen, phone }: PhoneScreens,
  question: RegExp,
  answer: 'allow' | 'deny',
  ask: () => Promise<void>,
  { timeout = QUESTION_CLOSES_MS } = {}
) {
  await ask()
  // The dialog keeps the places its buttons had when it was read, so it is read once it stands still.
  await phone.waitForTouch()
  const dialog = await screen.waitForEvent('dialog', { timeout: 15_000 })
  expect(dialog.type(), 'the phone asks for a permission').toBe('permission')
  // iOS asks in the title, Android in the message.
  expect(`${dialog.title()} ${dialog.message()}`).toMatch(question)
  if (answer === 'deny') await dialog.dismiss()
  // iOS lists each button of this question twice, and `accept()` then picks the wrong one.
  else if (dialog.buttons().includes('Allow Full Access'))
    await dialog.tap('Allow Full Access')
  else await dialog.accept()
  await expect(
    screen.getByText(dialog.title() || dialog.message(), { exact: true }),
    'the question closes after the answer'
  ).toHaveCount(0, { timeout })
}

/**
 * Waits for a result that the phone may hold back with a question it asks once in its life. A new
 * emulator or simulator asks, and a used one goes straight to the result.
 */
async function expectAfterQuestion(
  phone: PhoneScreens['phone'],
  result: Locator,
  question: Locator,
  answer: Locator,
  meanwhile?: () => Promise<void>
) {
  const appears = async (locator: Locator, name: string) => {
    const deadline = Date.now() + RESULT_MS
    while (meanwhile && !(await locator.isVisible()) && Date.now() < deadline) {
      await meanwhile()
      await new Promise((resolve) => setTimeout(resolve, POLL_MS))
    }
    await expect(locator, name).toBeVisible({
      timeout: Math.max(POLL_MS, deadline - Date.now()),
    })
  }
  await appears(result.or(question), 'the result, or the question before it')
  if (await question.isVisible()) {
    await phone.waitForTouch()
    await answer.tap()
  }
  await appears(result, 'the result')
}

/**
 * Waits for what a position brings to the screen. Google Play services may first ask to turn on
 * Location Accuracy, which the app needs to get a position. The phone reports its position until then.
 */
export const expectAfterPosition = ({ screen, phone }: PhoneScreens, result: Locator) =>
  expectAfterQuestion(
    phone,
    result,
    screen
      .getByTestId('com.google.android.gms:id/message')
      .filter({ hasText: /Location Accuracy/ }),
    screen.getByRole('button', { name: 'Turn on' }),
    () => phone.reportLocation()
  )

/** Opens a link in the app's own scheme and waits for its result. iOS may first ask to open it. */
export async function openLink(
  { screen, phone }: PhoneScreens,
  device: Device,
  url: string,
  result: Locator
) {
  await device.openUrl(url)
  await expectAfterQuestion(
    phone,
    result,
    screen.getByText(/^Open in “CoutureCast/),
    screen.getByRole('button', { name: 'Open' })
  )
}

/**
 * Runs the step that opens the system photo picker, and chooses the one picture with this name. The
 * app may first ask for the photo library: on iOS once per test, on Android before version 13.
 */
export async function pickPhoto(
  context: PhoneScreens,
  name: RegExp,
  open: () => Promise<void>
) {
  const { screen, phone } = context
  const photo = screen.getByText(name)
  const question = screen
    .getByTestId('permission_message')
    .or(screen.getByText(/access your photo library\?$/))
  await open()
  await expect(
    photo.or(question),
    'the picture in the picker, or the question before it'
  ).toBeVisible({ timeout: PICKER_OPENS_MS })
  if (await question.isVisible())
    await answerPermission(context, /photo/i, 'allow', () => Promise.resolve())
  await expect(photo).toHaveCount(1, { timeout: PICKER_OPENS_MS })
  await phone.waitForTouch()
  await photo.tap()
}

/** The address bar of the in-app browser. */
export const browserAddress = (screen: Screen, platform: string) =>
  screen.getByTestId(platform === 'ios' ? 'URL' : 'com.android.chrome:id/url_bar')

/** Checks the host in the address bar, closes the in-app browser, and waits until it is gone. */
export async function closeBrowserAt(
  { screen, phone }: PhoneScreens,
  platform: string,
  host: string,
  onBrowserOpen?: () => Promise<void>
) {
  const address = browserAddress(screen, platform)
  // iOS puts an invisible mark for the reading direction before the host.
  if (platform === 'ios')
    await expect(address).toHaveValue(`\u200e${host}`, { timeout: BROWSER_OPENS_MS })
  else await expect(address).toHaveText(host, { timeout: BROWSER_OPENS_MS })
  await phone.waitForTouch()
  await onBrowserOpen?.()
  await screen
    .getByTestId(platform === 'ios' ? 'Close' : 'com.android.chrome:id/close_button')
    .tap()
  await expect(address).not.toBeVisible()
}
