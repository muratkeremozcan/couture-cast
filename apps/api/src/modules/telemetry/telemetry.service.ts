// Story 1.4 Task 3 step 1 owner: implement telemetry service database and PostHog concurrent delivery in `apps/api/src/modules/telemetry/telemetry.service.ts`
// Story 5.3 Task 3 step 3 owner: own the server-side pseudonymous emission for the new event in `apps/api/src/modules/telemetry/telemetry.service.ts`
// Story 5.4 Task 3 step 3 owner: own the server-side pseudonymous emission for the three new events in `apps/api/src/modules/telemetry/telemetry.service.ts`
import {
  communityCommentEventNameSchema,
  communityCommentEventPropertiesSchema,
  communityReactionEventNameSchema,
  trackCommunityReaction,
  communityReactionEventPropertiesSchema,
  trackProfileCompleted,
  trackFirstOutfitGenerated,
  trackForecastViewed,
  trackAlertSent,
  trackLocationSwitched,
  trackLocationSaved,
  trackLocationSearchFailed,
  locationSavedEventSchema,
  locationSearchFailedEventSchema,
  type LocationSavedEvent,
  type LocationSearchFailedEvent,
  trackApiErrorOccurred,
  trackGarmentUploadCompleted,
  trackGarmentTaggingCompleted,
  trackAffiliateCtaClicked,
  trackAffiliateConversionRecorded,
  trackPremiumCheckoutStarted,
  trackPremiumEntitlementActivated,
  trackPremiumEntitlementDeactivated,
  trackPremiumThemeSelected,
  trackPaletteAnalysisCompleted,
  trackAdvisorOfferClicked,
  trackAdvisorRecommendationActed,
  trackPremiumPlannerViewed,
  trackPremiumPlannerDayReshuffled,
  trackCommunityFeedViewed,
  trackCommunityCardOpened,
  trackCommunitySpotlightOpened,
  trackCommunitySpotlightViewed,
  trackCommunityPostAllocated,
  trackCommunityPostSubmitted,
  trackCommunityPostPublished,
  trackCommunityPostReported,
  trackCommunityPostWithdrawn,
  trackCommunityChallengeParticipated,
  garmentTaggingCompletedEventSchema,
  affiliateCtaClickedCommunityEventSchema,
  affiliateCtaClickedRecommendationEventSchema,
  affiliateConversionRecordedEventSchema,
  premiumCheckoutStartedEventSchema,
  premiumEntitlementActivatedEventSchema,
  premiumEntitlementDeactivatedEventSchema,
  premiumThemeSelectedEventSchema,
  paletteAnalysisCompletedEventSchema,
  advisorOfferClickedEventSchema,
  advisorRecommendationActedEventSchema,
  premiumPlannerViewedEventSchema,
  premiumPlannerDayReshuffledEventSchema,
  communityFeedViewedEventSchema,
  communityCardOpenedEventSchema,
  communitySpotlightOpenedEventSchema,
  communitySpotlightViewedEventSchema,
  communityPostAllocatedEventSchema,
  communityPostSubmittedEventSchema,
  communityPostPublishedEventSchema,
  communityPostReportedEventSchema,
  communityPostWithdrawnEventSchema,
  communityChallengeParticipatedEventSchema,
  type AnalyticsEventName,
  type AffiliateCtaClickedEvent,
  type DistributiveOmit,
  type AffiliateConversionRecordedEvent,
  type GarmentTaggingCompletedProperties,
  type PremiumCheckoutStartedEvent,
  type PremiumEntitlementActivatedEvent,
  type PremiumEntitlementDeactivatedEvent,
  type PremiumThemeSelectedEvent,
  type PaletteAnalysisCompletedEvent,
  type AdvisorOfferClickedEvent,
  type AdvisorRecommendationActedEvent,
  type PremiumPlannerViewedEvent,
  type PremiumPlannerDayReshuffledEvent,
  type CommunityFeedViewedEvent,
  type CommunityCardOpenedEvent,
  type CommunitySpotlightOpenedEvent,
  type CommunitySpotlightViewedEvent,
  type CommunityPostAllocatedEvent,
  type CommunityPostSubmittedEvent,
  type CommunityPostPublishedEvent,
  type CommunityPostReportedEvent,
  type CommunityPostWithdrawnEvent,
  type CommunityChallengeParticipatedEvent,
} from '@couture/api-client/types/analytics-events'
import { Injectable, Inject } from '@nestjs/common'
import { createHmac } from 'node:crypto'
import { PrismaClient, Prisma } from '@prisma/client'
import { z } from 'zod'
import {
  acknowledgedCaptureAvailable,
  ANALYTICS_CLIENT,
  type AnalyticsClient,
} from '../../analytics/analytics.service'
import { allowsTestOnlySecrets } from '../../config/runtime-environment'
import { createBaseLogger } from '../../logger/pino.config'
import { singleRunTransaction } from '../../prisma/prisma-client.js'

