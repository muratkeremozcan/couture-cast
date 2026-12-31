// Learning path Step 137: Pictures of the smallest phone.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-137-pictures-of-the-smallest-phone
import type { Locator, Screen } from '@mobilewright/core'
import { chooseLocale } from '../../support/actions/locale'
import { openTab } from '../../support/actions/navigation'
import { isAbove } from '../../support/actions/position'
import type { Recurse } from '../../support/actions/text'
import { expect, log, test } from '../../support/visual/fixtures'

const replaces = {
  type: 'replaces',
  description: 'maestro/shell-visual-snapshots.yaml',
}
const evidence = (description: string) => ({ type: 'evidence', description })

/** The five tabs, each with its title and the content that says it has loaded. */
const TABS = [
  { tab: 'home', title: 'Today', name: 'home' },
  { tab: 'wardrobe', title: 'Closet', name: 'wardrobe', loaded: 'closet-insights-link' },
  { tab: 'looks', title: 'Looks', name: 'looks', loaded: 'looks-saved-grid' },
  {
    tab: 'community',
    title: 'Community',
    name: 'community',
    loaded: 'community-feed-empty',
  },
  { tab: 'settings', title: 'Profile', name: 'profile', loaded: 'profile-sign-out' },
]

/**
 * Scrolls until the whole element shows above the tab bar. The element tree cuts an element off where
 * the page ends, a pixel above the bar, so one that reaches that far is not all there.
 */
const scrollAboveTabs = (screen: Screen, recurse: Recurse, element: Locator) =>
  recurse(
    async () => {
      if (await element.isVisible()) {
        const { y, height } = await element.boundingBox()
        const bar = await screen.getByTestId('tab-settings').boundingBox()
        if (y + height < bar.y - 1) return true
      }
      await screen.swipe('up')
      return false
    },
    (above) => above,
    {
      timeout: 20_000,
      interval: 250,
      log: 'Scrolling the element above the tab bar',
      error: 'The element does not scroll above the tab bar',
    }
  )

test(
  'a member sees the same shell in light and dark, and Today with every kind of closet',
  {
    tag: '@P1',
    annotation: [
      replaces,
      evidence('outfit-figure-saved'),
      evidence('outfit-figure-ideas'),
      evidence('outfit-figure-sample'),
    ],
  },
  async ({ screen, recurse, signIn, look, pictures, saveScreenshot }) => {
    const id = (name: string) => screen.getByTestId(name)
    const saveFigure = async (name: string) => {
      await id('outfit-figure').scrollIntoViewIfNeeded()
      await expect(id('outfit-figure')).toBeVisible()
      saveScreenshot(name, await screen.screenshot({ format: 'png' }))
    }
    const takeTabs = async (scheme: 'light' | 'dark') => {
      for (const { tab, title, name, loaded } of TABS) {
        await id(`tab-${tab}`).tap()
        await expect(id('app-top-bar-title')).toHaveText(title)
        await expect(id('screen-placeholder')).not.toBeVisible()
        if (loaded) await expect(id(loaded)).toBeVisible()
        else {
          await expect(id('today-primary-action')).toBeVisible()
          await expect(id('weather-header')).toBeVisible()
          await expect(id('today-outfit-photo-0')).toBeVisible()
          await expect(id('today-outfit-catalog-1')).toBeVisible()
          await expect(id('hourly-forecast-ribbon')).not.toBeVisible()
        }
        if (tab === 'wardrobe')
          await expect(id('closet-insights-link')).toHaveText(
            'You wore 0% of your closet in the last 30 days'
          )
        await pictures.take(`${scheme}-${name}`)
      }
    }
    /** Today reads its outfit again when the member comes back to it from another tab. */
    const returnToToday = async (variant: 'missing' | 'empty') => {
      await openTab(screen, 'settings')
      await look.setToday(variant)
      await id('tab-home').tap()
    }
    const expectOutfitWithoutPhoto = async () => {
      for (const slot of [0, 1, 2])
        await expect(id(`today-outfit-slot-${slot}`)).toBeVisible()
      await expect(id('today-outfit-photo-0')).not.toBeVisible()
      await expect(id('app-top-bar-title')).toHaveText('Today')
      await expect(id('screen-placeholder')).not.toBeVisible()
    }
    await signIn()

    await log.step('Every tab in light')
    await takeTabs('light')

    await log.step('Every tab in dark, once the open app follows the phone')
    await look.setTheme('dark')
    await takeTabs('dark')

    await log.step('The hourly forecast opens and closes')
    await id('tab-home').tap()
    await expect(id('hourly-forecast-ribbon')).not.toBeVisible()
    await id('weather-header').tap()
    await expect(id('hourly-forecast-ribbon')).toBeVisible()
    await id('weather-header').tap()
    await expect(id('hourly-forecast-ribbon')).not.toBeVisible()

    await log.step('Today without the photo of the top')
    await look.setTheme('light')
    await returnToToday('missing')
    await expect(id('today-primary-action')).toBeVisible()
    await look.photoWasRequested()
    await expect(id('outfit-figure')).toBeVisible()
    await expectOutfitWithoutPhoto()
    await pictures.take('light-home-missing-photo')

    await log.step('The member logs the outfit as worn and opens it')
    await expect(id('wear-log-view')).not.toBeVisible()
    await id('today-primary-action').tap()
    await id('wear-log-view').tap()
    await expect(id('saved-look-detail')).toBeVisible()
    await saveFigure('outfit-figure-saved')
    await id('app-top-bar-back').tap()

    await log.step('Looks draws its ideas on the figure')
    await openTab(screen, 'looks')
    await expect(id('member-lookbook')).not.toBeVisible()
    await id('looks-segment-ideas').tap()
    await expect(id('member-lookbook')).toBeVisible()
    await saveFigure('outfit-figure-ideas')

    await log.step('Today with an empty closet shows a sample that can be edited')
    await returnToToday('empty')
    const editSample = id('home-edit-sample')
    await expect(editSample).toBeVisible()
    await expect(id('member-sample-outfit')).toBeVisible()
    await expect(id('today-primary-action')).not.toBeVisible()
    await expectOutfitWithoutPhoto()
    await pictures.take('light-home-empty-closet')
    await expect(id('outfit-figure')).not.toBeVisible()
    await editSample.tap()
    await saveFigure('outfit-figure-sample')
    await editSample.scrollIntoViewIfNeeded({ direction: 'down' })
    await editSample.tap()
    await scrollAboveTabs(screen, recurse, id('home-add-garment'))
    await id('weather-header').scrollIntoViewIfNeeded({ direction: 'down' })
    await expect(id('weather-header')).toBeVisible()

    await log.step('Compare the twelve pictures')
    await pictures.expectBaselines()
  }
)

