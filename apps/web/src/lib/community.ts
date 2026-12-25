// Story 6.1 web owner: own transport and failure classification in `apps/web/src/lib/community.ts`, and the surface in `apps/web/src/app/components/community-lookbook-grid.tsx`
'use client'

import { webSessionIdentity } from './web-session'

import {
  communityCommentsClient,
  communitySyncClient,
  CommunityRequestSuperseded,
  commentSessionIdentity,
  ResponseError,
  retryOnceWhenCommunityUnavailable,
  withCommunityDescriptionDeadline,
  withRequestDeadline,
} from '@couture/api-client'
// Story 6.1 Task 5 owner: the web app's community feed client.
//
// Mirrors `palette-advisor.ts` and `premium.ts` deliberately, and three things
// about that shape are load-bearing rather than stylistic:
//
// - **It goes through `createWebApiClient`.** Every other web feature does, and
//   that factory is the only place `credentials: 'include'` is set. The first
//   draft of the community grid built `new CommunityApi(new Configuration(...))`
//   inline, which dropped cookie auth on every community call and left a bearer
//   token out of `sessionStorage` as the sole credential.
// - **The reason travels and the words do not.** Every message this module can
//   produce is untranslated English -- the server's own
//   `COMMUNITY_AGE_GATE_DENIED_MESSAGE`, `COMMUNITY_POST_RATE_LIMITED_MESSAGE`,
//   `COMMUNITY_REPORT_REASON_CHANGED_MESSAGE` and friends, or a transport
//   error's text -- and rendering any of them would show a `tr-TR` or `de-DE`
//   reader English on exactly the paths the ten catalogs carry copy for. So
//   callers map a {@link CommunityFailureReason} onto a `community.error.*` key.
// - **A failed byte upload aborts the publish.** The draft wrapped the PUT in
//   `try { ... } catch { /* Simulated in tests */ }` and published anyway, so a
//   storage failure produced a post whose object was never written. Upload
//   failure now throws `upload_failed` and nothing is published.

import {
  allocateCommunityPostResponseSchema,
  describeCommunityDraftResponseSchema,
  type DescribeCommunityDraftInput,
  communityReactionResponseSchema,
  communityReactionConflictResponseSchema,
  communitySponsoredFeedResponseSchema,
  communitySponsoredPostResponseSchema,
  communitySponsoredSpotlightResponseSchema,
  COMMUNITY_SPOTLIGHT_DEFAULT_LIMIT,
  type CommunityReactionFeedItem,
  type CommunitySponsoredSpotlight,
  type CommunitySponsorship,
  type CommunityServedSpotlightLevel,
  type CommunitySpotlightOpenSurface,
  type CommunitySpotlightSurface,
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
  COMMUNITY_BANNED_MESSAGE,
  communityBannedErrorSchema,
  type CommunityBannedError,
} from '@couture/api-client/contracts/http'
import { createWebApiClient } from './api-client'
import {
  generateIdempotencyKey,
  prepareGarmentImage,
  WEB_ACCESS_TOKEN_STORAGE_KEY,
} from './wardrobe'
import { readStorage } from './browser-persistence'

// One sessionStorage truth for "is there a web session": the commerce, premium,
// premium-theme and palette-advisor helpers all read the same key, and a fifth
// copy of the check would let them drift.
export { hasWebSession } from './commerce'
export { generateIdempotencyKey }

/**
 * Why a community call failed, in terms the grid can act on without reading
 * English prose.
 *
 * There is deliberately no `already_reported` member. A duplicate report of the
 * SAME reason answers 200 -- `community.repository.ts` replays the stored row,
 * and the P2002 race resolves the same way -- so the only 409 a reporter can
 * provoke is a changed reason, which is `reason_changed`. This union carried an
 * `already_reported` member until the constant behind it turned out to be
 * thrown by nothing; the branch read as defensive depth and was really a
 * classifier for a status the server never sends.
 */
export type CommunityFailureReason =
  | 'signed_out'
  | 'age_gate'
  | 'banned'
  | 'rate_limited'
  | 'not_found'
  | 'reason_changed'
  | 'self_report'
  | 'disabled'
  | 'cursor_invalid'
  | 'media_unavailable'
  | 'upload_failed'
  | 'image_too_small'
  | 'unknown'

