// Story 6.1 mobile owner: own transport in `apps/mobile/src/lib/community.ts`, the screen in `apps/mobile/src/features/community/community-screen.tsx`, the route shim in `apps/mobile/app/(tabs)/community.tsx`, and the presentational components under `apps/mobile/components/community/`
import { Platform } from 'react-native'
import {
  communityCommentsClient,
  communitySyncClient,
  CommunityRequestSuperseded,
  commentSessionIdentity,
  ResponseError,
  retryOnceWhenCommunityUnavailable,
  withCommunityDescriptionDeadline,
} from '@couture/api-client'
// Story 6.1 Task 5 owner: the mobile app's community feed client.
//
// Follows `planner.ts` and `palette-advisor.ts` exactly: the same
// `readAccessToken` pre-check so a signed-out reader gets `signed_out` without a
// wasted round trip, the same `.strict()` envelope parsing at the trust
// boundary, and the same "the reason travels and the words do not" rule -- every
// message this module can produce is untranslated English (the server's own
// `COMMUNITY_AGE_GATE_DENIED_MESSAGE`, `COMMUNITY_POST_RATE_LIMITED_MESSAGE` and
// friends, or a transport error's text), and the community screen maps every
// reason onto a `community.error.*` key instead of rendering it. The first draft
// rendered `err.message` straight from the SDK, so a 429, a 409 and a 500 all
// read as "Response returned an error code".
//
// EVERY NATIVE MODULE IS IMPORTED LAZILY, inside the function that needs it.
// `vitest.config.ts:22-31` records why: expo-image-picker, expo-image-manipulator,
// expo-file-system and expo-crypto all pull in `expo-modules-core`, which cannot
// be evaluated in a browser bundle, so a static import here takes down every
// suite that transitively reaches the community screen at import time. That is
// exactly what a static `expo-image-picker` import in `community-post-sheet.tsx`
// did to `deep-link-handling.test.tsx`. `src/lib/commerce.ts` uses the same lazy
// shape for `expo-web-browser`.
import {
  allocateCommunityPostResponseSchema,
  describeCommunityDraftResponseSchema,
  type DescribeCommunityDraftInput,
  communityBannedErrorSchema,
  type CommunityBannedError,
  communitySponsoredFeedResponseSchema,
  communitySponsoredPostResponseSchema,
  communitySponsoredSpotlightResponseSchema,
  type CommunitySponsoredSpotlight,
  type CommunityServedSpotlightLevel,
  type CommunitySpotlightOpenSurface,
  type CommunitySpotlightSurface,
  communityReactionResponseSchema,
  communityReactionConflictResponseSchema,
  type SetCommunityReactionInput,
  type CommunityReactionSummary,
  openCommunityPostResponseSchema,
  publishCommunityPostResponseSchema,
  editCommunityPostTextResponseSchema,
  type EditCommunityPostTextInput,
  reportCommunityPostResponseSchema,
  uploadGarmentBytes,
  withdrawCommunityPostResponseSchema,
  COMMUNITY_AGE_GATE_DENIED_MESSAGE,
  COMMUNITY_CURSOR_INVALID_MESSAGE,
  COMMUNITY_FEED_DISABLED_MESSAGE,
  COMMUNITY_MEDIA_UNAVAILABLE_MESSAGE,
  COMMUNITY_REPORT_REASON_CHANGED_MESSAGE,
  COMMUNITY_SELF_REPORT_MESSAGE,
  COMMUNITY_COMMENT_SELF_REPORT_MESSAGE,
  COMMUNITY_COMMENT_REPORT_REASON_CHANGED_MESSAGE,
  type CommunityExperimentVariant,
  type CommunitySponsoredFeed as CommunityFeed,
  type CommunitySponsoredFeedItem as CommunityFeedItem,
  type CommunityFeedMode,
  type CommunityReportReason,
  type CreateCommunityCommentInput,
  type SupportedLocale,
} from '@couture/api-client/contracts/http'
import { createMobileApiClient } from './api-client'
import { withRequestTimeout } from './commerce'
import { mobileIdentityEpoch, resolveMobileAccessToken } from './mobile-auth'

export { randomUuidV4 as generateIdempotencyKey } from './uuid'

