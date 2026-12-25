import { imagePicker, FEED_ROUTE, item, feed, errorEnvelope } from './harness'
import { http, HttpResponse } from 'msw'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import {
  COMMUNITY_AGE_GATE_DENIED_MESSAGE,
  COMMUNITY_CURSOR_INVALID_MESSAGE,
  COMMUNITY_FEED_DISABLED_MESSAGE,
  COMMUNITY_MEDIA_UNAVAILABLE_MESSAGE,
  COMMUNITY_REPORT_REASON_CHANGED_MESSAGE,
  COMMUNITY_SELF_REPORT_MESSAGE,
} from '@couture/api-client/contracts/http'
import { setMobileAccessTokenResolver } from '@/src/lib/mobile-auth'
import { server } from '@/src/test-utils/msw/server'
import {
  CommunityRequestError,
  communityCommentsCreateFromMobile,
  communityCommentsRepliesFromMobile,
  communityCommentsRootsFromMobile,
  communityCommentsSubmissionsFromMobile,
  communityFailureReason,
  communityRetryAfterSeconds,
  getCommunityFeedFromMobile,
  getCommunityPostFromMobile,
  getCommunitySpotlightFromMobile,
  pickCommunityPhoto,
  reportCommunityPostFromMobile,
} from '@/src/lib/community'

