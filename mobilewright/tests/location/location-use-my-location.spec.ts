// Learning path Step 134: Permissions, location, photos and links on a real phone screen.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-134-permissions-location-photos-and-links-on-a-real-phone-screen
import {
  USE_MY_LOCATION_DEVICE,
  useMyLocationWeatherDoubleCause,
} from '../../../scripts/lib/mobile-e2e-flow-state.mjs'
import { expectPrimaryPlace, openPlaces, savePlace } from '../../screens/locations'
import { openApp, openTab } from '../../support/actions/navigation'
import { expect, log, test } from '../../support/merged-fixtures'
import { answerPermission, expectAfterPosition } from '../../support/os/system-screens'
import { weatherDouble } from '../../support/weather-double'

test(
  'a member refuses the location question, then allows it and saves the city nearby',
  {
    tag: '@P1',
    annotation: [
      { type: 'replaces', description: 'maestro/location-use-my-location.yaml' },
      { type: 'evidence', description: 'location-use-my-location-saved' },
    ],
  },
  async ({
    screen,
    device,
    bundleId,
    platform,
    recurse,
    backend,
    member,
    signIn,
    phone,
    apiRequest,
    saveScreenshot,
  }) => {
    const id = (name: string) => screen.getByTestId(name)
    const double = weatherDouble(apiRequest)
    const savedPlaces = () =>
      backend.withPrisma((prisma) =>
        prisma.savedLocation.findMany({
          where: { user_id: member.userId },
          select: { label: true, city: true, region: true, is_primary: true },
        })
      )
    // The member starts with Chicago saved, and saving it again would change nothing.
    await backend.withPrisma((prisma) =>
      prisma.savedLocation.deleteMany({ where: { user_id: member.userId } })
    )
    await signIn()
    await openPlaces(screen)
    const useMyLocation = id('locations-use-my-location')
    const before = await double.counts()

    await log.step('Refuse: the app explains it and still offers the search')
    await expect(id('location-error')).not.toBeVisible()
    await answerPermission({ screen, phone }, /location/i, 'deny', () =>
      useMyLocation.tap()
    )
    await expect(id('location-error')).toHaveText(
      'Location access is off. Search for your city instead.'
    )
    await expect(id('locations-search-input')).toBeVisible()
    await expect(id('location-search-option-0')).not.toBeVisible()
    expect(
      (await double.counts()).geocoding,
      'lookups after the refusal, none added'
    ).toBe(before.geocoding)

    await log.step('Allow: the city near the phone is offered')
    await phone.setLocation(USE_MY_LOCATION_DEVICE)
    if (platform === 'ios') {
      // iOS asks once. After a refusal the member allows it in Settings and opens the app again.
      await phone.allowLocationInSettings(bundleId!)
      await device.terminateApp(bundleId!)
      await openApp(screen, device, bundleId!)
      await openTab(screen, 'settings')
      await openPlaces(screen)
      await useMyLocation.tap()
    } else {
      await answerPermission({ screen, phone }, /location/i, 'allow', () =>
        useMyLocation.tap()
      )
    }
    await expectAfterPosition({ screen, phone }, id('location-search-option-0'))
    await expect(id('location-error')).not.toBeVisible()
    await savePlace(
      { screen, recurse, phone, platform: platform! },
      {
        place: /^Chicago, Illinois/,
        city: 'Chicago',
        name: 'Home',
      }
    )
    await expectPrimaryPlace(screen, { name: 'Home', address: /^Chicago, / })
    saveScreenshot(
      'location-use-my-location-saved',
      await screen.screenshot({ format: 'png' })
    )
    expect(await savedPlaces()).toEqual([
      { label: 'Home', city: 'Chicago', region: 'Illinois', is_primary: true },
    ])

    await log.step('Only a rounded position left the phone')
    expect(
      useMyLocationWeatherDoubleCause({ before, requests: await double.requests() })
    ).toBeUndefined()
  }
)