test(
  'a German member with the largest text reaches every control on the narrowest screen',
  {
    tag: '@P1',
    annotation: [
      replaces,
      evidence('community-de-large-header'),
      evidence('community-de-large-filter'),
      ...['light', 'dark'].flatMap((scheme) =>
        ['closet', 'profile', 'profile-end', 'style', 'looks', 'sample-week'].map(
          (name) => evidence(`${scheme}-${name}-de-large`)
        )
      ),
    ],
  },
  async ({
    screen,
    device,
    bundleId,
    recurse,
    signIn,
    look,
    pictures,
    saveScreenshot,
  }) => {
    const id = (name: string) => screen.getByTestId(name)
    const title = id('app-top-bar-title')
    const save = async (name: string) =>
      saveScreenshot(name, await screen.screenshot({ format: 'png' }))
    await signIn()
    await openTab(screen, 'settings')
    await chooseLocale(screen, 'de-DE')

    await log.step('The member leaves the app, picks the largest text and comes back')
    // Android tells an app its new text size when the app returns to the front.
    await screen.pressButton('HOME')
    await expect(id('settings-screen')).not.toBeVisible()
    await look.setEnlargedText(true)
    await device.launchApp(bundleId!)
    await expect(id('settings-screen')).toBeVisible()

    await log.step('Community: the header fits and the filter closes with a choice')
    await openTab(screen, 'community')
    await expect(title).toHaveText('Community')
    await expect(id('community-new-post-button')).toBeVisible()
    await expect(id('community-new-post-label')).toHaveText('Posten')
    await save('community-de-large-header')
    await id('community-climate-filter').tap()
    await expect(id('community-climate-sheet')).toBeVisible()
    await expect(screen.getByText('Outfits filtern')).toBeVisible()
    await save('community-de-large-filter')
    const warmAndDry = id('community-filter-chip-warm_dry')
    await warmAndDry.scrollIntoViewIfNeeded()
    await warmAndDry.tap()
    await expect(id('community-climate-sheet')).not.toBeVisible()

    for (const scheme of ['light', 'dark'] as const) {
      await look.setTheme(scheme)

      await log.step(`Closet and Profile in ${scheme}`)
      await openTab(screen, 'wardrobe')
      await expect(title).toHaveText('Schrank')
      await pictures.expectTheme(scheme)
      await expect(id('closet-category-all')).toBeVisible()
      await expect(id('garment-capture-open')).toBeVisible()
      await expect(id('closet-more-menu')).toBeVisible()
      await save(`${scheme}-closet-de-large`)
      await openTab(screen, 'settings')
      await expect(title).toHaveText('Profil')
      await id('profile-account-row').scrollIntoViewIfNeeded({ direction: 'down' })
      await save(`${scheme}-profile-de-large`)
      await scrollAboveTabs(screen, recurse, id('profile-sign-out'))
      await expect(id('profile-about-row')).toBeVisible()
      await expect(screen.getByText('Abmelden')).toBeVisible()
      await save(`${scheme}-profile-end-de-large`)

      await log.step(`Style in ${scheme}`)
      await id('profile-style-row').scrollIntoViewIfNeeded({ direction: 'down' })
      await id('profile-style-row').tap()
      await expect(id('settings-style-screen')).toBeVisible()
      await expect(title).toHaveText('Stil')
      await expect(id('style-row-setup')).toBeVisible()
      await save(`${scheme}-style-de-large`)
      await id('app-top-bar-back').tap()
      await expect(id('settings-screen')).toBeVisible()

      await log.step(`Looks and the week of samples in ${scheme}`)
      await openTab(screen, 'looks')
      // Looks keeps its scroll position from the pass in light.
      await id('looks-segment-saved').scrollIntoViewIfNeeded({ direction: 'down' })
      const [saved, ideas, plan] = ['saved', 'ideas', 'plan'].map((name) =>
        id(`looks-segment-${name}`)
      ) as [Locator, Locator, Locator]
      await expect(plan).toBeVisible()
      expect(await isAbove(saved, ideas), 'Saved is above Ideas').toBe(true)
      expect(await isAbove(ideas, plan), 'Ideas is above Plan').toBe(true)
      await plan.tap()
      await expect(id('plan-free-preview')).toBeVisible()
      await expect(
        screen.getByText(
          'Mit Premium kannst du deine Outfits für die ganze Woche planen.'
        )
      ).toBeVisible()
      await expect(id('plan-upgrade')).toBeVisible()
      await save(`${scheme}-looks-de-large`)
      for (const name of ['Winterstrick', 'Wolle in der Stadt'])
        await scrollAboveTabs(screen, recurse, screen.getByText(name))
      await save(`${scheme}-sample-week-de-large`)
    }
  }
)
