// Learning path Step 143: Spotlight, sponsor and shopping specs.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-143-spotlight-sponsor-and-shopping-specs
import type { Device, Locator, Screen } from '@mobilewright/core'
import { expect } from '@mobilewright/test'
import { scrollInTab } from '../support/actions/scroll'
import type { Recurse } from '../support/actions/text'
import { allClimates } from './community'

export interface SpotlightContext {
  screen: Screen
  device: Device
  recurse: Recurse
}

export async function scrollToHomeTeaser(
  context: SpotlightContext,
  targetTestId = 'home-spotlight-teaser-link'
) {
  const { screen } = context
  await scrollInTab(
    context,
    screen.getByTestId('hero-experience-scrollview'),
    screen.getByTestId(targetTestId),
    {
      align: targetTestId.startsWith('home-spotlight-teaser-focus-requested-')
        ? 'marker'
        : 'visible',
    }
  )
}

export async function openSpotlight(screen: Screen) {
  await allClimates(screen)
  await screen.getByTestId('community-spotlight-entry').tap()
  await expect(screen.getByTestId('community-spotlight-back')).toBeVisible()
  await expect(
    screen.getByTestId('community-spotlight-item-seed-spotlight-1')
  ).toBeVisible({ timeout: 20_000 })
  await expect(
    screen.getByTestId('community-card-image-loaded-seed-spotlight-1')
  ).toBeVisible({ timeout: 20_000 })
}

export async function scrollToSpotlightElement(
  context: SpotlightContext,
  element: Locator,
  options?: { timeout?: number; center?: boolean }
) {
  await scrollInTab(context, context.screen.getByTestId('community-feed-list'), element, {
    timeout: options?.timeout,
    align: options?.center ? 'center' : 'visible',
  })
}

export async function openSpotlightDetail(context: SpotlightContext, postId: string) {
  const { screen } = context
  const title = screen.getByTestId(`community-card-title-${postId}`)
  await scrollToSpotlightElement(context, title)
  await title.tap()
  await expect(screen.getByTestId('community-spotlight-detail-rank')).toBeVisible({
    timeout: 10_000,
  })
}

export async function closeSpotlightDetail(screen: Screen) {
  await screen.getByTestId('app-top-bar-back').tap()
  await expect(screen.getByTestId('community-spotlight-detail-rank')).not.toBeVisible({
    timeout: 10_000,
  })
  await expect(screen.getByTestId('community-feed-list')).toBeVisible()
}

export async function loadMoreSpotlight(context: SpotlightContext) {
  const more = context.screen.getByTestId('community-spotlight-view-more')
  await scrollToSpotlightElement(context, more, { timeout: 60_000 })
  await expect(more).toBeVisible()
  await expect(more).toBeEnabled()
  await more.tap()
}
