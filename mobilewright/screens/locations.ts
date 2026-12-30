import type { Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import { recurse } from '@seontechnologies/playwright-utils/recurse'
import { isAbove } from '../support/actions/position'

/** From Profile: opens Locations. */
export async function openPlaces(screen: Screen) {
  const id = (name: string) => screen.getByTestId(name)
  await expect(id('settings-screen')).toBeVisible()
  await id('profile-places-row').scrollIntoViewIfNeeded({ maxSwipes: 5 })
  await id('profile-places-row').tap()
  await expect(id('locations-use-my-location')).toBeVisible()
}

/** Picks the first place on offer, names it, and saves it. */
export async function savePlace(
  screen: Screen,
  platform: string,
  { place, city, name }: { place: RegExp; city: string; name: string }
) {
  const id = (testId: string) => screen.getByTestId(testId)
  const option = id('location-search-option-0')
  await expect(option).toBeVisible()
  await expect(option).toHaveText(place)
  await expect(id('location-label-input')).not.toBeVisible()
  await option.tap()

  // Picking a place fills in its city as the name.
  const field = id('location-label-input')
  await field.scrollIntoViewIfNeeded({ maxSwipes: 4 })
  const expectName = (value: string) =>
    platform === 'ios'
      ? expect(field).toHaveValue(value)
      : expect(field).toHaveText(value)
  await expectName(city)
  await field.fill(name)
  await expectName(name)
  const save = id('location-save-button')
  // The simulator types through a hardware keyboard, so iOS shows none.
  const hasKeyboard = platform !== 'ios'
  if (hasKeyboard)
    await recurse(
      () => screen.keyboard.isVisible(),
      (open) => open,
      { timeout: 10_000, interval: 250, error: 'The keyboard did not open' }
    )
  // The element tree does not know about the keyboard, so it cannot tell when to scroll.
  const covered = await save.boundingBox()
  await screen.swipe('up')
  // The form needs room to scroll the button out from under the keyboard. Without room, the swipe
  // closes the keyboard and the button stays where it was.
  if (hasKeyboard)
    await recurse(
      () => save.boundingBox(),
      ({ y }) => y < covered.y,
      {
        timeout: 5_000,
        interval: 250,
        error: 'The form did not scroll while the keyboard was open',
      }
    )
  await save.tap()
}

/** On Locations: the first saved place is the primary one, with this name above this address. */
export async function expectPrimaryPlace(
  screen: Screen,
  { name, address }: { name: string; address: RegExp }
) {
  const id = (testId: string) => screen.getByTestId(testId)
  await expect(id('location-primary-badge-0')).toBeVisible({ timeout: 20_000 })
  await expect(id('location-label-0')).toHaveText(name)
  const row = id('location-item-0').getByText(address)
  await expect(row).toBeVisible()
  expect(
    await isAbove(id('location-label-0'), row),
    'the name is above the address'
  ).toBe(true)
}
