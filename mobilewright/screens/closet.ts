import type { Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'

/** The closet shows the card of this garment. */
export async function expectInCloset(screen: Screen, garmentId: string | undefined) {
  const card = screen.getByTestId(`garment-card-${garmentId}`)
  // The list refreshes after a save. A swipe at a card that is not there yet only moves the closet.
  await expect(card).toHaveCount(1)
  await card.scrollIntoViewIfNeeded({ maxSwipes: 8 })
  await expect(card).toBeVisible()
}