export interface TelemetryPropertiesMap {
  profile_completed: {
    age: number
    guardianConsentRequired?: boolean
    guardian_consent_required?: boolean
  } & Record<string, unknown>
  first_outfit_generated: {
    locationId?: string
    location_id?: string
    isFirstOutfit?: boolean
    is_first_outfit?: boolean
  } & Record<string, unknown>
  forecast_viewed: {
    locationKey?: string
    location_key?: string
    status: string
  } & Record<string, unknown>
  alert_sent: {
    alertType?: string
    alert_type?: string
    severity: 'info' | 'warning' | 'critical'
    channel: 'realtime' | 'push'
  } & Record<string, unknown>
  /**
   * Story 1.2b. Pseudonymous with no properties: callers pass the raw user id as
   * `captureEvent`'s first argument and the HMAC subject is derived here.
   */
  location_switched: Record<string, never>
  api_error_occurred: {
    route?: string
    endpoint?: string
    method: string
    statusCode?: number
    status_code?: number
    errorCode?: string
    error_code?: string
    errorMessage?: string
    error_message?: string
  } & Record<string, unknown>
  garment_upload_completed: {
    garmentId: string
    fileSizeBytes: number
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp'
    hasCropping: boolean
    hasBgCleanup: boolean
    durationMs: number
  }
  garment_tagging_completed: {
    analyticsSubjectId: string
    garmentId: string
    suggestedCategory:
      | 'top'
      | 'bottom'
      | 'outerwear'
      | 'dress'
      | 'shoes'
      | 'accessory'
      | null
    confirmedCategory: 'top' | 'bottom' | 'outerwear' | 'dress' | 'shoes' | 'accessory'
    suggestedMaterial:
      | 'cotton'
      | 'wool'
      | 'linen'
      | 'leather'
      | 'denim'
      | 'fleece'
      | 'synthetic'
      | 'down'
      | 'silk'
      | null
    confirmedMaterial:
      | 'cotton'
      | 'wool'
      | 'linen'
      | 'leather'
      | 'denim'
      | 'fleece'
      | 'synthetic'
      | 'down'
      | 'silk'
      | null
    suggestedComfortRange: 'cold' | 'cool' | 'mild' | 'warm' | 'hot' | null
    confirmedComfortRange: 'cold' | 'cool' | 'mild' | 'warm' | 'hot'
    suggestionAvailable: boolean
    analysisVersion: string | null
    wasOverridden: boolean
    overrideFields: ('category' | 'material' | 'comfort_range')[]
  }
  /**
   * Story 5.1. Both affiliate server events omit `analyticsSubjectId`: callers do
   * not hold the pseudonymization secret, so the subject is derived here from the
   * raw user id passed as `captureEvent`'s first argument.
   */
  affiliate_cta_clicked: DistributiveOmit<AffiliateCtaClickedEvent, 'analyticsSubjectId'>
  affiliate_conversion_recorded: Omit<
    AffiliateConversionRecordedEvent,
    'analyticsSubjectId'
  >
  /**
   * Story 5.2. Same rule as the affiliate server events: callers pass the raw
   * user id as `captureEvent`'s first argument and the HMAC subject is derived
   * here. premium_subscribe_tapped is client-side only and deliberately absent.
   */
  premium_checkout_started: Omit<PremiumCheckoutStartedEvent, 'analyticsSubjectId'>
  premium_entitlement_activated: Omit<
    PremiumEntitlementActivatedEvent,
    'analyticsSubjectId'
  >
  premium_entitlement_deactivated: Omit<
    PremiumEntitlementDeactivatedEvent,
    'analyticsSubjectId'
  >
  /**
   * Story 5.3. Same rule again. `theme: null` is the Default palette, so a reset
   * is a measurable selection rather than a missing event.
   */
  premium_theme_selected: Omit<PremiumThemeSelectedEvent, 'analyticsSubjectId'>
  /**
   * Story 5.4. Three server-side, pseudonymous palette advisor events. Same
   * rule as above: callers pass the raw user id as `captureEvent`'s first
   * argument and the HMAC subject is derived here. No raw hex, no confidence
   * score, and no image metadata in any of them.
   */
  palette_analysis_completed: Omit<PaletteAnalysisCompletedEvent, 'analyticsSubjectId'>
  advisor_offer_clicked: Omit<AdvisorOfferClickedEvent, 'analyticsSubjectId'>
  advisor_recommendation_acted: Omit<
    AdvisorRecommendationActedEvent,
    'analyticsSubjectId'
  >
  /**
   * Story 5.5. Two server-side, pseudonymous planner events. Same rule as
   * above: callers pass the raw user id as `captureEvent`'s first argument
   * and the HMAC subject is derived here. `platform` comes from the required
   * `x-couture-platform` header, never client-supplied input.
   */
  premium_planner_viewed: Omit<PremiumPlannerViewedEvent, 'analyticsSubjectId'>
  premium_planner_day_reshuffled: Omit<
    PremiumPlannerDayReshuffledEvent,
    'analyticsSubjectId'
  >
  /**
   * Story 6.1. Eight server-side, pseudonymous community events. Callers pass
   * the raw user id as `captureEvent`'s first argument and the HMAC subject is
   * derived here. `platform` comes from the required `x-couture-platform` header.
   *
   * Every one carries a `dedupeKey`. These fire from request handlers that
   * clients retry and from a BullMQ job that retries on its own, so the sink has
   * to be able to collapse a redelivery: a retried publish that double-counts
   * would corrupt the beta gate's own inputs.
   */
  community_feed_viewed: Omit<CommunityFeedViewedEvent, 'analyticsSubjectId'>
  community_card_opened: Omit<CommunityCardOpenedEvent, 'analyticsSubjectId'>
  community_post_allocated: Omit<CommunityPostAllocatedEvent, 'analyticsSubjectId'>
  community_post_submitted: Omit<CommunityPostSubmittedEvent, 'analyticsSubjectId'>
  community_post_published: Omit<CommunityPostPublishedEvent, 'analyticsSubjectId'>
  community_post_reported: Omit<CommunityPostReportedEvent, 'analyticsSubjectId'>
  community_post_withdrawn: Omit<CommunityPostWithdrawnEvent, 'analyticsSubjectId'>
  community_challenge_participated: Omit<
    CommunityChallengeParticipatedEvent,
    'analyticsSubjectId'
  >
  /** Story 6.6. Closed properties only: platform, dedupe key, level, count or rank. */
  community_spotlight_viewed: Omit<CommunitySpotlightViewedEvent, 'analyticsSubjectId'>
  community_spotlight_opened: Omit<CommunitySpotlightOpenedEvent, 'analyticsSubjectId'>
  /** Story 1.2b. Closed properties only: platform, outcome, result count. */
  location_saved: Omit<LocationSavedEvent, 'analyticsSubjectId'>
  location_search_failed: Omit<LocationSearchFailedEvent, 'analyticsSubjectId'>
}

