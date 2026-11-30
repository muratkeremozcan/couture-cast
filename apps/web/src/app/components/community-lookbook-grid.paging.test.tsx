// Community grid journeys through the real web transport and MSW.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-94-swipe-through-community-photos
import axe from 'axe-core'
import { http, HttpResponse } from 'msw'
import {
  act,
  createEvent,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { COMMUNITY_CURSOR_INVALID_MESSAGE } from '@couture/api-client/contracts/http'
import enUS from '../../i18n/locales/en-US.json'
import { useMswHandlers } from '../../test-utils/msw/runtime'
import { selectCommunityClimate } from '../../test-utils/community-ui'
import { signInFixtureMember } from '../../test-utils/member-session'
import {
  FEED_PATH,
  OPENED_PATH,
  cursorFor,
  item,
  feedBody,
  feedHandler,
  errorBody,
  signIn,
  renderGrid,
  setupCommunityGridClock,
  setupCommunityGridSurface,
} from '../../test-utils/community-lookbook-grid'

vi.mock('posthog-js', () => ({
  default: { capture: vi.fn() },
}))

setupCommunityGridClock()

describe('CommunityLookbookGrid (Story 6.1)', () => {
  setupCommunityGridSurface()

  it('suppresses the click from a swipe and opens the next photo on a fresh touch', async () => {
    signIn()
    useMswHandlers(
      feedHandler({ items: [item(), item({ id: 'post-2', title: 'Blue layers' })] })
    )
    renderGrid()

    const first = await screen.findByTestId('lookbook-open-post-1')
    const start = { identifier: 1, clientX: 200, clientY: 180 }
    const end = { ...start, clientX: 80 }
    fireEvent.touchStart(first, { touches: [start] })
    fireEvent.touchMove(first, { touches: [end] })
    fireEvent.touchEnd(first, { changedTouches: [end] })

    const second = screen.getByTestId('lookbook-open-post-2')
    expect(screen.queryByTestId('lookbook-open-post-1')).toBeNull()
    const compatibilityClick = createEvent.click(second, { detail: 1, ...end })
    fireEvent(second, compatibilityClick)
    expect(compatibilityClick.defaultPrevented).toBe(true)
    expect(screen.queryByTestId('community-detail')).toBeNull()

    // At the loaded edge the swipe still owns its compatibility click.
    fireEvent.touchStart(second, { touches: [start] })
    fireEvent.touchMove(second, { touches: [end] })
    fireEvent.touchEnd(second, { changedTouches: [end] })

    // A new touch that moves and returns also belongs to the browser.
    const drift = { ...end, clientY: 205 }
    fireEvent.touchStart(second, { touches: [end] })
    fireEvent.touchMove(second, { touches: [drift] })
    fireEvent.touchEnd(second, { changedTouches: [end] })
    expect(screen.queryByTestId('community-detail')).toBeNull()

    fireEvent.touchStart(second, { touches: [start] })
    fireEvent.touchMove(second, { touches: [end] })
    fireEvent.touchEnd(second, { changedTouches: [end] })
    const activate = vi.fn()
    second.addEventListener('click', activate)
    const fresh = { ...end, identifier: 2 }
    fireEvent.touchStart(second, { touches: [fresh] })
    const tapEnd = createEvent.touchEnd(second, { changedTouches: [fresh] })
    fireEvent(second, tapEnd)
    expect(tapEnd.defaultPrevented).toBe(true)
    expect(activate).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('dialog', { name: 'Blue layers' })).toBeVisible()
  })

  it('keeps the active photo through diagonal and cancelled gestures, then accepts a menu tap', async () => {
    signIn()
    useMswHandlers(feedHandler({ items: [item(), item({ id: 'post-2' })] }))
    renderGrid()

    const photo = await screen.findByTestId('lookbook-open-post-1')
    const start = { identifier: 1, clientX: 200, clientY: 180 }
    const diagonal = { ...start, clientX: 160, clientY: 225 }
    const horizontal = { ...start, clientX: 80 }

    fireEvent.touchStart(photo, { touches: [start] })
    fireEvent.touchMove(photo, { touches: [diagonal] })
    fireEvent.touchMove(photo, { touches: [horizontal] })
    fireEvent.touchEnd(photo, { changedTouches: [horizontal] })
    expect(photo).toBeVisible()
    expect(screen.queryByTestId('lookbook-open-post-2')).toBeNull()

    fireEvent.touchStart(photo, { touches: [start] })
    fireEvent.touchMove(photo, { touches: [horizontal] })
    fireEvent.touchCancel(photo)
    fireEvent.touchEnd(photo, { changedTouches: [horizontal] })
    expect(photo).toBeVisible()
    expect(screen.queryByTestId('lookbook-open-post-2')).toBeNull()
    expect(screen.queryByTestId('community-detail')).toBeNull()

    const menu = screen.getByTestId('community-card-actions')
    const point = { identifier: 2, clientX: 290, clientY: 400 }
    fireEvent.touchStart(menu, { touches: [point] })
    const menuTap = createEvent.touchEnd(menu, { changedTouches: [point] })
    fireEvent(menu, menuTap)
    expect(menuTap.defaultPrevented).toBe(true)
    expect(screen.getByTestId('report-button-post-1')).toBeVisible()
    expect(screen.queryByTestId('community-detail')).toBeNull()
  })

  it('handles unmodified arrow keys from the photo navigation controls', async () => {
    signIn()
    useMswHandlers(feedHandler({ items: [item(), item({ id: 'post-2' })] }))
    renderGrid()

    await screen.findByTestId('lookbook-card-post-1')
    const next = screen.getByTestId('community-feed-next')
    act(() => next.focus())
    fireEvent.keyDown(next, { key: 'ArrowRight', altKey: true })
    expect(screen.getByTestId('lookbook-card-post-1')).toBeVisible()
    fireEvent.keyDown(next, { key: 'ArrowRight' })
    const second = screen.getByTestId('lookbook-card-post-2')
    expect(next).toHaveFocus()

    const actions = within(second).getByTestId('community-card-actions')
    fireEvent.keyDown(actions, { key: 'ArrowLeft' })
    expect(second).toBeVisible()
    const previous = screen.getByTestId('community-feed-previous')
    act(() => previous.focus())
    fireEvent.keyDown(previous, { key: 'ArrowLeft' })
    expect(screen.getByTestId('lookbook-card-post-1')).toBeVisible()
    expect(previous).toHaveFocus()
  })

  it('shows inspiration on a self-only first page and removes it when a peer arrives', async () => {
    signIn()
    useMswHandlers(
      http.get(FEED_PATH, ({ request }) =>
        new URL(request.url).searchParams.has('cursor')
          ? feedBody({ items: [item({ id: 'post-peer' })], nextCursor: null })
          : feedBody({
              items: [item({ author: { displayName: 'You', isSelf: true } })],
              nextCursor: cursorFor(),
            })
      )
    )
    const user = userEvent.setup()
    renderGrid()
    expect(await screen.findByTestId('community-example-inspiration')).toBeVisible()
    await user.click(screen.getByTestId('community-feed-next'))
    expect(await screen.findByTestId('lookbook-card-post-peer')).toBeVisible()
    expect(screen.queryByTestId('community-example-inspiration')).not.toBeInTheDocument()
  })

  describe('keyset paging', () => {
    it('6.1-WEB-016 appends the next page without duplicating a row it already holds', async () => {
      signIn()
      const urls: string[] = []
      useMswHandlers(
        http.get(FEED_PATH, ({ request }) => {
          urls.push(request.url)
          const cursor = new URL(request.url).searchParams.get('cursor')
          return cursor === null
            ? feedBody({
                items: [item(), item({ id: 'post-2' })],
                nextCursor: cursorFor(),
              })
            : feedBody({
                // `post-2` repeats across the page boundary; the merge must not.
                items: [item({ id: 'post-2' }), item({ id: 'post-3' })],
                nextCursor: null,
              })
        })
      )
      const user = userEvent.setup()
      renderGrid()

      await screen.findByTestId('lookbook-card-post-1')
      const next = screen.getByTestId('community-feed-next')
      const previous = screen.getByTestId('community-feed-previous')
      await user.click(next)
      await screen.findByTestId('lookbook-card-post-2')
      expect(urls).toHaveLength(1)
      await user.click(next)
      await screen.findByTestId('lookbook-card-post-3')

      const grid = screen.getByTestId('community-card-grid')
      expect(within(grid).getAllByRole('article')).toHaveLength(1)
      expect(new URL(urls[1] ?? '').searchParams.get('cursor')).toBe(cursorFor())
      expect(next).toHaveAttribute('aria-disabled', 'true')
      await user.click(previous)
      await screen.findByTestId('lookbook-card-post-2')
      await user.click(previous)
      await screen.findByTestId('lookbook-card-post-1')
      expect(previous).toHaveAttribute('aria-disabled', 'true')
    })

    it('6.1-WEB-064 restarts paging silently when the cursor’s band moved mid-scroll', async () => {
      signIn()
      const requests: (string | null)[] = []
      // A cursor minted while the viewer resolved to `temperate_dry`, presented after
      // they resolve to something else. Nothing is tampered with: under `auto`
      // the band is recomputed on every request from weather guaranteed fresh
      // for only 60 minutes, so this is what an ordinary scroll across that
      // boundary looks like.
      const staleCursor = cursorFor({ band: 'temperate_dry' })
      const freshCursor = cursorFor({ id: 'post-restarted', band: 'cold_dry' })
      useMswHandlers(
        http.get(FEED_PATH, ({ request }) => {
          const cursor = new URL(request.url).searchParams.get('cursor')
          requests.push(cursor)
          if (cursor === staleCursor) {
            return errorBody(400, COMMUNITY_CURSOR_INVALID_MESSAGE, 'Bad Request')
          }
          if (cursor === null) {
            return requests.length === 1
              ? feedBody({ items: [item()], nextCursor: staleCursor })
              : feedBody({
                  viewerBand: 'cold_dry',
                  items: [item({ id: 'post-restarted', climateBand: 'cold_dry' })],
                  nextCursor: freshCursor,
                })
          }
          return feedBody({
            viewerBand: 'cold_dry',
            items: [item({ id: 'post-page-two', climateBand: 'cold_dry' })],
            nextCursor: null,
          })
        })
      )
      const user = userEvent.setup()
      renderGrid()

      await screen.findByTestId('lookbook-card-post-1')
      await user.click(screen.getByTestId('community-feed-next'))
      await screen.findByTestId('lookbook-card-post-restarted')

      // Page one REPLACES what the grid was holding rather than appending to it:
      // those rows were keyset off a filter the server has stopped serving.
      expect(screen.queryByTestId('lookbook-card-post-1')).not.toBeInTheDocument()
      expect(screen.getByTestId('community-feed-previous')).toHaveAttribute(
        'aria-disabled',
        'true'
      )
      // The contract's own words for this 400 are "so the client restarts
      // paging". It is a normal operating condition, so it never becomes the
      // whole-feed alert banner over a grid that still holds twelve looks.
      expect(screen.queryByTestId('community-feed-error')).not.toBeInTheDocument()

      // And the recovered cursor is the one that gets used. The dead cursor was
      // previously never cleared, so every further Load more re-sent it.
      await user.click(screen.getByTestId('community-feed-next'))
      await screen.findByTestId('lookbook-card-post-page-two')
      expect(requests).toEqual([null, staleCursor, null, freshCursor])
    })

    it('selects the returned successor when a same-scope cursor restart reaches the end', async () => {
      signIn()
      const stale = cursorFor()
      const requests: (string | null)[] = []
      useMswHandlers(
        http.get(FEED_PATH, ({ request }) => {
          const cursor = new URL(request.url).searchParams.get('cursor')
          requests.push(cursor)
          if (cursor === stale)
            return errorBody(400, COMMUNITY_CURSOR_INVALID_MESSAGE, 'Bad Request')
          return requests.length === 1
            ? feedBody({ items: [item()], nextCursor: stale })
            : feedBody({ items: [item(), item({ id: 'post-2' })], nextCursor: null })
        })
      )
      const user = userEvent.setup()
      renderGrid()
      await screen.findByTestId('lookbook-card-post-1')
      const next = screen.getByTestId('community-feed-next')
      await user.click(next)
      expect(await screen.findByTestId('lookbook-card-post-2')).toBeVisible()
      expect(screen.queryByTestId('lookbook-card-post-1')).toBeNull()
      expect(screen.queryByTestId('community-feed-next-error')).toBeNull()
      expect(next).toHaveAttribute('aria-disabled', 'true')
      expect(next).toHaveFocus()
      expect(requests).toEqual([null, stale, null])
    })

    it('6.1-WEB-057 does not double-request the next page on a second click', async () => {
      signIn()
      let releasePage!: () => void
      const pageResponse = new Promise<void>((resolve) => {
        releasePage = resolve
      })
      let calls = 0
      useMswHandlers(
        http.get(FEED_PATH, async ({ request }) => {
          calls += 1
          const cursor = new URL(request.url).searchParams.get('cursor')
          if (cursor === null) {
            return feedBody({ items: [item()], nextCursor: cursorFor() })
          }
          await pageResponse
          return feedBody({ items: [item({ id: 'post-2' })] })
        })
      )
      try {
        const user = userEvent.setup()
        renderGrid()

        await screen.findByTestId('lookbook-card-post-1')
        const control = screen.getByTestId('community-feed-next')
        await user.click(control)
        expect(control).toHaveAttribute('aria-disabled', 'true')
        await user.click(control)
        releasePage()

        await screen.findByTestId('lookbook-card-post-2')
        expect(calls).toBe(2)
      } finally {
        releasePage()
      }
    })

    it('6.1-WEB-017 retains focus and the current post on failure and retries the same cursor', async () => {
      signIn()
      let releasePage!: () => void
      const pageResponse = new Promise<void>((resolve) => {
        releasePage = resolve
      })
      const attempts: string[] = []
      useMswHandlers(
        http.get(FEED_PATH, async ({ request }) => {
          const cursor = new URL(request.url).searchParams.get('cursor')
          if (cursor === null) {
            return feedBody({ items: [item()], nextCursor: cursorFor() })
          }
          attempts.push(cursor)
          if (attempts.length === 1) {
            await pageResponse
            return errorBody(500, 'Page unavailable', 'Internal Server Error')
          }
          return feedBody({ items: [item({ id: 'post-2', title: 'Second photo' })] })
        })
      )
      try {
        const user = userEvent.setup()
        renderGrid()

        await screen.findByTestId('lookbook-card-post-1')
        await user.click(screen.getByTestId('community-feed-next'))

        const control = screen.getByTestId('community-feed-next')
        expect(control).toHaveAttribute('aria-disabled', 'true')
        expect(control).toHaveFocus()
        await within(screen.getByTestId('community-feed-photo-browser')).findByText(
          enUS.community.feed.loadingMore
        )
        releasePage()

        await screen.findByTestId('community-feed-next-error')
        expect(screen.getByTestId('lookbook-card-post-1')).toBeVisible()
        expect(control).toHaveFocus()
        await user.click(control)
        await screen.findByTestId('lookbook-card-post-2')
        expect(control).toHaveFocus()
        expect(screen.queryByTestId('community-feed-next-error')).toBeNull()
        expect(screen.getByTestId('community-live-region')).toHaveTextContent(
          'Second photo'
        )
        expect(attempts).toEqual([cursorFor(), cursorFor()])
      } finally {
        releasePage()
      }
    })

    it('keeps the active second photo and old cursor if a filter change fails', async () => {
      signIn()
      const oldCursor = cursorFor({ id: 'post-2' })
      const requests: { mode: string | null; cursor: string | null }[] = []
      const pendingFilter = Promise.withResolvers<void>()
      let failFilter = true
      useMswHandlers(
        http.get(FEED_PATH, async ({ request }) => {
          const { searchParams } = new URL(request.url)
          const mode = searchParams.get('mode')
          const cursor = searchParams.get('cursor')
          requests.push({ mode, cursor })
          if (mode === 'warm_dry') {
            if (failFilter) {
              await pendingFilter.promise
              return errorBody(500, 'Filter unavailable', 'Internal Server Error')
            }
            return feedBody({
              mode,
              items: [item({ id: 'post-warm', climateBand: mode })],
            })
          }
          return cursor
            ? feedBody({ items: [item({ id: 'post-3' })] })
            : feedBody({ items: [item(), item({ id: 'post-2' })], nextCursor: oldCursor })
        })
      )
      const user = userEvent.setup()
      try {
        renderGrid()
        await screen.findByTestId('lookbook-card-post-1')
        const filter = () => screen.getByTestId('community-climate-filter')
        const next = () => screen.getByTestId('community-feed-next')
        const grid = () => screen.getByTestId('community-card-grid')
        const active = () => within(grid()).getByRole('article')
        const applied = filter().textContent
        await user.click(next())
        await screen.findByTestId('lookbook-card-post-2')
        await selectCommunityClimate(user, 'warm_dry')
        await waitFor(() =>
          expect(requests.at(-1)).toEqual({ mode: 'warm_dry', cursor: null })
        )
        expect(grid()).toHaveAttribute('aria-busy', 'true')
        expect(active()).toHaveAttribute('id', 'lookbook-card-post-2')
        pendingFilter.resolve()

        await screen.findByTestId('community-feed-error')
        await waitFor(() => expect(grid()).toHaveAttribute('aria-busy', 'false'))
        expect(filter().textContent).toBe(applied)
        expect(active()).toHaveAttribute('id', 'lookbook-card-post-2')
        expect(active()).toBeVisible()
        await user.click(next())
        await screen.findByTestId('lookbook-card-post-3')
        expect(requests.at(-1)).toEqual({ mode: 'auto', cursor: oldCursor })
        failFilter = false
        await selectCommunityClimate(user, 'warm_dry')
        await screen.findByTestId('lookbook-card-post-warm')
        expect(requests.at(-1)).toEqual({ mode: 'warm_dry', cursor: null })
      } finally {
        pendingFilter.resolve()
      }
    })

    it('retires a held edge advance after leaving and revisiting its anchor', async () => {
      signIn()
      const page = Promise.withResolvers<void>()
      let requests = 0
      useMswHandlers(
        http.get(FEED_PATH, async ({ request }) => {
          if (!new URL(request.url).searchParams.has('cursor')) {
            return feedBody({
              items: [item(), item({ id: 'post-2' })],
              nextCursor: cursorFor(),
            })
          }
          requests++
          await page.promise
          return feedBody({ items: [item({ id: 'post-3' })] })
        })
      )
      try {
        const user = userEvent.setup()
        renderGrid()
        await screen.findByTestId('lookbook-card-post-1')
        const next = screen.getByTestId('community-feed-next')
        const previous = screen.getByTestId('community-feed-previous')
        await user.click(next)
        await screen.findByTestId('lookbook-card-post-2')
        await user.click(next)
        await waitFor(() => expect(requests).toBe(1))
        await user.click(previous)
        await screen.findByTestId('lookbook-card-post-1')
        await user.click(next)
        await screen.findByTestId('lookbook-card-post-2')
        page.resolve()
        await waitFor(() =>
          expect(screen.getByTestId('community-card-grid')).toHaveAttribute(
            'aria-busy',
            'false'
          )
        )
        expect(screen.getByTestId('lookbook-card-post-2')).toBeVisible()
        expect(screen.queryByTestId('lookbook-card-post-3')).toBeNull()
        await user.click(next)
        await screen.findByTestId('lookbook-card-post-3')
        expect(requests).toBe(1)
      } finally {
        page.resolve()
      }
    })

    it('keeps the first photo and Previous focus when a held page from the second photo fails', async () => {
      signIn()
      const reply = Promise.withResolvers<void>()
      useMswHandlers(
        http.get(FEED_PATH, async ({ request }) => {
          if (!new URL(request.url).searchParams.has('cursor')) {
            return feedBody({
              items: [item({ title: 'First photo' }), item({ id: 'post-2' })],
              nextCursor: cursorFor(),
            })
          }
          await reply.promise
          return errorBody(503, 'Temporary test outage', 'Service Unavailable')
        })
      )
      try {
        const user = userEvent.setup()
        renderGrid()
        await screen.findByTestId('lookbook-card-post-1')
        const next = screen.getByTestId('community-feed-next')
        const previous = screen.getByTestId('community-feed-previous')
        const grid = screen.getByTestId('community-card-grid')
        const live = screen.getByTestId('community-live-region')
        await user.click(next)
        await screen.findByTestId('lookbook-card-post-2')
        await user.click(next)
        await waitFor(() => expect(grid).toHaveAttribute('aria-busy', 'true'))
        await user.click(previous)
        await screen.findByTestId('lookbook-card-post-1')
        await waitFor(() => expect(live).toHaveTextContent('First photo'))

        reply.resolve()
        await waitFor(() => expect(grid).toHaveAttribute('aria-busy', 'false'))
        expect(previous).toHaveFocus()
        expect(screen.getByTestId('lookbook-card-post-1')).toBeVisible()
        expect(screen.queryByTestId('community-feed-next-error')).toBeNull()
        expect(live).toHaveTextContent('First photo')
      } finally {
        reply.resolve()
      }
    })

    it('keeps the current photo and exposes keyboard Retry when the server repeats a cursor', async () => {
      signIn()
      const repeated = cursorFor()
      const fresh = cursorFor({ id: 'fresh-page-anchor' })
      const requests: (string | null)[] = []
      useMswHandlers(
        http.get(FEED_PATH, ({ request }) => {
          const cursor = new URL(request.url).searchParams.get('cursor')
          requests.push(cursor)
          if (cursor === repeated)
            return feedBody({ items: [item()], nextCursor: repeated })
          if (cursor === fresh) return feedBody({ items: [item({ id: 'post-2' })] })
          return feedBody({
            items: [item()],
            nextCursor: requests.length === 1 ? repeated : fresh,
          })
        })
      )
      const user = userEvent.setup()
      renderGrid()
      await screen.findByTestId('lookbook-card-post-1')
      const next = screen.getByRole('button', { name: 'Next post' })
      await user.click(next)

      const retry = await screen.findByRole('button', {
        name: enUS.community.feed.retry,
      })
      expect(retry).toBe(next)
      expect(retry).toBeVisible()
      expect(retry).toHaveFocus()
      expect(retry).toHaveAttribute('aria-disabled', 'false')
      expect(screen.getByTestId('community-feed-next-error')).toBeVisible()
      expect(screen.getByTestId('lookbook-card-post-1')).toBeVisible()
      expect(requests).toEqual([null, repeated])
      await user.keyboard('{Enter}')
      const recovered = await screen.findByRole('button', { name: 'Next post' })
      expect(recovered).toBe(next)
      expect(recovered).toHaveFocus()
      expect(screen.getByTestId('lookbook-card-post-1')).toBeVisible()
      expect(screen.queryByTestId('community-feed-next-error')).toBeNull()
      expect(requests).toEqual([null, repeated, null])

      await user.keyboard('{Enter}')
      await screen.findByTestId('lookbook-card-post-2')
      expect(requests).toEqual([null, repeated, null, fresh])
    })

    it('retires the previous account photo and live copy while a new account loads', async () => {
      signIn()
      const newAccount = 'test-token-next-photo-member'
      const ready = Promise.withResolvers<void>()
      const started = Promise.withResolvers<void>()
      useMswHandlers(
        http.get(FEED_PATH, async ({ request }) => {
          if (request.headers.get('authorization') === `Bearer ${newAccount}`) {
            started.resolve()
            await ready.promise
            return feedBody({ items: [item({ id: 'new-account-photo' })] })
          }
          return feedBody({
            items: [
              item(),
              item({ id: 'old-account-photo', title: 'Old account photo' }),
            ],
          })
        })
      )
      try {
        const user = userEvent.setup()
        renderGrid()
        await screen.findByTestId('lookbook-card-post-1')
        await user.click(screen.getByTestId('community-feed-next'))
        const live = screen.getByTestId('community-live-region')
        await waitFor(() => expect(live).toHaveTextContent('Old account photo'))

        act(() => {
          signInFixtureMember(newAccount)
          window.dispatchEvent(new Event('couture:session'))
        })
        await started.promise
        expect(live).not.toHaveTextContent('Old account photo')
        expect(screen.queryByTestId('lookbook-card-old-account-photo')).toBeNull()
        ready.resolve()
        expect(await screen.findByTestId('lookbook-card-new-account-photo')).toBeVisible()
        expect(live).not.toHaveTextContent('Old account photo')
      } finally {
        ready.resolve()
      }
    })

    it('announces an empty terminal page once and keeps focus on Next', async () => {
      signIn()
      let terminalReads = 0
      useMswHandlers(
        http.get(FEED_PATH, ({ request }) => {
          if (!new URL(request.url).searchParams.has('cursor')) {
            return feedBody({ items: [item()], nextCursor: cursorFor() })
          }
          terminalReads++
          return feedBody({ items: [], nextCursor: null })
        })
      )
      const user = userEvent.setup()
      renderGrid()
      const active = await screen.findByTestId('lookbook-card-post-1')
      const live = screen.getByTestId('community-live-region')
      const next = screen.getByRole('button', { name: 'Next post' })
      await user.click(next)
      await waitFor(() => expect(live).toHaveTextContent(/last post/i))
      expect(within(live).getAllByText(/last post/i)).toHaveLength(1)
      expect(next).toHaveAttribute('aria-disabled', 'true')
      expect(next).toHaveFocus()
      expect(active).toBeVisible()
      await user.keyboard('{Enter}')
      expect(terminalReads).toBe(1)
    })
  })

  describe('card open', () => {
    it('6.1-WEB-066 records the open with the arm this client was serving', async () => {
      signIn()
      const opened: { postId: string; platform: string | null; body: unknown }[] = []
      // A pinned band with the `all` arm. The mode a reader chose and the arm
      // they were assigned are independent -- `resolveEffectiveMode` only
      // overrides `auto` -- so this is the response that proves the event carries
      // the arm rather than the filter.
      useMswHandlers(
        feedHandler({ items: [item()], mode: 'cold_dry', experimentVariant: 'all' }),
        http.post(OPENED_PATH, async ({ request, params }) => {
          opened.push({
            postId: String(params.postId),
            platform: request.headers.get('x-couture-platform'),
            body: await request.json(),
          })
          return HttpResponse.json({ tracked: true })
        })
      )
      const user = userEvent.setup()
      renderGrid({ activeTab: 'cold_dry' })

      await screen.findByTestId('lookbook-card-post-1')
      await user.click(screen.getByTestId('lookbook-open-post-1'))

      await waitFor(() => {
        expect(opened).toHaveLength(1)
      })
      expect(opened[0]?.postId).toBe('post-1')
      expect(opened[0]?.platform).toBe('web')
      // The WHOLE body, not just the one field. `openCommunityPostInputSchema` is
      // `.strict()` and the server decides `isSelf` from the stored author id, so
      // a client that helpfully sent its own would be rejected outright rather
      // than ignored.
      expect(opened[0]?.body).toEqual({ experimentVariant: 'all' })
    })

    it('6.1-WEB-067 opens the look whole, with the caption the grid clamps', async () => {
      signIn()
      useMswHandlers(
        feedHandler({ items: [item()] }),
        http.post(OPENED_PATH, () => HttpResponse.json({ tracked: true }))
      )
      const user = userEvent.setup()
      renderGrid()

      await screen.findByTestId('lookbook-card-post-1')
      await user.click(screen.getByTestId('lookbook-open-post-1'))

      const detail = await screen.findByTestId('community-detail')
      expect(
        within(detail).getByAltText(
          'A charcoal wool coat over a cream knit, with black ankle boots.'
        )
      ).toBeInTheDocument()
      expect(screen.getByTestId('community-detail-caption')).toHaveTextContent(
        'Layered wool over a merino base for a damp commute.'
      )
      expect(screen.getByTestId('community-detail-author')).toHaveTextContent(
        'Style Explorer 4F2A'
      )
      expect(screen.getByTestId('community-detail-band-post-1')).toHaveTextContent(
        'Temperate and dry'
      )
    })

    it('6.1-WEB-068 still opens the look when the open cannot be recorded', async () => {
      signIn()
      useMswHandlers(
        feedHandler({ items: [item()] }),
        http.post(OPENED_PATH, () => new HttpResponse(null, { status: 500 }))
      )
      const user = userEvent.setup()
      renderGrid()

      await screen.findByTestId('lookbook-card-post-1')
      await user.click(screen.getByTestId('lookbook-open-post-1'))

      // This route is measurement. A reader must not be kept from a photograph
      // because the beta gate's counter is down.
      expect(await screen.findByTestId('community-detail')).toBeInTheDocument()
      expect(screen.queryByTestId('community-feed-error')).not.toBeInTheDocument()
      expect(screen.queryByTestId('community-action-notice')).not.toBeInTheDocument()
    })

    // TEA sign-off L-3a: one full axe pass over the open grid ran past 5 s on a loaded host.
    it('6.1-WEB-069 has no axe violations with a look open', async () => {
      signIn()
      useMswHandlers(
        feedHandler({ items: [item()] }),
        http.post(OPENED_PATH, () => HttpResponse.json({ tracked: true }))
      )
      const user = userEvent.setup()
      const { container } = renderGrid()

      await screen.findByTestId('lookbook-card-post-1')
      await user.click(screen.getByTestId('lookbook-open-post-1'))
      await screen.findByTestId('community-detail')

      const results = await axe.run(container, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
      })
      expect(
        results.violations.map((violation) => violation.id),
        JSON.stringify(results.violations, null, 2)
      ).toEqual([])
    }, 15_000)
  })
})