/**
 * Thrown for every failure these wrappers surface, so a caller can tell an API
 * failure apart from a programming error without matching on message text.
 *
 * `message` is developer-facing throughout: it carries the server's own text
 * when there is one so a log line or a failing assertion names the real cause.
 * UI code reads {@link CommunityRequestError.reason} instead, and
 * {@link CommunityRequestError.retryAfterSeconds} when the reason is
 * `rate_limited`.
 */
export class CommunityRequestError extends Error {
  readonly reason: CommunityFailureReason
  /** Seconds until the next post is allowed, from the 429 `Retry-After` header. */
  readonly retryAfterSeconds?: number
  /** What the member may read about their own ban, when the reason is `banned`. */
  sanction?: CommunityBannedError['sanction']

  constructor(
    reason: CommunityFailureReason,
    message: string,
    retryAfterSeconds?: number,
    readonly httpStatus?: number
  ) {
    super(message)
    this.name = 'CommunityRequestError'
    this.reason = reason
    this.retryAfterSeconds = retryAfterSeconds
  }
}

/**
 * Fallback for a call made with no session. The grid checks `hasWebSession()`
 * before offering the compose and report affordances, so this string guards a
 * caller that skipped that check rather than being user-facing copy -- which is
 * why it has no catalog entry and why callers read the `signed_out` reason.
 */
export const COMMUNITY_SIGNED_OUT_MESSAGE = 'Sign in to take part in the community.'

function readAccessToken(): string {
  const token =
    typeof window === 'undefined'
      ? null
      : (readStorage('session', WEB_ACCESS_TOKEN_STORAGE_KEY)?.trim() ?? null)
  if (!token) {
    throw new CommunityRequestError('signed_out', COMMUNITY_SIGNED_OUT_MESSAGE)
  }
  return token
}

/**
 * The shared error envelope is `.strict()` over `{ statusCode, message, error }`
 * with no `code` field, so the message is the whole of what the server tells us.
 */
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

/**
 * Reads the ban by its code and tolerates a key a newer server added, because a ban must never
 * fall through to the message rules. The sanction is present only when its own fields parse.
 */
async function readBannedError(
  response: Response
): Promise<{ message: string; sanction?: CommunityBannedError['sanction'] } | null> {
  if (response.status !== 403) return null
  let body: Record<string, unknown>
  try {
    const parsed: unknown = await response.clone().json()
    if (typeof parsed !== 'object' || parsed === null) return null
    body = parsed as Record<string, unknown>
  } catch {
    return null
  }
  if (body.code !== 'community_banned') return null
  const raw = (body.sanction ?? {}) as Record<string, unknown>
  const sanction = communityBannedErrorSchema.shape.sanction.safeParse({
    kind: raw.kind,
    expiresAt: raw.expiresAt,
    appealStatus: raw.appealStatus,
  })
  return {
    message: typeof body.message === 'string' ? body.message : COMMUNITY_BANNED_MESSAGE,
    ...(sanction.success ? { sanction: sanction.data } : {}),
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
  if (status === 401) return 'signed_out'
  if (status === 400) {
    // Reachable without anyone tampering with a cursor. The feed cursor is bound
    // to the filter mode AND the resolved band it was minted under, and under
    // `auto` that band is recomputed per request from weather guaranteed fresh
    // for only 60 minutes. A snapshot going stale mid-scroll therefore answers
    // 400, which the contract documents as the signal to restart paging. Left
    // unclassified, the grid put a whole-feed alert over a populated grid and
    // then re-sent the dead cursor on every further Load more.
    if (message.includes(COMMUNITY_CURSOR_INVALID_MESSAGE)) return 'cursor_invalid'
    // Every other 400 on these routes is a rejected payload -- a caption with a
    // link, alt text over 200 characters -- which the compose form already
    // reports against the field the author can fix.
    return 'unknown'
  }
  if (status === 403) {
    if (message.includes(COMMUNITY_AGE_GATE_DENIED_MESSAGE)) return 'age_gate'
    // The read gate refuses a viewer outside the read rollout with a 403 whose
    // message is the same disabled copy the 503 carries, so both read as the
    // localized disabled state rather than a generic failure.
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
    // A published row whose stored object cannot be signed. The server reports it
    // as an outage rather than a 404 precisely so the reader is told to come
    // back, and `disabled` copy would instead tell them the whole community is
    // switched off.
    if (message.includes(COMMUNITY_MEDIA_UNAVAILABLE_MESSAGE)) return 'media_unavailable'
    return 'unknown'
  }
  return 'unknown'
}

async function communityError(
  error: unknown,
  fallback: string
): Promise<CommunityRequestError> {
  // `readAccessToken` and the upload step already threw classified errors;
  // re-wrapping either would lose its reason.
  if (error instanceof CommunityRequestError) {
    return error
  }
  if (error instanceof ResponseError) {
    // The code comes first: a ban must never read as any 403 the message rules know.
    const banned = await readBannedError(error.response)
    if (banned) {
      const refused = new CommunityRequestError(
        'banned',
        banned.message,
        undefined,
        error.response.status
      )
      refused.sanction = banned.sanction
      return refused
    }
    const message = await readServerMessage(error.response.clone(), fallback)
    return new CommunityRequestError(
      reasonForResponse(error.response.status, message),
      message,
      readRetryAfterSeconds(error.response),
      error.response.status
    )
  }
  // Anything else is a transport failure, an abort, or a contract-parse
  // failure. The message those carry is the useful one for a log; the reason
  // stays `unknown` so the caller falls back to its own translated copy.
  return new CommunityRequestError(
    'unknown',
    error instanceof Error ? error.message : fallback
  )
}

/**
 * The reason behind a rejection from this module, for UI code that has to
 * choose a translated string or a state change.
 */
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
      await getCommunityFeedFromWeb({ mode, limit: 1, signal })
    } catch (feedError) {
      if (isCommunityFeedReadDenied(feedError)) return { scope: 'feed', error: feedError }
    }
  }
  return { scope: 'photo', error: failure }
}