/** See `CommunityFailureReason` in `apps/web/src/lib/community.ts`; the two unions are kept identical so both surfaces render the same states. */
export type CommunityFailureReason =
  | 'signed_out'
  | 'age_gate'
  | 'rate_limited'
  | 'not_found'
  | 'reason_changed'
  | 'self_report'
  | 'disabled'
  | 'banned'
  | 'cursor_invalid'
  | 'media_unavailable'
  | 'upload_failed'
  | 'permission_denied'
  | 'picker_failed'
  | 'image_too_small'
  | 'unknown'

export class CommunityRequestError extends Error {
  readonly reason: CommunityFailureReason
  /** Seconds until the next post is allowed, from the 429 `Retry-After` header. */
  readonly retryAfterSeconds?: number

  constructor(
    reason: CommunityFailureReason,
    message: string,
    retryAfterSeconds?: number,
    readonly httpStatus?: number,
    /** Story 6.11: the ban's term and appeal state, on a `banned` refusal only. */
    readonly sanction?: CommunityBannedError['sanction']
  ) {
    super(message)
    this.name = 'CommunityRequestError'
    this.reason = reason
    this.retryAfterSeconds = retryAfterSeconds
  }
}

/**
 * Fallback for a call made with no session. Developer-facing, with no catalog
 * entry: the screen reads the `signed_out` reason and renders its own
 * translated copy.
 */
export const COMMUNITY_SIGNED_OUT_MESSAGE = 'Sign in to take part in the community.'

async function readAccessToken(): Promise<string> {
  const token = (await resolveMobileAccessToken())?.trim()
  if (!token) {
    throw new CommunityRequestError('signed_out', COMMUNITY_SIGNED_OUT_MESSAGE)
  }
  return token
}

async function readServerMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await response.json()
    const message =
      typeof body === 'object' && body !== null && 'message' in body
        ? (body as { message?: unknown }).message
        : undefined
    return typeof message === 'string' && message.trim().length > 0 ? message : fallback
  } catch {
    return fallback
  }
}

/** By the code alone, so a key a newer server added cannot send a ban to the message rules. */
async function isCommunityBanned(response: Response): Promise<boolean> {
  if (response.status !== 403) return false
  try {
    const body: unknown = await response.clone().json()
    return (body as { code?: unknown } | null)?.code === 'community_banned'
  } catch {
    return false
  }
}

/** The ban's terms when the body carries a readable set. A ban without them still closes the screen. */
async function readBannedSanction(
  response: Response
): Promise<CommunityBannedError['sanction'] | undefined> {
  try {
    const body = (await response.clone().json()) as { sanction?: unknown } | null
    const sanction = communityBannedErrorSchema.shape.sanction.safeParse(body?.sanction)
    return sanction.success ? sanction.data : undefined
  } catch {
    return undefined
  }
}

/** `Retry-After` is delta-seconds on this API. A missing or unparsable value is dropped. */
function readRetryAfterSeconds(response: Response): number | undefined {
  const header = response.headers.get('retry-after')
  if (!header) {
    return undefined
  }
  const seconds = Number.parseInt(header, 10)
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined
}

