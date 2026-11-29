// Learning path Step 72: Calm Community with an empty state.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-72-calm-community-with-an-empty-state
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-94-swipe-through-community-photos
import { expect, type Page, type Response } from '@playwright/test'
import type { CommunityFeedMode } from '@couture/api-client/contracts/http'

export async function openCommunityClimate(page: Page) {
  await page.getByTestId('community-climate-filter').click()
  return page.getByTestId('community-climate-sheet')
}

export async function selectCommunityClimate(page: Page, mode: CommunityFeedMode) {
  const sheet = await openCommunityClimate(page)
  await sheet.getByTestId(`community-filter-${mode}`).click()
}

export async function enterCommunitySpotlight(page: Page) {
  await page.getByTestId('community-spotlight-entry').click()
  const spotlight = page.getByTestId('community-spotlight-surface')
  await expect(spotlight).toBeVisible()
  return spotlight
}

/** Walk the visible Latest controls to an exact fixture, within the caller's depth. */
export async function selectLatestCommunityPost(
  page: Page,
  postId: string,
  direction: 'next' | 'previous' = 'next',
  maxSteps = 12
) {
  const navigator = page.getByTestId('community-feed-photo-browser')
  const active = navigator
    .getByRole('article')
    .and(navigator.getByTestId(/^lookbook-card-/))
  const stepControl = navigator.getByTestId(`community-feed-${direction}`)
  const target = navigator.getByTestId(`lookbook-card-${postId}`)
  const deadline = Date.now() + 20_000
  const remaining = () => Math.max(1, deadline - Date.now())
  await expect(active).toHaveCount(1, { timeout: remaining() })
  for (let step = 0; step < maxSteps && !(await target.count()); step += 1) {
    const id = await active.evaluate((card) => card.id, undefined, {
      timeout: remaining(),
    })
    await expect(stepControl, `${direction} can reach ${postId} from ${id}`).toBeEnabled({
      timeout: remaining(),
    })
    await stepControl.click({ timeout: remaining() })
    await expect(active, `${direction} moves past ${id}`).not.toHaveAttribute('id', id, {
      timeout: remaining(),
    })
    await expect(active).toHaveCount(1, { timeout: remaining() })
  }
  await expect(target, `Latest selected the exact fixture ${postId}`).toBeVisible({
    timeout: remaining(),
  })
  return target
}

export async function revealBufferedCommunityPost(page: Page, postId: string) {
  const insert = page.getByTestId('community-new-looks-pill')
  // Concurrent tests can publish before this fixture. Match the accepted resolution by ID.
  let resolved = false
  const onResponse = (response: Response) => {
    const request = response.request()
    if (
      !response.ok() ||
      !new URL(request.url()).pathname.endsWith('/community/targets/resolve')
    )
      return
    const body = request.postDataJSON() as { targets?: { postId: string }[] }
    if (body.targets?.some((target) => target.postId === postId)) resolved = true
  }
  page.on('response', onResponse)
  try {
    await expect(async () => {
      if (!resolved && (await insert.isVisible()) && (await insert.isEnabled())) {
        await insert.focus()
        await page.keyboard.press('Enter')
      }
      expect(resolved, `Show new looks resolved ${postId}`).toBe(true)
    }).toPass({ timeout: 20_000 })
  } finally {
    page.off('response', onResponse)
  }
  return selectLatestCommunityPost(page, postId, 'previous')
}