/** The member's own ban behind a rejection, when that is what it was. */
export function communitySanctionOf(
  error: unknown
): CommunityBannedError['sanction'] | null {
  return error instanceof CommunityRequestError ? (error.sanction ?? null) : null
}

/** Seconds until posting is allowed again, when the failure was a 429. */
export function communityRetryAfterSeconds(error: unknown): number | undefined {
  return error instanceof CommunityRequestError ? error.retryAfterSeconds : undefined
}

/**
 * Story 6.7b: every community read opts in to the per-viewer sponsorship block
 * with `x-couture-sponsorship: 1`, beside the Story 6.3 reactions opt-in. The
 * opted-in variants extend the reaction variants with an optional
 * `sponsorship`, so one parse accepts a response with or without reactions and
 * with or without a block. The block is read only from the response that
 * carried it: nothing here caches or persists it.
 */
const OPT_IN_HEADERS = {
  xCouturePlatform: 'web',
  xCoutureReactions: '1',
  xCoutureSponsorship: '1',
  xCouturePostText: '1',
} as const

/**
 * The sponsorship block on an item, when the live read that produced it carried
 * one. Items that reached the grid through a path that does not opt in (the
 * realtime target resolve, a publish) have none, which means no CTA.
 */
export function sponsorshipOf(
  item: CommunityReactionFeedItem
): CommunitySponsorship | undefined {
  return (item as CommunityFeedItem).sponsorship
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

export async function getCommunityFeedFromWeb({
  mode,
  cursor,
  limit = 12,
  signal,
}: CommunityFeedRequest): Promise<CommunityFeed> {
  const accessToken = readAccessToken()
  try {
    // The read gate's `unavailable` 503 is retryable by contract.
    const response = await retryOnceWhenCommunityUnavailable(
      () =>
        createWebApiClient({ accessToken }).apiV1CommunityFeedGet(
          { ...OPT_IN_HEADERS, mode, cursor, limit },
          { signal }
        ),
      signal
    )
    return communitySponsoredFeedResponseSchema.parse(response).data
  } catch (error: unknown) {
    // Developer-facing. The grid renders `community.error.load`.
    throw await communityError(error, 'Unable to load the community feed.')
  }
}

/**
 * Reads one post directly, which is how a deep link resolves its target: the
 * referenced card can sit far outside the first page, and the server answers
 * 404 for anything the caller cannot see, so an invisible target is a
 * `not_found` rather than a silent fall-through to an unrelated filter.
 */
export async function getCommunityPostFromWeb(
  postId: string,
  signal?: AbortSignal
): Promise<CommunityFeedItem> {
  const accessToken = readAccessToken()
  try {
    const response = await createWebApiClient({
      accessToken,
    }).apiV1CommunityPostsPostIdGet({ postId, ...OPT_IN_HEADERS }, { signal })
    return communitySponsoredPostResponseSchema.parse(response).data
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to load this community post.')
  }
}

/**
 * True when the post exists and the caller can see it. Used by the deep-link
 * handler, which needs a yes/no rather than an error: a missing target is an
 * expected outcome there, not a failure to report.
 */
export async function isCommunityPostVisibleFromWeb(
  postId: string,
  signal?: AbortSignal
): Promise<boolean> {
  try {
    await getCommunityPostFromWeb(postId, signal)
    return true
  } catch {
    return false
  }
}

/**
 * Records that a viewer opened a card.
 *
 * `experimentVariant` is passed in rather than re-derived because the contract
 * requires the arm the CLIENT was serving when the card was drawn; the server
 * would otherwise attribute an open to whatever arm it resolves at emit time,
 * which is a different feed whenever an assignment moves between a read and a
 * tap. Everything else on the event -- the subject, the dedupe key, the climate
 * band and `isSelf` -- is decided server-side, and `isSelf` deliberately so: the
 * beta gate advances on NON-self card-open lift, so a client-asserted flag would
 * let the population being measured move the number that decides whether the
 * feature ships.
 */
export async function openCommunityPostFromWeb(
  postId: string,
  experimentVariant: CommunityExperimentVariant,
  signal?: AbortSignal
): Promise<void> {
  const accessToken = readAccessToken()
  try {
    const response = await createWebApiClient({
      accessToken,
    }).apiV1CommunityPostsPostIdOpenedPost(
      {
        postId,
        xCouturePlatform: 'web',
        openCommunityPostInput: { experimentVariant },
      },
      { signal }
    )
    openCommunityPostResponseSchema.parse(response)
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to record this card open.')
  }
}

export interface CommunitySpotlightRequest {
  /** Signed cursor from the previous spotlight page; omitted for page one. */
  cursor?: string
  limit?: number
  /** Story 6.7: the Home teaser reads with `home_teaser`; Community omits it. */
  surface?: CommunitySpotlightSurface
  signal?: AbortSignal
}

/**
 * Story 6.6: one page of the City Spotlight. Reaction summaries are negotiated
 * exactly like the feed, so spotlight cards share the grid's reaction state.
 */
export async function getCommunitySpotlightFromWeb({
  cursor,
  limit = COMMUNITY_SPOTLIGHT_DEFAULT_LIMIT,
  surface,
  signal,
}: CommunitySpotlightRequest = {}): Promise<CommunitySponsoredSpotlight> {
  const accessToken = readAccessToken()
  const attempt = () =>
    createWebApiClient({ accessToken }).getCommunitySpotlight(
      {
        ...OPT_IN_HEADERS,
        cursor,
        limit,
        ...(surface ? { surface } : {}),
      },
      { signal }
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
    // Developer-facing. The spotlight renders `community.spotlight.error`.
    throw await communityError(error, 'Unable to load the City Spotlight.')
  }
}

/**
 * Story 6.6: records a spotlight open. The body names the surface, the card's
 * rank and the level the module was served at, and never an experiment arm, so
 * the server records only the spotlight event and never a feed card-open.
 */
export async function openCommunitySpotlightPostFromWeb(
  postId: string,
  rank: number,
  level: CommunityServedSpotlightLevel,
  signal?: AbortSignal,
  /** Story 6.7: `home_teaser` for an open from the Home teaser. */
  surface: CommunitySpotlightOpenSurface = 'spotlight'
): Promise<void> {
  const accessToken = readAccessToken()
  try {
    const response = await createWebApiClient({
      accessToken,
    }).apiV1CommunityPostsPostIdOpenedPost(
      {
        postId,
        xCouturePlatform: 'web',
        openCommunityPostInput: { surface, rank, level },
      },
      { signal }
    )
    openCommunityPostResponseSchema.parse(response)
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to record this spotlight open.')
  }
}

export async function reportCommunityPostFromWeb(
  postId: string,
  reason: CommunityReportReason,
  details?: string,
  signal?: AbortSignal
): Promise<void> {
  const accessToken = readAccessToken()
  try {
    const response = await createWebApiClient({
      accessToken,
    }).apiV1CommunityPostsPostIdReportPost(
      {
        postId,
        xCouturePlatform: 'web',
        reportCommunityPostInput: { reason, details: details?.trim() || undefined },
      },
      { signal }
    )
    reportCommunityPostResponseSchema.parse(response)
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to submit this report.')
  }
}

export async function withdrawCommunityPostFromWeb(
  postId: string,
  signal?: AbortSignal
): Promise<void> {
  const accessToken = readAccessToken()
  try {
    const response = await createWebApiClient({
      accessToken,
    }).apiV1CommunityPostsPostIdWithdrawPost(
      { postId, xCouturePlatform: 'web' },
      { signal }
    )
    withdrawCommunityPostResponseSchema.parse(response)
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to withdraw this post.')
  }
}

/** Coarse progress states for the three-step publish, for the compose form's status line. */
export type CommunityPublishState =
  | 'preparing'
  | 'allocating'
  | 'uploading'
  | 'publishing'

/**
 * The exact text `prepareGarmentImage` throws when the cropped output falls
 * under the contract's 256px floor (`apps/web/src/lib/wardrobe.ts`). Kept here
 * as a named constant with this pointer rather than inlined, so the coupling is
 * visible if that throw is ever reworded.
 */
const IMAGE_BELOW_MINIMUM_EDGE_MESSAGE =
  'Choose an image at least 256 pixels wide and tall.'

export interface AllocateCommunityLookInput {
  /** An object URL or data URL for the chosen image. */
  imagePreview: string
  /** Locale the server generates the alt-text suggestion in. */
  locale: SupportedLocale
  /**
   * Reused across the allocate, upload and publish requests of one attempt, and
   * across any retry of that attempt. Minting a fresh key per call allocates a
   * second upload session instead of replaying the first.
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

/**
 * Prepares the bytes, allocates the session and uploads the object, then hands
 * back the server's alt-text suggestion for the author to edit and confirm.
 *
 * Split from {@link publishCommunityLookFromWeb} on purpose: the suggestion is
 * generated server-side and has to reach the form BEFORE the author confirms
 * it, and the spec forbids publishing unconfirmed alt text. Doing the whole
 * thing in one call would either publish the suggestion unconfirmed or throw
 * the uploaded object away when the author edits it.
 */
export async function allocateCommunityLookFromWeb({
  imagePreview,
  locale,
  idempotencyKey,
  signal,
  onStateChange,
}: AllocateCommunityLookInput): Promise<AllocatedCommunityLook> {
  const accessToken = readAccessToken()
  const api = createWebApiClient({ accessToken })

  onStateChange?.('preparing')
  let image
  try {
    // `source`: a community post keeps its own format, PNG transparency included.
    image = await prepareGarmentImage(imagePreview, '4:3', false, 'source')
  } catch (error: unknown) {
    // `prepareGarmentImage` enforces the same 256px floor the contract's
    // `allocateCommunityPostInputSchema` declares, and it is the only failure
    // here the reader can act on, so it gets its own reason and its own
    // catalog string instead of the generic upload error. Matched on the
    // message because `apps/web/src/lib/wardrobe.ts` does not export it; the
    // mobile client raises `image_too_small` structurally instead.
    if (error instanceof Error && error.message === IMAGE_BELOW_MINIMUM_EDGE_MESSAGE) {
      throw new CommunityRequestError('image_too_small', error.message)
    }
    throw await communityError(error, 'Unable to prepare this photo.')
  }

  onStateChange?.('allocating')
  let session
  try {
    session = allocateCommunityPostResponseSchema.parse(
      await api.apiV1CommunityPostsAllocatePost(
        {
          idempotencyKey,
          xCouturePlatform: 'web',
          allocateCommunityPostInput: {
            locale,
            contentType: image.mimeType,
            byteSize: image.blob.size,
            sha256: image.sha256,
            widthPx: image.widthPx,
            heightPx: image.heightPx,
          },
        },
        { signal }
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
      mimeType: image.mimeType,
      body: image.blob,
      signal,
      timeoutMs: 30_000,
    })
  } catch (error: unknown) {
    // Never fall through to publish: a post whose object was never written
    // renders as a permanently broken card that moderation cannot screen.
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

export async function describeCommunityDraftFromWeb(
  input: DescribeCommunityDraftInput,
  owner: string | null,
  signal: AbortSignal
) {
  const assertOwner = () => {
    if (!owner || owner !== communityCommentsSessionFromWeb())
      throw new CommunityRequestSuperseded()
  }
  const response = await withCommunityDescriptionDeadline(signal, (requestSignal) => {
    assertOwner()
    const api = createWebApiClient({ accessToken: readAccessToken() })
    return api.apiV1CommunityPostsDescribePost(
      { describeCommunityDraftInput: input },
      { signal: requestSignal }
    )
  }).catch((error: unknown) => {
    assertOwner()
    throw error
  })
  assertOwner()
  return describeCommunityDraftResponseSchema.parse(response).data.caption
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

export async function publishCommunityLookFromWeb({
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
  const accessToken = readAccessToken()
  try {
    const response = await createWebApiClient({
      accessToken,
    }).apiV1CommunityPostsPublishPost(
      {
        idempotencyKey,
        xCouturePlatform: 'web',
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
      { signal }
    )
    return publishCommunityPostResponseSchema.parse(response).data
  } catch (error: unknown) {
    throw await communityError(error, 'Unable to publish this look.')
  }
}

export async function editCommunityPostTextFromWeb(
  postId: string,
  input: EditCommunityPostTextInput,
  signal?: AbortSignal
) {
  try {
    const api = createWebApiClient({ accessToken: readAccessToken() })
    const response = await withRequestDeadline(15_000, [signal], (requestSignal) =>
      api.editCommunityPostText(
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
export async function setCommunityReactionFromWeb(
  postId: string,
  input: SetCommunityReactionInput
): Promise<{ summary: CommunityReactionSummary; conflict: boolean }> {
  const accessToken = readAccessToken()
  try {
    const response = await createWebApiClient({
      accessToken,
    }).apiV1CommunityPostsPostIdReactionPut(
      { postId, xCouturePlatform: 'web', setCommunityReactionInput: input },
      { signal: AbortSignal.timeout(15000) }
    )
    return {
      summary: communityReactionResponseSchema.parse(response).data,
      conflict: false,
    }
  } catch (error: unknown) {
    if (error instanceof ResponseError && error.response.status === 403) {
      const banned = await communityError(error, 'Reaction eligibility required.')
      if (banned.reason === 'banned') throw banned
      throw new CommunityRequestError('age_gate', 'Reaction eligibility required.')
    }
    if (error instanceof ResponseError && error.response.status === 409) {
      const conflict = communityReactionConflictResponseSchema.safeParse(
        await error.response.clone().json()
      )
      if (conflict.success) return { summary: conflict.data.data, conflict: true }
      const post = await getCommunityPostFromWeb(postId, AbortSignal.timeout(15000))
      if (post.reactions) return { summary: post.reactions, conflict: true }
    }
    throw await communityError(error, 'Unable to update this reaction.')
  }
}

async function commentRequest<T>(
  request: (client: ReturnType<typeof communityCommentsClient>) => Promise<T>,
  { signal, read = false }: { signal?: AbortSignal; read?: boolean } = {}
): Promise<T> {
  const accessToken = readAccessToken()
  const attempt = () =>
    request(
      communityCommentsClient(createWebApiClient({ accessToken }), 'web', {
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(2000)])
          : AbortSignal.timeout(15000),
      })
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

export function communityCommentsRootsFromWeb(
  postId: string,
  cursor?: string,
  signal?: AbortSignal
) {
  return commentRequest((client) => client.roots(postId, cursor), { signal, read: true })
}
export function communityCommentsRepliesFromWeb(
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
export function communityCommentsSubmissionsFromWeb(
  postId: string,
  cursor?: string,
  signal?: AbortSignal
) {
  return commentRequest((client) => client.submissions(postId, cursor), {
    signal,
    read: true,
  })
}
export function communityCommentsCreateFromWeb(
  postId: string,
  input: CreateCommunityCommentInput
) {
  return commentRequest((client) => client.create(postId, input))
}
export function communityCommentsDeleteFromWeb(postId: string, commentId: string) {
  return commentRequest((client) => client.delete(postId, commentId))
}
export function communityCommentsReportFromWeb(
  postId: string,
  commentId: string,
  reason: CommunityReportReason
) {
  return commentRequest((client) => client.report(postId, commentId, reason))
}

export function communityCommentsSessionFromWeb() {
  return (
    webSessionIdentity() ??
    commentSessionIdentity(
      typeof window === 'undefined'
        ? null
        : readStorage('session', WEB_ACCESS_TOKEN_STORAGE_KEY)
    )
  )
}

export const communitySyncFromWeb = (token?: string | (() => Promise<string>)) =>
  communitySyncClient(
    createWebApiClient({ accessToken: token ?? (() => readAccessToken()) }),
    undefined,
    undefined,
    true
  )
export async function communityRealtimeTokenFromWeb() {
  const { resolveWebSessionToken } = await import('./web-session')
  if (
    process.env.NEXT_PUBLIC_E2E_AUTH === 'true' &&
    readAccessToken().startsWith('test-token')
  )
    return readAccessToken()
  return resolveWebSessionToken()
}