function reasonForResponse(status: number, message: string): CommunityFailureReason {
  if (status === 400) {
    // Reachable without any client bug. The feed cursor is bound to the resolved
    // band as well as the mode, and under `auto` the band is recomputed per
    // request from weather guaranteed fresh for only 60 minutes, so a snapshot
    // that goes stale between two pages of one scroll invalidates the cursor the
    // reader is holding. The contract's answer is to restart paging, which the
    // screen can only do if this arrives as its own reason instead of `unknown`.
    if (message.includes(COMMUNITY_CURSOR_INVALID_MESSAGE)) return 'cursor_invalid'
    return 'unknown'
  }
  if (status === 401) return 'signed_out'
  if (status === 403) {
    if (message.includes(COMMUNITY_AGE_GATE_DENIED_MESSAGE)) return 'age_gate'
    // The read gate the feed and the City Spotlight share refuses a member
    // outside the read rollout with a 403 carrying the rollout message, so the
    // screen can render its localized disabled state instead of a generic error.
    if (message.includes(COMMUNITY_FEED_DISABLED_MESSAGE)) return 'disabled'
    // `community.service.ts` throws the self-report refusal as a
    // `ForbiddenException`, not a conflict. Classifying it under 409 -- which is
    // where the first draft put it -- left `self_report` and its catalog string
    // unreachable, so reporting your own post read "We could not send your
    // report." instead of saying why it was refused.
    if (
      [COMMUNITY_SELF_REPORT_MESSAGE, COMMUNITY_COMMENT_SELF_REPORT_MESSAGE].some(
        (copy) => message.includes(copy)
      )
    )
      return 'self_report'
    return 'unknown'
  }
  if (status === 404) return 'not_found'
  if (status === 409) {
    if (
      [
        COMMUNITY_REPORT_REASON_CHANGED_MESSAGE,
        COMMUNITY_COMMENT_REPORT_REASON_CHANGED_MESSAGE,
      ].some((copy) => message.includes(copy))
    )
      return 'reason_changed'
    return 'unknown'
  }
  if (status === 429) return 'rate_limited'
  if (status === 503) {
    if (message.includes(COMMUNITY_FEED_DISABLED_MESSAGE)) return 'disabled'
    // A stored object that cannot be signed is our outage, not a missing post,
    // and it answers 503 on both the single-post read and the publish. Folding it
    // into `unknown` told the author their look could not be published with no
    // hint that waiting would fix it.
    if (message.includes(COMMUNITY_MEDIA_UNAVAILABLE_MESSAGE)) return 'media_unavailable'
    return 'unknown'
  }
  return 'unknown'
}

async function communityError(
  error: unknown,
  fallback: string
): Promise<CommunityRequestError> {
  if (error instanceof CommunityRequestError) {
    return error
  }
  if (error instanceof ResponseError) {
    const message = await readServerMessage(error.response.clone(), fallback)
    // The code comes first, ahead of every message rule.
    if (await isCommunityBanned(error.response))
      return new CommunityRequestError(
        'banned',
        message,
        undefined,
        error.response.status,
        await readBannedSanction(error.response)
      )
    const reason = reasonForResponse(error.response.status, message)
    return new CommunityRequestError(
      reason,
      message,
      readRetryAfterSeconds(error.response),
      error.response.status
    )
  }
  return new CommunityRequestError(
    'unknown',
    error instanceof Error ? error.message : fallback
  )
}

export function communityFailureReason(error: unknown): CommunityFailureReason {
  return error instanceof CommunityRequestError ? error.reason : 'unknown'
}

export function isCommunityFeedReadDenied(
  error: unknown
): error is CommunityRequestError {
  if (!(error instanceof CommunityRequestError)) return false
  return (
    error.httpStatus === 401 ||
    error.httpStatus === 403 ||
    error.reason === 'signed_out' ||
    error.reason === 'age_gate' ||
    error.reason === 'disabled' ||
    error.reason === 'banned'
  )
}

/** Keeps target-only guardian requirements from replacing the ordinary feed's read policy. */
export async function communityPhotoTargetDenial(
  error: unknown,
  mode: CommunityFeedMode,
  signal?: AbortSignal
): Promise<{ scope: 'feed' | 'photo'; error: CommunityRequestError } | null> {
  const failure = await communityError(error, 'Unable to verify the community photo.')
  if (!isCommunityFeedReadDenied(failure)) return null
  if (
    failure.httpStatus !== 403 ||
    failure.reason === 'banned' ||
    failure.reason === 'disabled' ||
    failure.reason === 'age_gate'
  )
    return { scope: 'feed', error: failure }
  if (
    failure.message === 'GUARDIAN_CONSENT_REQUIRED' ||
    failure.message === 'Community account unavailable'
  ) {
    try {
      await getCommunityFeedFromMobile({ mode, limit: 1, signal })
    } catch (feedError) {
      if (isCommunityFeedReadDenied(feedError)) return { scope: 'feed', error: feedError }
    }
  }
  return { scope: 'photo', error: failure }
}

/** The ban on a `banned` refusal. A body with no readable terms still reads as permanent. */
export function communitySanctionOf(
  error: unknown
): CommunityBannedError['sanction'] | null {
  if (!(error instanceof CommunityRequestError) || error.reason !== 'banned') return null
  return (
    error.sanction ?? {
      kind: 'permanent',
      expiresAt: null,
      appealStatus: 'not_requested',
    }
  )
}

