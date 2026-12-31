import type { Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import { isAbove } from '../support/actions/position'
import { scrollAboveKeyboard } from '../support/actions/scroll'
import { fillFocused, type ScreenContext } from '../support/actions/text'
import type { Phone } from '../support/os/phone'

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
  context: ScreenContext & { phone: Phone },
  { place, city, name }: { place: RegExp; city: string; name: string }
) {
  const { screen, platform } = context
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
  // The search field above has the focus until now.
  await fillFocused(field, name)
  await expectName(name)
  const save = id('location-save-button')
  await scrollAboveKeyboard(context, id('locations-screen'), save)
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
