// Learning path Step 139: Navigation, Today and localization specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-139-navigation-today-and-localization-specs
import { openOutfitDetails, openToday } from '../../screens/today'
import { expect, log, test } from '../../support/merged-fixtures'

test(
  'Today keeps the live details closed until Outfit details is pressed',
  {
    tag: '@P0',
    annotation: [
      { type: 'replaces', description: 'maestro/hero-experience.yaml' },
      { type: 'evidence', description: 'hero-outfit-details' },
    ],
  },
  async ({ screen, device, recurse, signIn, saveScreenshot }) => {
    await signIn()

    await log.step('Open Today and press Outfit details')
    await openToday(screen)
    const notes = screen.getByTestId('outfit-comfort-notes')
    await expect(screen.getByTestId('today-outfit-details')).toBeVisible()
    await expect(notes).toHaveCount(0)
    await openOutfitDetails({ screen, device, recurse })
    await expect(notes).toBeVisible()
    saveScreenshot('hero-outfit-details', await screen.screenshot({ format: 'png' }))
  }
)