/** Seconds until posting is allowed again, when the failure was a 429. */
export function communityRetryAfterSeconds(error: unknown): number | undefined {
  return error instanceof CommunityRequestError ? error.retryAfterSeconds : undefined
}

function communityClient(accessToken: string) {
  return createMobileApiClient({ accessToken })
}

export interface CommunityFeedRequest {
  mode: CommunityFeedMode
  /**
   * Keyset cursor from a previous page IN THE SAME MODE. The cursor embeds the
   * mode it was minted under and the server answers 400 for a mismatch, so a
   * mode change must restart paging rather than carry the cursor across.
   */
  cursor?: string
  limit?: number
  signal?: AbortSignal
}

/**
 * Story 6.7b: the feed, single-post and spotlight reads all opt into the
 * per-viewer sponsorship block with `x-couture-sponsorship: 1`. An item carries
 * it only while its link is eligible for this viewer. No mobile code stores a
 * community payload, and `resolveRenderableCommunitySponsorship` renders a block
 * only from a live read, never from a cache-served one.
 */
export async function getCommunityFeedFromMobile({
  mode,
  cursor,
  limit = 12,
  signal,
}: CommunityFeedRequest): Promise<CommunityFeed> {
  const accessToken = await readAccessToken()
  try {
    // The read gate's `unavailable` 503 is retryable by contract.
    const response = await retryOnceWhenCommunityUnavailable(
      () =>
        withRequestTimeout(signal, (requestSignal) =>
          communityClient(accessToken).apiV1CommunityFeedGet(
            {
              xCouturePlatform: 'mobile',
              xCoutureReactions: '1',
              xCoutureSponsorship: '1',
              xCouturePostText: '1',
              mode,
              cursor,
              limit,
            },
            { signal: requestSignal }
          )
        ),
      signal
    )
    return communitySponsoredFeedResponseSchema.parse(response).data
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to load the community feed.')
  }
}

export interface CommunitySpotlightRequest {
  /** The signed cursor from the previous spotlight page; omitted for page one. */
  cursor?: string
  limit?: number
  /** Story 6.7: the Home teaser reads with `home_teaser`; Community omits it. */
  surface?: CommunitySpotlightSurface
  signal?: AbortSignal
}

/**
 * Story 6.6: one page of the City Spotlight. Reaction summaries are negotiated
 * exactly like the feed, so a card renders the same live counts in both places.
 */
export async function getCommunitySpotlightFromMobile({
  cursor,
  limit,
  surface,
  signal,
}: CommunitySpotlightRequest = {}): Promise<CommunitySponsoredSpotlight> {
  const accessToken = await readAccessToken()
  const attempt = () =>
    withRequestTimeout(signal, (requestSignal) =>
      communityClient(accessToken).getCommunitySpotlight(
        {
          xCouturePlatform: 'mobile',
          xCoutureReactions: '1',
          xCoutureSponsorship: '1',
          xCouturePostText: '1',
          cursor,
          limit,
          ...(surface ? { surface } : {}),
        },
        { signal: requestSignal }
      )
    )
  try {
    // Story 6.7: the Home teaser makes one transport attempt. Its lifecycle owns
    // every retry, so a contention 503 removes the teaser and waits for the next
    // trigger instead of reading again inside the 60-second floor.
    const response =
      surface === 'home_teaser'
        ? await attempt()
        : await retryOnceWhenCommunityUnavailable(attempt, signal)
    return communitySponsoredSpotlightResponseSchema.parse(response).data
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to load the City Spotlight.')
  }
}

export async function getCommunityPostFromMobile(
  postId: string,
  signal?: AbortSignal,
  timeoutMs?: number,
  /** A bearer the caller already acquired, e.g. to check a deadline before dispatch. */
  bearer?: string
): Promise<CommunityFeedItem> {
  const accessToken = bearer || (await readAccessToken())
  try {
    const response = await withRequestTimeout(
      signal,
      (requestSignal) =>
        communityClient(accessToken).apiV1CommunityPostsPostIdGet(
          {
            postId,
            xCouturePlatform: 'mobile',
            xCoutureReactions: '1',
            xCoutureSponsorship: '1',
            xCouturePostText: '1',
          },
          { signal: requestSignal }
        ),
      timeoutMs
    )
    return communitySponsoredPostResponseSchema.parse(response).data
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to load this community post.')
  }
}

