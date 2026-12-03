// Learning path Step 120: Count plural forms in every locale.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-120-count-plural-forms-in-every-locale
// Learning path Step 68: Five-tab navigation and back pattern.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-72-calm-community-with-an-empty-state
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-68-five-tab-navigation-and-back-pattern
// Story CC-7.11 D12 (TEA): the post detail's title and back are its app top bar's; the old detail
// title and Back ids are gone, so presence and absence read the detail layer itself.
// Story 6.7b owner: sponsored community CTAs on the Community screen, through the
// real HTTP boundary. Each card is found by its loaded content first, so every
// absence asserted below is an absence on a rendered card.
import { enterCommunitySpotlight, openCommunityPostComments } from './interactions'
import { feedJson, feedUrls, item, serveFeed, setMockParams } from './harness'
import { mockCapture, refreshEvents, webBrowser } from './mock-state'
import { act, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { userEvent as browserUser } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { expect, it, vi } from 'vitest'
import { CommunitySyncState } from '@couture/api-client'
import type { CommunitySponsorship } from '@couture/api-client/contracts/http'
import { CommunityScreen } from '@/src/features/community/community-screen'
import { getCommunityPostFromMobile } from '@/src/lib/community'
import { press } from '@/src/test-utils/press'
import { server } from '@/src/test-utils/msw/server'
import { mockAffiliateRedirectUrl } from '@/src/test-utils/msw/handlers'
import { screenFocus } from '@/src/test-utils/focus-effect'
import {
  expectNoSponsorshipPersisted,
  recordPersistedWrites,
} from '@/src/test-utils/persisted-writes'

const SPONSORSHIP: CommunitySponsorship = {
  partnerId: 'atelier-north',
  partnerDisplayName: 'Atelier North',
  offerId: 'offer-coat',
  offerTitle: 'Wool overcoat',
}

const ZERO = {
  counts: { applause: 0, love: 0, inspiration: 0 },
  total: 0,
  viewerReaction: null,
  revision: 0,
  generation: 0,
}

function serveClicks() {
  const bodies: unknown[] = []
  server.use(
    http.post('*/api/v1/commerce/affiliate/clicks', async ({ request }) => {
      bodies.push(await request.json())
      return HttpResponse.json(
        { data: { redirectUrl: mockAffiliateRedirectUrl } },
        { status: 201 }
      )
    })
  )
  return bodies
}

function serveSponsoredSpotlight() {
  server.use(
    http.get('*/api/v1/community/spotlight', () =>
      HttpResponse.json({
        data: {
          level: 'city',
          label: 'Lisbon',
          items: [
            {
              ...item({ id: 'spot-1', caption: 'Spotlight look' }),
              rank: 1,
              reactions: ZERO,
              sponsorship: SPONSORSHIP,
            },
          ],
          nextCursor: null,
        },
      })
    )
  )
}

/**
 * The real sync coordinator: its bootstrap rebuilds the feed with a live read,
 * then resolves every rendered post through `targets/resolve`, which takes no
 * sponsorship opt-in, and applies each copy over every surface.
 */
function serveRealSync() {
  let resolves = 0
  vi.spyOn(CommunitySyncState.prototype, 'start').mockImplementation(function (
    this: CommunitySyncState
  ) {
    void this.catchUp()
  })
  server.use(
    http.get('*/api/v1/community/events', () =>
      HttpResponse.json({
        data: {
          events: [],
          nextCursor: 'sponsored',
          hasMore: false,
          resyncRequired: false,
        },
      })
    ),
    http.post('*/api/v1/community/targets/resolve', async ({ request }) => {
      resolves++
      const body = (await request.json()) as { targets: { key: string }[] }
      return HttpResponse.json({
        data: {
          targets: body.targets.map(({ key }) => ({
            key,
            status: 'available',
            communityRevision: '1',
            post: item({ id: key, caption: `Resolved ${key}`, reactions: ZERO }),
            comment: null,
            parent: null,
            pageCursor: null,
            parentPageCursor: null,
            threadPosition: null,
          })),
        },
      })
    })
  )
  return { resolves: () => resolves }
}

const shown = () =>
  mockCapture.mock.calls
    .filter(([event]) => event === 'affiliate_cta_shown')
    .map(([, properties]) => properties as Record<string, unknown>)

// The CTA is activated with a real pointer click (Playwright, hit-tested at the
// element's centre), so a control laid over the Shop row would take the tap.
export function registerCommunitySponsoredCases() {
  it('6.7b-MOB-050 shows Partnered and the CTA on the sponsored feed card only', async () => {
    serveFeed(() =>
      feedJson({
        items: [
          item({ id: 'post-a', sponsorship: SPONSORSHIP }),
          item({ id: 'post-b', title: 'Plain look' }),
        ],
      })
    )

    await render(<CommunityScreen />)

    const sponsored = await screen.findByTestId('community-post-card-post-a')
    expect(
      within(sponsored).getByTestId('community-card-partnered-post-a').textContent
    ).toBe('Partnered')
    expect(sponsored.getAttribute('aria-label')).toBe(
      'Look by Style Explorer A1B2. Partnered with Atelier North'
    )
    expect(within(sponsored).getByTestId('community-card-shop-post-a').textContent).toBe(
      'Shop this look at Atelier North'
    )
    press(screen.getByTestId('community-feed-next'))
    const plain = await screen.findByTestId('community-card-title-post-b')
    expect(plain.textContent).toBe('Plain look')
    expect(screen.queryByTestId('community-card-partnered-post-b')).toBeNull()
    expect(screen.queryByTestId('community-card-shop-post-b')).toBeNull()
  })

  it('6.7b-MOB-059 a click on the feed card mints community_feed, then opens the in-app browser', async () => {
    const bodies = serveClicks()
    serveFeed(() =>
      feedJson({
        items: [
          item({ id: 'post-a', sponsorship: SPONSORSHIP }),
          item({ id: 'post-b', title: 'Plain look' }),
        ],
      })
    )

    await render(<CommunityScreen />)

    const sponsored = await screen.findByTestId('community-post-card-post-a')
    await browserUser.click(within(sponsored).getByTestId('community-card-shop-post-a'))

    await waitFor(() =>
      expect(webBrowser.openBrowserAsync).toHaveBeenCalledWith(mockAffiliateRedirectUrl)
    )
    expect(bodies).toEqual([
      { offerId: 'offer-coat', recommendationId: 'post-a', surface: 'community_feed' },
    ])
  })

  it('6.7b-MOB-060 persists no block from the feed, the deep-link card, the spotlight or its detail', async () => {
    // Structural guard: no mobile code keeps a community payload, so nothing can
    // render a block from a copy that outlived its live read.
    const writes = recordPersistedWrites()
    // Positive control: a write through Web Storage and one through the native
    // storage mock both reach the recorder, so an empty list below is evidence.
    localStorage.setItem('persisted-writes-probe', 'web-probe')
    localStorage.removeItem('persisted-writes-probe')
    await (await import('expo-secure-store')).setItemAsync('probe', 'native-probe')
    expect(writes()).toEqual(['persisted-writes-probe web-probe', 'probe native-probe'])
    const bodies = serveClicks()
    setMockParams({ source: 'notification', type: 'community', cardId: 'post-z' })
    server.use(
      http.get('*/api/v1/community/posts/post-z', () =>
        HttpResponse.json({ data: item({ id: 'post-z', sponsorship: SPONSORSHIP }) })
      )
    )
    serveFeed(() =>
      feedJson({ items: [item({ id: 'post-a', sponsorship: SPONSORSHIP })] })
    )
    serveSponsoredSpotlight()

    await render(<CommunityScreen />)

    const target = await screen.findByTestId('highlighted-community-card-post-z')
    await browserUser.click(within(target).getByTestId('community-card-shop-post-z'))
    press(screen.getByTestId('community-feed-next'))
    await browserUser.click(await screen.findByTestId('community-card-shop-post-a'))
    await enterCommunitySpotlight()
    const moduleItem = await screen.findByTestId('community-spotlight-item-spot-1')
    await browserUser.click(within(moduleItem).getByTestId('community-card-shop-spot-1'))
    await browserUser.click(within(moduleItem).getByTestId('community-card-open-spot-1'))
    await screen.findByTestId('community-spotlight-detail')
    const copies = await screen.findAllByTestId('community-card-shop-spot-1')
    await browserUser.click(copies.find((copy) => !moduleItem.contains(copy))!)
    await waitFor(() => expect(bodies).toHaveLength(4))
    await waitFor(() => expect(webBrowser.openBrowserAsync).toHaveBeenCalledTimes(4))

    expectNoSponsorshipPersisted(writes(), SPONSORSHIP)
  })

  it('6.7b-MOB-051 reports community_spotlight from the module card and its detail', async () => {
    const bodies = serveClicks()
    serveSponsoredSpotlight()

    await render(<CommunityScreen />)
    await enterCommunitySpotlight()

    const moduleItem = await screen.findByTestId('community-spotlight-item-spot-1')
    await browserUser.click(within(moduleItem).getByTestId('community-card-shop-spot-1'))
    await waitFor(() => expect(bodies).toHaveLength(1))

    await browserUser.click(within(moduleItem).getByTestId('community-card-open-spot-1'))
    await screen.findByTestId('community-spotlight-detail')
    const copies = await screen.findAllByTestId('community-card-shop-spot-1')
    expect(copies).toHaveLength(2)
    const detailCopy = copies.find((copy) => !moduleItem.contains(copy))
    expect(detailCopy).toBeDefined()
    await browserUser.click(detailCopy as HTMLElement)
    await waitFor(() => expect(bodies).toHaveLength(2))

    expect(bodies).toEqual([
      {
        offerId: 'offer-coat',
        recommendationId: 'spot-1',
        surface: 'community_spotlight',
      },
      {
        offerId: 'offer-coat',
        recommendationId: 'spot-1',
        surface: 'community_spotlight',
      },
    ])
    // The detail's copy is the same block on the same visit: one impression.
    expect(shown()).toEqual([
      {
        partner_id: 'atelier-north',
        offer_id: 'offer-coat',
        surface: 'community_spotlight',
        locale_region: 'US',
      },
    ])
  })

  it('6.7b-MOB-052 offers the CTA on a deep-linked card as a feed surface', async () => {
    const bodies = serveClicks()
    setMockParams({ source: 'notification', type: 'community', cardId: 'post-z' })
    server.use(
      http.get('*/api/v1/community/posts/post-z', () =>
        HttpResponse.json({
          data: item({ id: 'post-z', sponsorship: SPONSORSHIP }),
        })
      )
    )

    await render(<CommunityScreen />)

    const target = await screen.findByTestId('highlighted-community-card-post-z')
    expect(
      within(target).getByTestId('community-card-partnered-post-z').textContent
    ).toBe('Partnered')
    await browserUser.click(within(target).getByTestId('community-card-shop-post-z'))

    await waitFor(() =>
      expect(bodies).toEqual([
        { offerId: 'offer-coat', recommendationId: 'post-z', surface: 'community_feed' },
      ])
    )
  })

  it('6.7b-MOB-053 counts a block again on a new visit to the screen', async () => {
    serveFeed(() =>
      feedJson({ items: [item({ id: 'post-a', sponsorship: SPONSORSHIP })] })
    )

    await render(<CommunityScreen />)
    await screen.findByTestId('community-card-shop-post-a')
    await waitFor(() =>
      expect(shown()).toEqual([
        {
          partner_id: 'atelier-north',
          offer_id: 'offer-coat',
          surface: 'community_feed',
          locale_region: 'US',
        },
      ])
    )

    act(() => screenFocus.set(false))
    act(() => screenFocus.set(true))

    await waitFor(() => expect(shown()).toHaveLength(2))
    expect(shown()[1]).toEqual(shown()[0])
  })

  it('6.7b-MOB-054 keeps the live block when the sync revalidates rendered posts', async () => {
    // The real coordinator: its bootstrap resolves every rendered post through
    // `targets/resolve`, which takes no sponsorship opt-in, and applies each copy
    // over the feed, the deep-link card and the spotlight.
    const sync = serveRealSync()
    serveFeed(() =>
      feedJson({ items: [item({ id: 'post-a', sponsorship: SPONSORSHIP })] })
    )
    serveSponsoredSpotlight()

    await render(<CommunityScreen />)

    // The resolved copies landed: their captions replaced the live ones.
    await screen.findByTestId('community-card-title-post-a')
    await waitFor(() => expect(sync.resolves()).toBeGreaterThan(0))
    expect(sync.resolves()).toBeGreaterThan(0)
    expect(screen.getByTestId('community-card-shop-post-a').textContent).toBe(
      'Shop this look at Atelier North'
    )
    await enterCommunitySpotlight()
    const moduleItem = await screen.findByTestId('community-spotlight-item-spot-1')
    expect(
      within(moduleItem).getByTestId('community-card-partnered-spot-1').textContent
    ).toBe('Partnered')
    expect(
      within(moduleItem).getByTestId('community-card-shop-spot-1')
    ).toBeInTheDocument()
  })

  it('6.7b-MOB-055 a live rebuild without the block removes it from the feed and the spotlight', async () => {
    const sync = serveRealSync()
    let releaseRefresh!: () => void
    const refresh = new Promise<void>((resolve) => {
      releaseRefresh = resolve
    })
    // The first feed read carries the block for both posts; the sync's rebuild,
    // a later live read, carries none (the link ended or the viewer opted out).
    serveFeed(async (_url, index) => {
      if (index > 0) await refresh
      return feedJson({
        items:
          index === 0
            ? [
                item({ id: 'post-a', sponsorship: SPONSORSHIP }),
                item({ id: 'spot-1', caption: 'Spot in feed', sponsorship: SPONSORSHIP }),
              ]
            : [item({ id: 'post-a' }), item({ id: 'spot-1', caption: 'Spot in feed' })],
      })
    })
    serveSponsoredSpotlight()

    await render(<CommunityScreen />)
    try {
      await screen.findByTestId('community-card-shop-post-a')
      const back = await enterCommunitySpotlight()
      const moduleItem = await screen.findByTestId('community-spotlight-item-spot-1')
      await within(moduleItem).findByTestId('community-card-shop-spot-1')
      press(back)
    } finally {
      releaseRefresh()
    }

    // The rebuild and the resolve both landed.
    await screen.findByTestId('community-card-title-post-a')
    await waitFor(() => expect(sync.resolves()).toBeGreaterThan(0))
    await waitFor(() =>
      expect(screen.queryByTestId('community-card-shop-post-a')).toBeNull()
    )
    expect(screen.queryByTestId('community-card-partnered-post-a')).toBeNull()
    expect(
      screen.getByTestId('community-post-card-post-a').getAttribute('aria-label')
    ).toBe('Look by Style Explorer A1B2')
    await enterCommunitySpotlight()
    const module = await screen.findByTestId('community-spotlight-item-spot-1')
    expect(within(module).queryByTestId('community-card-shop-spot-1')).toBeNull()
    expect(within(module).queryByTestId('community-card-partnered-spot-1')).toBeNull()
    expect(within(module).getByTestId('community-post-card-spot-1')).toBeInTheDocument()
  })

  it.each([
    ['the newer read answers first', true],
    ['the older read answers first', false],
  ] as const)(
    '6.7b-MOB-056 the newest live answer wins when two reads of one post overlap (%s)',
    async (_case, newerFirst) => {
      // The older read: the notification's single-post read, held open. It
      // carries the block the link had when it started.
      let releaseOlder!: () => void
      const olderHeld = new Promise<void>((resolve) => {
        releaseOlder = resolve
      })
      let postReads = 0
      setMockParams({ source: 'notification', type: 'community', cardId: 'post-a' })
      server.use(
        http.get('*/api/v1/community/posts/post-a', async () => {
          postReads++
          if (postReads === 1) {
            await olderHeld
            return HttpResponse.json({
              data: item({
                id: 'post-a',
                title: 'Older read',
                sponsorship: SPONSORSHIP,
              }),
            })
          }
          // The refresh's re-read of the highlighted post.
          return HttpResponse.json({
            data: item({ id: 'post-a', title: 'Newer read' }),
          })
        })
      )
      // The newer reads: a pull to refresh started after the older read went
      // out; the link ended in between, so they carry no block. Each read has
      // its own title, so the screen shows which one it rendered.
      serveFeed((_url, index) =>
        feedJson({
          items: [
            item({ id: 'post-a', title: index === 0 ? 'First read' : 'Newer read' }),
          ],
        })
      )
      // The older read's own promise: it settles once the screen has recorded
      // its answer, and rejects if the single-post read's 2 s deadline aborted it.
      const olderAnswer = async () => {
        const read = vi.mocked(getCommunityPostFromMobile).mock.results[0]!
          .value as Promise<unknown>
        await expect(read).resolves.toMatchObject({
          title: 'Older read',
          sponsorship: SPONSORSHIP,
        })
      }

      await render(<CommunityScreen />)
      await screen.findByText('First read')
      await waitFor(() => expect(postReads).toBe(1))
      expect(vi.mocked(getCommunityPostFromMobile).mock.calls[0]?.[0]).toBe('post-a')
      await waitFor(() => expect(refreshEvents.onRefresh).toBeTypeOf('function'))

      if (!newerFirst) {
        releaseOlder()
        await act(olderAnswer)
        const olderCard = await screen.findByTestId('highlighted-community-card-post-a')
        expect(
          await within(olderCard).findByTestId('community-card-shop-post-a')
        ).toBeInTheDocument()
      }
      // Opening the comments retires the notification intent, so the older read
      // is not re-requested once it lands: its answer is the last word from
      // that call site, and only its start order can say it is stale.
      await openCommunityPostComments('post-a')
      act(() => refreshEvents.onRefresh!())
      // The refresh's feed read and its re-read of the highlighted post both
      // landed: the highlighted card shows their title.
      await waitFor(() => expect(postReads).toBe(2))
      await act(async () => {
        const refresh: unknown = vi.mocked(getCommunityPostFromMobile).mock.results[1]!
          .value
        await expect(refresh).resolves.toMatchObject({ title: 'Newer read' })
      })
      const highlighted = await screen.findByTestId('highlighted-community-card-post-a')
      await within(highlighted).findByText('Newer read')

      if (newerFirst) {
        // Released only now, so the older answer lands last. Awaited inside act,
        // so whatever its record changed has rendered before the checks below.
        releaseOlder()
        await act(olderAnswer)
      }

      const card = within(
        screen.getByTestId('highlighted-community-card-post-a')
      ).getByTestId('community-post-card-post-a')
      expect(within(card).getByText('Newer read')).toBeInTheDocument()
      await waitFor(() =>
        expect(within(card).queryByTestId('community-card-shop-post-a')).toBeNull()
      )
      expect(within(card).queryByTestId('community-card-partnered-post-a')).toBeNull()
    }
  )

  it('6.7b-MOB-057 a sponsored look revealed through New looks shows Partnered and the CTA', async () => {
    const sync = serveRealSync()
    // The first read shows post-a; the sync's rebuild, a live read, carries a
    // newly published sponsored look that waits in New looks. Its later copies
    // come from `targets/resolve`, which never carries the block.
    serveFeed((_url, index) =>
      feedJson({
        items:
          index === 0
            ? [item({ id: 'post-a' })]
            : [
                item({ id: 'post-new', caption: 'New look', sponsorship: SPONSORSHIP }),
                item({ id: 'post-a' }),
              ],
      })
    )

    await render(<CommunityScreen />)
    const reveal = await screen.findByRole('button', { name: 'Show 1 new look' })
    await waitFor(() => expect(sync.resolves()).toBeGreaterThan(0))
    expect(screen.queryByTestId('community-post-card-post-new')).toBeNull()

    press(reveal)

    // The revealed card is the resolved copy, with the rebuild's live answer.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Show 1 new look' })).toBeNull()
    )
    const card = await screen.findByTestId('community-post-card-post-new')
    expect(card).toBeVisible()
    expect(screen.queryByTestId('community-post-card-post-a')).toBeNull()
    expect(
      within(card).getByTestId('community-card-partnered-post-new').textContent
    ).toBe('Partnered')
    expect(within(card).getByTestId('community-card-shop-post-new').textContent).toBe(
      'Shop this look at Atelier North'
    )
    expect(card.getAttribute('aria-label')).toBe(
      'Look by Style Explorer A1B2. Partnered with Atelier North'
    )
    await browserUser.click(screen.getByTestId('community-feed-next'))
    expect(await screen.findByTestId('community-post-card-post-a')).toBeVisible()
    expect(screen.queryByTestId('community-post-card-post-new')).toBeNull()
  })

  it.each([
    [
      'a newer feed read without the block wins over an older spotlight page with it',
      true,
    ],
    [
      'a newer feed read with the block wins over an older spotlight page without it',
      false,
    ],
  ] as const)('6.7b-MOB-058 %s', async (_case, olderHasBlock) => {
    const sync = serveRealSync()
    // The older read: spotlight page one, which starts as the member resolves
    // and is held open until the newer feed read has landed.
    let releaseSpotlight!: () => void
    const spotlightHeld = new Promise<void>((resolve) => {
      releaseSpotlight = resolve
    })
    server.use(
      http.get('*/api/v1/community/spotlight', async () => {
        await spotlightHeld
        return HttpResponse.json({
          data: {
            level: 'city',
            label: 'Lisbon',
            items: [
              {
                ...item({ id: 'spot-1', caption: 'Spotlight look' }),
                rank: 1,
                reactions: ZERO,
                ...(olderHasBlock ? { sponsorship: SPONSORSHIP } : {}),
              },
            ],
            nextCursor: null,
          },
        })
      })
    )
    // The newer read: the sync's rebuild, which starts after page one did.
    serveFeed((_url, index) =>
      feedJson({
        items:
          index === 0
            ? [item({ id: 'post-a' })]
            : [
                item({
                  id: 'spot-1',
                  ...(olderHasBlock ? {} : { sponsorship: SPONSORSHIP }),
                }),
                item({ id: 'post-a' }),
              ],
      })
    )

    await render(<CommunityScreen />)
    await screen.findByTestId('community-post-card-post-a')
    await waitFor(() => expect(feedUrls.length).toBeGreaterThan(1))
    await waitFor(() => expect(sync.resolves()).toBeGreaterThan(0))
    releaseSpotlight()

    await enterCommunitySpotlight()
    const moduleItem = await screen.findByTestId('community-spotlight-item-spot-1')
    await within(moduleItem).findByTestId('community-post-card-spot-1')
    if (olderHasBlock) {
      expect(within(moduleItem).queryByTestId('community-card-shop-spot-1')).toBeNull()
      expect(
        within(moduleItem).queryByTestId('community-card-partnered-spot-1')
      ).toBeNull()
    } else {
      expect(
        within(moduleItem).getByTestId('community-card-shop-spot-1').textContent
      ).toBe('Shop this look at Atelier North')
      expect(
        within(moduleItem).getByTestId('community-card-partnered-spot-1').textContent
      ).toBe('Partnered')
    }
  })
}