export function registerCommunityClientCases() {
  let restoreAccessTokenResolver: (() => void) | undefined

  beforeAll(() => {
    const apiBaseUrl =
      typeof window !== 'undefined' ? window.location.origin : 'https://mock-api.test'
    vi.stubEnv('EXPO_PUBLIC_API_BASE_URL', apiBaseUrl)
    process.env.EXPO_PUBLIC_API_BASE_URL = apiBaseUrl
  })

  afterAll(() => {
    vi.unstubAllEnvs()
  })

  beforeEach(() => {
    restoreAccessTokenResolver = setMobileAccessTokenResolver(() => 'session-token')
  })

  afterEach(() => {
    restoreAccessTokenResolver?.()
    restoreAccessTokenResolver = undefined
  })

  async function feedReason(response: Response): Promise<string> {
    server.use(http.get(FEED_ROUTE, () => response))
    try {
      await getCommunityFeedFromMobile({ mode: 'auto' })
    } catch (error: unknown) {
      return communityFailureReason(error)
    }
    throw new Error('expected the feed read to reject')
  }

  it('6.1-MOB-023 refuses to call the API with no session', async () => {
    restoreAccessTokenResolver?.()
    restoreAccessTokenResolver = setMobileAccessTokenResolver(() => undefined)
    let called = false
    server.use(
      http.get(FEED_ROUTE, () => {
        called = true
        return HttpResponse.json({ data: feed() })
      })
    )

    await expect(getCommunityFeedFromMobile({ mode: 'auto' })).rejects.toMatchObject({
      reason: 'signed_out',
    })
    expect(called).toBe(false)
  })

  it.each([
    // `community.service.ts` answers this 400 whenever a cursor no longer matches
    // the mode or the resolved band it was minted under; the screen restarts
    // paging on it, which it can only do if it arrives as its own reason.
    [400, COMMUNITY_CURSOR_INVALID_MESSAGE, 'cursor_invalid'],
    [400, 'Some other bad request.', 'unknown'],
    [401, 'Unauthorized', 'signed_out'],
    [403, COMMUNITY_AGE_GATE_DENIED_MESSAGE, 'age_gate'],
    // The service refuses a self-report with a ForbiddenException, so this
    // belongs to 403 and not to 409; classifying it as a conflict left
    // `community.error.selfReport` unreachable in production.
    [403, COMMUNITY_SELF_REPORT_MESSAGE, 'self_report'],
    [403, 'Forbidden for another reason.', 'unknown'],
    [404, 'Community post not found.', 'not_found'],
    [409, COMMUNITY_REPORT_REASON_CHANGED_MESSAGE, 'reason_changed'],
    // A message the client does not recognise falls back to generic translated
    // copy rather than surfacing the server's untranslated English.
    [409, 'Some other conflict.', 'unknown'],
    [429, 'Slow down.', 'rate_limited'],
    [503, COMMUNITY_FEED_DISABLED_MESSAGE, 'disabled'],
    // The shared read gate refuses a member outside the read rollout with a 403.
    [403, COMMUNITY_FEED_DISABLED_MESSAGE, 'disabled'],
    // A published row whose object cannot be signed. The service answers this on
    // the single-post read and on publish, and it shares its status with the
    // rollout kill switch, so the two are told apart by message alone.
    [503, COMMUNITY_MEDIA_UNAVAILABLE_MESSAGE, 'media_unavailable'],
    [503, 'Down for maintenance.', 'unknown'],
    [500, 'Internal server error.', 'unknown'],
  ])('6.1-MOB-024 classifies HTTP %s "%s" as %s', async (status, message, reason) => {
    expect(await feedReason(errorEnvelope(status, message))).toBe(reason)
  })

  it('6.1-MOB-025 falls back to its own wording when the error body carries no message', async () => {
    server.use(
      http.get(FEED_ROUTE, () => new HttpResponse('<html>502</html>', { status: 502 }))
    )
    await expect(getCommunityFeedFromMobile({ mode: 'auto' })).rejects.toMatchObject({
      reason: 'unknown',
      message: 'Unable to load the community feed.',
    })

    server.use(
      http.get(FEED_ROUTE, () =>
        HttpResponse.json({ statusCode: 502, error: 'Bad Gateway' }, { status: 502 })
      )
    )
    await expect(getCommunityFeedFromMobile({ mode: 'auto' })).rejects.toMatchObject({
      message: 'Unable to load the community feed.',
    })

    server.use(
      http.get(FEED_ROUTE, () =>
        HttpResponse.json({ statusCode: 502, message: '   ' }, { status: 502 })
      )
    )
    await expect(getCommunityFeedFromMobile({ mode: 'auto' })).rejects.toMatchObject({
      message: 'Unable to load the community feed.',
    })
  })

  it('6.1-MOB-026 keeps Retry-After only when it parses as delta-seconds', async () => {
    server.use(
      http.get(FEED_ROUTE, () =>
        errorEnvelope(429, 'Slow down.', { 'Retry-After': '120' })
      )
    )
    await expect(getCommunityFeedFromMobile({ mode: 'auto' })).rejects.toMatchObject({
      retryAfterSeconds: 120,
    })

    server.use(
      http.get(FEED_ROUTE, () =>
        errorEnvelope(429, 'Slow down.', {
          'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT',
        })
      )
    )
    await expect(getCommunityFeedFromMobile({ mode: 'auto' })).rejects.toMatchObject({
      retryAfterSeconds: undefined,
    })
    expect(communityRetryAfterSeconds(new Error('not ours'))).toBeUndefined()
    expect(communityFailureReason(new Error('not ours'))).toBe('unknown')
  })

  it('6.1-MOB-027 reads one post and reports 404 for anything the caller cannot see', async () => {
    server.use(
      http.get('*/api/v1/community/posts/:postId', ({ params }) =>
        params.postId === 'post-a'
          ? HttpResponse.json({ data: item() })
          : errorEnvelope(404, 'Community post not found.')
      )
    )

    await expect(getCommunityPostFromMobile('post-a')).resolves.toMatchObject({
      id: 'post-a',
    })
    await expect(getCommunityPostFromMobile('post-z')).rejects.toMatchObject({
      reason: 'not_found',
    })
  })

  it('6.1-MOB-028 surfaces a transport failure as an unknown reason', async () => {
    server.use(
      http.post('*/api/v1/community/posts/:postId/report', () => HttpResponse.error())
    )

    await expect(reportCommunityPostFromMobile('post-a', 'spam')).rejects.toBeInstanceOf(
      CommunityRequestError
    )
  })

  it('6.1-MOB-029 classifies a denied or failed photo picker rather than leaking a native error', async () => {
    imagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: false })
    await expect(pickCommunityPhoto()).rejects.toMatchObject({
      reason: 'permission_denied',
    })

    imagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true })
    imagePicker.launchImageLibraryAsync.mockRejectedValue(new Error('picker exploded'))
    await expect(pickCommunityPhoto()).rejects.toMatchObject({
      reason: 'picker_failed',
      message: 'picker exploded',
    })

    // A native module can reject with something that is not an Error at all.
    imagePicker.launchImageLibraryAsync.mockRejectedValue('exploded')
    await expect(pickCommunityPhoto()).rejects.toMatchObject({
      reason: 'picker_failed',
      message: 'Image picker failed to open.',
    })

    imagePicker.launchImageLibraryAsync.mockResolvedValue({
      canceled: true,
      assets: null,
    })
    await expect(pickCommunityPhoto()).resolves.toBeNull()

    imagePicker.launchImageLibraryAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///photo.jpg', width: 900, height: 1200 }],
    })
    await expect(pickCommunityPhoto()).resolves.toEqual({
      uri: 'file:///photo.jpg',
      width: 900,
      height: 1200,
    })
  })

  it('6.6-MOB-008 refuses a spotlight page that drifts from the strict contract', async () => {
    let drift = true
    server.use(
      http.get('*/api/v1/community/spotlight', () =>
        HttpResponse.json({
          data: {
            level: 'city',
            label: 'Lisbon',
            items: [],
            nextCursor: null,
            ...(drift ? { cohort: 5 } : {}),
          },
        })
      )
    )
    // A parse refusal is a client-side failure: no server status, no disabled state.
    const failure: unknown = await getCommunitySpotlightFromMobile().catch(
      (error: unknown) => error
    )
    expect(failure).toBeInstanceOf(CommunityRequestError)
    expect(failure).toMatchObject({ reason: 'unknown', httpStatus: undefined })
    // Control: the same page without the extra key parses, so the key alone refused it.
    drift = false
    await expect(getCommunitySpotlightFromMobile()).resolves.toMatchObject({
      level: 'city',
      label: 'Lisbon',
      items: [],
    })
  })

  it('6.6-MOB-009 retries the spotlight and the feed once after a gate unavailable 503', async () => {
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
    server.use(
      http.get('*/api/v1/community/spotlight', () =>
        calls.spotlight++ === 0
          ? refusal()
          : HttpResponse.json({
              data: { level: 'none', label: null, items: [], nextCursor: null },
            })
      ),
      http.get(FEED_ROUTE, () => {
        calls.feed += 1
        return refusal()
      })
    )
    await expect(getCommunitySpotlightFromMobile()).resolves.toMatchObject({
      level: 'none',
    })
    expect(calls.spotlight).toBe(2)
    await expect(getCommunityFeedFromMobile({ mode: 'all' })).rejects.toBeInstanceOf(
      CommunityRequestError
    )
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
    const comments = '*/api/v1/community/posts/post-a/comments'
    server.use(
      http.get(comments, () =>
        calls.roots++ === 0 ? refusal() : HttpResponse.json({ data: threadPage })
      ),
      http.get(`${comments}/root/replies`, () => {
        calls.replies += 1
        return refusal()
      }),
      http.get('*/api/v1/community/posts/post-a/comment-submissions', () =>
        calls.submissions++ === 0
          ? refusal()
          : HttpResponse.json({ data: { items: [], nextCursor: null } })
      ),
      http.post(comments, () => {
        calls.create += 1
        return refusal()
      })
    )
    await expect(communityCommentsRootsFromMobile('post-a')).resolves.toEqual(threadPage)
    await expect(communityCommentsSubmissionsFromMobile('post-a')).resolves.toMatchObject(
      {
        items: [],
      }
    )
    // A second refusal reaches the member as the ordinary failure.
    await expect(
      communityCommentsRepliesFromMobile('post-a', 'root')
    ).rejects.toMatchObject({ httpStatus: 503, reason: 'unknown' })
    expect(calls).toEqual({ roots: 2, replies: 2, submissions: 2, create: 0 })
    // A write is the member's to repeat, and a refresh that owns a deadline has its own cadence.
    await expect(
      communityCommentsCreateFromMobile('post-a', {
        mutationId: '00000000-0000-4000-8000-000000000001',
        body: 'Layers',
        parentId: null,
        locale: 'en-US',
      })
    ).rejects.toMatchObject({ httpStatus: 503 })
    await expect(
      communityCommentsRepliesFromMobile(
        'post-a',
        'root',
        undefined,
        new AbortController().signal
      )
    ).rejects.toMatchObject({ httpStatus: 503 })
    expect(calls).toEqual({ roots: 2, replies: 3, submissions: 2, create: 1 })
  })
}