/**
 * Records one card open. The route existed and the generated operation existed;
 * nothing called either, and `community_card_opened` is the only input to the
 * beta gate's advance condition, so the gate was unmeasurable.
 *
 * `experimentVariant` is SENT rather than re-derived server-side: it is the arm
 * the client was serving when the card was drawn, so the event is attributed to
 * the feed the reader actually saw even if the assignment moved in between.
 * `isSelf` and the dedupe key stay server-decided, because the advance condition
 * counts non-self opens and a client-asserted flag would let the population being
 * measured move the number that decides whether the feature ships.
 */
export async function recordCommunityCardOpenedFromMobile(
  postId: string,
  experimentVariant: CommunityExperimentVariant,
  signal?: AbortSignal
): Promise<void> {
  const accessToken = await readAccessToken()
  try {
    const response = await withRequestTimeout(signal, (requestSignal) =>
      communityClient(accessToken).apiV1CommunityPostsPostIdOpenedPost(
        {
          postId,
          xCouturePlatform: 'mobile',
          openCommunityPostInput: { experimentVariant },
        },
        { signal: requestSignal }
      )
    )
    openCommunityPostResponseSchema.parse(response)
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to record this card open.')
  }
}

/**
 * Story 6.6: a spotlight card open. It carries the card's snapshot rank and
 * the served level, and no experiment arm, and the server records only
 * `community_spotlight_opened` for it, never the feed's card open.
 */
export async function recordCommunitySpotlightOpenedFromMobile(
  postId: string,
  rank: number,
  level: CommunityServedSpotlightLevel,
  signal?: AbortSignal,
  /** Story 6.7: `home_teaser` for an open from the Home teaser. */
  surface: CommunitySpotlightOpenSurface = 'spotlight'
): Promise<void> {
  const accessToken = await readAccessToken()
  try {
    const response = await withRequestTimeout(signal, (requestSignal) =>
      communityClient(accessToken).apiV1CommunityPostsPostIdOpenedPost(
        {
          postId,
          xCouturePlatform: 'mobile',
          openCommunityPostInput: { surface, rank, level },
        },
        { signal: requestSignal }
      )
    )
    openCommunityPostResponseSchema.parse(response)
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to record this spotlight open.')
  }
}

export async function reportCommunityPostFromMobile(
  postId: string,
  reason: CommunityReportReason,
  details?: string,
  signal?: AbortSignal
): Promise<void> {
  const accessToken = await readAccessToken()
  try {
    const response = await withRequestTimeout(signal, (requestSignal) =>
      communityClient(accessToken).apiV1CommunityPostsPostIdReportPost(
        {
          postId,
          xCouturePlatform: 'mobile',
          reportCommunityPostInput: { reason, details: details?.trim() || undefined },
        },
        { signal: requestSignal }
      )
    )
    reportCommunityPostResponseSchema.parse(response)
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to submit this report.')
  }
}

export async function withdrawCommunityPostFromMobile(
  postId: string,
  signal?: AbortSignal
): Promise<void> {
  const accessToken = await readAccessToken()
  try {
    const response = await withRequestTimeout(signal, (requestSignal) =>
      communityClient(accessToken).apiV1CommunityPostsPostIdWithdrawPost(
        { postId, xCouturePlatform: 'mobile' },
        { signal: requestSignal }
      )
    )
    withdrawCommunityPostResponseSchema.parse(response)
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to withdraw this post.')
  }
}

export interface CommunityPhotoAsset {
  uri: string
  width: number
  height: number
}

/**
 * Opens the library picker and returns the chosen asset, or `null` when the
 * reader cancels. Throws `permission_denied` or `picker_failed` so the sheet
 * renders a translated string rather than a native error message.
 */