/**
 * Derived from the published event schemas rather than restated, so a property
 * added to the contract cannot silently bypass validation here. `.strict()` is
 * what stops a caller from smuggling a URL, a product title, or a raw user id
 * into a commerce event.
 */
// Story 6.7b: keyed by `surface`, one strict member per event shape. A union
// has no `.omit`, so each member is omitted on its own.
const affiliateCtaClickedInputSchema = z.discriminatedUnion('surface', [
  affiliateCtaClickedRecommendationEventSchema
    .omit({ analyticsSubjectId: true })
    .strict(),
  affiliateCtaClickedCommunityEventSchema.omit({ analyticsSubjectId: true }).strict(),
])

const affiliateConversionRecordedInputSchema = affiliateConversionRecordedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const premiumCheckoutStartedInputSchema = premiumCheckoutStartedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const premiumEntitlementActivatedInputSchema = premiumEntitlementActivatedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const premiumEntitlementDeactivatedInputSchema = premiumEntitlementDeactivatedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const premiumThemeSelectedInputSchema = premiumThemeSelectedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const paletteAnalysisCompletedInputSchema = paletteAnalysisCompletedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const advisorOfferClickedInputSchema = advisorOfferClickedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const advisorRecommendationActedInputSchema = advisorRecommendationActedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const premiumPlannerViewedInputSchema = premiumPlannerViewedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const premiumPlannerDayReshuffledInputSchema = premiumPlannerDayReshuffledEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const communityFeedViewedInputSchema = communityFeedViewedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const communityCardOpenedInputSchema = communityCardOpenedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const communitySpotlightViewedInputSchema = communitySpotlightViewedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const locationSavedInputSchema = locationSavedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const locationSearchFailedInputSchema = locationSearchFailedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const communitySpotlightOpenedInputSchema = communitySpotlightOpenedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const communityPostAllocatedInputSchema = communityPostAllocatedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const communityPostSubmittedInputSchema = communityPostSubmittedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const communityPostWithdrawnInputSchema = communityPostWithdrawnEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const communityChallengeParticipatedInputSchema =
  communityChallengeParticipatedEventSchema.omit({ analyticsSubjectId: true }).strict()

const communityPostPublishedInputSchema = communityPostPublishedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const communityPostReportedInputSchema = communityPostReportedEventSchema
  .omit({ analyticsSubjectId: true })
  .strict()

const telemetryValidators: Record<keyof TelemetryPropertiesMap, z.ZodSchema> = {
  profile_completed: z.object({
    age: z.number().int().positive(),
  }),
  first_outfit_generated: z.object({}),
  forecast_viewed: z.object({
    status: z.string(),
  }),
  alert_sent: z.object({
    severity: z.enum(['info', 'warning', 'critical']),
    channel: z.enum(['realtime', 'push']),
  }),
  location_switched: z.object({}).strict(),
  api_error_occurred: z.object({
    method: z.string(),
  }),
  garment_upload_completed: z
    .object({
      garmentId: z.string().min(1).max(64),
      fileSizeBytes: z.number().int().min(1).max(10_485_760),
      mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
      hasCropping: z.boolean(),
      hasBgCleanup: z.boolean(),
      durationMs: z.number().int().min(0).max(86_400_000),
    })
    .strict(),
  garment_tagging_completed: garmentTaggingCompletedEventSchema,
  affiliate_cta_clicked: affiliateCtaClickedInputSchema,
  affiliate_conversion_recorded: affiliateConversionRecordedInputSchema,
  premium_checkout_started: premiumCheckoutStartedInputSchema,
  premium_entitlement_activated: premiumEntitlementActivatedInputSchema,
  premium_entitlement_deactivated: premiumEntitlementDeactivatedInputSchema,
  premium_theme_selected: premiumThemeSelectedInputSchema,
  palette_analysis_completed: paletteAnalysisCompletedInputSchema,
  advisor_offer_clicked: advisorOfferClickedInputSchema,
  advisor_recommendation_acted: advisorRecommendationActedInputSchema,
  premium_planner_viewed: premiumPlannerViewedInputSchema,
  premium_planner_day_reshuffled: premiumPlannerDayReshuffledInputSchema,
  community_feed_viewed: communityFeedViewedInputSchema,
  community_card_opened: communityCardOpenedInputSchema,
  community_post_allocated: communityPostAllocatedInputSchema,
  community_post_submitted: communityPostSubmittedInputSchema,
  community_post_published: communityPostPublishedInputSchema,
  community_post_reported: communityPostReportedInputSchema,
  community_post_withdrawn: communityPostWithdrawnInputSchema,
  community_challenge_participated: communityChallengeParticipatedInputSchema,
  community_spotlight_viewed: communitySpotlightViewedInputSchema,
  community_spotlight_opened: communitySpotlightOpenedInputSchema,
  location_saved: locationSavedInputSchema,
  location_search_failed: locationSearchFailedInputSchema,
}

