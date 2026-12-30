// The phone's own screens that open over the app: a permission question, the photo picker and the
// in-app browser. Each helper checks that the right one is there before it touches it.
import type { Device, Locator, Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'

/** The system photo picker is another app, and its first start on a new phone is slow. */
const PICKER_OPENS_MS = 30_000
/** A cold start of the app, or a slow first position. */
const RESULT_MS = 30_000
/** The in-app browser is another app too. */
const BROWSER_OPENS_MS = 30_000

/**
 * Runs the step that makes the phone ask for a permission, and answers the question. Fails when no
 * question comes, or when it is about something else.
 */
export async function answerPermission(
  screen: Screen,
  question: RegExp,
  answer: 'allow' | 'deny',
  ask: () => Promise<void>
) {
  const asked = screen.waitForEvent('dialog', { timeout: 15_000 })
  // The step can fail first. Its error is the one to report.
  asked.catch(() => undefined)
  await ask()
  const dialog = await asked
  expect(dialog.type(), 'the phone asks for a permission').toBe('permission')
  // iOS asks in the title, Android in the message.
  expect(`${dialog.title()} ${dialog.message()}`).toMatch(question)
  if (answer === 'deny') await dialog.dismiss()
  // iOS lists each button of this question twice, and `accept()` then picks the wrong one.
  else if (dialog.buttons().includes('Allow Full Access'))
    await dialog.tap('Allow Full Access')
  else await dialog.accept()
}

/**
 * Waits for a result that the phone may hold back with a question it asks once in its life. A new
 * emulator or simulator asks, and a used one goes straight to the result.
 */
async function expectAfterQuestion(result: Locator, question: Locator, answer: Locator) {
  await expect(result.or(question), 'the result, or the question before it').toBeVisible({
    timeout: RESULT_MS,
  })
  if (await question.isVisible()) await answer.tap()
  await expect(result).toBeVisible({ timeout: RESULT_MS })
}

/**
 * Waits for what a position brings to the screen. Google Play services may first ask to turn on
 * Location Accuracy, which the app needs to get a position.
 */
export const expectAfterPosition = (screen: Screen, result: Locator) =>
  expectAfterQuestion(
    result,
    screen
      .getByTestId('com.google.android.gms:id/message')
      .filter({ hasText: /Location Accuracy/ }),
    screen.getByRole('button', { name: 'Turn on' })
  )

/** Opens a link in the app's own scheme and waits for its result. iOS may first ask to open it. */
export async function openLink(
  screen: Screen,
  device: Device,
  url: string,
  result: Locator
) {
  await device.openUrl(url)
  await expectAfterQuestion(
    result,
    screen.getByText(/^Open in “CoutureCast/),
    screen.getByRole('button', { name: 'Open' })
  )
}

/**
 * Runs the step that opens the system photo picker, and chooses the one picture with this name. The
 * app may first ask for the photo library: on iOS once per test, on Android before version 13.
 */
export async function pickPhoto(screen: Screen, name: RegExp, open: () => Promise<void>) {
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
    await answerPermission(screen, /photo/i, 'allow', () => Promise.resolve())
  await expect(photo).toHaveCount(1, { timeout: PICKER_OPENS_MS })
  await photo.tap()
}

/** The address bar of the in-app browser. */
export const browserAddress = (screen: Screen, platform: string) =>
  screen.getByTestId(platform === 'ios' ? 'URL' : 'com.android.chrome:id/url_bar')

/** Checks the host in the address bar, closes the in-app browser, and waits until it is gone. */
export async function closeBrowserAt(screen: Screen, platform: string, host: string) {
  const address = browserAddress(screen, platform)
  // iOS puts an invisible mark for the reading direction before the host.
  if (platform === 'ios')
    await expect(address).toHaveValue(`\u200e${host}`, { timeout: BROWSER_OPENS_MS })
  else await expect(address).toHaveText(host, { timeout: BROWSER_OPENS_MS })
  await screen
    .getByTestId(platform === 'ios' ? 'Close' : 'com.android.chrome:id/close_button')
    .tap()
  await expect(address).not.toBeVisible()
}
