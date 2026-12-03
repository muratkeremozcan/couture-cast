// Learning path Step 120: Count plural forms in every locale.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-120-count-plural-forms-in-every-locale
// Learning path Step 43: Realtime engagement and push notifications.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-43-realtime-engagement-and-push-notifications
// Story 6.5 (PR #157 review P2): new looks buffered under one feed filter never land in
// another. A filter change drops the buffer and retires an insertion already under way;
// target resolution itself stays filter-agnostic.
import { selectCommunityClimate } from '../../test-utils/community-ui'
import { CommunitySyncState } from '@couture/api-client'
import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useMswHandlers } from '../../test-utils/msw/runtime'
import {
  FEED_PATH,
  feed,
  item,
  renderGrid,
  setupCommunityGridClock,
  signIn,
} from '../../test-utils/community-lookbook-grid'

vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }))
setupCommunityGridClock()
const scroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
beforeEach(() => {
  window.sessionStorage.clear()
  signIn()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  })
})
afterEach(() => {
  if (scroll) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scroll)
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
})

const reactions = {
  counts: { applause: 0, love: 0, inspiration: 0 },
  total: 0,
  revision: 0,
  generation: 0,
  viewerReaction: null,
}
const look = (id: string) => ({ ...item({ id }), reactions })

/** A cold_dry feed with a changing latest look, and a warm_wet feed beside it. */
function useTwoFilterFeeds() {
  const syncs: CommunitySyncState[] = []
  vi.spyOn(CommunitySyncState.prototype, 'start').mockImplementation(function (
    this: CommunitySyncState
  ) {
    syncs.push(this)
  })
  const state = {
    published: [] as string[],
    unavailable: new Set<string>(),
    resolveHeld: undefined as Promise<void> | undefined,
  }
  useMswHandlers(
    http.get(FEED_PATH, ({ request }) => {
      const warm = new URL(request.url).searchParams.get('mode') === 'warm_wet'
      const items = warm
        ? [look('post-warm')]
        : [look('post-cold'), ...state.published.slice(-1).map(look)]
      return HttpResponse.json({
        data: feed({ items, mode: warm ? 'warm_wet' : 'cold_dry' }),
      })
    }),
    http.get('/api/v1/community/events', () =>
      HttpResponse.json({
        data: {
          events: state.published.map((postId, index) => ({
            version: 1,
            kind: 'post.published',
            postId,
            communityRevision: String(index + 1),
          })),
          nextCursor: 'scope',
          hasMore: false,
          resyncRequired: false,
        },
      })
    ),
    // Resolution answers for any public post, whatever filter is selected.
    http.post('/api/v1/community/targets/resolve', async ({ request }) => {
      const { targets } = (await request.json()) as {
        targets: { key: string; postId: string }[]
      }
      if (targets.some((target) => target.postId === 'post-cold-new'))
        await state.resolveHeld
      return HttpResponse.json({
        data: {
          targets: targets.map((target) =>
            state.unavailable.has(target.postId)
              ? { key: target.key, status: 'unavailable' }
              : {
                  key: target.key,
                  status: 'available',
                  communityRevision: '1',
                  post: look(target.postId),
                  comment: null,
                  parent: null,
                  pageCursor: null,
                  parentPageCursor: null,
                  threadPosition: null,
                }
          ),
        },
      })
    })
  )
  return { syncs, state }
}

/** Opens cold_dry, then lets a catch-up buffer the newly published look. */
async function bufferColdLook(feeds: ReturnType<typeof useTwoFilterFeeds>) {
  const user = userEvent.setup()
  renderGrid()
  await selectCommunityClimate(user, 'cold_dry')
  await screen.findByTestId('lookbook-card-post-cold')
  await act(async () => {
    await feeds.syncs.at(-1)!.catchUp()
  })
  feeds.state.published.push('post-cold-new')
  await act(async () => {
    await feeds.syncs.at(-1)!.catchUp()
  })
  await screen.findByRole('button', { name: 'Show 1 new look' })
  return user
}

