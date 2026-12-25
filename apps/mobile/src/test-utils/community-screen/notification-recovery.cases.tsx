// Learning path Step 120: Count plural forms in every locale.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-120-count-plural-forms-in-every-locale
// T05: actual screen/coordinator/HTTP wiring; only the external socket and native surfaces are controlled.
import { openCommunityClimate, openCommunityPostComments } from './interactions'
import { mockAccessibility } from './mock-state'
import { CommunitySyncState } from '@couture/api-client'
import type { ResolveCommunityTargetsInput } from '@couture/api-client/contracts/http'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Platform, findNodeHandle } from 'react-native'
import { render } from 'vitest-browser-react'
import { beforeAll, expect, it, vi } from 'vitest'
import { delay, http, HttpResponse } from 'msw'
import { CommunityScreen } from '@/src/features/community/community-screen'
import i18n from '@/src/lib/i18n'
import * as community from '@/src/lib/community'
import { setMobileAccessTokenResolver } from '@/src/lib/mobile-auth'
import { server } from '@/src/test-utils/msw/server'
import { press } from '@/src/test-utils/press'
import {
  feedJson,
  item,
  serveFeed,
  setMockParams,
  mockCapture,
  errorEnvelope,
  communityGateOpen,
} from './harness'

vi.mock('socket.io-client', () => ({
  io: () => {
    const callbacks = new Map<string, (...args: unknown[]) => void>()
    const socket = {
      on: (event: string, callback: (...args: unknown[]) => void) => {
        callbacks.set(event, callback)
        return socket
      },
      connect: () => queueMicrotask(() => callbacks.get('connect')?.()),
      disconnect: () => undefined,
      removeAllListeners: () => callbacks.clear(),
    }
    return socket
  },
}))
// Captured once before per-test spies; invoked with the original coordinator receiver.
// eslint-disable-next-line @typescript-eslint/unbound-method
const startCoordinator = CommunitySyncState.prototype.start
let actualCommunity: typeof community
const summary = {
  counts: { applause: 0, love: 0, inspiration: 0 },
  total: 0,
  viewerReaction: null,
  revision: 0,
  generation: 0,
}
const post = (id = 'post-a') => item({ id, reactions: summary })
const rootComment = {
  id: 'target-root',
  postId: 'post-a',
  parentId: null,
  body: 'Exact parent context',
  author: 'Explorer',
  isOwn: false,
  unavailable: false,
  publicationSequence: 1,
  publishedAt: '2026-10-19T11:00:00Z',
  replyCount: 1,
}
const reply = {
  ...rootComment,
  id: 'target-reply',
  parentId: 'target-root',
  body: 'Exact notification reply',
  publicationSequence: 2,
  replyCount: 0,
}
const gateUnavailable = () =>
  HttpResponse.json(
    {
      statusCode: 503,
      error: 'Service Unavailable',
      code: 'unavailable',
      retryAfterSeconds: 0,
      message: 'Access could not be verified.',
    },
    { status: 503 }
  )