export async function pickCommunityPhoto(): Promise<CommunityPhotoAsset | null> {
  let imagePicker
  try {
    imagePicker = await import('expo-image-picker')
  } catch (error: unknown) {
    throw new CommunityRequestError(
      'picker_failed',
      error instanceof Error ? error.message : 'Image picker unavailable.'
    )
  }

  // Supported iOS versions use PHPicker, which grants access only to the
  // member's explicit selection and needs no broad photo-library permission.
  if (Platform.OS !== 'ios') {
    const permission = await imagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) {
      throw new CommunityRequestError(
        'permission_denied',
        'Photo library permission was not granted.'
      )
    }
  }

  let result
  try {
    result = await imagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
    })
  } catch (error: unknown) {
    throw new CommunityRequestError(
      'picker_failed',
      error instanceof Error ? error.message : 'Image picker failed to open.'
    )
  }

  const asset = result.canceled ? undefined : result.assets[0]
  if (!asset) {
    return null
  }
  return { uri: asset.uri, width: asset.width, height: asset.height }
}

/** Coarse progress states for the three-step publish, for the sheet's status line. */
export type CommunityPublishState =
  | 'preparing'
  | 'allocating'
  | 'uploading'
  | 'publishing'

export interface AllocateCommunityLookInput {
  asset: CommunityPhotoAsset
  /** Locale the server generates the alt-text suggestion in. */
  locale: SupportedLocale
  /**
   * Reused across the allocate, upload and publish requests of one attempt, and
   * across any retry of that attempt, so a retry replays the first session
   * rather than allocating a second one.
   */
  idempotencyKey: string
  signal?: AbortSignal
  onStateChange?: (state: CommunityPublishState) => void
}

export interface AllocatedCommunityLook {
  postId: string
  uploadSessionId: string
  /** Server-generated starting point. The author edits it and must confirm it. */
  altTextSuggestion: string
  altTextSuggestionLocale: SupportedLocale
}

const MIN_IMAGE_EDGE_PX = 256
const MAX_IMAGE_EDGE_PX = 4096

/**
 * Re-encodes the picked asset, allocates the session and uploads the real
 * bytes, then hands back the server's alt-text suggestion for the author to
 * edit and confirm.
 *
 * Always re-encodes, even when no resize is needed, following
 * `silhouette-editor.tsx`: the library hands back whatever format the OS
 * captured, and the allocate call declares one `contentType`. Skipping the
 * re-encode uploads the original bytes under a MIME type that may be a lie,
 * which is what the first draft did with its hardcoded `image/jpeg`.
 *
 * The checksum is computed over the bytes that are actually sent. The first
 * draft sent `'a'.repeat(64)`, a constant that matches no object.
 */
export async function allocateCommunityLookFromMobile({
  asset,
  locale,
  idempotencyKey,
  signal,
  onStateChange,
}: AllocateCommunityLookInput): Promise<AllocatedCommunityLook> {
  const accessToken = await readAccessToken()

  onStateChange?.('preparing')
  let bytes: Uint8Array<ArrayBuffer>
  let sha256: string
  let widthPx: number
  let heightPx: number
  try {
    const [{ manipulateAsync, SaveFormat }, { File }, { sha256Hex }] = await Promise.all([
      import('expo-image-manipulator'),
      import('expo-file-system'),
      // `.js` on a `.ts` source is what `--moduleResolution node16` wants and
      // what the bundlers resolve; `mobile-analytics-diagnostics.test.ts` uses
      // the same form.
      import('./expo-native-helpers.js'),
    ])

    const longestEdge = Math.max(asset.width, asset.height)
    const shortestEdge = Math.min(asset.width, asset.height)
    if (shortestEdge < MIN_IMAGE_EDGE_PX) {
      throw new CommunityRequestError(
        'image_too_small',
        `Image must be at least ${MIN_IMAGE_EDGE_PX} pixels on each side.`
      )
    }
    const scale = Math.min(1, MAX_IMAGE_EDGE_PX / longestEdge)
    const prepared = await manipulateAsync(
      asset.uri,
      [
        {
          resize: {
            width: Math.round(asset.width * scale),
            height: Math.round(asset.height * scale),
          },
        },
      ],
      { compress: 0.9, format: SaveFormat.JPEG }
    )

    bytes = await new File(prepared.uri).bytes()
    sha256 = await sha256Hex(bytes)
    widthPx = prepared.width
    heightPx = prepared.height
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to prepare this photo.')
  }

  onStateChange?.('allocating')
  let session
  try {
    session = allocateCommunityPostResponseSchema.parse(
      await withRequestTimeout(signal, (requestSignal) =>
        communityClient(accessToken).apiV1CommunityPostsAllocatePost(
          {
            idempotencyKey,
            xCouturePlatform: 'mobile',
            allocateCommunityPostInput: {
              locale,
              contentType: 'image/jpeg',
              byteSize: bytes.byteLength,
              sha256,
              widthPx,
              heightPx,
            },
          },
          { signal: requestSignal }
        )
      )
    ).data
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to allocate an upload session.')
  }

  onStateChange?.('uploading')
  try {
    await uploadGarmentBytes({
      uploadUrl: session.uploadUrl,
      uploadToken: session.uploadToken,
      bearerToken: accessToken,
      mimeType: 'image/jpeg',
      body: bytes.buffer,
      signal,
      timeoutMs: 30_000,
    })
  } catch (error: unknown) {
    // Never fall through to publish: the first draft PUT the upload TOKEN as the
    // request body and swallowed every failure, so each post referenced an
    // object holding the literal token text.
    throw new CommunityRequestError(
      'upload_failed',
      error instanceof Error ? error.message : 'Unable to upload the photo.'
    )
  }

  return {
    postId: session.postId,
    uploadSessionId: session.uploadSessionId,
    altTextSuggestion: session.altTextSuggestion,
    altTextSuggestionLocale: session.altTextSuggestionLocale,
  }
}