it('8.16-WEB-01 announces the count shown by the reveal button as looks arrive and leave', async () => {
  const feeds = useTwoFilterFeeds()
  await bufferColdLook(feeds)
  const liveRegion = screen.getByTestId('community-live-region')
  expect(liveRegion).toHaveAttribute('aria-live', 'polite')
  expect(liveRegion).toHaveTextContent('1 new look is ready.')

  feeds.state.published.push('post-cold-next')
  await act(async () => {
    await feeds.syncs.at(-1)!.catchUp()
  })

  expect(screen.getByRole('button', { name: 'Show 2 new looks' })).toBeVisible()
  expect(liveRegion).toHaveTextContent('2 new looks are ready.')

  const sync = feeds.syncs.at(-1)!
  const revalidateWithout = (postId: string) =>
    act(async () => {
      feeds.state.unavailable.add(postId)
      sync.foreground()
      await sync.catchUp()
    })

  await revalidateWithout('post-cold-new')
  expect(screen.getByRole('button', { name: 'Show 1 new look' })).toBeVisible()
  expect(liveRegion).toHaveTextContent('1 new look is ready.')

  await revalidateWithout('post-cold-next')
  expect(screen.queryByRole('button', { name: /Show \d+ new look/ })).toBeNull()
  expect(liveRegion).not.toHaveTextContent(/new looks? (is|are) ready/)
})

it('drops looks buffered under the previous filter when the filter changes', async () => {
  const feeds = useTwoFilterFeeds()
  const user = await bufferColdLook(feeds)
  await selectCommunityClimate(user, 'warm_wet')
  await screen.findByTestId('lookbook-card-post-warm')
  expect(screen.queryByRole('button', { name: 'Show 1 new look' })).toBeNull()
  expect(screen.queryByTestId('lookbook-card-post-cold-new')).toBeNull()
})

it('never inserts looks from an insertion started before the filter changed', async () => {
  const feeds = useTwoFilterFeeds()
  const user = await bufferColdLook(feeds)
  let release!: () => void
  feeds.state.resolveHeld = new Promise<void>((resolve) => {
    release = resolve
  })
  await user.click(screen.getByRole('button', { name: 'Show 1 new look' }))
  await selectCommunityClimate(user, 'warm_wet')
  await screen.findByTestId('lookbook-card-post-warm')
  release()
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100))
  })
  await waitFor(() =>
    expect(screen.getByTestId('lookbook-card-post-warm')).toBeInTheDocument()
  )
  expect(screen.queryByTestId('lookbook-card-post-cold-new')).toBeNull()
})

// Story CC-7.7 D4 (7.7-CMP-008): realtime looks that arrive after the first paint show as a pill
// pinned over the top of the list. It takes no space in the flow, so nothing in the list moves.
it('7.7-CMP-008 the new-looks pill is an overlay over the list, and the list does not move for it', async () => {
  const feeds = useTwoFilterFeeds()
  const user = userEvent.setup()
  renderGrid()
  await selectCommunityClimate(user, 'cold_dry')
  await screen.findByTestId('lookbook-card-post-cold')
  const grid = screen.getByTestId('community-card-grid')
  const overlayHost = grid.previousElementSibling as HTMLElement
  const flowBefore = [...grid.parentElement!.parentElement!.children]

  await act(async () => {
    await feeds.syncs.at(-1)!.catchUp()
  })
  feeds.state.published.push('post-cold-new')
  await act(async () => {
    await feeds.syncs.at(-1)!.catchUp()
  })
  const pill = await screen.findByRole('button', { name: 'Show 1 new look' })

  expect(pill).toHaveAttribute('data-testid', 'community-new-looks-pill')
  // The pill lives in a zero-height, sticky host pinned above the grid, inside the list's own
  // wrapper: no new element joins the section's flow and the grid keeps its place.
  expect(overlayHost.contains(pill)).toBe(true)
  expect(overlayHost).toHaveClass('sticky', 'h-0', 'pointer-events-none')
  expect(grid.previousElementSibling).toBe(overlayHost)
  expect([...grid.parentElement!.parentElement!.children]).toEqual(flowBefore)
  expect(pill).toHaveClass('pointer-events-auto')
})