export function requireAnalyticsIdSecret(): string {
  const configuredSecret = process.env.ANALYTICS_ID_SECRET?.trim()
  if (configuredSecret && configuredSecret.length >= 32) {
    return configuredSecret
  }
  if (allowsTestOnlySecrets()) {
    return 'test-only-analytics-id-secret-at-least-32-bytes'
  }
  throw new Error('ANALYTICS_ID_SECRET must contain at least 32 characters')
}

/**
 * The one place a raw user id becomes an analytics subject. Exported because
 * every pseudonymous event across the API has to produce the same subject for the
 * same user, and a second implementation somewhere else would silently split one
 * person into two identities in PostHog.
 */
export function buildAnalyticsSubjectId(userId: string, secret: string): string {
  return createHmac('sha256', secret).update(userId).digest('base64url')
}

type PostHogPayload = {
  distinctId: string
  event: string
  properties: Record<string, unknown>
}

// ---------------------------------------------------------------------------
// Type-safe property extractor helpers
// ---------------------------------------------------------------------------
function getString(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function getStringOrNull(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function getNumber(v: unknown): number {
  return typeof v === 'number' ? v : 0
}

function getBool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback
}

function hashStringToInteger(str: string): number {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

// ---------------------------------------------------------------------------
// Per-event payload builders
// ---------------------------------------------------------------------------
function buildProfileCompleted(
  userId: string,
  props: Record<string, unknown>,
  timestamp: string
): PostHogPayload {
  return trackProfileCompleted({
    userId,
    age: getNumber(props['age']),
    guardianConsentRequired:
      getBool(props['guardianConsentRequired']) ||
      getBool(props['guardian_consent_required']),
    timestamp,
  })
}

function buildFirstOutfitGenerated(
  userId: string,
  props: Record<string, unknown>,
  timestamp: string
): PostHogPayload {
  return trackFirstOutfitGenerated({
    userId,
    locationId: getString(props['locationId'] ?? props['location_id']),
    timestamp,
    isFirstOutfit: getBool(props['isFirstOutfit'] ?? props['is_first_outfit'], true),
  })
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
function buildForecastViewed(
  userId: string,
  props: Record<string, unknown>,
  timestamp: string
): PostHogPayload {
  return trackForecastViewed({
    userId,
    locationKey: getString(props['locationKey'] ?? props['location_key']),
    status: getString(props['status']),
    timestamp,
  })
}

function buildAlertSent(
  userId: string,
  props: Record<string, unknown>,
  timestamp: string
): PostHogPayload {
  return trackAlertSent({
    userId,
    alertType: getString(props['alertType'] ?? props['alert_type']),
    severity: (props['severity'] as 'info' | 'warning' | 'critical') ?? 'info',
    channel: (props['channel'] as 'realtime' | 'push') ?? 'realtime',
    timestamp,
  })
}

function requireLocationTelemetryUser(userId: string | null): string {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Location telemetry requires an authenticated user')
  }
  return rawUserId
}

function buildLocationSwitched(
  userId: string | null,
  _props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  return trackLocationSwitched({
    analyticsSubjectId: buildAnalyticsSubjectId(
      requireLocationTelemetryUser(userId),
      analyticsIdSecret
    ),
  })
}

function buildLocationSaved(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = requireLocationTelemetryUser(userId)
  return trackLocationSaved({
    ...locationSavedInputSchema.parse(props),
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildLocationSearchFailed(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = requireLocationTelemetryUser(userId)
  return trackLocationSearchFailed({
    ...locationSearchFailedInputSchema.parse(props),
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildApiErrorOccurred(
  userId: string | null,
  props: Record<string, unknown>,
  timestamp: string
): PostHogPayload {
  const route = getString(props['route'] ?? props['endpoint'])
  const errorCodeVal = getString(
    props['errorCode'] ??
      props['error_code'] ??
      props['errorMessage'] ??
      props['error_message']
  )
  return trackApiErrorOccurred({
    userId: getStringOrNull(userId ?? props['userId'] ?? props['user_id']),
    route: route !== '' ? route : 'unknown',
    method: getString(props['method']) !== '' ? getString(props['method']) : 'unknown',
    statusCode: getNumber(props['statusCode'] ?? props['status_code']),
    errorCode: errorCodeVal !== '' ? errorCodeVal : 'INTERNAL_ERROR',
    timestamp,
  })
}

function buildGarmentUploadCompleted(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Garment telemetry requires an authenticated user')
  }
  const mimeType = props['mimeType'] as 'image/jpeg' | 'image/png' | 'image/webp'

  return trackGarmentUploadCompleted({
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
    garmentId: getString(props['garmentId']),
    fileSizeBytes: getNumber(props['fileSizeBytes']),
    mimeType,
    hasCropping: getBool(props['hasCropping']),
    hasBgCleanup: getBool(props['hasBgCleanup']),
    durationMs: getNumber(props['durationMs']),
  })
}

function buildGarmentTaggingCompleted(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Garment telemetry requires an authenticated user')
  }

  return trackGarmentTaggingCompleted({
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
    garmentId: getString(props['garmentId']),
    suggestedCategory:
      (props[
        'suggestedCategory'
      ] as GarmentTaggingCompletedProperties['suggested_category']) ?? null,
    confirmedCategory: props[
      'confirmedCategory'
    ] as GarmentTaggingCompletedProperties['confirmed_category'],
    suggestedMaterial:
      (props[
        'suggestedMaterial'
      ] as GarmentTaggingCompletedProperties['suggested_material']) ?? null,
    confirmedMaterial:
      (props[
        'confirmedMaterial'
      ] as GarmentTaggingCompletedProperties['confirmed_material']) ?? null,
    suggestedComfortRange:
      (props[
        'suggestedComfortRange'
      ] as GarmentTaggingCompletedProperties['suggested_comfort_range']) ?? null,
    confirmedComfortRange: props[
      'confirmedComfortRange'
    ] as GarmentTaggingCompletedProperties['confirmed_comfort_range'],
    suggestionAvailable: getBool(props['suggestionAvailable']),
    analysisVersion: getStringOrNull(props['analysisVersion']),
    wasOverridden: getBool(props['wasOverridden']),
    overrideFields:
      (props['overrideFields'] as GarmentTaggingCompletedProperties['override_fields']) ??
      [],
  })
}

function buildAffiliateCtaClicked(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Affiliate click telemetry requires an authenticated user')
  }

  // Re-parsed rather than cast. The validator above already ran, so this costs
  // one pass over five fields and buys full type safety with no `as` in sight,
  // which is what the repo's strict-TypeScript rule asks for.
  const parsed = affiliateCtaClickedInputSchema.parse(props)

  return trackAffiliateCtaClicked({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildAffiliateConversionRecorded(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const parsed = affiliateConversionRecordedInputSchema.parse(props)
  const rawUserId = getString(userId)

  if (parsed.matched && !rawUserId) {
    // A matched conversion without a user is a contradiction that would publish
    // the partner slug as if it were a person's pseudonym, quietly corrupting
    // every per-user conversion metric. Better to fail the emission.
    throw new Error(
      'Affiliate conversion telemetry marked matched must carry the matched click owner'
    )
  }

  return trackAffiliateConversionRecorded({
    ...parsed,
    // An unmatched conversion has no user subject at all. The partner slug stands
    // in: it is operator-controlled, already present in the properties, and
    // carries no personal data.
    analyticsSubjectId: rawUserId
      ? buildAnalyticsSubjectId(rawUserId, analyticsIdSecret)
      : parsed.partnerId,
  })
}

function buildPremiumCheckoutStarted(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Premium telemetry requires an authenticated user')
  }
  const parsed = premiumCheckoutStartedInputSchema.parse(props)

  return trackPremiumCheckoutStarted({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildPremiumEntitlementActivated(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Premium telemetry requires an authenticated user')
  }
  const parsed = premiumEntitlementActivatedInputSchema.parse(props)

  return trackPremiumEntitlementActivated({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildPremiumEntitlementDeactivated(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Premium telemetry requires an authenticated user')
  }
  const parsed = premiumEntitlementDeactivatedInputSchema.parse(props)

  return trackPremiumEntitlementDeactivated({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildPremiumThemeSelected(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Premium telemetry requires an authenticated user')
  }
  const parsed = premiumThemeSelectedInputSchema.parse(props)

  return trackPremiumThemeSelected({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildPaletteAnalysisCompleted(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Palette advisor telemetry requires an authenticated user')
  }
  const parsed = paletteAnalysisCompletedInputSchema.parse(props)

  return trackPaletteAnalysisCompleted({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildAdvisorOfferClicked(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Palette advisor telemetry requires an authenticated user')
  }
  const parsed = advisorOfferClickedInputSchema.parse(props)

  return trackAdvisorOfferClicked({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildAdvisorRecommendationActed(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Palette advisor telemetry requires an authenticated user')
  }
  const parsed = advisorRecommendationActedInputSchema.parse(props)

  return trackAdvisorRecommendationActed({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildPremiumPlannerViewed(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Premium planner telemetry requires an authenticated user')
  }
  const parsed = premiumPlannerViewedInputSchema.parse(props)

  return trackPremiumPlannerViewed({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildPremiumPlannerDayReshuffled(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Premium planner telemetry requires an authenticated user')
  }
  const parsed = premiumPlannerDayReshuffledInputSchema.parse(props)

  return trackPremiumPlannerDayReshuffled({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildCommunityFeedViewed(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Community telemetry requires an authenticated user')
  }
  const parsed = communityFeedViewedInputSchema.parse(props)

  return trackCommunityFeedViewed({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

/**
 * The five community builders added with the closed-enum expansion. Each one
 * follows the shape the three originals established: require an authenticated
 * subject, validate the caller's payload against the published schema minus the
 * server-derived subject, then hand the mapped payload to the contract's own
 * tracking function.
 */
function buildCommunityCardOpened(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Community telemetry requires an authenticated user')
  }
  const parsed = communityCardOpenedInputSchema.parse(props)

  return trackCommunityCardOpened({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildCommunitySpotlightViewed(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Community telemetry requires an authenticated user')
  }
  return trackCommunitySpotlightViewed({
    ...communitySpotlightViewedInputSchema.parse(props),
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildCommunitySpotlightOpened(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Community telemetry requires an authenticated user')
  }
  return trackCommunitySpotlightOpened({
    ...communitySpotlightOpenedInputSchema.parse(props),
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildCommunityPostAllocated(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Community telemetry requires an authenticated user')
  }
  const parsed = communityPostAllocatedInputSchema.parse(props)

  return trackCommunityPostAllocated({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildCommunityPostSubmitted(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Community telemetry requires an authenticated user')
  }
  const parsed = communityPostSubmittedInputSchema.parse(props)

  return trackCommunityPostSubmitted({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildCommunityPostWithdrawn(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Community telemetry requires an authenticated user')
  }
  const parsed = communityPostWithdrawnInputSchema.parse(props)

  return trackCommunityPostWithdrawn({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildCommunityChallengeParticipated(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Community telemetry requires an authenticated user')
  }
  const parsed = communityChallengeParticipatedInputSchema.parse(props)

  return trackCommunityChallengeParticipated({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildCommunityPostPublished(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Community telemetry requires an authenticated user')
  }
  const parsed = communityPostPublishedInputSchema.parse(props)

  return trackCommunityPostPublished({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

function buildCommunityPostReported(
  userId: string | null,
  props: Record<string, unknown>,
  analyticsIdSecret: string
): PostHogPayload {
  const rawUserId = getString(userId)
  if (!rawUserId) {
    throw new Error('Community telemetry requires an authenticated user')
  }
  const parsed = communityPostReportedInputSchema.parse(props)

  return trackCommunityPostReported({
    ...parsed,
    analyticsSubjectId: buildAnalyticsSubjectId(rawUserId, analyticsIdSecret),
  })
}

/**
 * Events whose PostHog subject is the HMAC pseudonym rather than a raw user id.
 * Membership here drives three things at once: `TelemetryEvent.user_id` is
 * persisted as null, the persisted properties are the mapped payload rather than
 * the caller's input, and `$ip: null` is attached on dispatch.
 *
 * This is a set and a lookup table rather than the pair of hard-coded
 * two-value conditionals it replaced, because the previous shape required
 * editing three separate expressions in lockstep to add one event, and getting
 * two of the three right leaks a raw user id.
 */
const PSEUDONYMOUS_EVENT_TYPES: ReadonlySet<AnalyticsEventName> = new Set([
  'garment_upload_completed',
  'garment_tagging_completed',
  'affiliate_cta_clicked',
  'affiliate_conversion_recorded',
  'premium_checkout_started',
  'premium_entitlement_activated',
  'premium_entitlement_deactivated',
  'premium_theme_selected',
  'palette_analysis_completed',
  'advisor_offer_clicked',
  'advisor_recommendation_acted',
  'premium_planner_viewed',
  'premium_planner_day_reshuffled',
  'community_feed_viewed',
  'community_card_opened',
  'community_post_allocated',
  'community_post_submitted',
  'community_post_published',
  'community_post_reported',
  'community_post_withdrawn',
  'community_challenge_participated',
  'community_spotlight_viewed',
  'community_spotlight_opened',
  'location_switched',
  'location_saved',
  'location_search_failed',
])

const pseudonymousEventBuilders: Partial<
  Record<
    AnalyticsEventName,
    (
      userId: string | null,
      props: Record<string, unknown>,
      analyticsIdSecret: string
    ) => PostHogPayload
  >
> = {
  garment_upload_completed: buildGarmentUploadCompleted,
  garment_tagging_completed: buildGarmentTaggingCompleted,
  affiliate_cta_clicked: buildAffiliateCtaClicked,
  affiliate_conversion_recorded: buildAffiliateConversionRecorded,
  premium_checkout_started: buildPremiumCheckoutStarted,
  premium_entitlement_activated: buildPremiumEntitlementActivated,
  premium_entitlement_deactivated: buildPremiumEntitlementDeactivated,
  premium_theme_selected: buildPremiumThemeSelected,
  palette_analysis_completed: buildPaletteAnalysisCompleted,
  advisor_offer_clicked: buildAdvisorOfferClicked,
  advisor_recommendation_acted: buildAdvisorRecommendationActed,
  premium_planner_viewed: buildPremiumPlannerViewed,
  premium_planner_day_reshuffled: buildPremiumPlannerDayReshuffled,
  community_feed_viewed: buildCommunityFeedViewed,
  community_card_opened: buildCommunityCardOpened,
  community_post_allocated: buildCommunityPostAllocated,
  community_post_submitted: buildCommunityPostSubmitted,
  community_post_published: buildCommunityPostPublished,
  community_post_reported: buildCommunityPostReported,
  community_post_withdrawn: buildCommunityPostWithdrawn,
  community_challenge_participated: buildCommunityChallengeParticipated,
  community_spotlight_viewed: buildCommunitySpotlightViewed,
  community_spotlight_opened: buildCommunitySpotlightOpened,
  location_switched: buildLocationSwitched,
  location_saved: buildLocationSaved,
  location_search_failed: buildLocationSearchFailed,
}

const eventBuilders: Partial<
  Record<
    AnalyticsEventName,
    (userId: string | null, props: Record<string, unknown>, ts: string) => PostHogPayload
  >
> = {
  profile_completed: (uid, p, ts) => buildProfileCompleted(getString(uid ?? ''), p, ts),
  first_outfit_generated: (uid, p, ts) =>
    buildFirstOutfitGenerated(getString(uid ?? ''), p, ts),
  forecast_viewed: (uid, p, ts) => buildForecastViewed(getString(uid ?? ''), p, ts),
  alert_sent: (uid, p, ts) => buildAlertSent(getString(uid ?? ''), p, ts),
  api_error_occurred: (uid, p, ts) => buildApiErrorOccurred(uid, p, ts),
}

/** The telemetry row named a user id that has no `User` row. */
function isTelemetryUserForeignKeyViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2003' &&
    JSON.stringify(error.meta ?? {}).includes('telemetry_events_user_id_fkey')
  )
}

@Injectable()
export class TelemetryService {
  private readonly logger = createBaseLogger().child({ feature: 'telemetry' })
  private readonly analyticsIdSecret: string

  constructor(
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
    @Inject(ANALYTICS_CLIENT) private readonly analyticsClient: AnalyticsClient
  ) {
    this.analyticsIdSecret = requireAnalyticsIdSecret()
  }

  /**
   * Whether the community outboxes can deliver through this service in this process.
   * False when the acknowledged sink is unconfigured; the outboxes then park their rows.
   */
  acknowledgedDeliveryAvailable(): boolean {
    return acknowledgedCaptureAvailable(this.analyticsClient)
  }

  /** Durable outbox delivery propagates outages to the retry owner. */
  async captureCommentEvent(
    id: string,
    actor: string,
    eventType: string,
    properties: unknown,
    occurredAt: Date,
    ownership?: { transaction: Prisma.TransactionClient; signal: AbortSignal }
  ): Promise<void> {
    ownership?.signal.throwIfAborted()
    const event = communityCommentEventNameSchema.parse(eventType)
    const parsed = communityCommentEventPropertiesSchema.parse(properties)
    const payload = {
      platform: parsed.platform,
      is_self: parsed.isSelf,
      is_reply: parsed.isReply,
      $insert_id: id,
      dedupe_key: id,
      $ip: null,
    }
    await (ownership?.transaction ?? this.prisma).telemetryEvent.upsert({
      where: { id },
      update: {},
      create: {
        id,
        created_at: occurredAt,
        user_id: null,
        event_type: event,
        properties: payload,
      },
    })
    if (!this.analyticsClient.captureAcknowledged)
      throw new Error('Acknowledged analytics transport unavailable')
    ownership?.signal.throwIfAborted()
    const capture = {
      distinctId: actor,
      event,
      timestamp: occurredAt.toISOString(),
      properties: payload,
    }
    if (ownership)
      await this.analyticsClient.captureAcknowledged(capture, {
        signal: ownership.signal,
      })
    else await this.analyticsClient.captureAcknowledged(capture)
  }

  async captureReactionEvent(
    id: string,
    userId: string,
    eventType: string,
    properties: unknown,
    occurredAt: Date = new Date()
  ): Promise<void> {
    const event = communityReactionEventNameSchema.parse(eventType)
    const parsed = communityReactionEventPropertiesSchema.parse(properties)
    const subject = buildAnalyticsSubjectId(userId, this.analyticsIdSecret)
    const payload = trackCommunityReaction(
      event,
      { ...parsed, analyticsSubjectId: subject },
      id
    ).properties
    await this.prisma.telemetryEvent.upsert({
      where: { id },
      create: {
        id,
        created_at: occurredAt,
        user_id: null,
        event_type: event,
        properties: payload,
      },
      update: {},
    })
    if (!this.analyticsClient.captureAcknowledged)
      throw new Error('Acknowledged analytics transport unavailable')
    await this.analyticsClient.captureAcknowledged({
      distinctId: subject,
      event,
      timestamp: occurredAt.toISOString(),
      properties: payload,
    })
  }

  async captureEvent<T extends keyof TelemetryPropertiesMap>(
    userId: string | null,
    eventType: T,
    properties: TelemetryPropertiesMap[T]
  ): Promise<void> {
    // Runtime validation before any execution
    const validator = telemetryValidators[eventType]
    if (validator) {
      validator.parse(properties)
    }

    const timestamp = new Date().toISOString()
    const resolvedUserId =
      userId ??
      getStringOrNull(properties['userId']) ??
      getStringOrNull(properties['user_id'])
    const pseudonymousBuilder = pseudonymousEventBuilders[eventType]
    const payload = pseudonymousBuilder
      ? pseudonymousBuilder(resolvedUserId, properties, this.analyticsIdSecret)
      : (eventBuilders[eventType]?.(resolvedUserId, properties, timestamp) ?? null)
    const isPseudonymousEvent = PSEUDONYMOUS_EVENT_TYPES.has(eventType)
    const persistedProperties =
      isPseudonymousEvent && payload ? payload.properties : properties

    // 1. Start database persistence asynchronously (without awaiting)
    const dbPromise = this.prisma.telemetryEvent
      .create({
        data: {
          user_id: isPseudonymousEvent ? null : userId,
          event_type: eventType,
          properties: persistedProperties as Prisma.InputJsonValue,
        },
      })
      .catch((dbError: unknown) => {
        // An actor with no user row (an erased account whose token is still
        // valid, a synthetic test token): its row would carry raw identifiers
        // the account's cascade erasure can no longer reach, so it is not kept.
        if (isTelemetryUserForeignKeyViolation(dbError)) {
          this.logger.info(
            { eventType },
            'Telemetry event for an unknown user not persisted'
          )
          return
        }
        throw dbError
      })
      .catch((dbError: unknown) => {
        // Robustness: Database failures MUST NOT crash the application or prevent PostHog delivery.
        this.logger.error(
          {
            dbError,
            eventType,
            subject: isPseudonymousEvent ? payload?.distinctId : userId,
          },
          'Failed to persist telemetry event to database'
        )
      })

    // 2. Format payload via packages/api-client wrappers and call analyticsClient.capture(...)
    try {
      if (payload) {
        this.analyticsClient.capture({
          distinctId: payload.distinctId,
          event: payload.event,
          properties: isPseudonymousEvent
            ? { ...payload.properties, $ip: null }
            : payload.properties,
        })
      }
    } catch (phError: unknown) {
      // Robustness: PostHog failures MUST NOT crash the application or prevent database persistence.
      this.logger.error(
        {
          phError,
          eventType,
          subject: isPseudonymousEvent ? payload?.distinctId : userId,
        },
        'Failed to dispatch telemetry event to PostHog'
      )
    }

    // Await dbPromise to ensure database writes are settled before the captureEvent promise resolves.
    await dbPromise
  }

  async trackOutfitGenerated(userId: string, locationId: string): Promise<void> {
    try {
      const lockId = hashStringToInteger(`first_outfit_${userId}`)
      // Fallback safely to non-transactional check if $transaction is not mocked or available
      if (typeof this.prisma.$transaction !== 'function') {
        const count = await this.prisma.outfitRecommendation.count({
          where: { user_id: userId },
        })
        if (count === 1) {
          await this.captureEvent(userId, 'first_outfit_generated', {
            userId,
            locationId,
            isFirstOutfit: true,
          })
        }
        return
      }

      // captureEvent writes and sends outside this transaction, so it runs once.
      await singleRunTransaction(this.prisma, async (tx) => {
        // Acquire an advisory lock for this user's first outfit check (Postgres only)
        try {
          await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${lockId})`)
        } catch {
          // Ignore locks if database does not support them (e.g. during test setup or SQLite)
        }

        const count = await tx.outfitRecommendation.count({
          where: { user_id: userId },
        })

        if (count === 1) {
          // Double-check lock: check if first_outfit_generated was already captured
          const alreadyCaptured = await tx.telemetryEvent.findFirst({
            where: {
              user_id: userId,
              event_type: 'first_outfit_generated',
            },
          })

          if (!alreadyCaptured) {
            await this.captureEvent(userId, 'first_outfit_generated', {
              userId,
              locationId,
              isFirstOutfit: true,
            })
          }
        }
      })
    } catch (error: unknown) {
      this.logger.error(
        { error, userId, locationId },
        'Failed to track outfit generated telemetry'
      )
    }
  }

  /**
   * Triggered by the `telemetry-event-prune` BullMQ Job Scheduler in the worker
   * runtime (`workers/maintenance.scheduler.ts`). It used to carry
   * `@Cron(CronExpression.EVERY_HOUR)`, which never fired in a deployed
   * environment: the API is a Vercel serverless function with no long-lived
   * process to hold the timer between ticks.
   */
  async pruneOldTelemetryEvents(): Promise<void> {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000)
    try {
      const deleteResult = await this.prisma.telemetryEvent.deleteMany({
        where: {
          created_at: {
            lt: cutoff,
          },
        },
      })
      this.logger.info(
        { deletedCount: deleteResult.count },
        'Pruned old telemetry events'
      )
    } catch (pruneError: unknown) {
      this.logger.error({ pruneError }, 'Failed to prune old telemetry events')
    }
  }
}
