// Learning path Step 68: Five-tab navigation and back pattern.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-68-five-tab-navigation-and-back-pattern
// Story CC-7.11 test owner (TEA): the top bar router stub (D11)
// Test design: _bmad-output/test-artifacts/test-design-7-11-five-tab-navigation-back-pattern.md
// Learning path Step 65: Signed-in shell without flashes.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-65-signed-in-shell-without-flashes
// Story CC-7.7 D3 test owner: the Community screen gate waits for the first feed page and the
// City Spotlight above it, so neither lands after the body appeared and moves the other. A
// Spotlight that fails is part of what the body shows at reveal, never hidden by the gate.
// Test design: _bmad-output/test-artifacts/test-design-7-7-signed-in-shell-without-flashes.md
// (7.7-CMP-007). The measured budget is 7.7-E2E-001.
// Codex review of 8327b4fb: 7.7-CMP-012 pins realtime cancelling or refusing the first feed read
// (P1-1), 7.7-CMP-013 the deep-link focus that waits for the gate (P2-8), 7.7-CMP-014 the return
// with its filter, paged rows and scroll (P2-5), 7.7-CMP-015 losing access (P3-1).
// CodeRabbit round 1 on PR 292: 7.7-CMP-030 a return's Spotlight refresh keeps every page it showed
// (#1), 7.7-CMP-031 a failed filter switch never relabels the kept rows (#28). CI pw-e2e on 3d4b5c96
// (7.7-E2E-013): 7.7-CMP-045 a return whose refresh answers the same data moves nothing.
// CodeRabbit round 2 on PR 292: 7.7-CMP-051 a refresh for another area replaces the kept row (#5).
// CI pw-e2e on 3f1986d1 (7.7-E2E-006 delayed): 7.7-CMP-052 a socket failing before the first
// catch-up keeps what other tabs kept, a return's restored rows until the catch-up decides, and
// New post in its header slot (CI 7.7-E2E-005 late on d67800d2). CodeRabbit on PR 292 (post-cap):
// 7.7-CMP-055 a withdrawn post leaves the restored rows, 7.7-CMP-056 and 7.7-CMP-057 a restored
// row without a cursor takes the refresh's.
import {
  enterCommunitySpotlight,
  selectCommunityClimate,
} from '../../test-utils/community-ui'
import { CommunitySyncState, type CommunitySyncCallbacks } from '@couture/api-client'
import { http, HttpResponse } from 'msw'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { useMswHandlers } from '../../test-utils/msw/runtime'
import {
  FEED_PATH,
  POST_PATH,
  WITHDRAW_PATH,
  authorState,
  cursorFor,
  feed,
  feedBody,
  item,
  postBody,
  setupCommunityGridClock,
  setupCommunityGridSurface,
  signIn,
} from '../../test-utils/community-lookbook-grid'
import {
  SPOTLIGHT_PATH,
  ranked,
  spotlightBody,
} from '../../test-utils/community-spotlight'
import {
  COMMUNITY_GRID_SNAPSHOT_PART,
  HOME_TEASER_SNAPSHOT_PART,
  screenSnapshot,
} from '../../lib/screen-snapshot'
import { currentWebSessionScope } from '../../lib/use-web-session'
import CommunityPage from '../community/page'
import { CommunityLookbookGrid } from './community-lookbook-grid'
import { ScreenGate } from './screen-gate'

vi.mock('posthog-js', () => ({ default: { capture: vi.fn() } }))
// The real Community page carries the shell top bar and bottom nav, which read the route.
// Story CC-7.11 D11: the top bar reads the router for its history-aware back.
const router = vi.hoisted(() => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/community',
  useRouter: () => router,
}))

setupCommunityGridClock()

/** Feed and Spotlight reads held until the test answers each. */
function useHeldReads() {
  const feed = Promise.withResolvers<void>()
  const spotlight = Promise.withResolvers<'ok' | 'fail'>()
  useMswHandlers(
    http.get(FEED_PATH, async () => {
      await feed.promise
      return feedBody({ items: [item({ id: 'post-1' })] })
    }),
    http.get(SPOTLIGHT_PATH, async () => {
      const outcome = await spotlight.promise
      return outcome === 'ok'
        ? spotlightBody({ items: [ranked(1)] })
        : HttpResponse.json({ message: 'Unavailable' }, { status: 503 })
    })
  )
  return { feed, spotlight }
}

function renderCommunity(highlightedCardId?: string) {
  return render(
    <ScreenGate screen="community" reads={['feed', 'spotlight']}>
      <CommunityLookbookGrid
        showFilterNav
        returnPath="/community"
        newPostEmphasis="primary"
        highlightedCardId={highlightedCardId}
      />
    </ScreenGate>
  )
}

/** The realtime sync the grid starts, kept un-started so the test drives its callbacks. */
function useCapturedSync() {
  const syncs: CommunitySyncState[] = []
  vi.spyOn(CommunitySyncState.prototype, 'start').mockImplementation(function (
    this: CommunitySyncState
  ) {
    syncs.push(this)
  })
  return () =>
    (syncs.at(-1) as unknown as { callbacks: CommunitySyncCallbacks }).callbacks
}

