// Learning path Step 44: Community city spotlight.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-44-community-city-spotlight
// Story 6.6: the web City Spotlight wrappers against MSW.
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  COMMUNITY_CURSOR_INVALID_MESSAGE,
  COMMUNITY_FEED_DISABLED_MESSAGE,
} from '@couture/api-client/contracts/http'
import { useMswHandlers } from '../test-utils/msw/runtime'
import {
  communityCommentsCreateFromWeb,
  communityCommentsRepliesFromWeb,
  communityCommentsRootsFromWeb,
  communityCommentsSubmissionsFromWeb,
  communityFailureReason,
  getCommunityFeedFromWeb,
  getCommunitySpotlightFromWeb,
  openCommunitySpotlightPostFromWeb,
} from './community'
import { WEB_ACCESS_TOKEN_STORAGE_KEY } from './wardrobe'

const SPOTLIGHT_PATH = '/api/v1/community/spotlight'

const page = {
  level: 'region',
  label: 'Lisboa',
  items: [],
  nextCursor: null,
}

describe('City Spotlight web wrappers (Story 6.6)', () => {
  beforeEach(() => {
    window.sessionStorage.setItem(WEB_ACCESS_TOKEN_STORAGE_KEY, 'test-access-token')
  })

  it('6.6-WEB-010 negotiates reactions and forwards the cursor and limit', async () => {
    const seen: { reactions: string | null; platform: string | null; query: string }[] =
      []
    useMswHandlers(
      http.get(SPOTLIGHT_PATH, ({ request }) => {
        seen.push({
          reactions: request.headers.get('x-couture-reactions'),
          platform: request.headers.get('x-couture-platform'),
          query: new URL(request.url).search,
        })
        return HttpResponse.json({ data: page })
      })
    )

    await expect(
      getCommunitySpotlightFromWeb({ cursor: 'next', limit: 12 })
    ).resolves.toEqual(page)
    await getCommunitySpotlightFromWeb()
    expect(seen).toEqual([
      { reactions: '1', platform: 'web', query: '?cursor=next&limit=12' },
      { reactions: '1', platform: 'web', query: '?limit=6' },
    ])
  })

  it('6.6-WEB-014 retries the feed and the spotlight once after a gate unavailable 503', async () => {
    const calls = { spotlight: 0, feed: 0 }
    const refusal = () =>
      HttpResponse.json(
        {
          statusCode: 503,
          code: 'unavailable',
          retryAfterSeconds: 0,
          message: 'Access could not be verified.',
        },
        { status: 503 }
      )
    useMswHandlers(
      http.get(SPOTLIGHT_PATH, () =>
        calls.spotlight++ === 0 ? refusal() : HttpResponse.json({ data: page })
      ),
      http.get('/api/v1/community/feed', () => {
        calls.feed += 1
        return refusal()
      })
    )
    await expect(getCommunitySpotlightFromWeb()).resolves.toEqual(page)
    expect(calls.spotlight).toBe(2)
    // A second refusal is surfaced, once, as the classified failure.
    const failure: unknown = await getCommunityFeedFromWeb({ mode: 'all' }).catch(
      (error: unknown) => error
    )
    expect(failure).toMatchObject({
      name: 'CommunityRequestError',
      httpStatus: 503,
      message: 'Access could not be verified.',
    })
    // A gate outage that carries no disabled copy stays a generic, retryable failure.
    expect(communityFailureReason(failure)).toBe('unknown')
    expect(calls.feed).toBe(2)
  })

  it('a thread read the gate refuses as unavailable is read once more, and nothing else is', async () => {
    const calls = { roots: 0, replies: 0, submissions: 0, create: 0 }
    const refusal = () =>
      HttpResponse.json(
        {
          statusCode: 503,
          code: 'unavailable',
          retryAfterSeconds: 0,
          message: 'Access could not be verified.',
        },
        { status: 503 }
      )
    const threadPage = { items: [], nextCursor: null, snapshot: 1, hasNewer: false }
    const comments = '/api/v1/community/posts/post-a/comments'
    useMswHandlers(
      http.get(comments, () =>
        calls.roots++ === 0 ? refusal() : HttpResponse.json({ data: threadPage })
      ),
      http.get(`${comments}/root/replies`, () => {
        calls.replies += 1
        return refusal()
      }),
      http.get('/api/v1/community/posts/post-a/comment-submissions', () =>
        calls.submissions++ === 0
          ? refusal()
          : HttpResponse.json({ data: { items: [], nextCursor: null } })
      ),
      http.post(comments, () => {
        calls.create += 1
        return refusal()
      })
    )
    await expect(communityCommentsRootsFromWeb('post-a')).resolves.toEqual(threadPage)
    await expect(communityCommentsSubmissionsFromWeb('post-a')).resolves.toMatchObject({
      items: [],
    })
    // A second refusal reaches the member as the ordinary failure.
    await expect(communityCommentsRepliesFromWeb('post-a', 'root')).rejects.toMatchObject(
      { httpStatus: 503, reason: 'unknown' }
    )
    expect(calls).toEqual({ roots: 2, replies: 2, submissions: 2, create: 0 })
    // A write is the member's to repeat, and a refresh that owns a deadline has its own cadence.
    await expect(
      communityCommentsCreateFromWeb('post-a', {
        mutationId: '00000000-0000-4000-8000-000000000001',
        body: 'Layers',
        parentId: null,
        locale: 'en-US',
      })
    ).rejects.toMatchObject({ httpStatus: 503 })
    await expect(
      communityCommentsRepliesFromWeb(
        'post-a',
        'root',
        undefined,
        new AbortController().signal
      )
    ).rejects.toMatchObject({ httpStatus: 503 })
    expect(calls).toEqual({ roots: 2, replies: 3, submissions: 2, create: 1 })
  })

  it('6.6-WEB-011 refuses a response the strict contract does not accept', async () => {
    useMswHandlers(
      http.get(SPOTLIGHT_PATH, () =>
        HttpResponse.json({ data: { ...page, cohortSize: 7 } })
      )
    )
    const failure: unknown = await getCommunitySpotlightFromWeb().catch(
      (error: unknown) => error
    )
    expect(communityFailureReason(failure)).toBe('unknown')
  })

  it('6.6-WEB-012 classifies the read rollout refusal and a stale cursor', async () => {
    useMswHandlers(
      http.get(SPOTLIGHT_PATH, ({ request }) =>
        new URL(request.url).searchParams.get('cursor')
          ? HttpResponse.json(
              {
                statusCode: 400,
                code: 'invalid_cursor',
                message: COMMUNITY_CURSOR_INVALID_MESSAGE,
              },
              { status: 400 }
            )
          : HttpResponse.json(
              {
                statusCode: 403,
                code: 'denied',
                message: COMMUNITY_FEED_DISABLED_MESSAGE,
              },
              { status: 403 }
            )
      )
    )
    const denied: unknown = await getCommunitySpotlightFromWeb().catch(
      (error: unknown) => error
    )
    const stale: unknown = await getCommunitySpotlightFromWeb({ cursor: 'old' }).catch(
      (error: unknown) => error
    )
    expect(communityFailureReason(denied)).toBe('disabled')
    expect(communityFailureReason(stale)).toBe('cursor_invalid')
  })

  it('6.6-WEB-013 records a spotlight open with its rank, served level and no experiment arm', async () => {
    const bodies: unknown[] = []
    useMswHandlers(
      http.post('/api/v1/community/posts/:postId/opened', async ({ request }) => {
        bodies.push(await request.json())
        return HttpResponse.json({ tracked: true })
      })
    )
    await openCommunitySpotlightPostFromWeb('post-9', 9, 'region')
    expect(bodies).toEqual([{ surface: 'spotlight', rank: 9, level: 'region' }])
  })

  it('6.6-WEB-015 a refused spotlight open surfaces the classified failure', async () => {
    useMswHandlers(
      http.post('/api/v1/community/posts/:postId/opened', () =>
        HttpResponse.json(
          { statusCode: 404, error: 'Not Found', message: 'Post not found.' },
          { status: 404 }
        )
      )
    )
    const failure: unknown = await openCommunitySpotlightPostFromWeb(
      'post-gone',
      1,
      'city'
    ).catch((error: unknown) => error)
    expect(communityFailureReason(failure)).toBe('not_found')
  })
})