function deferred() {
  let release!: () => void
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  return { promise, release }
}
function notification(kind: 'card' | 'reply' | 'root' = 'reply') {
  setMockParams({
    source: 'notification',
    type: 'community',
    cardId: 'post-a',
    ...(kind === 'reply' ? { commentId: reply.id, parentId: rootComment.id } : {}),
    ...(kind === 'root' ? { commentId: rootComment.id } : {}),
  })
}
function available(
  target: ResolveCommunityTargetsInput['targets'][number],
  revision: number,
  offBandPost = false
) {
  return {
    key: target.key,
    status: 'available',
    communityRevision: String(revision),
    post:
      offBandPost && target.postId === 'post-a'
        ? { ...post(target.postId), climateBand: 'cold_dry' }
        : post(target.postId),
    comment: !target.commentId
      ? null
      : target.commentId === rootComment.id
        ? rootComment
        : reply,
    parent: target.commentId === reply.id ? rootComment : null,
    pageCursor: null,
    parentPageCursor: null,
    threadPosition: target.commentId ? 1 : null,
  }
}
function journey(
  options: {
    live?: boolean
    notification?: (call: number) => Promise<void>
    unavailableNotification?: boolean
    removedChild?: boolean
    offPagePost?: boolean
  } = {}
) {
  const syncs: CommunitySyncState[] = []
  vi.spyOn(CommunitySyncState.prototype, 'start').mockImplementation(function (
    this: CommunitySyncState,
    ...args: Parameters<CommunitySyncState['start']>
  ) {
    syncs.push(this)
    if (options.live) startCoordinator.apply(this, args)
  })
  const state = {
    revision: 0,
    hidden: false,
    published: false,
    failInsert: false,
    // How many reads of the thread the gate refuses first, as an overloaded API does.
    refusedThreadReads: 0,
    holdInsert: undefined as (() => Promise<void>) | undefined,
    notificationCalls: 0,
  }
  const rootRequests: URL[] = [],
    replyRequests: URL[] = [],
    eventStarts: number[] = [],
    targetBodies: ResolveCommunityTargetsInput[] = []
  const pending: Promise<unknown>[] = []
  const realClient = actualCommunity.communitySyncFromMobile
  vi.spyOn(community, 'communitySyncFromMobile').mockImplementation((...args) => {
    const client = realClient(...args)
    return {
      ...client,
      resolve: (...input) => {
        const flight = client.resolve(...input)
        if (input[0].targets.some((target) => target.key === 'notification')) {
          pending.push(flight)
          void flight.catch(() => undefined)
        }
        return flight
      },
    }
  })
  serveFeed(() =>
    feedJson({
      items: [
        ...(state.hidden || options.offPagePost ? [] : [post()]),
        state.published ? post('post-new') : post('post-b'),
      ],
    })
  )
  server.use(
    http.get('*/api/v1/community/events', () => {
      eventStarts.push(performance.now())
      return HttpResponse.json({
        data: {
          events: state.revision
            ? [
                {
                  version: 1,
                  kind: state.published ? 'post.published' : 'reactions.changed',
                  postId: state.published
                    ? 'post-new'
                    : options.offPagePost
                      ? 'post-a'
                      : 'post-b',
                  communityRevision: String(state.revision),
                },
              ]
            : [],
          nextCursor: 'notification-recovery',
          hasMore: false,
          resyncRequired: false,
        },
      })
    }),
    http.post('*/api/v1/community/targets/resolve', async ({ request }) => {
      const body = (await request.json()) as ResolveCommunityTargetsInput
      targetBodies.push(body)
      if (body.targets[0]?.key === 'notification')
        await options.notification?.(++state.notificationCalls)
      if (body.targets.length === 1 && body.targets[0]?.postId === 'post-new')
        await state.holdInsert?.()
      if (
        state.failInsert &&
        body.targets.length === 1 &&
        body.targets[0]?.postId === 'post-new'
      ) {
        state.failInsert = false
        return errorEnvelope(503, 'Unavailable')
      }
      return HttpResponse.json({
        data: {
          targets: body.targets.map((target) =>
            (state.hidden &&
              target.key !== 'notification' &&
              target.postId === 'post-a') ||
            (options.unavailableNotification && target.key === 'notification')
              ? { key: target.key, status: 'unavailable' }
              : options.removedChild && target.key === 'notification'
                ? { ...available(target, state.revision), comment: null, parent: null }
                : available(target, state.revision, options.offPagePost)
          ),
        },
      })
    }),
    http.get('*/api/v1/community/posts/:postId/comments', ({ request, params }) => {
      rootRequests.push(new URL(request.url))
      if (state.refusedThreadReads > 0) {
        state.refusedThreadReads--
        return gateUnavailable()
      }
      return state.hidden && params.postId === 'post-a'
        ? errorEnvelope(404, 'Community post not found.')
        : HttpResponse.json({
            data: {
              items: params.postId === 'post-a' ? [rootComment] : [],
              nextCursor: null,
              snapshot: 2,
              hasNewer: false,
            },
          })
    }),
    http.get(
      '*/api/v1/community/posts/post-a/comments/target-root/replies',
      ({ request }) => {
        replyRequests.push(new URL(request.url))
        return HttpResponse.json({
          data: { items: [reply], nextCursor: null, snapshot: 2, hasNewer: false },
        })
      }
    ),
    http.get('*/api/v1/community/posts/:postId/comment-submissions', () =>
      HttpResponse.json({ data: { items: [], nextCursor: null } })
    )
  )
  return {
    state,
    rootRequests,
    replyRequests,
    eventStarts,
    targetBodies,
    pending,
    sync: () => syncs[0]!,
    catchUp: () =>
      act(async () => {
        await syncs[0]!.catchUp()
      }),
  }
}
function recordFocus() {
  Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true })
  const handles = new Map<unknown, number>()
  const handle = (node: unknown) => {
    if (!handles.has(node)) handles.set(node, handles.size + 700)
    return handles.get(node)!
  }
  vi.mocked(findNodeHandle).mockImplementation(handle)
  return handle
}
async function exactReplyFocus(handle: ReturnType<typeof recordFocus>) {
  const target = await screen.findByTestId('comment-target-reply')
  await waitFor(() =>
    expect(mockAccessibility.setAccessibilityFocus).toHaveBeenCalledWith(handle(target))
  )
  await waitFor(() => expect(screen.getByText(reply.body)).toBeVisible())
}

