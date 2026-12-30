import type { Locator, Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'

/** The polling fixture of playwright-utils. */
export type Recurse = <T>(
  command: () => Promise<T>,
  predicate: (value: T) => boolean,
  options?: Record<string, unknown>
) => Promise<T>

/** The text in a field. iOS reports it as the value, Android as the text. */
export const fieldText = (field: Locator, platform: string) =>
  platform === 'ios' ? field.getValue() : field.getText()

export interface ScreenContext {
  screen: Screen
  recurse: Recurse
  platform: string
}

/**
 * Waits until a field or a line of text holds exactly this value. The value never reaches the
 * report. iOS gives a field's content as its value and a line of text as its text.
 */
export async function expectPrivately(
  { screen, recurse, platform }: ScreenContext,
  testId: string,
  value: string
) {
  await recurse(
    async () => {
      const element = screen.getByTestId(testId)
      return (
        (await fieldText(element, platform)) === value ||
        (await element.getText()) === value
      )
    },
    (matches) => matches,
    {
      timeout: 15_000,
      interval: 250,
      log: `Waiting for ${testId} to hold the value`,
      error: `${testId} does not hold the expected value`,
    }
  )
}

/**
 * Fills a field and waits until it holds exactly this value. The value never reaches the report.
 * The keyboard stays open: `keyboard.hide()` timed out in the driver on both platforms, and the
 * button below the field can be tapped without it.
 */
export async function fillPrivately(
  context: ScreenContext,
  testId: string,
  value: string
) {
  await context.screen.getByTestId(testId).fill(value, { mask: true })
  await expectPrivately(context, testId, value)
}

const waitForKeyboard = (
  { screen, recurse }: ScreenContext,
  visible: boolean,
  action?: () => Promise<void>
) =>
  recurse(
    async () => {
      if ((await screen.keyboard.isVisible()) === visible) return true
      await action?.()
      return false
    },
    (reached) => reached,
    {
      timeout: 15_000,
      interval: 500,
      log: `Waiting for the keyboard to be ${visible ? 'open' : 'closed'}`,
      error: `The keyboard did not ${visible ? 'open' : 'close'}`,
    }
  )

/**
 * Closes the Android keyboard after a fill, where it covers the button below the field, with the
 * keyboard's own Enter. Back would leave the screen when the keyboard is only just opening. Not for a
 * field that submits on Enter.
 */
export async function closeAndroidKeyboard(context: ScreenContext) {
  if (context.platform !== 'android') return
  await waitForKeyboard(context, true)
  await context.screen.pressButton('ENTER')
  await waitForKeyboard(context, false)
}

/**
 * Closes the keyboard over a scroll view, where the first tap outside the field does nothing else.
 * Taps a line of text that has no action of its own until the keyboard is gone.
 */
export async function closeKeyboardByTapping(context: ScreenContext, text: Locator) {
  await waitForKeyboard(context, true)
  await waitForKeyboard(context, false, () => text.tap())
}

/**
 * Adds text after what the field holds now. Mobilewright's `fill()` replaces the text. Use plain
 * `fill()` for an empty field, because Android reports its placeholder as its text.
 */
export async function appendText(
  field: Locator,
  platform: string,
  current: string,
  text: string
) {
  expect(await fieldText(field, platform)).toBe(current)
  await field.fill(current + text)
}
