// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
import type { Device, Screen } from '@mobilewright/core'
import {
  closeOutfitDetails,
  expectPeriod,
  openOutfitDetails,
  openPeriodPicker,
  openToday,
} from '../../screens/today'
import { expect, log, test } from '../../support/merged-fixtures'
import { openLink, type PhoneScreens } from '../../support/os/system-screens'
import type { Recurse } from '../../support/actions/text'

const widgetLink = (size: 'small' | 'medium', slot: 'am' | 'evening') =>
  `couturecast-story68:///?${new URLSearchParams({ source: 'widget', size, slot })}`
const MORNING = widgetLink('small', 'am')
const EVENING = widgetLink('medium', 'evening')

test.describe('Widget links', () => {
  test(
    'widget links select the morning and the evening period in turn',
    {
      tag: '@P1',
      annotation: [
        { type: 'replaces', description: 'maestro/widget-deep-link.yaml' },
        { type: 'evidence', description: 'widget-deep-link-morning' },
        { type: 'evidence', description: 'widget-deep-link-evening' },
      ],
    },
    async ({ screen, device, phone, recurse, signIn, saveScreenshot }) => {
      await signIn()
      await openToday(screen)

      await log.step('Today starts on the morning period')
      await openOutfitDetails({ screen, device, recurse })
      await openPeriodPicker({ screen, recurse })
      await expectPeriod(screen, 'morning')

      await log.step('The evening link moves the selection')
      await closeOutfitDetails({ screen, recurse })
      await follow({ screen, phone, recurse }, device, EVENING)
      await expectPeriod(screen, 'evening')
      saveScreenshot(
        'widget-deep-link-evening',
        await screen.screenshot({ format: 'png' })
      )

      await log.step('The morning link moves it back')
      await closeOutfitDetails({ screen, recurse })
      await follow({ screen, phone, recurse }, device, MORNING)
      await expectPeriod(screen, 'morning')
      saveScreenshot(
        'widget-deep-link-morning',
        await screen.screenshot({ format: 'png' })
      )
    }
  )

  test(
    'a widget link starts the closed app on the period it names',
    { tag: '@P1' },
    async ({ screen, device, phone, bundleId, signIn, recurse }) => {
      await signIn()
      await device.terminateApp(bundleId!)
      await recurse(
        async () => (await device.getForegroundApp()).bundleId,
        (front) => front !== bundleId,
        { timeout: 10_000, interval: 250, error: 'The app did not close' }
      )

      await log.step('An evening link starts the closed app')
      // The app starts on the morning period, so only the link explains the evening.
      await follow({ screen, phone, recurse }, device, EVENING)
      await expectPeriod(screen, 'evening')
      expect((await device.getForegroundApp()).bundleId).toBe(bundleId!)
    }
  )
})

/** Opens a widget link, and then Today's period list to read what the link selected. */
async function follow(
  context: PhoneScreens & { screen: Screen; recurse: Recurse },
  device: Device,
  url: string
) {
  const { screen, recurse } = context
  await openLink(context, device, url, screen.getByTestId('today-outfit-details'))
  await openOutfitDetails({ screen, device, recurse })
  await openPeriodPicker({ screen, recurse })
}