export interface PublishCommunityLookInput {
  postId: string
  uploadSessionId: string
  altText: string
  caption?: string | null
  title?: string | null
  challengeId?: string | null
  /** Locale the caption and alt text are screened in. */
  locale: SupportedLocale
  idempotencyKey: string
  signal?: AbortSignal
}

export async function publishCommunityLookFromMobile({
  postId,
  uploadSessionId,
  altText,
  caption,
  title,
  challengeId,
  locale,
  idempotencyKey,
  signal,
}: PublishCommunityLookInput): Promise<CommunityFeedItem> {
  const accessToken = await readAccessToken()
  try {
    const response = await withRequestTimeout(signal, (requestSignal) =>
      communityClient(accessToken).apiV1CommunityPostsPublishPost(
        {
          idempotencyKey,
          xCouturePlatform: 'mobile',
          publishCommunityPostInput: {
            postId,
            uploadSessionId,
            altText,
            altTextConfirmed: true,
            caption: caption?.trim() || null,
            ...(title?.trim() ? { title: title.trim() } : {}),
            locale,
            ...(challengeId ? { challengeId } : {}),
          },
        },
        { signal: requestSignal }
      )
    )
    return publishCommunityPostResponseSchema.parse(response).data
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to publish this look.')
  }
}

export async function describeCommunityDraftFromMobile(
  input: DescribeCommunityDraftInput,
  signal: AbortSignal
) {
  const epoch = mobileIdentityEpoch()
  const assertOwner = () => {
    if (epoch !== mobileIdentityEpoch()) throw new CommunityRequestSuperseded()
  }
  const response = await withCommunityDescriptionDeadline(
    signal,
    async (requestSignal) => {
      assertOwner()
      const token = await readAccessToken()
      if (requestSignal.aborted) throw new CommunityRequestSuperseded()
      assertOwner()
      return communityClient(token).apiV1CommunityPostsDescribePost(
        { describeCommunityDraftInput: input },
        { signal: requestSignal }
      )
    }
  ).catch((error: unknown) => {
    assertOwner()
    throw error
  })
  assertOwner()
  return describeCommunityDraftResponseSchema.parse(response).data.caption
}

export async function editCommunityPostTextFromMobile(
  postId: string,
  input: EditCommunityPostTextInput,
  signal?: AbortSignal
) {
  try {
    const epoch = mobileIdentityEpoch()
    const token = await readAccessToken()
    if (signal?.aborted || epoch !== mobileIdentityEpoch())
      throw new CommunityRequestError('signed_out', COMMUNITY_SIGNED_OUT_MESSAGE)
    const response = await withRequestTimeout(signal, (requestSignal) =>
      communityClient(token).editCommunityPostText(
        { postId, editCommunityPostTextRequest: input },
        { signal: requestSignal }
      )
    )
    return editCommunityPostTextResponseSchema.parse(response).data
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to save this look.')
  }
}