const never = () => new Promise<never>(() => undefined)

type StreamEvents = Parameters<CommunitySyncCallbacks['changed']>[0]

describe('7.7 Community screen gate', () => {
  setupCommunityGridSurface()

  afterEach(() => {
    document.documentElement.removeAttribute('data-session')
    screenSnapshot.clear()
  })

  it('7.7-CMP-007 waits for the first feed page and the Spotlight before the body appears', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    const reads = useHeldReads()
    renderCommunity()

    const gate = screen.getByTestId('screen-gate')
    expect(gate).toHaveAttribute('data-screen', 'community')
    expect(screen.getByTestId('screen-placeholder')).toBeVisible()

    await act(async () => {
      reads.feed.resolve()
      await reads.feed.promise
    })
    expect(await screen.findByTestId('lookbook-card-post-1')).not.toBeVisible()
    expect(gate).not.toHaveAttribute('data-ready')

    await act(async () => {
      reads.spotlight.resolve('ok')
      await reads.spotlight.promise
    })
    await waitFor(() => expect(gate).toHaveAttribute('data-ready', 'true'))
    // The entry and active Latest arrive in the same reveal.
    expect(screen.getByTestId('community-spotlight-entry')).toBeVisible()
    expect(screen.getByTestId('lookbook-card-post-1')).toBeVisible()
    await enterCommunitySpotlight()
    expect(screen.getByTestId('spotlight-lookbook-card-spot-1')).toBeVisible()
    expect(screen.queryByTestId('lookbook-card-skeleton')).toBeNull()
    expect(screen.getByTestId('screen-placeholder')).not.toBeVisible()
  })

  it('7.9 P2-10 the Community screen paints New post as its gold primary action', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    const reads = useHeldReads()
    render(<CommunityPage />)
    await act(async () => {
      reads.feed.resolve()
      reads.spotlight.resolve('ok')
      await Promise.all([reads.feed.promise, reads.spotlight.promise])
    })

    const newPost = await screen.findByTestId('create-post-button')
    expect(newPost).toHaveAttribute('data-gold', 'primary')
    expect(newPost).toHaveClass('bg-primary', 'text-on-primary')
    expect(newPost).not.toHaveClass('border-line-strong')
  })

  it('7.7-CMP-007 a failed Spotlight opens the gate with its error and Retry inside the body', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    const reads = useHeldReads()
    renderCommunity()

    await act(async () => {
      reads.feed.resolve()
      reads.spotlight.resolve('fail')
      await Promise.all([reads.feed.promise, reads.spotlight.promise])
    })

    const gate = screen.getByTestId('screen-gate')
    await waitFor(() => expect(gate).toHaveAttribute('data-ready', 'true'))
    expect(screen.getByTestId('lookbook-card-post-1')).toBeVisible()
    await enterCommunitySpotlight()
    expect(await screen.findByTestId('community-spotlight-error')).toBeVisible()
    expect(screen.getByTestId('community-spotlight-retry-button')).toBeVisible()
    expect(screen.queryByTestId('lookbook-card-post-1')).toBeNull()
    expect(gate.contains(screen.getByTestId('community-spotlight-error'))).toBe(true)
  })

  it('7.7-CMP-007 stays closed while the first feed page is unanswered and the Spotlight is in, then opens', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    const reads = useHeldReads()
    renderCommunity()
    const gate = screen.getByTestId('screen-gate')

    await act(async () => {
      reads.spotlight.resolve('ok')
      await reads.spotlight.promise
    })
    expect(await screen.findByTestId('community-spotlight-entry')).not.toBeVisible()
    expect(gate).not.toHaveAttribute('data-ready')
    expect(screen.getByTestId('screen-placeholder')).toBeVisible()

    await act(async () => {
      reads.feed.resolve()
      await reads.feed.promise
    })
    await waitFor(() => expect(gate).toHaveAttribute('data-ready', 'true'))
    expect(screen.getByTestId('lookbook-card-post-1')).toBeVisible()
    await enterCommunitySpotlight()
    expect(screen.getByTestId('spotlight-lookbook-card-spot-1')).toBeVisible()
    expect(screen.queryByTestId('lookbook-card-skeleton')).toBeNull()
  })

  it('7.7-CMP-012 a realtime change that cancels the first feed read starts a replacement, and the gate opens on its answer', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    const sync = useCapturedSync()
    let feedReads = 0
    useMswHandlers(
      http.get(FEED_PATH, async () => {
        feedReads += 1
        // The first read never answers: realtime cancels it.
        if (feedReads === 1) await never()
        return feedBody({ items: [item({ id: 'post-2' })] })
      }),
      http.get(SPOTLIGHT_PATH, () => spotlightBody({ items: [ranked(1)] }))
    )
    renderCommunity()
    const gate = screen.getByTestId('screen-gate')
    await waitFor(() => expect(feedReads).toBe(1))
    await waitFor(() => expect(sync()).toBeDefined())

    // A change that publishes nothing used to cancel the read and leave the gate closed.
    const reactions = [
      { version: 1, kind: 'reactions.changed', postId: 'post-9', communityRevision: '3' },
    ] as unknown as StreamEvents
    await act(async () => {
      await sync().changed(reactions)
    })

    await waitFor(() => expect(gate).toHaveAttribute('data-ready', 'true'))
    expect(feedReads).toBe(2)
    expect(screen.getByTestId('lookbook-card-post-2')).toBeVisible()
    expect(screen.getByTestId('screen-placeholder')).not.toBeVisible()
  })

  it('7.7-CMP-012 a realtime denial while the first feed read is out opens the gate with the load error and Retry', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    const sync = useCapturedSync()
    const limits: string[] = []
    useMswHandlers(
      http.get(FEED_PATH, async ({ request }) => {
        const limit = new URL(request.url).searchParams.get('limit') ?? ''
        limits.push(limit)
        // The page read is held; the one-row probe the denial sends answers.
        if (limit !== '1') await never()
        return feedBody({ items: [item()] })
      }),
      http.get(SPOTLIGHT_PATH, () => spotlightBody({ items: [ranked(1)] }))
    )
    renderCommunity()
    const gate = screen.getByTestId('screen-gate')
    await waitFor(() => expect(limits).toHaveLength(1))

    act(() => sync().availability('denied'))

    await waitFor(() => expect(gate).toHaveAttribute('data-ready', 'true'))
    expect(limits).toContain('1')
    expect(screen.getByTestId('community-feed-error')).toBeVisible()
    expect(screen.getByTestId('community-feed-retry-button')).toBeVisible()
  })

  it('7.7-CMP-013 a deep-link focus waits for the gate to open, then focuses the card', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    const reads = useHeldReads()
    useMswHandlers(http.get(POST_PATH, () => postBody({ id: 'post-1' })))
    renderCommunity('post-1')
    const gate = screen.getByTestId('screen-gate')

    await act(async () => {
      reads.feed.resolve()
      await reads.feed.promise
    })
    const card = await screen.findByTestId('lookbook-card-post-1')
    // The card is mounted under the placeholder: focus there would be lost, so none is spent.
    expect(card).not.toBeVisible()
    expect(card).not.toHaveFocus()

    await act(async () => {
      reads.spotlight.resolve('ok')
      await reads.spotlight.promise
    })
    await waitFor(() => expect(gate).toHaveAttribute('data-ready', 'true'))
    await waitFor(() => expect(card).toHaveFocus())
  })

  it('7.7-CMP-014 a return after paging a non-default filter keeps the filter, the paged rows and the scroll through the page-one refresh', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    let returning = false
    const refresh = Promise.withResolvers<void>()
    const reads: { mode: string | null; cursor: boolean }[] = []
    useMswHandlers(
      http.get(FEED_PATH, async ({ request }) => {
        const params = new URL(request.url).searchParams
        const mode = params.get('mode')
        reads.push({ mode, cursor: params.has('cursor') })
        if (params.has('cursor'))
          return feedBody({
            mode: 'all',
            items: [item({ id: 'post-3' }), item({ id: 'post-4' })],
            nextCursor: null,
          })
        if (returning) {
          await refresh.promise
          // Page one now leads with a look published since the member left.
          return feedBody({
            mode: 'all',
            items: [item({ id: 'post-new' }), item(), item({ id: 'post-2' })],
            nextCursor: cursorFor({ mode: 'all' }),
          })
        }
        return feedBody({
          ...(mode === 'all' ? { mode: 'all' as const } : {}),
          items: [item(), item({ id: 'post-2' })],
          nextCursor: cursorFor({ mode: mode === 'all' ? 'all' : 'auto' }),
        })
      }),
      http.get(SPOTLIGHT_PATH, () => spotlightBody({ items: [ranked(1)] }))
    )
    const user = userEvent.setup()

    // First visit: the member picks All and pages to the second page.
    const firstVisit = renderCommunity()
    const gate = () => screen.getByTestId('screen-gate')
    await waitFor(() => expect(gate()).toHaveAttribute('data-ready', 'true'))
    await selectCommunityClimate(user, 'all')
    await waitFor(() => expect(reads.at(-1)).toEqual({ mode: 'all', cursor: false }))
    for (const id of ['post-2', 'post-3', 'post-4']) {
      await user.click(await screen.findByTestId('community-feed-next'))
      await screen.findByTestId(`lookbook-card-${id}`)
    }
    expect(await screen.findByTestId('lookbook-card-post-4')).toBeVisible()
    await waitFor(() =>
      expect(
        screenSnapshot.recall<{ items: unknown[] }>(
          currentWebSessionScope(),
          'community',
          COMMUNITY_GRID_SNAPSHOT_PART
        )?.items
      ).toHaveLength(4)
    )
    screenSnapshot.rememberScroll(currentWebSessionScope(), 'community', 900)
    firstVisit.unmount()

    // The return: its first frame holds the filter, the four rows and the scroll.
    returning = true
    const scrolledTo: number[] = []
    vi.spyOn(window, 'scrollTo').mockImplementation(((_x: number, y: number) => {
      scrolledTo.push(y)
    }) as typeof window.scrollTo)
    renderCommunity()
    const rowIds = () =>
      within(screen.getByTestId('community-card-grid'))
        .getAllByRole('article')
        .map((card) => card.id)
    const pagedRows = ['lookbook-card-post-4']

    expect(gate()).toHaveAttribute('data-ready', 'true')
    expect(scrolledTo).toEqual([900])
    expect(screen.getByTestId('community-climate-filter')).toHaveAccessibleName(
      'All climates'
    )
    expect(rowIds()).toEqual(pagedRows)
    expect(screen.queryByTestId('lookbook-card-skeleton')).toBeNull()
    await waitFor(() => expect(reads.at(-1)).toEqual({ mode: 'all', cursor: false }))

    // Page one answers: the rows stay where they were and the new look waits in the pill.
    await act(async () => {
      refresh.resolve()
      await refresh.promise
    })
    expect(await screen.findByTestId('community-new-looks-pill')).toBeVisible()
    expect(rowIds()).toEqual(pagedRows)
    expect(screen.queryByTestId('lookbook-card-post-new')).toBeNull()
    expect(screen.getByTestId('community-climate-filter')).toHaveAccessibleName(
      'All climates'
    )
    expect(scrolledTo).toEqual([900])
  })

  it('7.7-CMP-015 losing Community access drops the kept rows and teaser, and a return starts from the placeholder', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    const sync = useCapturedSync()
    useMswHandlers(
      http.get(FEED_PATH, () => feedBody({ items: [item()] })),
      http.get(SPOTLIGHT_PATH, () => spotlightBody({ items: [ranked(1)] }))
    )
    const firstVisit = renderCommunity()
    await waitFor(() =>
      expect(screen.getByTestId('screen-gate')).toHaveAttribute('data-ready', 'true')
    )
    const scope = currentWebSessionScope()
    await waitFor(() =>
      expect(
        screenSnapshot.recall(scope, 'community', COMMUNITY_GRID_SNAPSHOT_PART)
      ).toBeDefined()
    )
    // Home's teaser, kept earlier in the session.
    screenSnapshot.remember(scope, 'home', HOME_TEASER_SNAPSHOT_PART, { value: 'teaser' })

    // The realtime session is refused: access is lost while the tab is open.
    act(() => sync().availability('denied'))
    expect(screenSnapshot.recall(scope, 'community', COMMUNITY_GRID_SNAPSHOT_PART)).toBe(
      undefined
    )
    expect(screenSnapshot.recall(scope, 'home', HOME_TEASER_SNAPSHOT_PART)).toBe(
      undefined
    )
    await screen.findByTestId('community-feed-error')
    firstVisit.unmount()

    // A return shows nothing from before the loss: the placeholder holds until the reads answer.
    renderCommunity()
    expect(screen.getByTestId('screen-gate')).not.toHaveAttribute('data-ready')
    expect(screen.getByTestId('screen-placeholder')).toBeVisible()
    expect(screen.queryByTestId('lookbook-card-post-1')).toBeNull()
  })

  it('7.7-CMP-030 a return refreshes a paged Spotlight in place: the pages it showed and their cursor stay (CodeRabbit r1 #1)', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    let returning = false
    const refresh = Promise.withResolvers<void>()
    const cursors: (string | null)[] = []
    useMswHandlers(
      http.get(FEED_PATH, () => feedBody({ items: [item()] })),
      http.get(SPOTLIGHT_PATH, async ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor')
        cursors.push(cursor)
        if (cursor === 'cursor-2')
          return spotlightBody({ items: [ranked(3), ranked(4)], nextCursor: 'cursor-3' })
        if (cursor === 'cursor-3')
          return spotlightBody({ items: [ranked(5)], nextCursor: null })
        if (!returning)
          return spotlightBody({ items: [ranked(1), ranked(2)], nextCursor: 'cursor-2' })
        await refresh.promise
        // Page one now holds a look that is new since the member left.
        return spotlightBody({
          items: [ranked(1), ranked(2), ranked(6)],
          nextCursor: 'cursor-2',
        })
      })
    )
    const user = userEvent.setup()
    const ranks = () =>
      screen
        .getAllByTestId(/^spotlight-lookbook-card-/)
        .map((card) => card.id.split('-').at(-1))

    // First visit: the member pages the Spotlight to its second page.
    const firstVisit = renderCommunity()
    await waitFor(() =>
      expect(screen.getByTestId('screen-gate')).toHaveAttribute('data-ready', 'true')
    )
    await enterCommunitySpotlight(user)
    await user.click(await screen.findByTestId('community-spotlight-view-more'))
    await screen.findByTestId('spotlight-lookbook-card-spot-4')
    await waitFor(() =>
      expect(
        screenSnapshot.recall<{ spotlight: { items: unknown[]; nextCursor: string } }>(
          currentWebSessionScope(),
          'community',
          COMMUNITY_GRID_SNAPSHOT_PART
        )?.spotlight
      ).toMatchObject({ items: { length: 4 }, nextCursor: 'cursor-3' })
    )
    firstVisit.unmount()

    // The return starts from both pages, and its page-one refresh updates them in place.
    returning = true
    renderCommunity()
    await enterCommunitySpotlight(user)
    expect(ranks()).toEqual(['1', '2', '3', '4'])
    await waitFor(() => expect(cursors.at(-1)).toBeNull())
    await act(async () => {
      refresh.resolve()
      await refresh.promise
    })
    await waitFor(() => expect(ranks()).toEqual(['1', '2', '3', '4', '6']))
    expect(screen.queryByTestId('community-spotlight-loading')).toBeNull()

    // The cursor of the second page survived the refresh: View more asks for the third.
    await user.click(screen.getByTestId('community-spotlight-view-more'))
    await screen.findByTestId('spotlight-lookbook-card-spot-5')
    expect(cursors.at(-1)).toBe('cursor-3')
    expect(ranks()).toEqual(['1', '2', '3', '4', '6', '5'])
  })

  it('7.7-CMP-031 a filter switch whose read fails keeps the snapshot on the filter its rows were read for (CodeRabbit r1 #28)', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    useMswHandlers(
      http.get(FEED_PATH, ({ request }) =>
        new URL(request.url).searchParams.get('mode') === 'all'
          ? HttpResponse.json({ message: 'Unavailable' }, { status: 503 })
          : feedBody({ items: [item()] })
      ),
      http.get(SPOTLIGHT_PATH, () => spotlightBody({ items: [ranked(1)] }))
    )
    const user = userEvent.setup()
    renderCommunity()
    await waitFor(() =>
      expect(screen.getByTestId('screen-gate')).toHaveAttribute('data-ready', 'true')
    )
    const kept = () =>
      screenSnapshot.recall<{ mode: string; items: { id: string }[] }>(
        currentWebSessionScope(),
        'community',
        COMMUNITY_GRID_SNAPSHOT_PART
      )
    await waitFor(() => expect(kept()?.items.map((post) => post.id)).toEqual(['post-1']))
    const readFor = kept()!.mode
    expect(readFor).not.toBe('all')

    // The member picks All; its first page fails, so the rows on screen are still the first
    // filter's rows.
    await selectCommunityClimate(user, 'all')
    expect(await screen.findByTestId('community-feed-error')).toBeVisible()
    expect(screen.getByTestId('lookbook-card-post-1')).toBeInTheDocument()

    expect(kept()).toMatchObject({ mode: readFor, items: [{ id: 'post-1' }] })
  })

  it.each(['latest', 'spotlight'] as const)(
    '7.7-CMP-045 a matching page-one refresh retains the %s layout (7.7-E2E-013)',
    async (surface) => {
      document.documentElement.setAttribute('data-session', 'member')
      signIn()
      // The client opts in to reactions, so every read carries each look's summary.
      const reactions = {
        counts: { applause: 2, love: 1, inspiration: 0 },
        total: 3,
        viewerReaction: null,
        revision: 1,
        generation: 1,
      }
      const withReactions = <T extends object>(post: T) => ({ ...post, reactions })
      let returning = false
      const refresh = Promise.withResolvers<void>()
      const refreshReads: string[] = []
      useMswHandlers(
        http.get(FEED_PATH, async () => {
          if (returning) {
            refreshReads.push('feed')
            await refresh.promise
          }
          return HttpResponse.json({
            data: feed({
              items: [withReactions(item()), withReactions(item({ id: 'post-2' }))],
              nextCursor: cursorFor({ mode: 'auto' }),
            }),
          })
        }),
        http.get(SPOTLIGHT_PATH, async () => {
          if (returning) {
            refreshReads.push('spotlight')
            await refresh.promise
          }
          return spotlightBody({
            items: [ranked(1, { reactions }), ranked(2, { reactions })],
            nextCursor: 'cursor-2',
          })
        })
      )

      const firstVisit = renderCommunity()
      await waitFor(() =>
        expect(screen.getByTestId('screen-gate')).toHaveAttribute('data-ready', 'true')
      )
      if (surface === 'latest') {
        await userEvent.click(screen.getByTestId('community-feed-next'))
        await screen.findByTestId('lookbook-card-post-2')
      }
      await waitFor(() =>
        expect(
          screenSnapshot.recall<{ items: unknown[]; spotlight: { items: unknown[] } }>(
            currentWebSessionScope(),
            'community',
            COMMUNITY_GRID_SNAPSHOT_PART
          )
        ).toMatchObject({ items: { length: 2 }, spotlight: { items: { length: 2 } } })
      )
      firstVisit.unmount()

      // The return: its first frame is the snapshot, and both page-one reads are held.
      returning = true
      renderCommunity()
      if (surface === 'spotlight') await enterCommunitySpotlight()
      const layout = () => {
        const root = screen.getByTestId(
          surface === 'latest' ? 'community-card-grid' : 'community-spotlight-surface'
        )
        return {
          cards: within(root).getAllByRole('article'),
          reactions: within(root).getAllByTestId(/community-reactions-/),
          paging: screen.getByTestId(
            surface === 'latest' ? 'community-feed-next' : 'community-spotlight-view-more'
          ),
        }
      }
      const restored = layout()
      expect(screen.getByTestId('screen-gate')).toHaveAttribute('data-ready', 'true')
      expect(restored.cards).toHaveLength(surface === 'latest' ? 1 : 2)
      if (surface === 'latest')
        expect(restored.cards[0]).toHaveAttribute('id', 'lookbook-card-post-2')
      expect(restored.reactions).toHaveLength(restored.cards.length)
      await waitFor(() => expect(refreshReads.sort()).toEqual(['feed', 'spotlight']))
      expect(screen.queryByTestId('community-spotlight-loading')).toBeNull()
      expect(screen.queryByTestId('community-feed-loading')).toBeNull()
      expect(screen.queryByTestId('lookbook-card-skeleton')).toBeNull()
      expect(layout()).toEqual(restored)
      if (surface === 'latest')
        expect(restored.paging).toHaveAttribute('aria-disabled', 'true')
      else expect(restored.paging).toBeDisabled()

      await act(async () => {
        refresh.resolve()
        await refresh.promise
      })
      await waitFor(() => {
        if (surface === 'latest')
          expect(restored.paging).toHaveAttribute('aria-disabled', 'false')
        else expect(restored.paging).toBeEnabled()
      })
      const refreshed = layout()
      refreshed.cards.forEach((node, index) => expect(node).toBe(restored.cards[index]))
      refreshed.reactions.forEach((node, index) =>
        expect(node).toBe(restored.reactions[index])
      )
      expect(refreshed.paging).toBe(restored.paging)
      expect(screen.queryByTestId('community-spotlight-loading')).toBeNull()
    }
  )

  it('7.7-CMP-051 a return whose Spotlight refresh answers for another area replaces the kept row and its cursor (CodeRabbit r2 #5)', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    let returning = false
    const refresh = Promise.withResolvers<void>()
    const cursors: (string | null)[] = []
    useMswHandlers(
      http.get(FEED_PATH, () => feedBody({ items: [item()] })),
      http.get(SPOTLIGHT_PATH, async ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor')
        cursors.push(cursor)
        if (cursor === 'cursor-2')
          return spotlightBody({ items: [ranked(3), ranked(4)], nextCursor: 'cursor-3' })
        if (!returning)
          return spotlightBody({ items: [ranked(1), ranked(2)], nextCursor: 'cursor-2' })
        await refresh.promise
        // The member moved since they left: page one is another city's.
        return spotlightBody({ label: 'Porto', items: [ranked(7)], nextCursor: null })
      })
    )
    const user = userEvent.setup()
    const ranks = () =>
      screen
        .getAllByTestId(/^spotlight-lookbook-card-/)
        .map((card) => card.id.split('-').at(-1))

    // First visit: the member pages the Lisbon Spotlight to its second page.
    const firstVisit = renderCommunity()
    await waitFor(() =>
      expect(screen.getByTestId('screen-gate')).toHaveAttribute('data-ready', 'true')
    )
    await enterCommunitySpotlight(user)
    await user.click(await screen.findByTestId('community-spotlight-view-more'))
    await screen.findByTestId('spotlight-lookbook-card-spot-4')
    await waitFor(() =>
      expect(
        screenSnapshot.recall<{ spotlight: { items: unknown[] } }>(
          currentWebSessionScope(),
          'community',
          COMMUNITY_GRID_SNAPSHOT_PART
        )?.spotlight.items
      ).toHaveLength(4)
    )
    firstVisit.unmount()

    // The return starts from the Lisbon row; its refresh answers for Porto.
    returning = true
    renderCommunity()
    await enterCommunitySpotlight(user)
    expect(ranks()).toEqual(['1', '2', '3', '4'])
    await waitFor(() => expect(cursors.at(-1)).toBeNull())
    await act(async () => {
      refresh.resolve()
      await refresh.promise
    })

    // The Porto page replaces the row: no Lisbon card, and no Lisbon cursor behind View more.
    await waitFor(() => expect(ranks()).toEqual(['7']))
    expect(screen.getByTestId('community-spotlight-surface')).not.toHaveTextContent(
      'Spotlight in Porto'
    )
    expect(screen.queryByTestId('spotlight-lookbook-card-spot-3')).toBeNull()
    expect(screen.queryByTestId('community-spotlight-view-more')).toBeNull()
  })

  it('7.7-CMP-052 a socket failing before the first catch-up never drops what other tabs kept, and a return keeps its restored rows until the catch-up decides (CI 7.7-E2E-006 delayed)', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    const sync = useCapturedSync()
    useMswHandlers(
      http.get(FEED_PATH, () => feedBody({ items: [item()] })),
      http.get(SPOTLIGHT_PATH, () => spotlightBody({ items: [ranked(1)] }))
    )
    const firstVisit = renderCommunity()
    await waitFor(() =>
      expect(screen.getByTestId('screen-gate')).toHaveAttribute('data-ready', 'true')
    )
    const scope = currentWebSessionScope()
    await waitFor(() =>
      expect(
        screenSnapshot.recall(scope, 'community', COMMUNITY_GRID_SNAPSHOT_PART)
      ).toBeDefined()
    )
    // Home's teaser and rows, kept earlier in the session.
    screenSnapshot.remember(scope, 'home', HOME_TEASER_SNAPSHOT_PART, { value: 'teaser' })
    screenSnapshot.remember(scope, 'home', COMMUNITY_GRID_SNAPSHOT_PART, { rows: 'home' })
    const homeKept = () => ({
      teaser: screenSnapshot.recall(scope, 'home', HOME_TEASER_SNAPSHOT_PART),
      rows: screenSnapshot.recall(scope, 'home', COMMUNITY_GRID_SNAPSHOT_PART),
    })

    // The header row: the notifications link and New post.
    const newPost = screen.getByTestId('create-post-button')
    const headerRow = newPost.parentElement!
    const headerNodes = [...headerRow.children]

    // A first visit's socket fails before any catch-up: nothing is known about access, so
    // nothing kept for another tab is dropped.
    act(() => sync().availability('recovering', false))
    expect(homeKept()).toEqual({ teaser: { value: 'teaser' }, rows: { rows: 'home' } })
    // New post keeps its place in the row, disabled, so the link beside it never moves
    // (CI 7.7-E2E-005 late on d67800d2); a press opens nothing.
    expect(screen.getByTestId('create-post-button')).toBe(newPost)
    expect([...headerRow.children]).toEqual(headerNodes)
    expect(newPost).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(newPost)
    expect(screen.queryByTestId('post-image-file-input')).toBeNull()

    // The first catch-up verifies access: the same button works again.
    act(() => sync().availability('connected', false))
    expect(screen.getByTestId('create-post-button')).toBe(newPost)
    expect(newPost).not.toHaveAttribute('aria-disabled')
    firstVisit.unmount()

    // The return restores its rows; its socket fails before its first catch-up too.
    renderCommunity()
    const restored = screen.getByTestId('lookbook-card-post-1')
    expect(restored).toBeVisible()
    act(() => sync().availability('recovering', false))
    expect(screen.getByTestId('lookbook-card-post-1')).toBe(restored)
    expect(restored).toBeVisible()
    expect(homeKept()).toEqual({ teaser: { value: 'teaser' }, rows: { rows: 'home' } })
    expect(
      screenSnapshot.recall(scope, 'community', COMMUNITY_GRID_SNAPSHOT_PART)
    ).toBeDefined()

    // The catch-up is denied: the rows go, and so does everything kept for a return.
    act(() => sync().availability('denied'))
    await waitFor(() => expect(screen.queryByTestId('lookbook-card-post-1')).toBeNull())
    expect(screen.queryByTestId('community-feed-photo-browser')).toBeNull()
    expect(homeKept()).toEqual({ teaser: undefined, rows: undefined })
    expect(
      screenSnapshot.recall(scope, 'community', COMMUNITY_GRID_SNAPSHOT_PART)
    ).toBeUndefined()
  })

  /** A first visit that settles and leaves a Community snapshot behind, then unmounts. */
  async function visitAndLeave() {
    const visit = renderCommunity()
    await waitFor(() =>
      expect(screen.getByTestId('screen-gate')).toHaveAttribute('data-ready', 'true')
    )
    await waitFor(() =>
      expect(
        screenSnapshot.recall(
          currentWebSessionScope(),
          'community',
          COMMUNITY_GRID_SNAPSHOT_PART
        )
      ).toBeDefined()
    )
    visit.unmount()
  }

  it('revalidates the active off-page photo before restoring it on a warm return', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    const reply = Promise.withResolvers<void>()
    let returning = false
    let returnReads = 0
    onTestFinished(() => reply.resolve())
    useMswHandlers(
      http.get(FEED_PATH, () => feedBody({ items: [item()] })),
      http.get(SPOTLIGHT_PATH, () => spotlightBody({ items: [ranked(1)] })),
      http.get(POST_PATH, async () => {
        if (returning) {
          returnReads++
          await reply.promise
        }
        return postBody({ id: 'off-page-photo', title: 'Off-page photo' })
      })
    )
    const visit = renderCommunity('off-page-photo')
    await waitFor(() =>
      expect(screen.getByTestId('screen-gate')).toHaveAttribute('data-ready', 'true')
    )
    expect(await screen.findByTestId('lookbook-card-off-page-photo')).toBeVisible()
    await waitFor(() =>
      expect(
        screenSnapshot.recall<{ activePhotoId: string }>(
          currentWebSessionScope(),
          'community',
          COMMUNITY_GRID_SNAPSHOT_PART
        )?.activePhotoId
      ).toBe('off-page-photo')
    )
    visit.unmount()

    returning = true
    renderCommunity()
    await waitFor(() => expect(returnReads).toBeGreaterThan(0))
    expect(screen.getByTestId('lookbook-card-post-1')).toBeVisible()
    expect(screen.queryByTestId('lookbook-card-off-page-photo')).toBeNull()
    reply.resolve()
    expect(await screen.findByTestId('lookbook-card-off-page-photo')).toBeVisible()
    expect(screen.queryByTestId('lookbook-card-post-1')).toBeNull()
  })

  it('selects and focuses a revisited notification after retiring an unresolved route', async () => {
    signIn()
    const reply = Promise.withResolvers<void>()
    let retiredSignal: AbortSignal | undefined
    onTestFinished(() => reply.resolve())
    useMswHandlers(
      http.get(FEED_PATH, () => feedBody({ items: [item(), item({ id: 'post-2' })] })),
      http.get(POST_PATH, async ({ params, request }) => {
        if (params.postId !== 'unresolved-photo') return postBody()
        retiredSignal = request.signal
        await reply.promise
        return postBody({
          id: 'unresolved-photo',
          status: 'flagged',
          author: { displayName: 'You', isSelf: true },
        })
      })
    )
    const user = userEvent.setup()
    const view = (cardId: string) => (
      <CommunityLookbookGrid showFilterNav highlightedCardId={cardId} />
    )
    const { rerender } = render(view('post-1'))
    const card = await screen.findByTestId('lookbook-card-post-1')
    await waitFor(() => expect(card).toHaveFocus())
    await user.click(screen.getByTestId('community-feed-next'))
    await screen.findByTestId('lookbook-card-post-2')

    rerender(view('unresolved-photo'))
    await waitFor(() => expect(retiredSignal).toBeDefined())
    rerender(view('post-1'))
    const returned = await screen.findByTestId('lookbook-card-post-1')
    await waitFor(() => expect(returned).toHaveFocus())
    expect(retiredSignal?.aborted).toBe(true)
    reply.resolve()
    expect(screen.queryByTestId('community-detail')).toBeNull()

    await user.click(screen.getByTestId('community-feed-next'))
    expect(await screen.findByTestId('lookbook-card-post-2')).toBeVisible()
  })

  it('7.7-CMP-055 a post withdrawn on a return before the first refresh answers leaves the restored rows, and the other rows stay (CodeRabbit on PR 292)', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    const selfPost = item({
      id: 'self-post',
      author: { displayName: 'You', isSelf: true },
    })
    let returning = false
    let returnReads = 0
    const firstRefresh = Promise.withResolvers<void>()
    onTestFinished(() => firstRefresh.resolve())
    useMswHandlers(
      http.get(FEED_PATH, async () => {
        if (!returning) return feedBody({ items: [selfPost, item()] })
        returnReads += 1
        // The return's own page-one refresh is still out when the member withdraws.
        if (returnReads === 1) {
          await firstRefresh.promise
          return feedBody({ items: [selfPost, item()] })
        }
        return feedBody({
          items: [item()],
          authorStates: [authorState({ id: 'self-post', status: 'withdrawn' })],
        })
      }),
      http.post(WITHDRAW_PATH, () => HttpResponse.json({ tracked: true })),
      http.get(SPOTLIGHT_PATH, () => spotlightBody({ items: [ranked(1)] }))
    )
    await visitAndLeave()

    returning = true
    renderCommunity()
    const active = screen.getByTestId('lookbook-card-self-post')
    expect(active).toBeVisible()
    expect(screen.queryByTestId('lookbook-card-post-1')).toBeNull()
    await waitFor(() => expect(returnReads).toBe(1))
    fireEvent.click(within(active).getByTestId('community-card-actions'))
    fireEvent.click(screen.getByTestId('withdraw-button-self-post'))

    expect(await screen.findByTestId('community-action-notice')).toHaveAttribute(
      'data-tone',
      'success'
    )
    await waitFor(() => expect(returnReads).toBe(2))
    await waitFor(() =>
      expect(screen.queryByTestId('lookbook-card-self-post')).toBeNull()
    )
    const survivor = await screen.findByTestId('lookbook-card-post-1')
    expect(
      within(screen.getByTestId('community-card-grid')).getAllByRole('article')
    ).toEqual([survivor])
    await act(async () => {
      firstRefresh.resolve()
      await firstRefresh.promise
    })
    expect(screen.getByTestId('lookbook-card-post-1')).toBe(survivor)
    expect(screen.queryByTestId('lookbook-card-self-post')).toBeNull()
  })

  it('7.7-CMP-056 a return restored without a feed cursor takes the cursor its page-one refresh answers (CodeRabbit on PR 292)', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    let returning = false
    useMswHandlers(
      http.get(FEED_PATH, () =>
        feedBody({
          items: [item()],
          // More looks were published while the member was away: page one now has a next page.
          nextCursor: returning ? cursorFor() : null,
        })
      ),
      http.get(SPOTLIGHT_PATH, () => spotlightBody({ items: [ranked(1)] }))
    )
    await visitAndLeave()

    returning = true
    renderCommunity()
    const next = screen.getByTestId('community-feed-next')
    expect(next).toHaveAttribute('aria-disabled', 'true')
    await waitFor(() => expect(next).toHaveAttribute('aria-disabled', 'false'))
  })

  it('7.7-CMP-057 a return restored without a Spotlight cursor takes the cursor its page-one refresh answers (CodeRabbit on PR 292)', async () => {
    document.documentElement.setAttribute('data-session', 'member')
    signIn()
    let returning = false
    useMswHandlers(
      http.get(FEED_PATH, () => feedBody({ items: [item()] })),
      http.get(SPOTLIGHT_PATH, () =>
        spotlightBody({
          items: [ranked(1)],
          nextCursor: returning ? 'cursor-2' : null,
        })
      )
    )
    await visitAndLeave()

    returning = true
    renderCommunity()
    await enterCommunitySpotlight()
    expect(await screen.findByTestId('community-spotlight-view-more')).toBeVisible()
  })
})
