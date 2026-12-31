// Learning path Step 56: Guest wardrobe and outfit preview.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-56-guest-wardrobe-and-outfit-preview
// Learning path Step 133: Real sign-in and first launch.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-133-real-sign-in-and-first-launch
import {
  chooseComfort,
  openComfort,
  openPreviewGate,
  openSaveSheet,
  passAgeGate,
  submitBirthdate,
} from '../../screens/guest-preview'
import { expectSignedOutHome, openApp } from '../../support/actions/navigation'
import { scrollDownTo } from '../../support/actions/scroll'
import { fieldText } from '../../support/actions/text'
import { expect, log, test } from '../../support/merged-fixtures'

const UNDERAGE_BIRTHDATE = '2016-06-01'

// The expected garments come from the shared sample policy, packages/utils/src/sample-wardrobe.
test(
  'a visitor without an account tries sample looks and finds them again',
  {
    tag: '@P1',
    annotation: [{ type: 'replaces', description: 'maestro/guest-preview.yaml' }],
  },
  async ({ screen, device, bundleId, platform: os, recurse, guest: _firstLaunch }) => {
    const platform = os ?? 'android'
    const context = { screen, recurse, platform }
    const id = (name: string) => screen.getByTestId(name)
    const garment = (name: string) => id(`guest-preview-garment-${name}`)

    await log.step('A signed-out Home shows no error and no member sample')
    await expect(id('home-signed-out-welcome')).toBeVisible()
    await expect(id('hero-retry')).toHaveCount(0)
    await expect(id('home-session-unavailable')).toHaveCount(0)
    await expect(id('member-sample-outfit')).toHaveCount(0)

    await log.step('The age gate refuses a child and empties the field')
    await openPreviewGate(screen)
    await expect(screen.getByText('Check your age')).toBeVisible()
    await expect(id('guest-preview-gate-error')).toHaveCount(0)
    await submitBirthdate(screen, UNDERAGE_BIRTHDATE)
    await expect(id('guest-preview-gate-error')).toHaveText('You must be 13 or older')
    await expect(id('guest-preview-outfit')).toHaveCount(0)
    // An empty field reports its label on Android and its placeholder on iOS.
    expect(await fieldText(id('guest-preview-birthdate'), platform)).toMatch(
      /^(?:(?:Birthdate \()?YYYY-MM-DD\)?)?$/
    )

    await log.step('An adult sees the default sample look')
    await passAgeGate(screen)
    await expect(id('guest-preview-label')).toHaveText('Sample looks and weather')
    await expect(id('guest-preview-look-name')).toHaveText('School day')
    await expect(garment('oxford-shirt')).toBeVisible()
    await expect(garment('fleece-zip')).toHaveCount(0)

    await log.step('Feeling cold changes the outfit')
    await openComfort(screen)
    await chooseComfort(context, 'thermal-cold')
    await garment('fleece-zip').scrollIntoViewIfNeeded({ direction: 'down' })
    await expect(garment('fleece-zip')).toBeVisible()
    await expect(garment('oxford-shirt')).toHaveCount(0)

    await log.step('Swap the shoes and keep them after cancelling a save')
    await garment('ankle-boots').scrollIntoViewIfNeeded()
    await expect(garment('white-sneakers')).toHaveCount(0)
    await id('guest-preview-swap-shoes').scrollIntoViewIfNeeded()
    await id('guest-preview-swap-shoes').tap()
    await expect(id('guest-preview-swap-option-white-sneakers')).toBeVisible()
    await id('guest-preview-swap-option-white-sneakers').tap()
    // A swipe while the sheet still closes would leave the shoes behind.
    await expect(id('guest-preview-swap-sheet')).toHaveCount(0)
    await garment('white-sneakers').scrollIntoViewIfNeeded()
    await expect(garment('white-sneakers')).toBeVisible()
    await expect(garment('ankle-boots')).toHaveCount(0)
    await openSaveSheet(context)
    await id('guest-preview-save-cancel').tap()
    await expect(id('guest-preview-save-sheet')).toHaveCount(0)
    await garment('white-sneakers').scrollIntoViewIfNeeded()
    await expect(garment('white-sneakers')).toBeVisible()

    await log.step('Undo brings the look shoes back')
    const undo = id('guest-preview-undo-swaps')
    await scrollDownTo(device, recurse, undo)
    await undo.tap()
    await expect(undo).toHaveCount(0)
    await garment('ankle-boots').scrollIntoViewIfNeeded({ direction: 'down' })
    await expect(garment('ankle-boots')).toBeVisible()
    await expect(garment('white-sneakers')).toHaveCount(0)

    await log.step('Rate one sample look')
    await id('guest-preview-nav-preferences').scrollIntoViewIfNeeded({
      direction: 'down',
    })
    await id('guest-preview-nav-preferences').tap()
    const progress = id('guest-preview-feedback-progress')
    await expect(progress).toHaveText('0 of 9 reviewed')
    await id('guest-preview-vote-like-city-wool').scrollIntoViewIfNeeded()
    await id('guest-preview-vote-like-city-wool').tap()
    await progress.scrollIntoViewIfNeeded({ direction: 'down' })
    await expect(progress).toHaveText('1 of 9 reviewed')

    // The app stores the open view too, so go back to the outfit before the relaunch.
    await id('guest-preview-nav-outfit').scrollIntoViewIfNeeded({ direction: 'down' })
    await id('guest-preview-nav-outfit').tap()
    await expect(garment('fleece-zip')).toBeVisible()

    await log.step('Relaunch: the preview resumes without the age gate')
    await device.terminateApp(bundleId!)
    await openApp(screen, device, bundleId!)
    await expectSignedOutHome(screen)
    await id('home-try-sample').tap()
    await expect(id('guest-preview-outfit')).toBeVisible({ timeout: 20_000 })
    await expect(id('guest-preview-gate')).toHaveCount(0)
    await expect(garment('fleece-zip')).toBeVisible()

    await log.step('Exit forgets the preview and returns to the welcome')
    await id('guest-preview-exit').scrollIntoViewIfNeeded()
    await id('guest-preview-exit').tap()
    await expect(id('home-signed-out-welcome')).toBeVisible()
    await expect(id('guest-preview-outfit')).toHaveCount(0)
    await openPreviewGate(screen)
  }
)
