// Today: the outfit details and the forecast period picker inside them.
// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
import type { Device, Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import { SIGNED_IN_HOME_MS } from '../support/actions/navigation'
import { scrollDownTo, scrollWhole } from '../support/actions/scroll'
import type { Recurse } from '../support/actions/text'

interface TodayContext {
  screen: Screen
  recurse: Recurse
}

/** Brings all of an element above the comfort notes back on Today, so that a tap lands on it. */
export const scrollBackTo = ({ screen, recurse }: TodayContext, testId: string) =>
  scrollWhole(
    { screen, recurse },
    screen.getByTestId('hero-experience-scrollview'),
    screen.getByTestId(testId)
  )

/** Opens the Today tab and waits until the member's outfit is there. */
export async function openToday(screen: Screen) {
  await screen.getByTestId('tab-home').tap()
  await expect(screen.getByTestId('hero-experience-scrollview')).toBeVisible()
  await expect(screen.getByTestId('today-first-content')).toBeVisible({
    timeout: SIGNED_IN_HOME_MS,
  })
}

/**
 * Presses Outfit details and waits for what it opens. Today starts with the details closed, so
 * the notes are absent before the press. The notes are drawn a moment after it, and
 * `scrollIntoViewIfNeeded()` flings the page past them when it looks before they are there.
 */
export async function openOutfitDetails({
  screen,
  device,
  recurse,
}: TodayContext & { device: Device }) {
  const button = screen.getByTestId('today-outfit-details')
  const notes = screen.getByTestId('outfit-comfort-notes')
  await button.scrollIntoViewIfNeeded({ maxSwipes: 5 })
  await expect(notes).toHaveCount(0)
  await button.tap()
  await scrollDownTo(device, recurse, notes)
  await expect(notes).toBeVisible()
}

/** Presses Outfit details again and waits until what it opened is gone. */
export async function closeOutfitDetails(context: TodayContext) {
  const { screen } = context
  await scrollBackTo(context, 'today-outfit-details')
  await screen.getByTestId('today-outfit-details').tap()
  await expect(screen.getByTestId('outfit-comfort-notes')).toHaveCount(0)
}

/** Opens the forecast period list. It sits above the comfort notes, inside the details. */
export async function openPeriodPicker(context: TodayContext) {
  const { screen } = context
  await scrollBackTo(context, 'scenario-picker')
  await screen.getByTestId('scenario-picker').tap()
  await expect(screen.getByTestId('scenario-toggle-evening')).toBeVisible()
}

/** In the open list, this period is selected and the other one is not. */
export async function expectPeriod(screen: Screen, period: 'morning' | 'evening') {
  const other = period === 'morning' ? 'evening' : 'morning'
  await expect(screen.getByTestId(`scenario-toggle-${period}`)).toBeSelected()
  await expect(screen.getByTestId(`scenario-toggle-${other}`)).not.toBeSelected()
}
