// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import { randomUUID } from 'node:crypto'
import { locationCaptureWeatherDoubleCause } from '../../../scripts/lib/mobile-e2e-flow-state.mjs'
import {
  SENTINEL_TEMPERATURE_C,
  sentinelPlace,
} from '../../../scripts/lib/weather-provider-double-data.mjs'
import { expectPrimaryPlace, openPlaces, savePlace } from '../../screens/locations'
import { openTab, SIGNED_IN_HOME_MS } from '../../support/actions/navigation'
import { fillFocused } from '../../support/actions/text'
import { expect, log, test } from '../../support/merged-fixtures'
import { weatherDouble } from '../../support/weather-double'

test(
  'a member without a place finds a city, and Today and Community follow its weather',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/location-capture.yaml' },
      { type: 'evidence', description: 'location-capture-hero' },
      { type: 'evidence', description: 'location-capture-settings' },
    ],
  },
  async ({
    screen,
    platform,
    recurse,
    phone,
    backend,
    member,
    signIn,
    apiRequest,
    saveScreenshot,
  }) => {
    const id = (name: string) => screen.getByTestId(name)
    const double = weatherDouble(apiRequest)
    // The double answers this name with a place of its own, so no other test has saved it. Its
    // temperature is far from the 68 degrees Today shows without a forecast.
    const nonce = randomUUID().replaceAll('-', '').slice(0, 10)
    const query = `Sentinel ${nonce}`
    const place = sentinelPlace(nonce)
    const temperature = `${Math.round((SENTINEL_TEMPERATURE_C * 9) / 5 + 32)}°F`
    await backend.withPrisma((prisma) =>
      prisma.savedLocation.deleteMany({ where: { user_id: member.userId } })
    )
    await signIn()
    const before = await double.counts()

    await log.step('Today asks for a city')
    await id('tab-home').tap()
    await expect(id('member-sample-outfit')).toBeVisible({ timeout: SIGNED_IN_HOME_MS })
    await expect(id('current-temperature')).not.toBeVisible()
    await id('home-set-city').scrollIntoViewIfNeeded({ maxSwipes: 4 })
    await id('home-set-city').tap()

    await log.step('Search for the city and save it')
    const search = id('locations-search-input')
    await expect(search).toBeVisible()
    // Android raises its keyboard with the focus, and a touch before that can land on a key.
    if (platform === 'android') await expect(search).toBeFocused()
    await fillFocused(search, query)
    await savePlace(
      { screen, recurse, phone, platform: platform! },
      {
        place: new RegExp(`^${place.name}, ${place.state}`),
        city: place.name,
        name: 'Home',
      }
    )

    await log.step('Today shows an outfit for the forecast of that place')
    await expect(id('outfit-recommendation-card')).toBeVisible({
      timeout: SIGNED_IN_HOME_MS,
    })
    await expect(id('member-sample-outfit')).not.toBeVisible()
    await expect(id('current-temperature')).toHaveText(temperature)
    saveScreenshot('location-capture-hero', await screen.screenshot({ format: 'png' }))

    await log.step('Community names the climate of that place')
    await openTab(screen, 'community')
    const filter = id('community-climate-filter')
    const filterNamed = (name: string) => filter.and(screen.getByRole('button', { name }))
    const choose = async (mode: 'all' | 'auto') => {
      await filter.tap()
      await id(`community-filter-chip-${mode}`).tap()
      await expect(id('community-climate-sheet')).not.toBeVisible()
    }
    await choose('all')
    await expect(filterNamed('All climates')).toBeVisible()
    await choose('auto')
    await expect(filterNamed('Your climate: Temperate and dry')).toBeVisible({
      timeout: 20_000,
    })
    await expect(id('community-band-unresolved')).not.toBeVisible()

    await log.step('Profile lists the place as the primary one')
    await openTab(screen, 'settings')
    await openPlaces(screen)
    await expectPrimaryPlace(screen, {
      name: 'Home',
      address: new RegExp(`^${place.name}, ${place.state}, `),
    })
    saveScreenshot(
      'location-capture-settings',
      await screen.screenshot({ format: 'png' })
    )

    await log.step('The provider got this search and a forecast request for this place')
    expect(
      locationCaptureWeatherDoubleCause({
        before,
        requests: await double.requests(),
        query,
        place,
      })
    ).toBeUndefined()
  }
)
