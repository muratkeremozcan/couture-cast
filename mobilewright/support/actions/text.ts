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
 * Fills a field while another one may have the focus. `fill()` types into whatever has the focus, and
 * the focus moves a moment after its tap. On a slow phone the text went to the other field.
 */
export async function fillFocused(
  field: Locator,
  value: string,
  { timeout }: { timeout?: number } = {}
) {
  await field.tap()
  await expect(field).toBeFocused({ timeout })
  await field.fill(value)
}

/**
 * Fills a field and waits until it holds exactly this value. The value never reaches the report.
 * The keyboard stays open, as it does for a person. The app keeps the button below the field in
 * reach. `keyboard.hide()` timed out in the driver on both platforms.
 */
export async function fillPrivately(
  context: ScreenContext,
  testId: string,
  value: string
) {
  await context.screen.getByTestId(testId).fill(value, { mask: true })
  await expectPrivately(context, testId, value)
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
