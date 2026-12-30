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

/**
 * Fills a field and waits until it holds exactly this value. The value never reaches the report.
 * The keyboard stays open: `keyboard.hide()` timed out in the driver on both platforms, and the
 * button below the field can be tapped without it.
 */
export async function fillPrivately(
  { screen, recurse, platform }: { screen: Screen; recurse: Recurse; platform: string },
  testId: string,
  value: string
) {
  const field = screen.getByTestId(testId)
  await field.fill(value, { mask: true })
  await recurse(
    async () => (await fieldText(field, platform)) === value,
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