export function registerCommunityNotificationRecoveryCases() {
  beforeAll(async () => {
    actualCommunity = await vi.importActual<typeof community>('@/src/lib/community')
  })

  it('retains the off-band notification photo through its exact reply sheet and a realtime update', async () => {
    const held = deferred()
    const handle = recordFocus()
    const f = journey({ offPagePost: true, notification: () => held.promise })
    notification()
    try {
      await render(<CommunityScreen />)
      await screen.findByTestId('community-post-card-post-b')
      expect(screen.queryByTestId('community-post-card-post-a')).toBeNull()
      await waitFor(() => expect(f.state.notificationCalls).toBe(1))
      await act(async () => {
        held.release()
        await Promise.allSettled(f.pending)
      })

      await exactReplyFocus(handle)
      expect(screen.getByTestId('community-post-card-post-a')).toBeInTheDocument()
      expect(screen.queryByTestId('community-post-card-post-b')).toBeNull()
      press(screen.getByRole('button', { name: 'Close comments' }))
      await waitFor(() => expect(screen.queryByTestId('comments-sheet')).toBeNull())
      expect(screen.getByTestId('community-post-card-post-a')).toBeVisible()
      expect(screen.queryByTestId('community-post-card-post-b')).toBeNull()
      await f.catchUp()
      const readsBeforeUpdate = f.targetBodies.length
      f.state.revision++
      await f.catchUp()
      expect(
        f.targetBodies
          .slice(readsBeforeUpdate)
          .flatMap(({ targets }) => targets.map(({ postId }) => postId))
      ).toContain('post-a')
      expect(screen.getByTestId('community-post-card-post-a')).toBeVisible()
      expect(screen.queryByTestId('community-post-card-post-b')).toBeNull()
    } finally {
      held.release()
      await Promise.allSettled(f.pending)
    }
  })

  it('focuses and announces the surviving photo when the open post detail is removed', async () => {
    const handle = recordFocus()
    const f = journey()
    await render(<CommunityScreen />)
    press(await screen.findByTestId('community-card-title-post-a'))
    await screen.findByTestId('community-post-detail')
    await f.catchUp()
    const focus = mockAccessibility.setAccessibilityFocus
    const announce = mockAccessibility.announceForAccessibility
    focus.mockClear()
    announce.mockClear()

    f.state.hidden = true
    f.state.revision++
    await f.catchUp()
    await waitFor(() => expect(screen.queryByTestId('community-post-detail')).toBeNull())
    const survivor = await screen.findByTestId('community-card-title-post-b')
    expect(screen.queryByTestId('community-post-card-post-a')).toBeNull()
    const expected = i18n.t('community.photoBrowser.announce', {
      title:
        post('post-b').title ||
        i18n.t('community.card.label', { author: post('post-b').author.displayName }),
    })
    await waitFor(() => {
      expect(focus).toHaveBeenLastCalledWith(handle(survivor))
      expect(
        announce.mock.calls.filter(([message]) => message === expected)
      ).toHaveLength(1)
    })
  })

  it.each(['current', 'post-a', 'post-b'] as const)(
    'T07 C02 unavailable notification evicts independently and retains intent ownership for %s',
    async (opened) => {
      const held = deferred(),
        f = journey({ notification: () => held.promise, unavailableNotification: true })
      notification()
      try {
        await render(<CommunityScreen />)
        await screen.findByTestId('community-post-card-post-a')
        await waitFor(() => expect(f.state.notificationCalls).toBe(1))
        if (opened !== 'current') {
          if (opened === 'post-b') {
            press(screen.getByTestId('community-feed-next'))
            await screen.findByTestId('community-post-card-post-b')
          }
          await openCommunityPostComments(opened)
          await screen.findByRole('button', { name: 'Close comments' })
          fireEvent.change(screen.getByLabelText('Add a comment'), {
            target: { value: 'Unrelated owned draft' },
          })
          expect(screen.getByLabelText('Add a comment')).toHaveValue(
            'Unrelated owned draft'
          )
        }
        expect(f.pending.length).toBeGreaterThan(0)
        await act(async () => {
          held.release()
          await Promise.allSettled(f.pending)
        })
        if (opened === 'current') await screen.findByTestId('deep-link-info-banner')
        else expect.soft(screen.queryByTestId('deep-link-info-banner')).toBeNull()
        await waitFor(() =>
          expect(screen.queryByTestId('community-post-card-post-a')).toBeNull()
        )
        await communityGateOpen()
        await waitFor(() =>
          expect(screen.getByTestId('community-post-card-post-b')).toBeVisible()
        )
        if (opened === 'post-b') {
          await waitFor(() =>
            expect(screen.getByRole('button', { name: 'Close comments' })).toBeVisible()
          )
          expect(screen.getByLabelText('Add a comment')).toHaveValue(
            'Unrelated owned draft'
          )
        } else expect(screen.queryByRole('button', { name: 'Close comments' })).toBeNull()
        expect(screen.queryByTestId('comment-target-reply')).toBeNull()
        expect(
          mockCapture.mock.calls.filter(([event]) => event === 'deep_link_invalid')
        ).toEqual([])
      } finally {
        held.release()
        await Promise.allSettled(f.pending)
      }
    }
  )

  it('T07 C02 an available post with a removed child keeps its visible card', async () => {
    const held = deferred(),
      f = journey({ notification: () => held.promise, removedChild: true })
    notification()
    try {
      await render(<CommunityScreen />)
      await screen.findByTestId('community-post-card-post-a')
      await waitFor(() => expect(f.state.notificationCalls).toBe(1))
      await act(async () => {
        held.release()
        await Promise.allSettled(f.pending)
      })
      await communityGateOpen()
      await waitFor(() =>
        expect(screen.getByTestId('community-post-card-post-a')).toBeVisible()
      )
      expect(screen.queryByTestId('deep-link-info-banner')).toBeNull()
      expect(screen.queryByTestId('comment-target-reply')).toBeNull()
    } finally {
      held.release()
      await Promise.allSettled(f.pending)
    }
  })

  it('T05 A07 evicts an open post before same-pass reconciliation while a surviving card stays available', async () => {
    const f = journey()
    await render(<CommunityScreen />)
    await screen.findByTestId('community-post-card-post-a')
    await f.catchUp()
    await openCommunityPostComments('post-a')
    await screen.findByText(rootComment.body)
    const before = f.rootRequests.length
    f.state.hidden = true
    f.state.revision++
    await f.catchUp()
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Close comments' })).toBeNull()
    )
    expect(f.rootRequests).toHaveLength(before)
    await waitFor(() =>
      expect(screen.queryByTestId('community-post-card-post-a')).toBeNull()
    )
    await communityGateOpen()
    await waitFor(() =>
      expect(screen.getByTestId('community-post-card-post-b')).toBeVisible()
    )
    expect(screen.getByTestId('community-card-title-post-b')).not.toHaveAttribute(
      'aria-disabled',
      'true'
    )
  })

  it('T05 A08 automatically recovers failed buffer insertion on a quiet healthy connection within the original bounds', async () => {
    const handle = recordFocus()
    const f = journey({ live: true })
    await render(<CommunityScreen />)
    await screen.findByTestId('community-post-card-post-a')
    await f.catchUp()
    f.state.published = true
    f.state.revision++
    await f.catchUp()
    f.state.failInsert = true
    const before = f.eventStarts.length
    const started = performance.now()
    press(await screen.findByRole('button', { name: 'Show 1 new look' }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Show 1 new look' })).toBeNull()
    )
    expect(screen.queryByTestId('community-post-card-post-a')).toBeNull()
    const restored = await screen.findByRole(
      'button',
      { name: 'Show 1 new look' },
      { timeout: 10000 }
    )
    expect(performance.now() - started).toBeLessThan(10000)
    expect(f.eventStarts[before]! - started).toBeLessThanOrEqual(8000)
    expect(screen.queryByTestId('community-post-card-post-new')).toBeNull()
    const announce = mockAccessibility.announceForAccessibility
    announce.mockClear()
    restored.focus()
    expect(restored).toHaveFocus()
    press(restored)
    expect(await screen.findByTestId('community-post-card-post-new')).toBeVisible()
    expect(screen.queryByTestId('community-post-card-post-a')).toBeNull()
    const title = screen.getByTestId('community-card-title-post-new')
    await waitFor(() =>
      expect(mockAccessibility.setAccessibilityFocus).toHaveBeenLastCalledWith(
        handle(title)
      )
    )
    const name = i18n.t('community.card.label', {
      author: post('post-new').author.displayName,
    })
    const message = i18n.t('community.photoBrowser.announce', { title: name })
    expect(announce.mock.calls.filter(([text]) => text === message)).toHaveLength(1)
    expect(restored).not.toBeInTheDocument()
    press(screen.getByTestId('community-feed-next'))
    expect(await screen.findByTestId('community-post-card-post-a')).toBeVisible()
    expect(screen.queryByTestId('community-post-card-post-new')).toBeNull()
  }, 15000)

  it('settles an explicit new look without stealing focus from the climate sheet', async () => {
    const handle = recordFocus()
    const f = journey()
    await render(<CommunityScreen />)
    await screen.findByTestId('community-post-card-post-a')
    await f.catchUp()
    f.state.published = true
    f.state.revision++
    await f.catchUp()
    const pill = await screen.findByTestId('community-new-looks-pill')
    const held = deferred()
    const started = deferred()
    f.state.holdInsert = () => {
      started.release()
      return held.promise
    }
    try {
      pill.focus()
      expect(pill).toHaveFocus()
      press(pill)
      await started.promise
      const sheet = await openCommunityClimate()
      const choice = sheet.getByTestId('community-filter-chip-auto')
      choice.focus()
      expect(choice).toHaveFocus()
      held.release()

      const title = await screen.findByTestId('community-card-title-post-new')
      expect(pill).not.toBeInTheDocument()
      expect(choice).toHaveFocus()
      expect(mockAccessibility.setAccessibilityFocus).not.toHaveBeenCalledWith(
        handle(title)
      )
    } finally {
      held.release()
    }
  })

  it.each(['visible', 'withdrawn'] as const)(
    'T05 A10 held reply target retries unrelated invalidation and fences %s',
    async (outcome) => {
      const held = deferred(),
        handle = recordFocus()
      const f = journey({
        notification: async (call) => {
          if (call === 1) await held.promise
        },
      })
      notification()
      try {
        await render(<CommunityScreen />)
        await waitFor(() => expect(f.state.notificationCalls).toBe(1))
        await f.catchUp()
        f.state.revision++
        f.state.hidden = outcome === 'withdrawn'
        await f.catchUp()
        await act(async () => {
          held.release()
          await Promise.allSettled(f.pending)
        })
        await waitFor(() => expect(f.state.notificationCalls).toBe(2))
        if (outcome === 'visible') {
          await exactReplyFocus(handle)
          expect(f.replyRequests).toHaveLength(1)
        } else {
          await act(async () => {
            await Promise.allSettled(f.pending)
          })
          expect(screen.queryByRole('button', { name: 'Close comments' })).toBeNull()
          expect(f.rootRequests).toHaveLength(0)
          await communityGateOpen()
          await waitFor(() =>
            expect(screen.getByTestId('community-post-card-post-b')).toBeVisible()
          )
        }
        expect(
          f.targetBodies.filter((body) => body.targets[0]?.key === 'notification')
        ).toEqual([
          {
            targets: [
              {
                key: 'notification',
                postId: 'post-a',
                commentId: reply.id,
                parentId: rootComment.id,
              },
            ],
          },
          {
            targets: [
              {
                key: 'notification',
                postId: 'post-a',
                commentId: reply.id,
                parentId: rootComment.id,
              },
            ],
          },
        ])
      } finally {
        held.release()
        await Promise.allSettled(f.pending)
      }
    }
  )

  it('T05 A11 a root-comment tap opens and focuses that comment across a foreground resync', async () => {
    const held = deferred(),
      handle = recordFocus()
    const f = journey({
      notification: async (call) => {
        if (call === 1) await held.promise
      },
    })
    notification('root')
    try {
      await render(<CommunityScreen />)
      await waitFor(() => expect(f.state.notificationCalls).toBe(1))
      // iOS delivers a background tap while the app returns to the foreground, so the
      // coordinator's foreground resync runs while the target is still resolving.
      await act(async () => {
        f.sync().foreground()
        await f.sync().catchUp()
      })
      await act(async () => {
        held.release()
        await Promise.allSettled(f.pending)
      })
      const target = await screen.findByTestId('comment-target-root')
      await waitFor(() =>
        expect(mockAccessibility.setAccessibilityFocus).toHaveBeenCalledWith(
          handle(target)
        )
      )
      await waitFor(() => expect(screen.getByText(rootComment.body)).toBeVisible())
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Close comments' })).toBeVisible()
      )
    } finally {
      held.release()
      await Promise.allSettled(f.pending)
    }
  })

  // Nightly run 51737975815, iOS "tap --case background": the member returned through a comment
  // notification while the API was refusing reads as unavailable. The thread stayed on
  // "Comments could not be updated" although the connection had recovered.
  it('a notification reply still opens when the gate refuses the first thread read after a resume', async () => {
    const held = deferred(),
      handle = recordFocus()
    const f = journey({
      live: true,
      notification: async (call) => {
        if (call === 1) await held.promise
      },
    })
    notification()
    try {
      await render(<CommunityScreen />)
      await waitFor(() => expect(f.state.notificationCalls).toBe(1))
      await act(async () => {
        f.sync().foreground()
        await f.sync().catchUp()
      })
      f.state.refusedThreadReads = 1
      await act(async () => {
        held.release()
        await Promise.allSettled(f.pending)
      })
      await exactReplyFocus(handle)
      expect(f.state.refusedThreadReads).toBe(0)
      expect(screen.queryByText(i18n.t('community.comments.failed'))).toBeNull()
    } finally {
      held.release()
      await Promise.allSettled(f.pending)
    }
  })

  it('T05 B05 a mutation-fenced held reply target cannot open a sheet or request ordinary roots', async () => {
    const held = deferred(),
      f = journey({ notification: () => held.promise })
    notification()
    server.use(
      http.put('*/api/v1/community/posts/post-a/reaction', () =>
        errorEnvelope(404, 'Community post not found.')
      )
    )
    try {
      await render(<CommunityScreen />)
      await waitFor(() => expect(f.state.notificationCalls).toBe(1))
      // The notification is held, so waiting for the feed card here cannot race
      // past the fence; the spotlight read on mount may land first.
      await communityGateOpen()
      press(
        within(await screen.findByTestId('community-post-card-post-a')).getByRole(
          'button',
          { name: 'Applaud, 0' }
        )
      )
      await waitFor(() =>
        expect(screen.queryByTestId('community-post-card-post-a')).toBeNull()
      )
      await act(async () => {
        held.release()
        await Promise.allSettled(f.pending)
      })
      expect(screen.queryByRole('button', { name: 'Close comments' })).toBeNull()
      expect(f.rootRequests).toHaveLength(0)
      await waitFor(() =>
        expect(screen.getByTestId('community-post-card-post-b')).toBeVisible()
      )
    } finally {
      held.release()
      await Promise.allSettled(f.pending)
    }
  })

  it.each(['reply', 'card', 'missing-card'] as const)(
    'T05 A11 explicit close retires late %s intent while preserving authoritative card results',
    async (kind) => {
      const held = deferred(),
        f = journey({ notification: () => held.promise })
      notification(kind === 'reply' ? 'reply' : 'card')
      let cardStarted = false
      server.use(
        http.get('*/api/v1/community/posts/post-a', async () => {
          cardStarted = true
          await held.promise
          return kind === 'missing-card'
            ? errorEnvelope(404, 'Community post not found.')
            : HttpResponse.json({
                data: { ...post(), title: 'Independent late card stays authoritative' },
              })
        })
      )
      try {
        await render(<CommunityScreen />)
        await waitFor(() =>
          expect(kind === 'reply' ? f.state.notificationCalls > 0 : cardStarted).toBe(
            true
          )
        )
        await openCommunityPostComments('post-a')
        await screen.findByText(rootComment.body)
        press(screen.getByRole('button', { name: 'Close comments' }))
        const before = f.rootRequests.length
        await act(async () => {
          held.release()
          await Promise.allSettled(f.pending)
          await Promise.allSettled(
            vi
              .mocked(community.getCommunityPostFromMobile)
              .mock.results.map((result): unknown => result.value)
          )
        })
        expect(screen.queryByRole('button', { name: 'Close comments' })).toBeNull()
        expect(f.rootRequests).toHaveLength(before)
        if (kind === 'missing-card') {
          await waitFor(() =>
            expect(screen.queryByTestId('community-post-card-post-a')).toBeNull()
          )
          await communityGateOpen()
          await waitFor(() =>
            expect(screen.getByTestId('community-post-card-post-b')).toBeVisible()
          )
        } else {
          if (kind === 'card')
            await screen.findByText('Independent late card stays authoritative')
          await openCommunityPostComments('post-a')
          await screen.findByText(rootComment.body)
          await f.catchUp()
          expect(
            f.rootRequests.slice(before).every((url) => !url.searchParams.has('cursor'))
          ).toBe(true)
          expect(f.replyRequests).toHaveLength(0)
          expect(screen.queryByTestId('comment-target-reply')).toBeNull()
        }
      } finally {
        held.release()
        await Promise.allSettled(f.pending)
      }
    }
  )

  it.each(['card', 'reply'] as const)(
    'T05 B04 retries a timed-out %s notification attempt and resolves within10s without invalid-link analytics',
    async (kind) => {
      const handle = recordFocus()
      const firstFinished = deferred()
      const f = journey({
        notification: async (call) => {
          if (call === 1) {
            await delay(2300)
            firstFinished.release()
          }
        },
      })
      notification(kind)
      let cards = 0
      server.use(
        http.get('*/api/v1/community/posts/post-a', async () => {
          if (++cards === 1) {
            await delay(2300)
            firstFinished.release()
          }
          return HttpResponse.json({ data: post() })
        })
      )
      const started = performance.now()
      try {
        await render(<CommunityScreen />)
        await waitFor(() =>
          expect(kind === 'reply' ? f.state.notificationCalls : cards).toBeGreaterThan(0)
        )
        if (kind === 'reply') await exactReplyFocus(handle)
        else await screen.findByTestId('highlighted-community-card-post-a')
        expect(performance.now() - started).toBeLessThan(10000)
        expect(kind === 'reply' ? f.state.notificationCalls : cards).toBe(2)
        expect(
          mockCapture.mock.calls.filter(([name]) => name === 'deep_link_invalid')
        ).toEqual([])
      } finally {
        await firstFinished.promise
        await Promise.allSettled(f.pending)
      }
    },
    12000
  )

  it('T05 B03 starts the card HTTP deadline after a delayed bearer acquisition inside the10s operation', async () => {
    journey()
    const view = await render(<CommunityScreen />)
    await screen.findByTestId('community-post-card-post-a')
    const started = performance.now()
    const ready = new Promise<string>((resolve) =>
      setTimeout(() => resolve('session-token'), 2300)
    )
    const restore = setMobileAccessTokenResolver(() => ready)
    const starts: number[] = []
    server.use(
      http.get('*/api/v1/community/posts/post-a', async () => {
        starts.push(performance.now())
        await delay(100)
        return HttpResponse.json({ data: post() })
      })
    )
    try {
      notification('card')
      await view.rerender(<CommunityScreen />)
      await screen.findByTestId('highlighted-community-card-post-a')
      expect(performance.now() - started).toBeLessThan(10000)
      expect(starts).toHaveLength(1)
      expect(starts[0]! - started).toBeGreaterThanOrEqual(2300)
      expect(
        mockCapture.mock.calls.filter(([name]) => name === 'deep_link_invalid')
      ).toEqual([])
    } finally {
      restore()
      await ready
    }
  }, 12000)

  it.each(['card', 'reply'] as const)(
    'T05 B04 exhausted %s attempts retain unavailable feedback without invalid intent or a sheet',
    async (kind) => {
      const f = journey()
      notification(kind)
      const starts: number[] = []
      const unavailable = () => {
        starts.push(performance.now())
        return errorEnvelope(503, 'Dependency unavailable')
      }
      server.use(
        http.get('*/api/v1/community/posts/post-a', unavailable),
        http.post('*/api/v1/community/targets/resolve', unavailable)
      )
      await render(<CommunityScreen />)
      await waitFor(() => expect(starts.length).toBeGreaterThan(1))
      expect(screen.queryByTestId('deep-link-info-banner')).toBeNull()
      // Observe the terminal UI after the unchanged10s operation expires.
      // The separate request-start assertion keeps every attempt inside that bound.
      const notice = await screen.findByTestId(
        'deep-link-info-banner',
        {},
        { timeout: 11000 }
      )
      expect(notice).toHaveTextContent(
        'Community is temporarily unavailable. Your draft is saved.'
      )
      expect(starts.at(-1)! - starts[0]!).toBeLessThan(10000)
      expect(starts.length).toBeLessThanOrEqual(41)
      expect(
        mockCapture.mock.calls.filter(([name]) => name === 'deep_link_invalid')
      ).toEqual([])
      expect(screen.queryByRole('button', { name: 'Close comments' })).toBeNull()
      expect(screen.queryByTestId('highlighted-community-card-post-a')).toBeNull()
      press(screen.getByTestId('community-feed-next'))
      await waitFor(() =>
        expect(screen.getByTestId('community-post-card-post-b')).toBeVisible()
      )
      await Promise.allSettled(f.pending)
    },
    13000
  )
}
