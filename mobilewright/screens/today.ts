// Today: the outfit details and the forecast period picker inside them.
// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
import type { Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import { SIGNED_IN_HOME_MS } from '../support/actions/navigation'

export type Period = 'morning' | 'midday' | 'evening'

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
 * the notes are absent before the press.
 */
export async function openOutfitDetails(screen: Screen) {
  const button = screen.getByTestId('today-outfit-details')
  const notes = screen.getByTestId('outfit-comfort-notes')
  await button.scrollIntoViewIfNeeded({ maxSwipes: 5 })
  await expect(notes).toHaveCount(0)
  await button.tap()
  await notes.scrollIntoViewIfNeeded({ maxSwipes: 8 })
  await expect(notes).toBeVisible()
}

/** Presses Outfit details again and waits until what it opened is gone. */
export async function closeOutfitDetails(screen: Screen) {
  const button = screen.getByTestId('today-outfit-details')
  await button.scrollIntoViewIfNeeded({ direction: 'down', maxSwipes: 8 })
  await button.tap()
  await expect(screen.getByTestId('outfit-comfort-notes')).toHaveCount(0)
}

/** Opens the forecast period list. It sits above the comfort notes, inside the details. */
export async function openPeriodPicker(screen: Screen) {
  const picker = screen.getByTestId('scenario-picker')
  await picker.scrollIntoViewIfNeeded({ direction: 'down', maxSwipes: 8 })
  await picker.tap()
  await expect(screen.getByTestId('scenario-toggle-evening')).toBeVisible()
}

/** In the open list, this period is selected and the other one is not. */
export async function expectPeriod(screen: Screen, period: 'morning' | 'evening') {
  const other = period === 'morning' ? 'evening' : 'morning'
  await expect(screen.getByTestId(`scenario-toggle-${period}`)).toBeSelected()
  await expect(screen.getByTestId(`scenario-toggle-${other}`)).not.toBeSelected()
}
