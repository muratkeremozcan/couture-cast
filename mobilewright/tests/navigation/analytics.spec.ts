// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
import { openProfileTopic } from '../../screens/profile'
import { expectTitle } from '../../screens/tabs'
import {
  expectPeriod,
  openOutfitDetails,
  openPeriodPicker,
  openToday,
} from '../../screens/today'
import { scrollDownTo } from '../../support/actions/scroll'
import { expect, log, test } from '../../support/merged-fixtures'

test(
  'the forecast period changes and a recorded analytics event is shown',
  {
    tag: '@P2',
    annotation: [
      { type: 'replaces', description: 'maestro/analytics.yaml' },
      { type: 'evidence', description: 'mobile-analytics-alert' },
    ],
  },
  async ({ screen, device, recurse, signIn, saveScreenshot }) => {
    await signIn()

    await log.step('Choose the evening forecast period on Today')
    await openToday(screen)
    await openOutfitDetails({ screen, device, recurse })
    await openPeriodPicker({ screen, recurse })
    const chosen = screen.getByTestId('scenario-picker')
    await expect(chosen.getByText('Before school')).toBeVisible()
    await expectPeriod(screen, 'morning')
    await screen.getByTestId('scenario-toggle-evening').tap()
    await expectPeriod(screen, 'evening')
    await expect(chosen.getByText('Going out')).toBeVisible()

    await log.step('Record a weather alert event on the Account screen')
    await openProfileTopic(screen, 'account')
    await expectTitle(screen, 'Account')
    const record = screen.getByText('Record weather alert analytics', { exact: true })
    const event = screen.getByTestId('mobile-analytics-event-alert_received')
    await scrollDownTo(device, recurse, record)
    const panel = screen.getByTestId('mobile-analytics-diagnostics')
    await expect(panel.getByText('Mobile analytics diagnostics')).toBeVisible()
    await expect(event).toHaveCount(0)
    await record.tap()
    await expect(event, 'the alert event is recorded').toHaveCount(1)
    await event.scrollIntoViewIfNeeded({ maxSwipes: 5 })
    await expect(event).toHaveText('Analytics event: alert_received')
    saveScreenshot('mobile-analytics-alert', await screen.screenshot({ format: 'png' }))
  }
)