/** The input is retained by the UI until a response or conflict confirms its fate. */
export async function setCommunityReactionFromMobile(
  postId: string,
  input: SetCommunityReactionInput
): Promise<{ summary: CommunityReactionSummary; conflict: boolean }> {
  const accessToken = await readAccessToken()
  try {
    const response = await withRequestTimeout(undefined, (requestSignal) =>
      communityClient(accessToken).apiV1CommunityPostsPostIdReactionPut(
        { postId, xCouturePlatform: 'mobile', setCommunityReactionInput: input },
        { signal: requestSignal }
      )
    )
    return {
      summary: communityReactionResponseSchema.parse(response).data,
      conflict: false,
    }
  } catch (error: unknown) {
    if (error instanceof ResponseError && error.response.status === 403) {
      if (await isCommunityBanned(error.response))
        throw await communityError(error, 'Community access is suspended.')
      throw new CommunityRequestError('age_gate', 'Reaction eligibility required.')
    }
    if (error instanceof ResponseError && error.response.status === 409) {
      const conflict = communityReactionConflictResponseSchema.safeParse(
        await error.response.clone().json()
      )
      if (conflict.success) return { summary: conflict.data.data, conflict: true }
      const post = await getCommunityPostFromMobile(postId)
      if (post.reactions) return { summary: post.reactions, conflict: true }
    }
    throw await communityError(error, 'Unable to update this reaction.')
  }
}

async function commentRequest<T>(
  request: (client: ReturnType<typeof communityCommentsClient>) => Promise<T>,
  { signal, read = false }: { signal?: AbortSignal; read?: boolean } = {}
): Promise<T> {
  const accessToken = await readAccessToken()
  const attempt = () =>
    withRequestTimeout(
      signal,
      (signal) =>
        request(
          communityCommentsClient(createMobileApiClient({ accessToken }), 'mobile', {
            signal,
          })
        ),
      signal ? 2000 : undefined
    )
  try {
    // The read gate's `unavailable` 503 is retryable by contract. A realtime refresh passes
    // its own signal and deadline and is repeated by the coordinator, so it reads once.
    return await (read && !signal
      ? retryOnceWhenCommunityUnavailable(attempt)
      : attempt())
  } catch (error) {
    throw await communityError(error, 'Unable to update comments.')
  }
}

export function communityCommentsRootsFromMobile(
  postId: string,
  cursor?: string,
  signal?: AbortSignal
) {
  return commentRequest((client) => client.roots(postId, cursor), { signal, read: true })
}
export function communityCommentsRepliesFromMobile(
  postId: string,
  parentId: string,
  cursor?: string,
  signal?: AbortSignal
) {
  return commentRequest((client) => client.replies(postId, parentId, cursor), {
    signal,
    read: true,
  })
}
export function communityCommentsSubmissionsFromMobile(
  postId: string,
  cursor?: string,
  signal?: AbortSignal
) {
  return commentRequest((client) => client.submissions(postId, cursor), {
    signal,
    read: true,
  })
}
export function communityCommentsCreateFromMobile(
  postId: string,
  input: CreateCommunityCommentInput
) {
  return commentRequest((client) => client.create(postId, input))
}
export function communityCommentsDeleteFromMobile(postId: string, commentId: string) {
  return commentRequest((client) => client.delete(postId, commentId))
}
export function communityCommentsReportFromMobile(
  postId: string,
  commentId: string,
  reason: CommunityReportReason
) {
  return commentRequest((client) => client.report(postId, commentId, reason))
}

export async function communityCommentsSessionFromMobile() {
  const { mobileApplicationUserId } = await import('./mobile-auth.js')
  return (
    mobileApplicationUserId() ?? commentSessionIdentity(await resolveMobileAccessToken())
  )
}

export const communitySyncFromMobile = (token?: string | (() => Promise<string>)) =>
  communitySyncClient(
    createMobileApiClient({
      accessToken: token ?? (async () => (await resolveMobileAccessToken()) ?? ''),
    }),
    undefined,
    undefined,
    true
  )
