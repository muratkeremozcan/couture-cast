// Learning path Step 72: Calm Community with an empty state.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-72-calm-community-with-an-empty-state
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-94-swipe-through-community-photos
import { expect, type Page, type Request, type Response } from '@playwright/test'
import {
  resolveCommunityTargetsInputSchema,
  resolveCommunityTargetsResponseSchema,
  type CommunityFeedMode,
} from '@couture/api-client/contracts/http'
import { isPublishedCommunityPhoto } from '@couture/utils'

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
  const navigator = page.getByTestId('community-feed-photo-browser')
  const active = navigator
    .getByRole('article')
    .and(navigator.getByTestId(/^lookbook-card-/))
  const target = navigator.getByTestId(`lookbook-card-${postId}`)
  expect(
    await target.count(),
    'the buffered fixture is not mounted before the reveal'
  ).toBe(0)

  // Concurrent tests can publish before this fixture. Track published posts accepted after
  // deliberate activation, then wait for the browser to select the first inserted row.
  const accepted = new Set<string>()
  const pending = new Set<Request>()
  let activated = false
  const onRequest = (request: Request) => {
    if (
      !activated ||
      request.method() !== 'POST' ||
      !new URL(request.url()).pathname.endsWith('/community/targets/resolve')
    )
      return
    const body = resolveCommunityTargetsInputSchema.safeParse(request.postDataJSON())
    if (body.success && body.data.targets.every((target) => target.key === target.postId))
      pending.add(request)
  }
  const onResponse = async (response: Response) => {
    if (!pending.delete(response.request()) || !response.ok()) return
    const parsed = resolveCommunityTargetsResponseSchema.safeParse(
      await response.json().catch(() => null)
    )
    if (!parsed.success) return
    for (const target of parsed.data.data.targets)
      if (
        target.status === 'available' &&
        target.key === target.post.id &&
        isPublishedCommunityPhoto(target.post)
      )
        accepted.add(`lookbook-card-${target.post.id}`)
  }
  page.on('request', onRequest)
  page.on('response', onResponse)
  try {
    await expect(async () => {
      const acceptedTarget = accepted.has(`lookbook-card-${postId}`)
      if (!acceptedTarget && (await insert.isVisible()) && (await insert.isEnabled())) {
        await insert.focus()
        activated = true
        await page.keyboard.press('Enter')
      }
      expect(
        accepted.has(`lookbook-card-${postId}`),
        `Show new looks resolved ${postId}`
      ).toBe(true)
      const mounted = await active.evaluateAll((cards) => cards.map((card) => card.id))
      expect(mounted).toHaveLength(1)
      expect(accepted.has(mounted[0]!), 'Latest shows an accepted insertion').toBe(true)
      expect(await navigator.getByTestId('community-feed-previous').isDisabled()).toBe(
        true
      )
    }).toPass({ timeout: 20_000 })
  } finally {
    page.off('request', onRequest)
    page.off('response', onResponse)
  }
  return selectLatestCommunityPost(page, postId)
}
