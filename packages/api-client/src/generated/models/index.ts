/* eslint-disable */
export type FixedLengthArray<
  T,
  L extends number,
  Acc extends T[] = [],
> = Acc['length'] extends L ? Acc : FixedLengthArray<T, L, [...Acc, T]>

/**
 *
 * @export
 * @interface AccountDeletionCodeRequiredError
 */
export interface AccountDeletionCodeRequiredError {
  /**
   *
   * @type {AccountDeletionCodeRequiredErrorStatusCodeEnum}
   * @memberof AccountDeletionCodeRequiredError
   */
  statusCode: AccountDeletionCodeRequiredErrorStatusCodeEnum
  /**
   *
   * @type {AccountDeletionCodeRequiredErrorCodeEnum}
   * @memberof AccountDeletionCodeRequiredError
   */
  code: AccountDeletionCodeRequiredErrorCodeEnum
  /**
   *
   * @type {string}
   * @memberof AccountDeletionCodeRequiredError
   */
  message: string
}

/**
 * @export
 */
export const AccountDeletionCodeRequiredErrorStatusCodeEnum = {
  NUMBER_403: 403,
} as const
export type AccountDeletionCodeRequiredErrorStatusCodeEnum =
  (typeof AccountDeletionCodeRequiredErrorStatusCodeEnum)[keyof typeof AccountDeletionCodeRequiredErrorStatusCodeEnum]

/**
 * @export
 */
export const AccountDeletionCodeRequiredErrorCodeEnum = {
  deletion_code_required: 'deletion_code_required',
} as const
export type AccountDeletionCodeRequiredErrorCodeEnum =
  (typeof AccountDeletionCodeRequiredErrorCodeEnum)[keyof typeof AccountDeletionCodeRequiredErrorCodeEnum]

/**
 *
 * @export
 * @interface AccountDeletionInput
 */
export interface AccountDeletionInput {
  /**
   * A random UUID the client creates for this request and keeps private.
   * @type {string}
   * @memberof AccountDeletionInput
   */
  reference: string
}
/**
 *
 * @export
 * @interface AccountDeletionNoticeResponse
 */
export interface AccountDeletionNoticeResponse {
  /**
   *
   * @type {AccountDeletionNoticeResponseSubscription}
   * @memberof AccountDeletionNoticeResponse
   */
  subscription: AccountDeletionNoticeResponseSubscription
}
/**
 * @type AccountDeletionNoticeResponseSubscription
 *
 * @export
 */
export type AccountDeletionNoticeResponseSubscription =
  | AccountDeletionNoticeResponseSubscriptionOneOf
  | AccountDeletionNoticeResponseSubscriptionOneOf1
  | AccountDeletionNoticeResponseSubscriptionOneOf2
/**
 *
 * @export
 * @interface AccountDeletionNoticeResponseSubscriptionOneOf
 */
export interface AccountDeletionNoticeResponseSubscriptionOneOf {
  /**
   *
   * @type {AccountDeletionNoticeResponseSubscriptionOneOfKindEnum}
   * @memberof AccountDeletionNoticeResponseSubscriptionOneOf
   */
  kind: AccountDeletionNoticeResponseSubscriptionOneOfKindEnum
}

/**
 * @export
 */
export const AccountDeletionNoticeResponseSubscriptionOneOfKindEnum = {
  none: 'none',
} as const
export type AccountDeletionNoticeResponseSubscriptionOneOfKindEnum =
  (typeof AccountDeletionNoticeResponseSubscriptionOneOfKindEnum)[keyof typeof AccountDeletionNoticeResponseSubscriptionOneOfKindEnum]

/**
 *
 * @export
 * @interface AccountDeletionNoticeResponseSubscriptionOneOf1
 */
export interface AccountDeletionNoticeResponseSubscriptionOneOf1 {
  /**
   *
   * @type {AccountDeletionNoticeResponseSubscriptionOneOf1KindEnum}
   * @memberof AccountDeletionNoticeResponseSubscriptionOneOf1
   */
  kind: AccountDeletionNoticeResponseSubscriptionOneOf1KindEnum
  /**
   *
   * @type {AccountDeletionNoticeResponseSubscriptionOneOf1StoreEnum}
   * @memberof AccountDeletionNoticeResponseSubscriptionOneOf1
   */
  store: AccountDeletionNoticeResponseSubscriptionOneOf1StoreEnum
}

/**
 * @export
 */
export const AccountDeletionNoticeResponseSubscriptionOneOf1KindEnum = {
  store: 'store',
} as const
export type AccountDeletionNoticeResponseSubscriptionOneOf1KindEnum =
  (typeof AccountDeletionNoticeResponseSubscriptionOneOf1KindEnum)[keyof typeof AccountDeletionNoticeResponseSubscriptionOneOf1KindEnum]

/**
 * @export
 */
export const AccountDeletionNoticeResponseSubscriptionOneOf1StoreEnum = {
  app_store: 'app_store',
  play_store: 'play_store',
} as const
export type AccountDeletionNoticeResponseSubscriptionOneOf1StoreEnum =
  (typeof AccountDeletionNoticeResponseSubscriptionOneOf1StoreEnum)[keyof typeof AccountDeletionNoticeResponseSubscriptionOneOf1StoreEnum]

/**
 *
 * @export
 * @interface AccountDeletionNoticeResponseSubscriptionOneOf2
 */
export interface AccountDeletionNoticeResponseSubscriptionOneOf2 {
  /**
   *
   * @type {AccountDeletionNoticeResponseSubscriptionOneOf2KindEnum}
   * @memberof AccountDeletionNoticeResponseSubscriptionOneOf2
   */
  kind: AccountDeletionNoticeResponseSubscriptionOneOf2KindEnum
}

/**
 * @export
 */
export const AccountDeletionNoticeResponseSubscriptionOneOf2KindEnum = {
  web: 'web',
} as const
export type AccountDeletionNoticeResponseSubscriptionOneOf2KindEnum =
  (typeof AccountDeletionNoticeResponseSubscriptionOneOf2KindEnum)[keyof typeof AccountDeletionNoticeResponseSubscriptionOneOf2KindEnum]

/**
 *
 * @export
 * @interface AccountDeletionReceiptResponse
 */
export interface AccountDeletionReceiptResponse {
  /**
   * A random UUID the client creates for this request and keeps private.
   * @type {string}
   * @memberof AccountDeletionReceiptResponse
   */
  reference: string
  /**
   *
   * @type {AccountDeletionReceiptResponseStateEnum}
   * @memberof AccountDeletionReceiptResponse
   */
  state: AccountDeletionReceiptResponseStateEnum
  /**
   *
   * @type {string}
   * @memberof AccountDeletionReceiptResponse
   */
  requestedAt: string
  /**
   *
   * @type {string}
   * @memberof AccountDeletionReceiptResponse
   */
  completeBy: string
  /**
   *
   * @type {string}
   * @memberof AccountDeletionReceiptResponse
   */
  completedAt: string | null
}

/**
 * @export
 */
export const AccountDeletionReceiptResponseStateEnum = {
  in_progress: 'in_progress',
  held: 'held',
  complete: 'complete',
} as const
export type AccountDeletionReceiptResponseStateEnum =
  (typeof AccountDeletionReceiptResponseStateEnum)[keyof typeof AccountDeletionReceiptResponseStateEnum]

/**
 *
 * @export
 * @interface AccountDeletionStatusResponse
 */
export interface AccountDeletionStatusResponse {
  /**
   *
   * @type {AccountDeletionStatusResponseStateEnum}
   * @memberof AccountDeletionStatusResponse
   */
  state: AccountDeletionStatusResponseStateEnum
  /**
   *
   * @type {string}
   * @memberof AccountDeletionStatusResponse
   */
  requestedAt: string
  /**
   *
   * @type {string}
   * @memberof AccountDeletionStatusResponse
   */
  completeBy: string
  /**
   *
   * @type {string}
   * @memberof AccountDeletionStatusResponse
   */
  completedAt: string | null
}

/**
 * @export
 */
export const AccountDeletionStatusResponseStateEnum = {
  in_progress: 'in_progress',
  held: 'held',
  complete: 'complete',
} as const
export type AccountDeletionStatusResponseStateEnum =
  (typeof AccountDeletionStatusResponseStateEnum)[keyof typeof AccountDeletionStatusResponseStateEnum]

/**
 *
 * @export
 */
export const AdvisorAction = {
  saved: 'saved',
  dismissed: 'dismissed',
} as const
export type AdvisorAction = (typeof AdvisorAction)[keyof typeof AdvisorAction]

/**
 *
 * @export
 * @interface AdvisorRecommendationCard
 */
export interface AdvisorRecommendationCard {
  /**
   *
   * @type {AdvisorRecommendationCardSlotEnum}
   * @memberof AdvisorRecommendationCard
   */
  slot: AdvisorRecommendationCardSlotEnum
  /**
   *
   * @type {string}
   * @memberof AdvisorRecommendationCard
   */
  itemKey: string
  /**
   *
   * @type {string}
   * @memberof AdvisorRecommendationCard
   */
  labelKey: string
  /**
   *
   * @type {string}
   * @memberof AdvisorRecommendationCard
   */
  swatchHex: string
  /**
   *
   * @type {boolean}
   * @memberof AdvisorRecommendationCard
   */
  saved: boolean
  /**
   *
   * @type {AdvisorRecommendationCardSponsored}
   * @memberof AdvisorRecommendationCard
   */
  sponsored: AdvisorRecommendationCardSponsored | null
}

/**
 * @export
 */
export const AdvisorRecommendationCardSlotEnum = {
  foundation: 'foundation',
  blush: 'blush',
  jewelry: 'jewelry',
  bag: 'bag',
  eyewear: 'eyewear',
} as const
export type AdvisorRecommendationCardSlotEnum =
  (typeof AdvisorRecommendationCardSlotEnum)[keyof typeof AdvisorRecommendationCardSlotEnum]

/**
 *
 * @export
 * @interface AdvisorRecommendationCardSponsored
 */
export interface AdvisorRecommendationCardSponsored {
  /**
   * CommercePartner.slug. Stable, safe to log.
   * @type {string}
   * @memberof AdvisorRecommendationCardSponsored
   */
  partnerId: string
  /**
   *
   * @type {string}
   * @memberof AdvisorRecommendationCardSponsored
   */
  partnerDisplayName: string
  /**
   * Pass back to POST /api/v1/commerce/affiliate/clicks with surface: "palette_advisor".
   * @type {string}
   * @memberof AdvisorRecommendationCardSponsored
   */
  offerId: string
  /**
   *
   * @type {string}
   * @memberof AdvisorRecommendationCardSponsored
   */
  offerTitle: string
}

/**
 *
 * @export
 */
export const AdvisorSlot = {
  foundation: 'foundation',
  blush: 'blush',
  jewelry: 'jewelry',
  bag: 'bag',
  eyewear: 'eyewear',
} as const
export type AdvisorSlot = (typeof AdvisorSlot)[keyof typeof AdvisorSlot]

/**
 *
 * @export
 * @interface AdvisorSponsoredOffer
 */
export interface AdvisorSponsoredOffer {
  /**
   * CommercePartner.slug. Stable, safe to log.
   * @type {string}
   * @memberof AdvisorSponsoredOffer
   */
  partnerId: string
  /**
   *
   * @type {string}
   * @memberof AdvisorSponsoredOffer
   */
  partnerDisplayName: string
  /**
   * Pass back to POST /api/v1/commerce/affiliate/clicks with surface: "palette_advisor".
   * @type {string}
   * @memberof AdvisorSponsoredOffer
   */
  offerId: string
  /**
   *
   * @type {string}
   * @memberof AdvisorSponsoredOffer
   */
  offerTitle: string
}
/**
 *
 * @export
 * @interface AffiliateClickRequest
 */
export interface AffiliateClickRequest {
  /**
   * The offerId returned in the ritual response shopThisLook block, or in a palette advisor recommendation card.
   * @type {string}
   * @memberof AffiliateClickRequest
   */
  offerId: string
  /**
   * The ScenarioOutfit.id the CTA was rendered on, the PaletteProfile.id for an advisor click, or the community post id for a community surface.
   * @type {string}
   * @memberof AffiliateClickRequest
   */
  recommendationId: string
  /**
   * Where the CTA was activated.
   * @type {AffiliateClickRequestSurfaceEnum}
   * @memberof AffiliateClickRequest
   */
  surface: AffiliateClickRequestSurfaceEnum
  /**
   * Which client activated the click. Read only for an advisor offer.
   * @type {AffiliateClickRequestPlatformEnum}
   * @memberof AffiliateClickRequest
   */
  platform?: AffiliateClickRequestPlatformEnum
}

/**
 * @export
 */
export const AffiliateClickRequestSurfaceEnum = {
  mobile_hero: 'mobile_hero',
  web_hero: 'web_hero',
  palette_advisor: 'palette_advisor',
  community_feed: 'community_feed',
  community_spotlight: 'community_spotlight',
  home_teaser: 'home_teaser',
} as const
export type AffiliateClickRequestSurfaceEnum =
  (typeof AffiliateClickRequestSurfaceEnum)[keyof typeof AffiliateClickRequestSurfaceEnum]

/**
 * @export
 */
export const AffiliateClickRequestPlatformEnum = {
  web: 'web',
  mobile: 'mobile',
} as const
export type AffiliateClickRequestPlatformEnum =
  (typeof AffiliateClickRequestPlatformEnum)[keyof typeof AffiliateClickRequestPlatformEnum]

/**
 *
 * @export
 * @interface AffiliateClickResponse
 */
export interface AffiliateClickResponse {
  /**
   *
   * @type {AffiliateClickResponseData}
   * @memberof AffiliateClickResponse
   */
  data: AffiliateClickResponseData
}
/**
 *
 * @export
 * @interface AffiliateClickResponseData
 */
export interface AffiliateClickResponseData {
  /**
   * Absolute https URL on the partner host, with the click token substituted. Built server-side; never cached by the client.
   * @type {string}
   * @memberof AffiliateClickResponseData
   */
  redirectUrl: string
}

/**
 *
 * @export
 */
export const AffiliateConversionStatus = {
  pending: 'pending',
  confirmed: 'confirmed',
  reversed: 'reversed',
} as const
export type AffiliateConversionStatus =
  (typeof AffiliateConversionStatus)[keyof typeof AffiliateConversionStatus]

/**
 *
 * @export
 */
export const AffiliateSurface = {
  mobile_hero: 'mobile_hero',
  web_hero: 'web_hero',
  palette_advisor: 'palette_advisor',
  community_feed: 'community_feed',
  community_spotlight: 'community_spotlight',
  home_teaser: 'home_teaser',
} as const
export type AffiliateSurface = (typeof AffiliateSurface)[keyof typeof AffiliateSurface]

/**
 *
 * @export
 * @interface AffiliateWebhookPayload
 */
export interface AffiliateWebhookPayload {
  /**
   * Partner-side unique event id. Replays of the same id write nothing.
   * @type {string}
   * @memberof AffiliateWebhookPayload
   */
  eventId: string
  /**
   * The token issued at click time. An unknown token is still recorded, unattributed.
   * @type {string}
   * @memberof AffiliateWebhookPayload
   */
  clickToken: string
  /**
   * ISO 8601 UTC instant the conversion happened partner-side.
   * @type {string}
   * @memberof AffiliateWebhookPayload
   */
  occurredAt: string
  /**
   *
   * @type {AffiliateWebhookPayloadStatusEnum}
   * @memberof AffiliateWebhookPayload
   */
  status: AffiliateWebhookPayloadStatusEnum
  /**
   * Integer minor units. Floating-point money is prohibited.
   * @type {number}
   * @memberof AffiliateWebhookPayload
   */
  orderValueMinorUnits: number
  /**
   * ISO 4217 alpha-3, uppercase.
   * @type {string}
   * @memberof AffiliateWebhookPayload
   */
  currency: string
}

/**
 * @export
 */
export const AffiliateWebhookPayloadStatusEnum = {
  pending: 'pending',
  confirmed: 'confirmed',
  reversed: 'reversed',
} as const
export type AffiliateWebhookPayloadStatusEnum =
  (typeof AffiliateWebhookPayloadStatusEnum)[keyof typeof AffiliateWebhookPayloadStatusEnum]

/**
 *
 * @export
 * @interface AffiliateWebhookResponse
 */
export interface AffiliateWebhookResponse {
  /**
   *
   * @type {AffiliateWebhookResponseData}
   * @memberof AffiliateWebhookResponse
   */
  data: AffiliateWebhookResponseData
}
/**
 *
 * @export
 * @interface AffiliateWebhookResponseData
 */
export interface AffiliateWebhookResponseData {
  /**
   *
   * @type {AffiliateWebhookResponseDataReceivedEnum}
   * @memberof AffiliateWebhookResponseData
   */
  received: AffiliateWebhookResponseDataReceivedEnum
}

/**
 * @export
 */
export const AffiliateWebhookResponseDataReceivedEnum = {
  true: true,
} as const
export type AffiliateWebhookResponseDataReceivedEnum =
  (typeof AffiliateWebhookResponseDataReceivedEnum)[keyof typeof AffiliateWebhookResponseDataReceivedEnum]

/**
 * Cross-field invariant enforced at runtime and NOT expressible in this schema: when quietHoursEnabled is true, quietHoursStart and quietHoursEnd must differ. JSON Schema has no operator comparing two sibling properties, so this rule is only visible here and in the 400 returned when it is violated.
 * @export
 * @interface AlertPreferences
 */
export interface AlertPreferences {
  /**
   *
   * @type {boolean}
   * @memberof AlertPreferences
   */
  quietHoursEnabled: boolean
  /**
   *
   * @type {boolean}
   * @memberof AlertPreferences
   */
  pushEnabled: boolean
  /**
   *
   * @type {string}
   * @memberof AlertPreferences
   */
  quietHoursStart: string
  /**
   *
   * @type {string}
   * @memberof AlertPreferences
   */
  quietHoursEnd: string
  /**
   * Invariant enforced at runtime and NOT expressible in this schema: the value must be a valid IANA timezone name as resolved by the host Intl database (for example America/New_York). Any other bounded string is rejected.
   * @type {string}
   * @memberof AlertPreferences
   */
  timezone: string
}
/**
 * @type AlertRule
 *
 * @export
 */
export type AlertRule = AlertRuleOneOf | AlertRuleOneOf1 | AlertRuleOneOf2
/**
 *
 * @export
 * @interface AlertRuleOneOf
 */
export interface AlertRuleOneOf {
  /**
   *
   * @type {AlertRuleOneOfRuleTypeEnum}
   * @memberof AlertRuleOneOf
   */
  ruleType: AlertRuleOneOfRuleTypeEnum
  /**
   *
   * @type {number}
   * @memberof AlertRuleOneOf
   */
  threshold: number
  /**
   *
   * @type {boolean}
   * @memberof AlertRuleOneOf
   */
  enabled: boolean
}

/**
 * @export
 */
export const AlertRuleOneOfRuleTypeEnum = {
  temperature: 'temperature',
} as const
export type AlertRuleOneOfRuleTypeEnum =
  (typeof AlertRuleOneOfRuleTypeEnum)[keyof typeof AlertRuleOneOfRuleTypeEnum]

/**
 *
 * @export
 * @interface AlertRuleOneOf1
 */
export interface AlertRuleOneOf1 {
  /**
   *
   * @type {AlertRuleOneOf1RuleTypeEnum}
   * @memberof AlertRuleOneOf1
   */
  ruleType: AlertRuleOneOf1RuleTypeEnum
  /**
   *
   * @type {number}
   * @memberof AlertRuleOneOf1
   */
  threshold: number
  /**
   *
   * @type {boolean}
   * @memberof AlertRuleOneOf1
   */
  enabled: boolean
}

/**
 * @export
 */
export const AlertRuleOneOf1RuleTypeEnum = {
  precipitation: 'precipitation',
} as const
export type AlertRuleOneOf1RuleTypeEnum =
  (typeof AlertRuleOneOf1RuleTypeEnum)[keyof typeof AlertRuleOneOf1RuleTypeEnum]

/**
 *
 * @export
 * @interface AlertRuleOneOf2
 */
export interface AlertRuleOneOf2 {
  /**
   *
   * @type {AlertRuleOneOf2RuleTypeEnum}
   * @memberof AlertRuleOneOf2
   */
  ruleType: AlertRuleOneOf2RuleTypeEnum
  /**
   *
   * @type {number}
   * @memberof AlertRuleOneOf2
   */
  threshold: number
  /**
   *
   * @type {boolean}
   * @memberof AlertRuleOneOf2
   */
  enabled: boolean
}

/**
 * @export
 */
export const AlertRuleOneOf2RuleTypeEnum = {
  severe: 'severe',
} as const
export type AlertRuleOneOf2RuleTypeEnum =
  (typeof AlertRuleOneOf2RuleTypeEnum)[keyof typeof AlertRuleOneOf2RuleTypeEnum]

/**
 *
 * @export
 */
export const AlertRuleType = {
  temperature: 'temperature',
  precipitation: 'precipitation',
  severe: 'severe',
} as const
export type AlertRuleType = (typeof AlertRuleType)[keyof typeof AlertRuleType]

/**
 *
 * @export
 * @interface AllocateCommunityPostInput
 */
export interface AllocateCommunityPostInput {
  /**
   *
   * @type {AllocateCommunityPostInputLocaleEnum}
   * @memberof AllocateCommunityPostInput
   */
  locale: AllocateCommunityPostInputLocaleEnum
  /**
   *
   * @type {AllocateCommunityPostInputContentTypeEnum}
   * @memberof AllocateCommunityPostInput
   */
  contentType: AllocateCommunityPostInputContentTypeEnum
  /**
   *
   * @type {number}
   * @memberof AllocateCommunityPostInput
   */
  byteSize: number
  /**
   *
   * @type {string}
   * @memberof AllocateCommunityPostInput
   */
  sha256: string
  /**
   *
   * @type {number}
   * @memberof AllocateCommunityPostInput
   */
  widthPx: number
  /**
   *
   * @type {number}
   * @memberof AllocateCommunityPostInput
   */
  heightPx: number
}

/**
 * @export
 */
export const AllocateCommunityPostInputLocaleEnum = {
  en_US: 'en-US',
  en_CA: 'en-CA',
  es_419: 'es-419',
  fr_CA: 'fr-CA',
  fr_FR: 'fr-FR',
  tr_TR: 'tr-TR',
  de_DE: 'de-DE',
  it_IT: 'it-IT',
  pt_BR: 'pt-BR',
  pt_PT: 'pt-PT',
} as const
export type AllocateCommunityPostInputLocaleEnum =
  (typeof AllocateCommunityPostInputLocaleEnum)[keyof typeof AllocateCommunityPostInputLocaleEnum]

/**
 * @export
 */
export const AllocateCommunityPostInputContentTypeEnum = {
  image_jpeg: 'image/jpeg',
  image_png: 'image/png',
  image_webp: 'image/webp',
} as const
export type AllocateCommunityPostInputContentTypeEnum =
  (typeof AllocateCommunityPostInputContentTypeEnum)[keyof typeof AllocateCommunityPostInputContentTypeEnum]

/**
 *
 * @export
 * @interface AllocateCommunityPostResponse
 */
export interface AllocateCommunityPostResponse {
  /**
   *
   * @type {AllocateCommunityPostResponseData}
   * @memberof AllocateCommunityPostResponse
   */
  data: AllocateCommunityPostResponseData
}
/**
 *
 * @export
 * @interface AllocateCommunityPostResponseData
 */
export interface AllocateCommunityPostResponseData {
  /**
   *
   * @type {string}
   * @memberof AllocateCommunityPostResponseData
   */
  postId: string
  /**
   *
   * @type {string}
   * @memberof AllocateCommunityPostResponseData
   */
  uploadSessionId: string
  /**
   *
   * @type {string}
   * @memberof AllocateCommunityPostResponseData
   */
  uploadUrl: string
  /**
   *
   * @type {string}
   * @memberof AllocateCommunityPostResponseData
   */
  uploadToken: string
  /**
   *
   * @type {CreateGarmentUploadUrlResponseDataRequiredHeaders}
   * @memberof AllocateCommunityPostResponseData
   */
  requiredHeaders: CreateGarmentUploadUrlResponseDataRequiredHeaders
  /**
   *
   * @type {string}
   * @memberof AllocateCommunityPostResponseData
   */
  expiresAt: string
  /**
   *
   * @type {string}
   * @memberof AllocateCommunityPostResponseData
   */
  altTextSuggestion: string
  /**
   *
   * @type {AllocateCommunityPostResponseDataAltTextSuggestionLocaleEnum}
   * @memberof AllocateCommunityPostResponseData
   */
  altTextSuggestionLocale: AllocateCommunityPostResponseDataAltTextSuggestionLocaleEnum
}

/**
 * @export
 */
export const AllocateCommunityPostResponseDataAltTextSuggestionLocaleEnum = {
  en_US: 'en-US',
  en_CA: 'en-CA',
  es_419: 'es-419',
  fr_CA: 'fr-CA',
  fr_FR: 'fr-FR',
  tr_TR: 'tr-TR',
  de_DE: 'de-DE',
  it_IT: 'it-IT',
  pt_BR: 'pt-BR',
  pt_PT: 'pt-PT',
} as const
export type AllocateCommunityPostResponseDataAltTextSuggestionLocaleEnum =
  (typeof AllocateCommunityPostResponseDataAltTextSuggestionLocaleEnum)[keyof typeof AllocateCommunityPostResponseDataAltTextSuggestionLocaleEnum]

/**
 *
 * @export
 * @interface AnalyzePaletteInput
 */
export interface AnalyzePaletteInput {
  /**
   *
   * @type {AnalyzePaletteInputSourceEnum}
   * @memberof AnalyzePaletteInput
   */
  source: AnalyzePaletteInputSourceEnum
}

/**
 * @export
 */
export const AnalyzePaletteInputSourceEnum = {
  wardrobe: 'wardrobe',
} as const
export type AnalyzePaletteInputSourceEnum =
  (typeof AnalyzePaletteInputSourceEnum)[keyof typeof AnalyzePaletteInputSourceEnum]

/**
 *
 * @export
 * @interface AnalyzePaletteResponse
 */
export interface AnalyzePaletteResponse {
  /**
   *
   * @type {PaletteAdvisorProfileResponseData}
   * @memberof AnalyzePaletteResponse
   */
  data: PaletteAdvisorProfileResponseData
}
/**
 *
 * @export
 * @interface ApiError
 */
export interface ApiError {
  /**
   *
   * @type {string}
   * @memberof ApiError
   */
  error: string
}
/**
 *
 * @export
 * @interface ApiHealthGet200Response
 */
export interface ApiHealthGet200Response {
  /**
   *
   * @type {ApiHealthGet200ResponseStatusEnum}
   * @memberof ApiHealthGet200Response
   */
  status: ApiHealthGet200ResponseStatusEnum
  /**
   *
   * @type {ApiHealthGet200ResponseServiceEnum}
   * @memberof ApiHealthGet200Response
   */
  service: ApiHealthGet200ResponseServiceEnum
  /**
   *
   * @type {string}
   * @memberof ApiHealthGet200Response
   */
  environment: string
  /**
   *
   * @type {string}
   * @memberof ApiHealthGet200Response
   */
  gitSha: string
  /**
   *
   * @type {string}
   * @memberof ApiHealthGet200Response
   */
  gitBranch: string
  /**
   *
   * @type {string}
   * @memberof ApiHealthGet200Response
   */
  deployUrl?: string
  /**
   *
   * @type {string}
   * @memberof ApiHealthGet200Response
   */
  timestamp: string
}

/**
 * @export
 */
export const ApiHealthGet200ResponseStatusEnum = {
  ok: 'ok',
} as const
export type ApiHealthGet200ResponseStatusEnum =
  (typeof ApiHealthGet200ResponseStatusEnum)[keyof typeof ApiHealthGet200ResponseStatusEnum]

/**
 * @export
 */
export const ApiHealthGet200ResponseServiceEnum = {
  couturecast_api: 'couturecast-api',
} as const
export type ApiHealthGet200ResponseServiceEnum =
  (typeof ApiHealthGet200ResponseServiceEnum)[keyof typeof ApiHealthGet200ResponseServiceEnum]

/**
 *
 * @export
 * @interface ApiHealthResponse
 */
export interface ApiHealthResponse {
  /**
   *
   * @type {ApiHealthResponseStatusEnum}
   * @memberof ApiHealthResponse
   */
  status: ApiHealthResponseStatusEnum
  /**
   *
   * @type {ApiHealthResponseServiceEnum}
   * @memberof ApiHealthResponse
   */
  service: ApiHealthResponseServiceEnum
  /**
   *
   * @type {string}
   * @memberof ApiHealthResponse
   */
  environment: string
  /**
   *
   * @type {string}
   * @memberof ApiHealthResponse
   */
  gitSha: string
  /**
   *
   * @type {string}
   * @memberof ApiHealthResponse
   */
  gitBranch: string
  /**
   *
   * @type {string}
   * @memberof ApiHealthResponse
   */
  deployUrl?: string
  /**
   *
   * @type {string}
   * @memberof ApiHealthResponse
   */
  timestamp: string
}

/**
 * @export
 */
export const ApiHealthResponseStatusEnum = {
  ok: 'ok',
} as const
export type ApiHealthResponseStatusEnum =
  (typeof ApiHealthResponseStatusEnum)[keyof typeof ApiHealthResponseStatusEnum]

/**
 * @export
 */
export const ApiHealthResponseServiceEnum = {
  couturecast_api: 'couturecast-api',
} as const
export type ApiHealthResponseServiceEnum =
  (typeof ApiHealthResponseServiceEnum)[keyof typeof ApiHealthResponseServiceEnum]

/**
 *
 * @export
 * @interface ApiV1CommercePremiumTripsGet503Response
 */
export interface ApiV1CommercePremiumTripsGet503Response {
  /**
   *
   * @type {ApiV1CommercePremiumTripsGet503ResponseStatusCodeEnum}
   * @memberof ApiV1CommercePremiumTripsGet503Response
   */
  statusCode: ApiV1CommercePremiumTripsGet503ResponseStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof ApiV1CommercePremiumTripsGet503Response
   */
  message: string
  /**
   *
   * @type {ApiV1CommercePremiumTripsGet503ResponseErrorEnum}
   * @memberof ApiV1CommercePremiumTripsGet503Response
   */
  error: ApiV1CommercePremiumTripsGet503ResponseErrorEnum
  /**
   *
   * @type {ApiV1CommercePremiumTripsGet503ResponseCodeEnum}
   * @memberof ApiV1CommercePremiumTripsGet503Response
   */
  code: ApiV1CommercePremiumTripsGet503ResponseCodeEnum
  /**
   *
   * @type {number}
   * @memberof ApiV1CommercePremiumTripsGet503Response
   */
  retryAfterSeconds: number
}

/**
 * @export
 */
export const ApiV1CommercePremiumTripsGet503ResponseStatusCodeEnum = {
  NUMBER_503: 503,
} as const
export type ApiV1CommercePremiumTripsGet503ResponseStatusCodeEnum =
  (typeof ApiV1CommercePremiumTripsGet503ResponseStatusCodeEnum)[keyof typeof ApiV1CommercePremiumTripsGet503ResponseStatusCodeEnum]

/**
 * @export
 */
export const ApiV1CommercePremiumTripsGet503ResponseErrorEnum = {
  Service_Unavailable: 'Service Unavailable',
} as const
export type ApiV1CommercePremiumTripsGet503ResponseErrorEnum =
  (typeof ApiV1CommercePremiumTripsGet503ResponseErrorEnum)[keyof typeof ApiV1CommercePremiumTripsGet503ResponseErrorEnum]

/**
 * @export
 */
export const ApiV1CommercePremiumTripsGet503ResponseCodeEnum = {
  unavailable: 'unavailable',
} as const
export type ApiV1CommercePremiumTripsGet503ResponseCodeEnum =
  (typeof ApiV1CommercePremiumTripsGet503ResponseCodeEnum)[keyof typeof ApiV1CommercePremiumTripsGet503ResponseCodeEnum]

/**
 *
 * @export
 * @interface ApiV1CommercePremiumTripsGet503ResponseAnyOf
 */
export interface ApiV1CommercePremiumTripsGet503ResponseAnyOf {
  /**
   *
   * @type {ApiV1CommercePremiumTripsGet503ResponseAnyOfStatusCodeEnum}
   * @memberof ApiV1CommercePremiumTripsGet503ResponseAnyOf
   */
  statusCode: ApiV1CommercePremiumTripsGet503ResponseAnyOfStatusCodeEnum
  /**
   *
   * @type {ApiV1CommercePremiumTripsGet503ResponseAnyOfErrorEnum}
   * @memberof ApiV1CommercePremiumTripsGet503ResponseAnyOf
   */
  error: ApiV1CommercePremiumTripsGet503ResponseAnyOfErrorEnum
  /**
   *
   * @type {string}
   * @memberof ApiV1CommercePremiumTripsGet503ResponseAnyOf
   */
  message: string
  /**
   *
   * @type {ApiV1CommercePremiumTripsGet503ResponseAnyOfCodeEnum}
   * @memberof ApiV1CommercePremiumTripsGet503ResponseAnyOf
   */
  code: ApiV1CommercePremiumTripsGet503ResponseAnyOfCodeEnum
  /**
   *
   * @type {number}
   * @memberof ApiV1CommercePremiumTripsGet503ResponseAnyOf
   */
  retryAfterSeconds: number
}

/**
 * @export
 */
export const ApiV1CommercePremiumTripsGet503ResponseAnyOfStatusCodeEnum = {
  NUMBER_503: 503,
} as const
export type ApiV1CommercePremiumTripsGet503ResponseAnyOfStatusCodeEnum =
  (typeof ApiV1CommercePremiumTripsGet503ResponseAnyOfStatusCodeEnum)[keyof typeof ApiV1CommercePremiumTripsGet503ResponseAnyOfStatusCodeEnum]

/**
 * @export
 */
export const ApiV1CommercePremiumTripsGet503ResponseAnyOfErrorEnum = {
  Service_Unavailable: 'Service Unavailable',
} as const
export type ApiV1CommercePremiumTripsGet503ResponseAnyOfErrorEnum =
  (typeof ApiV1CommercePremiumTripsGet503ResponseAnyOfErrorEnum)[keyof typeof ApiV1CommercePremiumTripsGet503ResponseAnyOfErrorEnum]

/**
 * @export
 */
export const ApiV1CommercePremiumTripsGet503ResponseAnyOfCodeEnum = {
  unavailable: 'unavailable',
} as const
export type ApiV1CommercePremiumTripsGet503ResponseAnyOfCodeEnum =
  (typeof ApiV1CommercePremiumTripsGet503ResponseAnyOfCodeEnum)[keyof typeof ApiV1CommercePremiumTripsGet503ResponseAnyOfCodeEnum]

/**
 *
 * @export
 * @interface ApiV1CommercePremiumTripsPost503Response
 */
export interface ApiV1CommercePremiumTripsPost503Response {
  /**
   *
   * @type {ApiV1CommercePremiumTripsPost503ResponseStatusCodeEnum}
   * @memberof ApiV1CommercePremiumTripsPost503Response
   */
  statusCode: ApiV1CommercePremiumTripsPost503ResponseStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof ApiV1CommercePremiumTripsPost503Response
   */
  message: string
  /**
   *
   * @type {ApiV1CommercePremiumTripsPost503ResponseErrorEnum}
   * @memberof ApiV1CommercePremiumTripsPost503Response
   */
  error: ApiV1CommercePremiumTripsPost503ResponseErrorEnum
  /**
   *
   * @type {ApiV1CommercePremiumTripsPost503ResponseCodeEnum}
   * @memberof ApiV1CommercePremiumTripsPost503Response
   */
  code: ApiV1CommercePremiumTripsPost503ResponseCodeEnum
  /**
   *
   * @type {number}
   * @memberof ApiV1CommercePremiumTripsPost503Response
   */
  retryAfterSeconds: number
}

/**
 * @export
 */
export const ApiV1CommercePremiumTripsPost503ResponseStatusCodeEnum = {
  NUMBER_503: 503,
} as const
export type ApiV1CommercePremiumTripsPost503ResponseStatusCodeEnum =
  (typeof ApiV1CommercePremiumTripsPost503ResponseStatusCodeEnum)[keyof typeof ApiV1CommercePremiumTripsPost503ResponseStatusCodeEnum]

/**
 * @export
 */
export const ApiV1CommercePremiumTripsPost503ResponseErrorEnum = {
  Service_Unavailable: 'Service Unavailable',
} as const
export type ApiV1CommercePremiumTripsPost503ResponseErrorEnum =
  (typeof ApiV1CommercePremiumTripsPost503ResponseErrorEnum)[keyof typeof ApiV1CommercePremiumTripsPost503ResponseErrorEnum]

/**
 * @export
 */
export const ApiV1CommercePremiumTripsPost503ResponseCodeEnum = {
  unavailable: 'unavailable',
} as const
export type ApiV1CommercePremiumTripsPost503ResponseCodeEnum =
  (typeof ApiV1CommercePremiumTripsPost503ResponseCodeEnum)[keyof typeof ApiV1CommercePremiumTripsPost503ResponseCodeEnum]

/**
 *
 * @export
 * @interface ApiV1CommercePremiumTripsPost503ResponseAnyOf
 */
export interface ApiV1CommercePremiumTripsPost503ResponseAnyOf {
  /**
   *
   * @type {ApiV1CommercePremiumTripsPost503ResponseAnyOfStatusCodeEnum}
   * @memberof ApiV1CommercePremiumTripsPost503ResponseAnyOf
   */
  statusCode: ApiV1CommercePremiumTripsPost503ResponseAnyOfStatusCodeEnum
  /**
   *
   * @type {ApiV1CommercePremiumTripsPost503ResponseAnyOfErrorEnum}
   * @memberof ApiV1CommercePremiumTripsPost503ResponseAnyOf
   */
  error: ApiV1CommercePremiumTripsPost503ResponseAnyOfErrorEnum
  /**
   *
   * @type {string}
   * @memberof ApiV1CommercePremiumTripsPost503ResponseAnyOf
   */
  message: string
  /**
   *
   * @type {ApiV1CommercePremiumTripsPost503ResponseAnyOfCodeEnum}
   * @memberof ApiV1CommercePremiumTripsPost503ResponseAnyOf
   */
  code: ApiV1CommercePremiumTripsPost503ResponseAnyOfCodeEnum
  /**
   *
   * @type {number}
   * @memberof ApiV1CommercePremiumTripsPost503ResponseAnyOf
   */
  retryAfterSeconds: number
}

/**
 * @export
 */
export const ApiV1CommercePremiumTripsPost503ResponseAnyOfStatusCodeEnum = {
  NUMBER_503: 503,
} as const
export type ApiV1CommercePremiumTripsPost503ResponseAnyOfStatusCodeEnum =
  (typeof ApiV1CommercePremiumTripsPost503ResponseAnyOfStatusCodeEnum)[keyof typeof ApiV1CommercePremiumTripsPost503ResponseAnyOfStatusCodeEnum]

/**
 * @export
 */
export const ApiV1CommercePremiumTripsPost503ResponseAnyOfErrorEnum = {
  Service_Unavailable: 'Service Unavailable',
} as const
export type ApiV1CommercePremiumTripsPost503ResponseAnyOfErrorEnum =
  (typeof ApiV1CommercePremiumTripsPost503ResponseAnyOfErrorEnum)[keyof typeof ApiV1CommercePremiumTripsPost503ResponseAnyOfErrorEnum]

/**
 * @export
 */
export const ApiV1CommercePremiumTripsPost503ResponseAnyOfCodeEnum = {
  unavailable: 'unavailable',
} as const
export type ApiV1CommercePremiumTripsPost503ResponseAnyOfCodeEnum =
  (typeof ApiV1CommercePremiumTripsPost503ResponseAnyOfCodeEnum)[keyof typeof ApiV1CommercePremiumTripsPost503ResponseAnyOfCodeEnum]

/**
 *
 * @export
 * @interface ApiV1CommunityFeedGet200Response
 */
export interface ApiV1CommunityFeedGet200Response {
  /**
   *
   * @type {CommunitySponsoredFeedResponseData}
   * @memberof ApiV1CommunityFeedGet200Response
   */
  data: CommunitySponsoredFeedResponseData
}
/**
 *
 * @export
 * @interface ApiV1CommunityFeedGet200ResponseAnyOf
 */
export interface ApiV1CommunityFeedGet200ResponseAnyOf {
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfData}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOf
   */
  data: ApiV1CommunityFeedGet200ResponseAnyOfData
}
/**
 *
 * @export
 * @interface ApiV1CommunityFeedGet200ResponseAnyOfData
 */
export interface ApiV1CommunityFeedGet200ResponseAnyOfData {
  /**
   *
   * @type {Array<ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner>}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfData
   */
  items: Array<ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner>
  /**
   *
   * @type {Array<ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner>}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfData
   */
  authorStates: Array<ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner>
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfData
   */
  nextCursor: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataModeEnum}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfData
   */
  mode: ApiV1CommunityFeedGet200ResponseAnyOfDataModeEnum
  /**
   * The climate band resolved for the viewer, or null if unresolvable.
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataViewerBandEnum}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfData
   */
  viewerBand: ApiV1CommunityFeedGet200ResponseAnyOfDataViewerBandEnum | null
  /**
   *
   * @type {boolean}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfData
   */
  bandResolved: boolean
  /**
   * Why the viewer band could not be resolved, or null when it resolved. Clients render a localized banner from this.
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataBandUnresolvedReasonEnum}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfData
   */
  bandUnresolvedReason: ApiV1CommunityFeedGet200ResponseAnyOfDataBandUnresolvedReasonEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataExperimentVariantEnum}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfData
   */
  experimentVariant: ApiV1CommunityFeedGet200ResponseAnyOfDataExperimentVariantEnum
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfData
   */
  activeChallenge: ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge | null
}

/**
 * @export
 */
export const ApiV1CommunityFeedGet200ResponseAnyOfDataModeEnum = {
  auto: 'auto',
  all: 'all',
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type ApiV1CommunityFeedGet200ResponseAnyOfDataModeEnum =
  (typeof ApiV1CommunityFeedGet200ResponseAnyOfDataModeEnum)[keyof typeof ApiV1CommunityFeedGet200ResponseAnyOfDataModeEnum]

/**
 * @export
 */
export const ApiV1CommunityFeedGet200ResponseAnyOfDataViewerBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type ApiV1CommunityFeedGet200ResponseAnyOfDataViewerBandEnum =
  (typeof ApiV1CommunityFeedGet200ResponseAnyOfDataViewerBandEnum)[keyof typeof ApiV1CommunityFeedGet200ResponseAnyOfDataViewerBandEnum]

/**
 * @export
 */
export const ApiV1CommunityFeedGet200ResponseAnyOfDataBandUnresolvedReasonEnum = {
  no_location: 'no_location',
  weather_unavailable: 'weather_unavailable',
  weather_stale: 'weather_stale',
  weather_malformed: 'weather_malformed',
  insufficient_usable_days: 'insufficient_usable_days',
} as const
export type ApiV1CommunityFeedGet200ResponseAnyOfDataBandUnresolvedReasonEnum =
  (typeof ApiV1CommunityFeedGet200ResponseAnyOfDataBandUnresolvedReasonEnum)[keyof typeof ApiV1CommunityFeedGet200ResponseAnyOfDataBandUnresolvedReasonEnum]

/**
 * @export
 */
export const ApiV1CommunityFeedGet200ResponseAnyOfDataExperimentVariantEnum = {
  auto: 'auto',
  all: 'all',
} as const
export type ApiV1CommunityFeedGet200ResponseAnyOfDataExperimentVariantEnum =
  (typeof ApiV1CommunityFeedGet200ResponseAnyOfDataExperimentVariantEnum)[keyof typeof ApiV1CommunityFeedGet200ResponseAnyOfDataExperimentVariantEnum]

/**
 *
 * @export
 * @interface ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge
 */
export interface ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge {
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge
   */
  slug: string
  /**
   * The climate band this challenge is restricted to, or null if unrestricted.
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallengeClimateBandEnum}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge
   */
  climateBand: ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallengeClimateBandEnum | null
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge
   */
  title: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge
   */
  body: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge
   */
  startsAt: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge
   */
  endsAt: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge
   */
  timeZone: string
}

/**
 * @export
 */
export const ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallengeClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallengeClimateBandEnum =
  (typeof ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallengeClimateBandEnum)[keyof typeof ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallengeClimateBandEnum]

/**
 *
 * @export
 * @interface ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner
 */
export interface ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner {
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner
   */
  title?: string | null
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner
   */
  altText: string | null
  /**
   * The climate band stamped when the post was classified, or null if unclassified.
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInnerClimateBandEnum}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner
   */
  climateBand: ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInnerClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess | null
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner
   */
  createdAt: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner
   */
  publishedAt: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInnerStatusEnum}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner
   */
  status: ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInnerStatusEnum
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner
   */
  challengeId: string | null
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner
   */
  moderationReason: string | null
}

/**
 * @export
 */
export const ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInnerClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInnerClimateBandEnum =
  (typeof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInnerClimateBandEnum)[keyof typeof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInnerClimateBandEnum]

/**
 * @export
 */
export const ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInnerStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInnerStatusEnum =
  (typeof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInnerStatusEnum)[keyof typeof ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInnerStatusEnum]

/**
 *
 * @export
 * @interface ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
 */
export interface ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner {
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  title?: string | null
  /**
   *
   * @type {number}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  textRevision?: number
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  altText: string | null
  /**
   * The climate band stamped when the post was published, or null if unclassified.
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerClimateBandEnum}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  climateBand: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  createdAt: string
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerStatusEnum}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  status: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerStatusEnum
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  challengeId: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  author: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseData}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
   */
  reactions?: ApiV1CommunityPostsPostIdReactionPut409ResponseData
}

/**
 * @export
 */
export const ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerClimateBandEnum =
  (typeof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerClimateBandEnum)[keyof typeof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerClimateBandEnum]

/**
 * @export
 */
export const ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerStatusEnum =
  (typeof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerStatusEnum)[keyof typeof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerStatusEnum]

/**
 *
 * @export
 * @interface ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
 */
export interface ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor {
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
   */
  displayName: string
  /**
   *
   * @type {boolean}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
   */
  isSelf: boolean
}
/**
 *
 * @export
 * @interface ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
 */
export interface ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess {
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
   */
  url: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
   */
  expiresAt: string
}
/**
 * @type ApiV1CommunityFeedGet403Response
 *
 * @export
 */
export type ApiV1CommunityFeedGet403Response =
  | ApiV1CommunityFeedGet403ResponseOneOf
  | CommunityBannedError
/**
 *
 * @export
 * @interface ApiV1CommunityFeedGet403ResponseOneOf
 */
export interface ApiV1CommunityFeedGet403ResponseOneOf {
  /**
   *
   * @type {ApiV1CommunityFeedGet403ResponseOneOfStatusCodeEnum}
   * @memberof ApiV1CommunityFeedGet403ResponseOneOf
   */
  statusCode: ApiV1CommunityFeedGet403ResponseOneOfStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet403ResponseOneOf
   */
  code?: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet403ResponseOneOf
   */
  message: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityFeedGet403ResponseOneOf
   */
  error?: string
}

/**
 * @export
 */
export const ApiV1CommunityFeedGet403ResponseOneOfStatusCodeEnum = {
  NUMBER_403: 403,
} as const
export type ApiV1CommunityFeedGet403ResponseOneOfStatusCodeEnum =
  (typeof ApiV1CommunityFeedGet403ResponseOneOfStatusCodeEnum)[keyof typeof ApiV1CommunityFeedGet403ResponseOneOfStatusCodeEnum]

/**
 *
 * @export
 * @interface ApiV1CommunityPostsPostIdGet200Response
 */
export interface ApiV1CommunityPostsPostIdGet200Response {
  /**
   *
   * @type {CommunitySponsoredFeedResponseDataItemsInner}
   * @memberof ApiV1CommunityPostsPostIdGet200Response
   */
  data: CommunitySponsoredFeedResponseDataItemsInner
}
/**
 *
 * @export
 * @interface ApiV1CommunityPostsPostIdGet200ResponseAnyOf
 */
export interface ApiV1CommunityPostsPostIdGet200ResponseAnyOf {
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner}
   * @memberof ApiV1CommunityPostsPostIdGet200ResponseAnyOf
   */
  data: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
}
/**
 * @type ApiV1CommunityPostsPostIdGet403Response
 *
 * @export
 */
export type ApiV1CommunityPostsPostIdGet403Response =
  | ApiV1CommunityPostsPostIdGet403ResponseOneOf
  | CommunityBannedError
/**
 *
 * @export
 * @interface ApiV1CommunityPostsPostIdGet403ResponseOneOf
 */
export interface ApiV1CommunityPostsPostIdGet403ResponseOneOf {
  /**
   *
   * @type {ApiV1CommunityPostsPostIdGet403ResponseOneOfStatusCodeEnum}
   * @memberof ApiV1CommunityPostsPostIdGet403ResponseOneOf
   */
  statusCode: ApiV1CommunityPostsPostIdGet403ResponseOneOfStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityPostsPostIdGet403ResponseOneOf
   */
  code?: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityPostsPostIdGet403ResponseOneOf
   */
  message: string
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityPostsPostIdGet403ResponseOneOf
   */
  error?: string
}

/**
 * @export
 */
export const ApiV1CommunityPostsPostIdGet403ResponseOneOfStatusCodeEnum = {
  NUMBER_403: 403,
} as const
export type ApiV1CommunityPostsPostIdGet403ResponseOneOfStatusCodeEnum =
  (typeof ApiV1CommunityPostsPostIdGet403ResponseOneOfStatusCodeEnum)[keyof typeof ApiV1CommunityPostsPostIdGet403ResponseOneOfStatusCodeEnum]

/**
 * @type ApiV1CommunityPostsPostIdReactionPut403Response
 *
 * @export
 */
export type ApiV1CommunityPostsPostIdReactionPut403Response =
  | CommunityBannedError
  | ForbiddenHttpError
/**
 *
 * @export
 * @interface ApiV1CommunityPostsPostIdReactionPut409Response
 */
export interface ApiV1CommunityPostsPostIdReactionPut409Response {
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseStatusCodeEnum}
   * @memberof ApiV1CommunityPostsPostIdReactionPut409Response
   */
  statusCode: ApiV1CommunityPostsPostIdReactionPut409ResponseStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof ApiV1CommunityPostsPostIdReactionPut409Response
   */
  message: string
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseErrorEnum}
   * @memberof ApiV1CommunityPostsPostIdReactionPut409Response
   */
  error: ApiV1CommunityPostsPostIdReactionPut409ResponseErrorEnum
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseData}
   * @memberof ApiV1CommunityPostsPostIdReactionPut409Response
   */
  data: ApiV1CommunityPostsPostIdReactionPut409ResponseData
}

/**
 * @export
 */
export const ApiV1CommunityPostsPostIdReactionPut409ResponseStatusCodeEnum = {
  NUMBER_409: 409,
} as const
export type ApiV1CommunityPostsPostIdReactionPut409ResponseStatusCodeEnum =
  (typeof ApiV1CommunityPostsPostIdReactionPut409ResponseStatusCodeEnum)[keyof typeof ApiV1CommunityPostsPostIdReactionPut409ResponseStatusCodeEnum]

/**
 * @export
 */
export const ApiV1CommunityPostsPostIdReactionPut409ResponseErrorEnum = {
  Conflict: 'Conflict',
} as const
export type ApiV1CommunityPostsPostIdReactionPut409ResponseErrorEnum =
  (typeof ApiV1CommunityPostsPostIdReactionPut409ResponseErrorEnum)[keyof typeof ApiV1CommunityPostsPostIdReactionPut409ResponseErrorEnum]

/**
 * An authoritative single-snapshot reaction summary. total must equal the sum of applause, love and inspiration counts. revision persists after removal; generation advances on reactions, visibility and erasure changes.
 * @export
 * @interface ApiV1CommunityPostsPostIdReactionPut409ResponseData
 */
export interface ApiV1CommunityPostsPostIdReactionPut409ResponseData {
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseDataCounts}
   * @memberof ApiV1CommunityPostsPostIdReactionPut409ResponseData
   */
  counts: ApiV1CommunityPostsPostIdReactionPut409ResponseDataCounts
  /**
   *
   * @type {number}
   * @memberof ApiV1CommunityPostsPostIdReactionPut409ResponseData
   */
  total: number
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseDataViewerReactionEnum}
   * @memberof ApiV1CommunityPostsPostIdReactionPut409ResponseData
   */
  viewerReaction: ApiV1CommunityPostsPostIdReactionPut409ResponseDataViewerReactionEnum | null
  /**
   *
   * @type {number}
   * @memberof ApiV1CommunityPostsPostIdReactionPut409ResponseData
   */
  revision: number
  /**
   *
   * @type {number}
   * @memberof ApiV1CommunityPostsPostIdReactionPut409ResponseData
   */
  generation: number
}

/**
 * @export
 */
export const ApiV1CommunityPostsPostIdReactionPut409ResponseDataViewerReactionEnum = {
  applause: 'applause',
  love: 'love',
  inspiration: 'inspiration',
} as const
export type ApiV1CommunityPostsPostIdReactionPut409ResponseDataViewerReactionEnum =
  (typeof ApiV1CommunityPostsPostIdReactionPut409ResponseDataViewerReactionEnum)[keyof typeof ApiV1CommunityPostsPostIdReactionPut409ResponseDataViewerReactionEnum]

/**
 *
 * @export
 * @interface ApiV1CommunityPostsPostIdReactionPut409ResponseDataCounts
 */
export interface ApiV1CommunityPostsPostIdReactionPut409ResponseDataCounts {
  /**
   *
   * @type {number}
   * @memberof ApiV1CommunityPostsPostIdReactionPut409ResponseDataCounts
   */
  applause: number
  /**
   *
   * @type {number}
   * @memberof ApiV1CommunityPostsPostIdReactionPut409ResponseDataCounts
   */
  love: number
  /**
   *
   * @type {number}
   * @memberof ApiV1CommunityPostsPostIdReactionPut409ResponseDataCounts
   */
  inspiration: number
}
/**
 * @type ApiV1HealthQueuesGet200Response
 *
 * @export
 */
export type ApiV1HealthQueuesGet200Response =
  | ApiV1HealthQueuesGet200ResponseOneOf
  | ApiV1HealthQueuesGet200ResponseOneOf1
/**
 *
 * @export
 * @interface ApiV1HealthQueuesGet200ResponseOneOf
 */
export interface ApiV1HealthQueuesGet200ResponseOneOf {
  /**
   *
   * @type {ApiV1HealthQueuesGet200ResponseOneOfStatusEnum}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOf
   */
  status: ApiV1HealthQueuesGet200ResponseOneOfStatusEnum
  /**
   *
   * @type {Array<string>}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOf
   */
  queues: Array<string>
  /**
   *
   * @type {ApiV1HealthQueuesGet200ResponseOneOfCountsStatusEnum}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOf
   */
  countsStatus: ApiV1HealthQueuesGet200ResponseOneOfCountsStatusEnum
  /**
   *
   * @type {{ [key: string]: ApiV1HealthQueuesGet200ResponseOneOfQueueCountsValue; }}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOf
   */
  queueCounts: { [key: string]: ApiV1HealthQueuesGet200ResponseOneOfQueueCountsValue }
  /**
   *
   * @type {ApiV1HealthQueuesGet200ResponseOneOfMetrics}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOf
   */
  metrics: ApiV1HealthQueuesGet200ResponseOneOfMetrics
}

/**
 * @export
 */
export const ApiV1HealthQueuesGet200ResponseOneOfStatusEnum = {
  ok: 'ok',
} as const
export type ApiV1HealthQueuesGet200ResponseOneOfStatusEnum =
  (typeof ApiV1HealthQueuesGet200ResponseOneOfStatusEnum)[keyof typeof ApiV1HealthQueuesGet200ResponseOneOfStatusEnum]

/**
 * @export
 */
export const ApiV1HealthQueuesGet200ResponseOneOfCountsStatusEnum = {
  available: 'available',
} as const
export type ApiV1HealthQueuesGet200ResponseOneOfCountsStatusEnum =
  (typeof ApiV1HealthQueuesGet200ResponseOneOfCountsStatusEnum)[keyof typeof ApiV1HealthQueuesGet200ResponseOneOfCountsStatusEnum]

/**
 *
 * @export
 * @interface ApiV1HealthQueuesGet200ResponseOneOf1
 */
export interface ApiV1HealthQueuesGet200ResponseOneOf1 {
  /**
   *
   * @type {ApiV1HealthQueuesGet200ResponseOneOf1StatusEnum}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOf1
   */
  status: ApiV1HealthQueuesGet200ResponseOneOf1StatusEnum
  /**
   *
   * @type {Array<string>}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOf1
   */
  queues: Array<string>
  /**
   *
   * @type {ApiV1HealthQueuesGet200ResponseOneOf1CountsStatusEnum}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOf1
   */
  countsStatus: ApiV1HealthQueuesGet200ResponseOneOf1CountsStatusEnum
  /**
   *
   * @type {object}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOf1
   */
  metrics: object
}

/**
 * @export
 */
export const ApiV1HealthQueuesGet200ResponseOneOf1StatusEnum = {
  ok: 'ok',
} as const
export type ApiV1HealthQueuesGet200ResponseOneOf1StatusEnum =
  (typeof ApiV1HealthQueuesGet200ResponseOneOf1StatusEnum)[keyof typeof ApiV1HealthQueuesGet200ResponseOneOf1StatusEnum]

/**
 * @export
 */
export const ApiV1HealthQueuesGet200ResponseOneOf1CountsStatusEnum = {
  unavailable: 'unavailable',
} as const
export type ApiV1HealthQueuesGet200ResponseOneOf1CountsStatusEnum =
  (typeof ApiV1HealthQueuesGet200ResponseOneOf1CountsStatusEnum)[keyof typeof ApiV1HealthQueuesGet200ResponseOneOf1CountsStatusEnum]

/**
 *
 * @export
 * @interface ApiV1HealthQueuesGet200ResponseOneOfMetrics
 */
export interface ApiV1HealthQueuesGet200ResponseOneOfMetrics {
  /**
   *
   * @type {number}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOfMetrics
   */
  waiting?: number
  /**
   *
   * @type {number}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOfMetrics
   */
  active?: number
  /**
   *
   * @type {number}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOfMetrics
   */
  completed?: number
  /**
   *
   * @type {number}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOfMetrics
   */
  failed?: number
  /**
   *
   * @type {number}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOfMetrics
   */
  delayed?: number
  /**
   *
   * @type {number}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOfMetrics
   */
  paused?: number
}
/**
 *
 * @export
 * @interface ApiV1HealthQueuesGet200ResponseOneOfQueueCountsValue
 */
export interface ApiV1HealthQueuesGet200ResponseOneOfQueueCountsValue {
  /**
   *
   * @type {number}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOfQueueCountsValue
   */
  waiting: number
  /**
   *
   * @type {number}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOfQueueCountsValue
   */
  active: number
  /**
   *
   * @type {number}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOfQueueCountsValue
   */
  completed: number
  /**
   *
   * @type {number}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOfQueueCountsValue
   */
  failed: number
  /**
   *
   * @type {number}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOfQueueCountsValue
   */
  delayed: number
  /**
   *
   * @type {number}
   * @memberof ApiV1HealthQueuesGet200ResponseOneOfQueueCountsValue
   */
  paused: number
}
/**
 *
 * @export
 * @interface ApplyModerationDecision200Response
 */
export interface ApplyModerationDecision200Response {
  /**
   *
   * @type {ApplyModerationDecision200ResponseData}
   * @memberof ApplyModerationDecision200Response
   */
  data: ApplyModerationDecision200ResponseData
}
/**
 *
 * @export
 * @interface ApplyModerationDecision200ResponseData
 */
export interface ApplyModerationDecision200ResponseData {
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecision200ResponseData
   */
  decisionId: string
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecision200ResponseData
   */
  caseId: string
  /**
   *
   * @type {ApplyModerationDecision200ResponseDataActionEnum}
   * @memberof ApplyModerationDecision200ResponseData
   */
  action: ApplyModerationDecision200ResponseDataActionEnum
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecision200ResponseData
   */
  decidedAt: string
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecision200ResponseData
   */
  firstDecisionAt: string | null
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecision200ResponseData
   */
  revision: string
  /**
   *
   * @type {ApplyModerationDecision200ResponseDataCaseStatusEnum}
   * @memberof ApplyModerationDecision200ResponseData
   */
  caseStatus: ApplyModerationDecision200ResponseDataCaseStatusEnum
  /**
   *
   * @type {boolean}
   * @memberof ApplyModerationDecision200ResponseData
   */
  escalated: boolean
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecision200ResponseData
   */
  targetStatus: string | null
  /**
   *
   * @type {ApplyModerationDecision200ResponseDataSanction}
   * @memberof ApplyModerationDecision200ResponseData
   */
  sanction: ApplyModerationDecision200ResponseDataSanction | null
  /**
   *
   * @type {boolean}
   * @memberof ApplyModerationDecision200ResponseData
   */
  replayed: boolean
  /**
   *
   * @type {ApplyModerationDecision200ResponseDataCacheInvalidationEnum}
   * @memberof ApplyModerationDecision200ResponseData
   */
  cacheInvalidation: ApplyModerationDecision200ResponseDataCacheInvalidationEnum
}

/**
 * @export
 */
export const ApplyModerationDecision200ResponseDataActionEnum = {
  resolve: 'resolve',
  release: 'release',
  takedown: 'takedown',
  escalate: 'escalate',
  ban: 'ban',
} as const
export type ApplyModerationDecision200ResponseDataActionEnum =
  (typeof ApplyModerationDecision200ResponseDataActionEnum)[keyof typeof ApplyModerationDecision200ResponseDataActionEnum]

/**
 * @export
 */
export const ApplyModerationDecision200ResponseDataCaseStatusEnum = {
  open: 'open',
  resolved: 'resolved',
} as const
export type ApplyModerationDecision200ResponseDataCaseStatusEnum =
  (typeof ApplyModerationDecision200ResponseDataCaseStatusEnum)[keyof typeof ApplyModerationDecision200ResponseDataCaseStatusEnum]

/**
 * @export
 */
export const ApplyModerationDecision200ResponseDataCacheInvalidationEnum = {
  completed: 'completed',
  deferred: 'deferred',
} as const
export type ApplyModerationDecision200ResponseDataCacheInvalidationEnum =
  (typeof ApplyModerationDecision200ResponseDataCacheInvalidationEnum)[keyof typeof ApplyModerationDecision200ResponseDataCacheInvalidationEnum]

/**
 * @type ApplyModerationDecision200ResponseDataSanction
 *
 * @export
 */
export type ApplyModerationDecision200ResponseDataSanction =
  | ApplyModerationDecision200ResponseDataSanctionOneOf
  | ApplyModerationDecision200ResponseDataSanctionOneOf1
/**
 *
 * @export
 * @interface ApplyModerationDecision200ResponseDataSanctionOneOf
 */
export interface ApplyModerationDecision200ResponseDataSanctionOneOf {
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecision200ResponseDataSanctionOneOf
   */
  sanctionId: string
  /**
   *
   * @type {ApplyModerationDecision200ResponseDataSanctionOneOfKindEnum}
   * @memberof ApplyModerationDecision200ResponseDataSanctionOneOf
   */
  kind: ApplyModerationDecision200ResponseDataSanctionOneOfKindEnum
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecision200ResponseDataSanctionOneOf
   */
  expiresAt: string
  /**
   *
   * @type {ApplyModerationDecision200ResponseDataSanctionOneOfAppealStatusEnum}
   * @memberof ApplyModerationDecision200ResponseDataSanctionOneOf
   */
  appealStatus: ApplyModerationDecision200ResponseDataSanctionOneOfAppealStatusEnum
}

/**
 * @export
 */
export const ApplyModerationDecision200ResponseDataSanctionOneOfKindEnum = {
  temporary: 'temporary',
} as const
export type ApplyModerationDecision200ResponseDataSanctionOneOfKindEnum =
  (typeof ApplyModerationDecision200ResponseDataSanctionOneOfKindEnum)[keyof typeof ApplyModerationDecision200ResponseDataSanctionOneOfKindEnum]

/**
 * @export
 */
export const ApplyModerationDecision200ResponseDataSanctionOneOfAppealStatusEnum = {
  not_requested: 'not_requested',
  requested: 'requested',
  upheld: 'upheld',
  overturned: 'overturned',
} as const
export type ApplyModerationDecision200ResponseDataSanctionOneOfAppealStatusEnum =
  (typeof ApplyModerationDecision200ResponseDataSanctionOneOfAppealStatusEnum)[keyof typeof ApplyModerationDecision200ResponseDataSanctionOneOfAppealStatusEnum]

/**
 *
 * @export
 * @interface ApplyModerationDecision200ResponseDataSanctionOneOf1
 */
export interface ApplyModerationDecision200ResponseDataSanctionOneOf1 {
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecision200ResponseDataSanctionOneOf1
   */
  sanctionId: string
  /**
   *
   * @type {ApplyModerationDecision200ResponseDataSanctionOneOf1KindEnum}
   * @memberof ApplyModerationDecision200ResponseDataSanctionOneOf1
   */
  kind: ApplyModerationDecision200ResponseDataSanctionOneOf1KindEnum
  /**
   *
   * @type {null}
   * @memberof ApplyModerationDecision200ResponseDataSanctionOneOf1
   */
  expiresAt: null
  /**
   *
   * @type {ApplyModerationDecision200ResponseDataSanctionOneOf1AppealStatusEnum}
   * @memberof ApplyModerationDecision200ResponseDataSanctionOneOf1
   */
  appealStatus: ApplyModerationDecision200ResponseDataSanctionOneOf1AppealStatusEnum
}

/**
 * @export
 */
export const ApplyModerationDecision200ResponseDataSanctionOneOf1KindEnum = {
  permanent: 'permanent',
} as const
export type ApplyModerationDecision200ResponseDataSanctionOneOf1KindEnum =
  (typeof ApplyModerationDecision200ResponseDataSanctionOneOf1KindEnum)[keyof typeof ApplyModerationDecision200ResponseDataSanctionOneOf1KindEnum]

/**
 * @export
 */
export const ApplyModerationDecision200ResponseDataSanctionOneOf1AppealStatusEnum = {
  not_requested: 'not_requested',
  requested: 'requested',
  upheld: 'upheld',
  overturned: 'overturned',
} as const
export type ApplyModerationDecision200ResponseDataSanctionOneOf1AppealStatusEnum =
  (typeof ApplyModerationDecision200ResponseDataSanctionOneOf1AppealStatusEnum)[keyof typeof ApplyModerationDecision200ResponseDataSanctionOneOf1AppealStatusEnum]

/**
 *
 * @export
 * @interface ApplyModerationDecision400Response
 */
export interface ApplyModerationDecision400Response {
  /**
   *
   * @type {number}
   * @memberof ApplyModerationDecision400Response
   */
  statusCode: number
  /**
   *
   * @type {ApplyModerationDecision400ResponseCodeEnum}
   * @memberof ApplyModerationDecision400Response
   */
  code: ApplyModerationDecision400ResponseCodeEnum
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecision400Response
   */
  message: string
  /**
   *
   * @type {ApplyModerationDecision400ResponseDetailEnum}
   * @memberof ApplyModerationDecision400Response
   */
  detail?: ApplyModerationDecision400ResponseDetailEnum
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecision400Response
   */
  currentRevision?: string
}

/**
 * @export
 */
export const ApplyModerationDecision400ResponseCodeEnum = {
  invalid_decision: 'invalid_decision',
  case_not_found: 'case_not_found',
  sanction_not_found: 'sanction_not_found',
  moderation_console_disabled: 'moderation_console_disabled',
  moderation_decisions_disabled: 'moderation_decisions_disabled',
  self_review_refused: 'self_review_refused',
  admin_required: 'admin_required',
  operator_sanctioned: 'operator_sanctioned',
  case_conflict: 'case_conflict',
  action_not_applicable: 'action_not_applicable',
  idempotency_mismatch: 'idempotency_mismatch',
  appeal_transition_invalid: 'appeal_transition_invalid',
  audit_unavailable: 'audit_unavailable',
} as const
export type ApplyModerationDecision400ResponseCodeEnum =
  (typeof ApplyModerationDecision400ResponseCodeEnum)[keyof typeof ApplyModerationDecision400ResponseCodeEnum]

/**
 * @export
 */
export const ApplyModerationDecision400ResponseDetailEnum = {
  no_open_reports: 'no_open_reports',
  target_not_held: 'target_not_held',
  target_not_published: 'target_not_published',
  already_escalated: 'already_escalated',
  target_erased: 'target_erased',
  subject_banned: 'subject_banned',
  already_banned: 'already_banned',
  author_ineligible: 'author_ineligible',
  community_writes_closed: 'community_writes_closed',
} as const
export type ApplyModerationDecision400ResponseDetailEnum =
  (typeof ApplyModerationDecision400ResponseDetailEnum)[keyof typeof ApplyModerationDecision400ResponseDetailEnum]

/**
 * @type ApplyModerationDecisionRequest
 *
 * @export
 */
export type ApplyModerationDecisionRequest =
  | ApplyModerationDecisionRequestOneOf
  | ApplyModerationDecisionRequestOneOf1
  | ApplyModerationDecisionRequestOneOf2
  | ApplyModerationDecisionRequestOneOf3
  | ApplyModerationDecisionRequestOneOf4
/**
 *
 * @export
 * @interface ApplyModerationDecisionRequestOneOf
 */
export interface ApplyModerationDecisionRequestOneOf {
  /**
   *
   * @type {ApplyModerationDecisionRequestOneOfActionEnum}
   * @memberof ApplyModerationDecisionRequestOneOf
   */
  action: ApplyModerationDecisionRequestOneOfActionEnum
  /**
   * Plain text from the moderator. A value that matches a screening category, equals the operator takedown marker or the erased marker, or begins with the ban marker prefix is refused.
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf
   */
  mutationId: string
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf
   */
  expectedRevision: string
}

/**
 * @export
 */
export const ApplyModerationDecisionRequestOneOfActionEnum = {
  resolve: 'resolve',
} as const
export type ApplyModerationDecisionRequestOneOfActionEnum =
  (typeof ApplyModerationDecisionRequestOneOfActionEnum)[keyof typeof ApplyModerationDecisionRequestOneOfActionEnum]

/**
 *
 * @export
 * @interface ApplyModerationDecisionRequestOneOf1
 */
export interface ApplyModerationDecisionRequestOneOf1 {
  /**
   *
   * @type {ApplyModerationDecisionRequestOneOf1ActionEnum}
   * @memberof ApplyModerationDecisionRequestOneOf1
   */
  action: ApplyModerationDecisionRequestOneOf1ActionEnum
  /**
   * Plain text from the moderator. A value that matches a screening category, equals the operator takedown marker or the erased marker, or begins with the ban marker prefix is refused.
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf1
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf1
   */
  mutationId: string
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf1
   */
  expectedRevision: string
}

/**
 * @export
 */
export const ApplyModerationDecisionRequestOneOf1ActionEnum = {
  release: 'release',
} as const
export type ApplyModerationDecisionRequestOneOf1ActionEnum =
  (typeof ApplyModerationDecisionRequestOneOf1ActionEnum)[keyof typeof ApplyModerationDecisionRequestOneOf1ActionEnum]

/**
 *
 * @export
 * @interface ApplyModerationDecisionRequestOneOf2
 */
export interface ApplyModerationDecisionRequestOneOf2 {
  /**
   *
   * @type {ApplyModerationDecisionRequestOneOf2ActionEnum}
   * @memberof ApplyModerationDecisionRequestOneOf2
   */
  action: ApplyModerationDecisionRequestOneOf2ActionEnum
  /**
   * Plain text from the moderator. A value that matches a screening category, equals the operator takedown marker or the erased marker, or begins with the ban marker prefix is refused.
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf2
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf2
   */
  mutationId: string
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf2
   */
  expectedRevision: string
}

/**
 * @export
 */
export const ApplyModerationDecisionRequestOneOf2ActionEnum = {
  takedown: 'takedown',
} as const
export type ApplyModerationDecisionRequestOneOf2ActionEnum =
  (typeof ApplyModerationDecisionRequestOneOf2ActionEnum)[keyof typeof ApplyModerationDecisionRequestOneOf2ActionEnum]

/**
 *
 * @export
 * @interface ApplyModerationDecisionRequestOneOf3
 */
export interface ApplyModerationDecisionRequestOneOf3 {
  /**
   *
   * @type {ApplyModerationDecisionRequestOneOf3ActionEnum}
   * @memberof ApplyModerationDecisionRequestOneOf3
   */
  action: ApplyModerationDecisionRequestOneOf3ActionEnum
  /**
   * Plain text from the moderator. A value that matches a screening category, equals the operator takedown marker or the erased marker, or begins with the ban marker prefix is refused.
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf3
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf3
   */
  mutationId: string
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf3
   */
  expectedRevision: string
}

/**
 * @export
 */
export const ApplyModerationDecisionRequestOneOf3ActionEnum = {
  escalate: 'escalate',
} as const
export type ApplyModerationDecisionRequestOneOf3ActionEnum =
  (typeof ApplyModerationDecisionRequestOneOf3ActionEnum)[keyof typeof ApplyModerationDecisionRequestOneOf3ActionEnum]

/**
 *
 * @export
 * @interface ApplyModerationDecisionRequestOneOf4
 */
export interface ApplyModerationDecisionRequestOneOf4 {
  /**
   *
   * @type {ApplyModerationDecisionRequestOneOf4ActionEnum}
   * @memberof ApplyModerationDecisionRequestOneOf4
   */
  action: ApplyModerationDecisionRequestOneOf4ActionEnum
  /**
   * Plain text from the moderator. A value that matches a screening category, equals the operator takedown marker or the erased marker, or begins with the ban marker prefix is refused.
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf4
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf4
   */
  mutationId: string
  /**
   *
   * @type {string}
   * @memberof ApplyModerationDecisionRequestOneOf4
   */
  expectedRevision: string
  /**
   *
   * @type {ApplyModerationDecisionRequestOneOf4Ban}
   * @memberof ApplyModerationDecisionRequestOneOf4
   */
  ban: ApplyModerationDecisionRequestOneOf4Ban
}

/**
 * @export
 */
export const ApplyModerationDecisionRequestOneOf4ActionEnum = {
  ban: 'ban',
} as const
export type ApplyModerationDecisionRequestOneOf4ActionEnum =
  (typeof ApplyModerationDecisionRequestOneOf4ActionEnum)[keyof typeof ApplyModerationDecisionRequestOneOf4ActionEnum]

/**
 * @type ApplyModerationDecisionRequestOneOf4Ban
 *
 * @export
 */
export type ApplyModerationDecisionRequestOneOf4Ban =
  | ApplyModerationDecisionRequestOneOf4BanOneOf
  | ApplyModerationDecisionRequestOneOf4BanOneOf1
/**
 *
 * @export
 * @interface ApplyModerationDecisionRequestOneOf4BanOneOf
 */
export interface ApplyModerationDecisionRequestOneOf4BanOneOf {
  /**
   *
   * @type {ApplyModerationDecisionRequestOneOf4BanOneOfKindEnum}
   * @memberof ApplyModerationDecisionRequestOneOf4BanOneOf
   */
  kind: ApplyModerationDecisionRequestOneOf4BanOneOfKindEnum
  /**
   *
   * @type {ApplyModerationDecisionRequestOneOf4BanOneOfDurationDaysEnum}
   * @memberof ApplyModerationDecisionRequestOneOf4BanOneOf
   */
  durationDays: ApplyModerationDecisionRequestOneOf4BanOneOfDurationDaysEnum
}

/**
 * @export
 */
export const ApplyModerationDecisionRequestOneOf4BanOneOfKindEnum = {
  temporary: 'temporary',
} as const
export type ApplyModerationDecisionRequestOneOf4BanOneOfKindEnum =
  (typeof ApplyModerationDecisionRequestOneOf4BanOneOfKindEnum)[keyof typeof ApplyModerationDecisionRequestOneOf4BanOneOfKindEnum]

/**
 * @export
 */
export const ApplyModerationDecisionRequestOneOf4BanOneOfDurationDaysEnum = {
  NUMBER_1: 1,
  NUMBER_7: 7,
  NUMBER_30: 30,
  NUMBER_90: 90,
} as const
export type ApplyModerationDecisionRequestOneOf4BanOneOfDurationDaysEnum =
  (typeof ApplyModerationDecisionRequestOneOf4BanOneOfDurationDaysEnum)[keyof typeof ApplyModerationDecisionRequestOneOf4BanOneOfDurationDaysEnum]

/**
 *
 * @export
 * @interface ApplyModerationDecisionRequestOneOf4BanOneOf1
 */
export interface ApplyModerationDecisionRequestOneOf4BanOneOf1 {
  /**
   *
   * @type {ApplyModerationDecisionRequestOneOf4BanOneOf1KindEnum}
   * @memberof ApplyModerationDecisionRequestOneOf4BanOneOf1
   */
  kind: ApplyModerationDecisionRequestOneOf4BanOneOf1KindEnum
}

/**
 * @export
 */
export const ApplyModerationDecisionRequestOneOf4BanOneOf1KindEnum = {
  permanent: 'permanent',
} as const
export type ApplyModerationDecisionRequestOneOf4BanOneOf1KindEnum =
  (typeof ApplyModerationDecisionRequestOneOf4BanOneOf1KindEnum)[keyof typeof ApplyModerationDecisionRequestOneOf4BanOneOf1KindEnum]

/**
 *
 * @export
 * @interface BadRequestHttpError
 */
export interface BadRequestHttpError {
  /**
   *
   * @type {BadRequestHttpErrorStatusCodeEnum}
   * @memberof BadRequestHttpError
   */
  statusCode: BadRequestHttpErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof BadRequestHttpError
   */
  message: string
  /**
   *
   * @type {BadRequestHttpErrorErrorEnum}
   * @memberof BadRequestHttpError
   */
  error: BadRequestHttpErrorErrorEnum
}

/**
 * @export
 */
export const BadRequestHttpErrorStatusCodeEnum = {
  NUMBER_400: 400,
} as const
export type BadRequestHttpErrorStatusCodeEnum =
  (typeof BadRequestHttpErrorStatusCodeEnum)[keyof typeof BadRequestHttpErrorStatusCodeEnum]

/**
 * @export
 */
export const BadRequestHttpErrorErrorEnum = {
  Bad_Request: 'Bad Request',
} as const
export type BadRequestHttpErrorErrorEnum =
  (typeof BadRequestHttpErrorErrorEnum)[keyof typeof BadRequestHttpErrorErrorEnum]

/**
 *
 * @export
 * @interface BillingWebhookResponse
 */
export interface BillingWebhookResponse {
  /**
   *
   * @type {AffiliateWebhookResponseData}
   * @memberof BillingWebhookResponse
   */
  data: AffiliateWebhookResponseData
}
/**
 *
 * @export
 * @interface CapsuleBadRequestError
 */
export interface CapsuleBadRequestError {
  /**
   *
   * @type {CapsuleBadRequestErrorStatusCodeEnum}
   * @memberof CapsuleBadRequestError
   */
  statusCode: CapsuleBadRequestErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof CapsuleBadRequestError
   */
  message: string
  /**
   *
   * @type {CapsuleBadRequestErrorErrorEnum}
   * @memberof CapsuleBadRequestError
   */
  error: CapsuleBadRequestErrorErrorEnum
}

/**
 * @export
 */
export const CapsuleBadRequestErrorStatusCodeEnum = {
  NUMBER_400: 400,
} as const
export type CapsuleBadRequestErrorStatusCodeEnum =
  (typeof CapsuleBadRequestErrorStatusCodeEnum)[keyof typeof CapsuleBadRequestErrorStatusCodeEnum]

/**
 * @export
 */
export const CapsuleBadRequestErrorErrorEnum = {
  Bad_Request: 'Bad Request',
} as const
export type CapsuleBadRequestErrorErrorEnum =
  (typeof CapsuleBadRequestErrorErrorEnum)[keyof typeof CapsuleBadRequestErrorErrorEnum]

/**
 *
 * @export
 * @interface CapsuleConflictError
 */
export interface CapsuleConflictError {
  /**
   *
   * @type {CapsuleConflictErrorStatusCodeEnum}
   * @memberof CapsuleConflictError
   */
  statusCode: CapsuleConflictErrorStatusCodeEnum
  /**
   *
   * @type {CapsuleConflictErrorMessageEnum}
   * @memberof CapsuleConflictError
   */
  message: CapsuleConflictErrorMessageEnum
  /**
   *
   * @type {CapsuleConflictErrorErrorEnum}
   * @memberof CapsuleConflictError
   */
  error: CapsuleConflictErrorErrorEnum
}

/**
 * @export
 */
export const CapsuleConflictErrorStatusCodeEnum = {
  NUMBER_409: 409,
} as const
export type CapsuleConflictErrorStatusCodeEnum =
  (typeof CapsuleConflictErrorStatusCodeEnum)[keyof typeof CapsuleConflictErrorStatusCodeEnum]

/**
 * @export
 */
export const CapsuleConflictErrorMessageEnum = {
  GARMENT_NOT_CAPSULE_ELIGIBLE: 'GARMENT_NOT_CAPSULE_ELIGIBLE',
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
} as const
export type CapsuleConflictErrorMessageEnum =
  (typeof CapsuleConflictErrorMessageEnum)[keyof typeof CapsuleConflictErrorMessageEnum]

/**
 * @export
 */
export const CapsuleConflictErrorErrorEnum = {
  Conflict: 'Conflict',
} as const
export type CapsuleConflictErrorErrorEnum =
  (typeof CapsuleConflictErrorErrorEnum)[keyof typeof CapsuleConflictErrorErrorEnum]

/**
 *
 * @export
 * @interface CapsuleForbiddenError
 */
export interface CapsuleForbiddenError {
  /**
   *
   * @type {CapsuleForbiddenErrorStatusCodeEnum}
   * @memberof CapsuleForbiddenError
   */
  statusCode: CapsuleForbiddenErrorStatusCodeEnum
  /**
   *
   * @type {CapsuleForbiddenErrorMessageEnum}
   * @memberof CapsuleForbiddenError
   */
  message: CapsuleForbiddenErrorMessageEnum
  /**
   *
   * @type {CapsuleForbiddenErrorErrorEnum}
   * @memberof CapsuleForbiddenError
   */
  error: CapsuleForbiddenErrorErrorEnum
}

/**
 * @export
 */
export const CapsuleForbiddenErrorStatusCodeEnum = {
  NUMBER_403: 403,
} as const
export type CapsuleForbiddenErrorStatusCodeEnum =
  (typeof CapsuleForbiddenErrorStatusCodeEnum)[keyof typeof CapsuleForbiddenErrorStatusCodeEnum]

/**
 * @export
 */
export const CapsuleForbiddenErrorMessageEnum = {
  GUARDIAN_READ_ONLY: 'GUARDIAN_READ_ONLY',
  GUARDIAN_CONSENT_REQUIRED: 'GUARDIAN_CONSENT_REQUIRED',
} as const
export type CapsuleForbiddenErrorMessageEnum =
  (typeof CapsuleForbiddenErrorMessageEnum)[keyof typeof CapsuleForbiddenErrorMessageEnum]

/**
 * @export
 */
export const CapsuleForbiddenErrorErrorEnum = {
  Forbidden: 'Forbidden',
} as const
export type CapsuleForbiddenErrorErrorEnum =
  (typeof CapsuleForbiddenErrorErrorEnum)[keyof typeof CapsuleForbiddenErrorErrorEnum]

/**
 *
 * @export
 * @interface CapsuleNotFoundError
 */
export interface CapsuleNotFoundError {
  /**
   *
   * @type {CapsuleNotFoundErrorStatusCodeEnum}
   * @memberof CapsuleNotFoundError
   */
  statusCode: CapsuleNotFoundErrorStatusCodeEnum
  /**
   *
   * @type {CapsuleNotFoundErrorMessageEnum}
   * @memberof CapsuleNotFoundError
   */
  message: CapsuleNotFoundErrorMessageEnum
  /**
   *
   * @type {CapsuleNotFoundErrorErrorEnum}
   * @memberof CapsuleNotFoundError
   */
  error: CapsuleNotFoundErrorErrorEnum
}

/**
 * @export
 */
export const CapsuleNotFoundErrorStatusCodeEnum = {
  NUMBER_404: 404,
} as const
export type CapsuleNotFoundErrorStatusCodeEnum =
  (typeof CapsuleNotFoundErrorStatusCodeEnum)[keyof typeof CapsuleNotFoundErrorStatusCodeEnum]

/**
 * @export
 */
export const CapsuleNotFoundErrorMessageEnum = {
  NOT_FOUND: 'NOT_FOUND',
} as const
export type CapsuleNotFoundErrorMessageEnum =
  (typeof CapsuleNotFoundErrorMessageEnum)[keyof typeof CapsuleNotFoundErrorMessageEnum]

/**
 * @export
 */
export const CapsuleNotFoundErrorErrorEnum = {
  Not_Found: 'Not Found',
} as const
export type CapsuleNotFoundErrorErrorEnum =
  (typeof CapsuleNotFoundErrorErrorEnum)[keyof typeof CapsuleNotFoundErrorErrorEnum]

/**
 *
 * @export
 * @interface CapsulePreconditionFailedError
 */
export interface CapsulePreconditionFailedError {
  /**
   *
   * @type {CapsulePreconditionFailedErrorStatusCodeEnum}
   * @memberof CapsulePreconditionFailedError
   */
  statusCode: CapsulePreconditionFailedErrorStatusCodeEnum
  /**
   *
   * @type {CapsulePreconditionFailedErrorMessageEnum}
   * @memberof CapsulePreconditionFailedError
   */
  message: CapsulePreconditionFailedErrorMessageEnum
  /**
   *
   * @type {CapsulePreconditionFailedErrorErrorEnum}
   * @memberof CapsulePreconditionFailedError
   */
  error: CapsulePreconditionFailedErrorErrorEnum
}

/**
 * @export
 */
export const CapsulePreconditionFailedErrorStatusCodeEnum = {
  NUMBER_412: 412,
} as const
export type CapsulePreconditionFailedErrorStatusCodeEnum =
  (typeof CapsulePreconditionFailedErrorStatusCodeEnum)[keyof typeof CapsulePreconditionFailedErrorStatusCodeEnum]

/**
 * @export
 */
export const CapsulePreconditionFailedErrorMessageEnum = {
  CAPSULE_REVISION_MISMATCH: 'CAPSULE_REVISION_MISMATCH',
} as const
export type CapsulePreconditionFailedErrorMessageEnum =
  (typeof CapsulePreconditionFailedErrorMessageEnum)[keyof typeof CapsulePreconditionFailedErrorMessageEnum]

/**
 * @export
 */
export const CapsulePreconditionFailedErrorErrorEnum = {
  Precondition_Failed: 'Precondition Failed',
} as const
export type CapsulePreconditionFailedErrorErrorEnum =
  (typeof CapsulePreconditionFailedErrorErrorEnum)[keyof typeof CapsulePreconditionFailedErrorErrorEnum]

/**
 *
 * @export
 * @interface CapsulePreconditionRequiredError
 */
export interface CapsulePreconditionRequiredError {
  /**
   *
   * @type {CapsulePreconditionRequiredErrorStatusCodeEnum}
   * @memberof CapsulePreconditionRequiredError
   */
  statusCode: CapsulePreconditionRequiredErrorStatusCodeEnum
  /**
   *
   * @type {CapsulePreconditionRequiredErrorMessageEnum}
   * @memberof CapsulePreconditionRequiredError
   */
  message: CapsulePreconditionRequiredErrorMessageEnum
  /**
   *
   * @type {CapsulePreconditionRequiredErrorErrorEnum}
   * @memberof CapsulePreconditionRequiredError
   */
  error: CapsulePreconditionRequiredErrorErrorEnum
}

/**
 * @export
 */
export const CapsulePreconditionRequiredErrorStatusCodeEnum = {
  NUMBER_428: 428,
} as const
export type CapsulePreconditionRequiredErrorStatusCodeEnum =
  (typeof CapsulePreconditionRequiredErrorStatusCodeEnum)[keyof typeof CapsulePreconditionRequiredErrorStatusCodeEnum]

/**
 * @export
 */
export const CapsulePreconditionRequiredErrorMessageEnum = {
  PRECONDITION_REQUIRED: 'PRECONDITION_REQUIRED',
} as const
export type CapsulePreconditionRequiredErrorMessageEnum =
  (typeof CapsulePreconditionRequiredErrorMessageEnum)[keyof typeof CapsulePreconditionRequiredErrorMessageEnum]

/**
 * @export
 */
export const CapsulePreconditionRequiredErrorErrorEnum = {
  Precondition_Required: 'Precondition Required',
} as const
export type CapsulePreconditionRequiredErrorErrorEnum =
  (typeof CapsulePreconditionRequiredErrorErrorEnum)[keyof typeof CapsulePreconditionRequiredErrorErrorEnum]

/**
 *
 * @export
 * @interface CheckoutSessionRequest
 */
export interface CheckoutSessionRequest {
  /**
   * Which Stripe price the session is for.
   * @type {CheckoutSessionRequestPlanEnum}
   * @memberof CheckoutSessionRequest
   */
  plan: CheckoutSessionRequestPlanEnum
}

/**
 * @export
 */
export const CheckoutSessionRequestPlanEnum = {
  premium_monthly: 'premium_monthly',
  premium_annual: 'premium_annual',
} as const
export type CheckoutSessionRequestPlanEnum =
  (typeof CheckoutSessionRequestPlanEnum)[keyof typeof CheckoutSessionRequestPlanEnum]

/**
 *
 * @export
 * @interface CheckoutSessionResponse
 */
export interface CheckoutSessionResponse {
  /**
   *
   * @type {CheckoutSessionResponseData}
   * @memberof CheckoutSessionResponse
   */
  data: CheckoutSessionResponseData
}
/**
 *
 * @export
 * @interface CheckoutSessionResponseData
 */
export interface CheckoutSessionResponseData {
  /**
   * Stripe-hosted Checkout URL. The web app redirects with window.location.assign; no Stripe dependency exists client-side.
   * @type {string}
   * @memberof CheckoutSessionResponseData
   */
  url: string
}
/**
 *
 * @export
 * @interface ChooseTripLookInput
 */
export interface ChooseTripLookInput {
  /**
   * Destination-local calendar date in YYYY-MM-DD format, with year 0001 through 9999.
   * @type {string}
   * @memberof ChooseTripLookInput
   */
  date: string
  /**
   *
   * @type {string}
   * @memberof ChooseTripLookInput
   */
  savedLookId: string
}

/**
 *
 * @export
 */
export const ClimateBand = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type ClimateBand = (typeof ClimateBand)[keyof typeof ClimateBand]

/**
 *
 * @export
 * @interface ClosetImportConfirmation
 */
export interface ClosetImportConfirmation {
  /**
   *
   * @type {Array<ClosetImportConfirmationResultsInner>}
   * @memberof ClosetImportConfirmation
   */
  results: Array<ClosetImportConfirmationResultsInner>
}
/**
 * @type ClosetImportConfirmationResultsInner
 *
 * @export
 */
export type ClosetImportConfirmationResultsInner =
  | ClosetImportConfirmationResultsInnerOneOf
  | ClosetImportConfirmationResultsInnerOneOf1
  | ClosetImportConfirmationResultsInnerOneOf2
/**
 *
 * @export
 * @interface ClosetImportConfirmationResultsInnerOneOf
 */
export interface ClosetImportConfirmationResultsInnerOneOf {
  /**
   *
   * @type {string}
   * @memberof ClosetImportConfirmationResultsInnerOneOf
   */
  id: string
  /**
   *
   * @type {ClosetImportConfirmationResultsInnerOneOfStatusEnum}
   * @memberof ClosetImportConfirmationResultsInnerOneOf
   */
  status: ClosetImportConfirmationResultsInnerOneOfStatusEnum
  /**
   *
   * @type {GarmentListResponseDataInner}
   * @memberof ClosetImportConfirmationResultsInnerOneOf
   */
  garment: GarmentListResponseDataInner
}

/**
 * @export
 */
export const ClosetImportConfirmationResultsInnerOneOfStatusEnum = {
  saved: 'saved',
} as const
export type ClosetImportConfirmationResultsInnerOneOfStatusEnum =
  (typeof ClosetImportConfirmationResultsInnerOneOfStatusEnum)[keyof typeof ClosetImportConfirmationResultsInnerOneOfStatusEnum]

/**
 *
 * @export
 * @interface ClosetImportConfirmationResultsInnerOneOf1
 */
export interface ClosetImportConfirmationResultsInnerOneOf1 {
  /**
   *
   * @type {string}
   * @memberof ClosetImportConfirmationResultsInnerOneOf1
   */
  id: string
  /**
   *
   * @type {ClosetImportConfirmationResultsInnerOneOf1StatusEnum}
   * @memberof ClosetImportConfirmationResultsInnerOneOf1
   */
  status: ClosetImportConfirmationResultsInnerOneOf1StatusEnum
}

/**
 * @export
 */
export const ClosetImportConfirmationResultsInnerOneOf1StatusEnum = {
  in_progress: 'in_progress',
} as const
export type ClosetImportConfirmationResultsInnerOneOf1StatusEnum =
  (typeof ClosetImportConfirmationResultsInnerOneOf1StatusEnum)[keyof typeof ClosetImportConfirmationResultsInnerOneOf1StatusEnum]

/**
 *
 * @export
 * @interface ClosetImportConfirmationResultsInnerOneOf2
 */
export interface ClosetImportConfirmationResultsInnerOneOf2 {
  /**
   *
   * @type {string}
   * @memberof ClosetImportConfirmationResultsInnerOneOf2
   */
  id: string
  /**
   *
   * @type {ClosetImportConfirmationResultsInnerOneOf2StatusEnum}
   * @memberof ClosetImportConfirmationResultsInnerOneOf2
   */
  status: ClosetImportConfirmationResultsInnerOneOf2StatusEnum
  /**
   *
   * @type {ClosetImportConfirmationResultsInnerOneOf2CodeEnum}
   * @memberof ClosetImportConfirmationResultsInnerOneOf2
   */
  code: ClosetImportConfirmationResultsInnerOneOf2CodeEnum
}

/**
 * @export
 */
export const ClosetImportConfirmationResultsInnerOneOf2StatusEnum = {
  failed: 'failed',
} as const
export type ClosetImportConfirmationResultsInnerOneOf2StatusEnum =
  (typeof ClosetImportConfirmationResultsInnerOneOf2StatusEnum)[keyof typeof ClosetImportConfirmationResultsInnerOneOf2StatusEnum]

/**
 * @export
 */
export const ClosetImportConfirmationResultsInnerOneOf2CodeEnum = {
  IMPORT_SAVE_FAILED: 'IMPORT_SAVE_FAILED',
  IMPORT_PHOTO_INVALID: 'IMPORT_PHOTO_INVALID',
  IMPORT_KEY_REUSED: 'IMPORT_KEY_REUSED',
  IMPORT_UNAVAILABLE: 'IMPORT_UNAVAILABLE',
  IMPORT_DRAFT_ENDED: 'IMPORT_DRAFT_ENDED',
} as const
export type ClosetImportConfirmationResultsInnerOneOf2CodeEnum =
  (typeof ClosetImportConfirmationResultsInnerOneOf2CodeEnum)[keyof typeof ClosetImportConfirmationResultsInnerOneOf2CodeEnum]

/**
 *
 * @export
 * @interface ClosetImportReview
 */
export interface ClosetImportReview {
  /**
   *
   * @type {string}
   * @memberof ClosetImportReview
   */
  draftId: string
  /**
   *
   * @type {ClosetImportReviewSourceKindEnum}
   * @memberof ClosetImportReview
   */
  sourceKind: ClosetImportReviewSourceKindEnum
  /**
   *
   * @type {string}
   * @memberof ClosetImportReview
   */
  expiresAt: string
  /**
   *
   * @type {Array<ClosetImportReviewCandidatesInner>}
   * @memberof ClosetImportReview
   */
  candidates: Array<ClosetImportReviewCandidatesInner>
}

/**
 * @export
 */
export const ClosetImportReviewSourceKindEnum = {
  outfit_photo: 'outfit_photo',
  catalog: 'catalog',
  receipt: 'receipt',
} as const
export type ClosetImportReviewSourceKindEnum =
  (typeof ClosetImportReviewSourceKindEnum)[keyof typeof ClosetImportReviewSourceKindEnum]

/**
 *
 * @export
 * @interface ClosetImportReviewCandidatesInner
 */
export interface ClosetImportReviewCandidatesInner {
  /**
   *
   * @type {string}
   * @memberof ClosetImportReviewCandidatesInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof ClosetImportReviewCandidatesInner
   */
  token: string
  /**
   *
   * @type {string}
   * @memberof ClosetImportReviewCandidatesInner
   */
  label: string
  /**
   *
   * @type {string}
   * @memberof ClosetImportReviewCandidatesInner
   */
  brand: string | null
  /**
   *
   * @type {ClosetImportReviewCandidatesInnerColorFamilyEnum}
   * @memberof ClosetImportReviewCandidatesInner
   */
  colorFamily: ClosetImportReviewCandidatesInnerColorFamilyEnum | null
  /**
   *
   * @type {FlatLaySelectionItemsInnerTags}
   * @memberof ClosetImportReviewCandidatesInner
   */
  tags: FlatLaySelectionItemsInnerTags
  /**
   *
   * @type {string}
   * @memberof ClosetImportReviewCandidatesInner
   */
  preview: string | null
  /**
   *
   * @type {Array<GarmentListResponseDataInner>}
   * @memberof ClosetImportReviewCandidatesInner
   */
  possibleMatches: Array<GarmentListResponseDataInner>
}

/**
 * @export
 */
export const ClosetImportReviewCandidatesInnerColorFamilyEnum = {
  black: 'black',
  gray: 'gray',
  white: 'white',
  red: 'red',
  orange: 'orange',
  yellow: 'yellow',
  green: 'green',
  blue: 'blue',
  purple: 'purple',
  pink: 'pink',
  brown: 'brown',
} as const
export type ClosetImportReviewCandidatesInnerColorFamilyEnum =
  (typeof ClosetImportReviewCandidatesInnerColorFamilyEnum)[keyof typeof ClosetImportReviewCandidatesInnerColorFamilyEnum]

/**
 *
 * @export
 * @interface ClosetImportReviewInput
 */
export interface ClosetImportReviewInput {
  /**
   *
   * @type {ClosetImportReviewInputSourceIdEnum}
   * @memberof ClosetImportReviewInput
   */
  sourceId: ClosetImportReviewInputSourceIdEnum
}

/**
 * @export
 */
export const ClosetImportReviewInputSourceIdEnum = {
  fixture: 'fixture',
} as const
export type ClosetImportReviewInputSourceIdEnum =
  (typeof ClosetImportReviewInputSourceIdEnum)[keyof typeof ClosetImportReviewInputSourceIdEnum]

/**
 *
 * @export
 * @interface ClosetImportSelection
 */
export interface ClosetImportSelection {
  /**
   *
   * @type {Array<ClosetImportSelectionItemsInner>}
   * @memberof ClosetImportSelection
   */
  items: Array<ClosetImportSelectionItemsInner>
}
/**
 *
 * @export
 * @interface ClosetImportSelectionItemsInner
 */
export interface ClosetImportSelectionItemsInner {
  /**
   *
   * @type {string}
   * @memberof ClosetImportSelectionItemsInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof ClosetImportSelectionItemsInner
   */
  token: string
  /**
   *
   * @type {FlatLaySelectionItemsInnerTags}
   * @memberof ClosetImportSelectionItemsInner
   */
  tags: FlatLaySelectionItemsInnerTags
  /**
   *
   * @type {string}
   * @memberof ClosetImportSelectionItemsInner
   */
  photo?: string
}
/**
 *
 * @export
 * @interface ClosetImportSources
 */
export interface ClosetImportSources {
  /**
   *
   * @type {Array<ClosetImportSourcesSourcesInner>}
   * @memberof ClosetImportSources
   */
  sources: Array<ClosetImportSourcesSourcesInner>
}
/**
 *
 * @export
 * @interface ClosetImportSourcesSourcesInner
 */
export interface ClosetImportSourcesSourcesInner {
  /**
   *
   * @type {ClosetImportSourcesSourcesInnerIdEnum}
   * @memberof ClosetImportSourcesSourcesInner
   */
  id: ClosetImportSourcesSourcesInnerIdEnum
  /**
   *
   * @type {ClosetImportSourcesSourcesInnerKindEnum}
   * @memberof ClosetImportSourcesSourcesInner
   */
  kind: ClosetImportSourcesSourcesInnerKindEnum
}

/**
 * @export
 */
export const ClosetImportSourcesSourcesInnerIdEnum = {
  fixture: 'fixture',
} as const
export type ClosetImportSourcesSourcesInnerIdEnum =
  (typeof ClosetImportSourcesSourcesInnerIdEnum)[keyof typeof ClosetImportSourcesSourcesInnerIdEnum]

/**
 * @export
 */
export const ClosetImportSourcesSourcesInnerKindEnum = {
  outfit_photo: 'outfit_photo',
  catalog: 'catalog',
  receipt: 'receipt',
} as const
export type ClosetImportSourcesSourcesInnerKindEnum =
  (typeof ClosetImportSourcesSourcesInnerKindEnum)[keyof typeof ClosetImportSourcesSourcesInnerKindEnum]

/**
 *
 * @export
 * @interface ClosetInsightsResponse
 */
export interface ClosetInsightsResponse {
  /**
   *
   * @type {ClosetInsightsResponseData}
   * @memberof ClosetInsightsResponse
   */
  data: ClosetInsightsResponseData
}
/**
 *
 * @export
 * @interface ClosetInsightsResponseData
 */
export interface ClosetInsightsResponseData {
  /**
   *
   * @type {number}
   * @memberof ClosetInsightsResponseData
   */
  activeGarmentCount: number
  /**
   *
   * @type {number}
   * @memberof ClosetInsightsResponseData
   */
  wornGarmentCount: number
  /**
   *
   * @type {number}
   * @memberof ClosetInsightsResponseData
   */
  usagePercent: number | null
  /**
   *
   * @type {Array<ClosetInsightsResponseDataMostWornInner>}
   * @memberof ClosetInsightsResponseData
   */
  mostWorn: Array<ClosetInsightsResponseDataMostWornInner>
  /**
   *
   * @type {Array<ClosetInsightsResponseDataNotWornInner>}
   * @memberof ClosetInsightsResponseData
   */
  notWorn: Array<ClosetInsightsResponseDataNotWornInner>
}
/**
 *
 * @export
 * @interface ClosetInsightsResponseDataMostWornInner
 */
export interface ClosetInsightsResponseDataMostWornInner {
  /**
   *
   * @type {string}
   * @memberof ClosetInsightsResponseDataMostWornInner
   */
  garmentId: string
  /**
   *
   * @type {string}
   * @memberof ClosetInsightsResponseDataMostWornInner
   */
  label: string
  /**
   *
   * @type {number}
   * @memberof ClosetInsightsResponseDataMostWornInner
   */
  wearCount: number
}
/**
 *
 * @export
 * @interface ClosetInsightsResponseDataNotWornInner
 */
export interface ClosetInsightsResponseDataNotWornInner {
  /**
   *
   * @type {string}
   * @memberof ClosetInsightsResponseDataNotWornInner
   */
  garmentId: string
  /**
   *
   * @type {string}
   * @memberof ClosetInsightsResponseDataNotWornInner
   */
  label: string
}
/**
 *
 * @export
 * @interface ComfortPreferences
 */
export interface ComfortPreferences {
  /**
   *
   * @type {ComfortPreferencesRunsColdWarmEnum}
   * @memberof ComfortPreferences
   */
  runsColdWarm: ComfortPreferencesRunsColdWarmEnum
  /**
   *
   * @type {ComfortPreferencesWindToleranceEnum}
   * @memberof ComfortPreferences
   */
  windTolerance: ComfortPreferencesWindToleranceEnum
  /**
   *
   * @type {ComfortPreferencesPrecipPreparednessEnum}
   * @memberof ComfortPreferences
   */
  precipPreparedness: ComfortPreferencesPrecipPreparednessEnum
}

/**
 * @export
 */
export const ComfortPreferencesRunsColdWarmEnum = {
  cold: 'cold',
  neutral: 'neutral',
  warm: 'warm',
} as const
export type ComfortPreferencesRunsColdWarmEnum =
  (typeof ComfortPreferencesRunsColdWarmEnum)[keyof typeof ComfortPreferencesRunsColdWarmEnum]

/**
 * @export
 */
export const ComfortPreferencesWindToleranceEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type ComfortPreferencesWindToleranceEnum =
  (typeof ComfortPreferencesWindToleranceEnum)[keyof typeof ComfortPreferencesWindToleranceEnum]

/**
 * @export
 */
export const ComfortPreferencesPrecipPreparednessEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type ComfortPreferencesPrecipPreparednessEnum =
  (typeof ComfortPreferencesPrecipPreparednessEnum)[keyof typeof ComfortPreferencesPrecipPreparednessEnum]

/**
 *
 * @export
 * @interface ComfortPreferencesResponse
 */
export interface ComfortPreferencesResponse {
  /**
   *
   * @type {ComfortPreferencesResponseData}
   * @memberof ComfortPreferencesResponse
   */
  data: ComfortPreferencesResponseData
}
/**
 *
 * @export
 * @interface ComfortPreferencesResponseData
 */
export interface ComfortPreferencesResponseData {
  /**
   *
   * @type {ComfortPreferencesResponseDataRunsColdWarmEnum}
   * @memberof ComfortPreferencesResponseData
   */
  runsColdWarm: ComfortPreferencesResponseDataRunsColdWarmEnum
  /**
   *
   * @type {ComfortPreferencesResponseDataWindToleranceEnum}
   * @memberof ComfortPreferencesResponseData
   */
  windTolerance: ComfortPreferencesResponseDataWindToleranceEnum
  /**
   *
   * @type {ComfortPreferencesResponseDataPrecipPreparednessEnum}
   * @memberof ComfortPreferencesResponseData
   */
  precipPreparedness: ComfortPreferencesResponseDataPrecipPreparednessEnum
}

/**
 * @export
 */
export const ComfortPreferencesResponseDataRunsColdWarmEnum = {
  cold: 'cold',
  neutral: 'neutral',
  warm: 'warm',
} as const
export type ComfortPreferencesResponseDataRunsColdWarmEnum =
  (typeof ComfortPreferencesResponseDataRunsColdWarmEnum)[keyof typeof ComfortPreferencesResponseDataRunsColdWarmEnum]

/**
 * @export
 */
export const ComfortPreferencesResponseDataWindToleranceEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type ComfortPreferencesResponseDataWindToleranceEnum =
  (typeof ComfortPreferencesResponseDataWindToleranceEnum)[keyof typeof ComfortPreferencesResponseDataWindToleranceEnum]

/**
 * @export
 */
export const ComfortPreferencesResponseDataPrecipPreparednessEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type ComfortPreferencesResponseDataPrecipPreparednessEnum =
  (typeof ComfortPreferencesResponseDataPrecipPreparednessEnum)[keyof typeof ComfortPreferencesResponseDataPrecipPreparednessEnum]

/**
 *
 * @export
 */
export const ComfortRun = {
  cold: 'cold',
  neutral: 'neutral',
  warm: 'warm',
} as const
export type ComfortRun = (typeof ComfortRun)[keyof typeof ComfortRun]

/**
 *
 * @export
 * @interface CommercePreference
 */
export interface CommercePreference {
  /**
   * False hides every affiliate CTA. Defaults true; a user with no stored row reads as true.
   * @type {boolean}
   * @memberof CommercePreference
   */
  affiliateCtasEnabled: boolean
}
/**
 *
 * @export
 * @interface CommercePreferenceResponse
 */
export interface CommercePreferenceResponse {
  /**
   *
   * @type {CommercePreferenceResponseData}
   * @memberof CommercePreferenceResponse
   */
  data: CommercePreferenceResponseData
}
/**
 *
 * @export
 * @interface CommercePreferenceResponseData
 */
export interface CommercePreferenceResponseData {
  /**
   * False hides every affiliate CTA. Defaults true; a user with no stored row reads as true.
   * @type {boolean}
   * @memberof CommercePreferenceResponseData
   */
  affiliateCtasEnabled: boolean
}
/**
 *
 * @export
 * @interface CommitPaletteSelfieInput
 */
export interface CommitPaletteSelfieInput {
  /**
   *
   * @type {string}
   * @memberof CommitPaletteSelfieInput
   */
  uploadSessionId: string
}
/**
 *
 * @export
 * @interface CommitPaletteSelfieResponse
 */
export interface CommitPaletteSelfieResponse {
  /**
   *
   * @type {PaletteAdvisorProfileResponseData}
   * @memberof CommitPaletteSelfieResponse
   */
  data: PaletteAdvisorProfileResponseData
}
/**
 *
 * @export
 * @interface CommitSilhouettePhotoInput
 */
export interface CommitSilhouettePhotoInput {
  /**
   *
   * @type {string}
   * @memberof CommitSilhouettePhotoInput
   */
  uploadSessionId: string
  /**
   *
   * @type {CommitSilhouettePhotoInputConfirmsBasewearGuidanceEnum}
   * @memberof CommitSilhouettePhotoInput
   */
  confirmsBasewearGuidance: CommitSilhouettePhotoInputConfirmsBasewearGuidanceEnum
}

/**
 * @export
 */
export const CommitSilhouettePhotoInputConfirmsBasewearGuidanceEnum = {
  true: true,
} as const
export type CommitSilhouettePhotoInputConfirmsBasewearGuidanceEnum =
  (typeof CommitSilhouettePhotoInputConfirmsBasewearGuidanceEnum)[keyof typeof CommitSilhouettePhotoInputConfirmsBasewearGuidanceEnum]

/**
 *
 * @export
 * @interface CommunityAuthorPostState
 */
export interface CommunityAuthorPostState {
  /**
   *
   * @type {string}
   * @memberof CommunityAuthorPostState
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunityAuthorPostState
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityAuthorPostState
   */
  title?: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityAuthorPostState
   */
  altText: string | null
  /**
   * The climate band stamped when the post was classified, or null if unclassified.
   * @type {CommunityAuthorPostStateClimateBandEnum}
   * @memberof CommunityAuthorPostState
   */
  climateBand: CommunityAuthorPostStateClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof CommunityAuthorPostState
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess | null
  /**
   *
   * @type {string}
   * @memberof CommunityAuthorPostState
   */
  createdAt: string
  /**
   *
   * @type {string}
   * @memberof CommunityAuthorPostState
   */
  publishedAt: string | null
  /**
   *
   * @type {CommunityAuthorPostStateStatusEnum}
   * @memberof CommunityAuthorPostState
   */
  status: CommunityAuthorPostStateStatusEnum
  /**
   *
   * @type {string}
   * @memberof CommunityAuthorPostState
   */
  challengeId: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityAuthorPostState
   */
  moderationReason: string | null
}

/**
 * @export
 */
export const CommunityAuthorPostStateClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityAuthorPostStateClimateBandEnum =
  (typeof CommunityAuthorPostStateClimateBandEnum)[keyof typeof CommunityAuthorPostStateClimateBandEnum]

/**
 * @export
 */
export const CommunityAuthorPostStateStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type CommunityAuthorPostStateStatusEnum =
  (typeof CommunityAuthorPostStateStatusEnum)[keyof typeof CommunityAuthorPostStateStatusEnum]

/**
 *
 * @export
 */
export const CommunityBandUnresolvedReason = {
  no_location: 'no_location',
  weather_unavailable: 'weather_unavailable',
  weather_stale: 'weather_stale',
  weather_malformed: 'weather_malformed',
  insufficient_usable_days: 'insufficient_usable_days',
} as const
export type CommunityBandUnresolvedReason =
  (typeof CommunityBandUnresolvedReason)[keyof typeof CommunityBandUnresolvedReason]

/**
 *
 * @export
 * @interface CommunityBannedError
 */
export interface CommunityBannedError {
  /**
   *
   * @type {CommunityBannedErrorStatusCodeEnum}
   * @memberof CommunityBannedError
   */
  statusCode: CommunityBannedErrorStatusCodeEnum
  /**
   *
   * @type {CommunityBannedErrorCodeEnum}
   * @memberof CommunityBannedError
   */
  code: CommunityBannedErrorCodeEnum
  /**
   *
   * @type {string}
   * @memberof CommunityBannedError
   */
  message: string
  /**
   *
   * @type {CommunityBannedErrorSanction}
   * @memberof CommunityBannedError
   */
  sanction: CommunityBannedErrorSanction
}

/**
 * @export
 */
export const CommunityBannedErrorStatusCodeEnum = {
  NUMBER_403: 403,
} as const
export type CommunityBannedErrorStatusCodeEnum =
  (typeof CommunityBannedErrorStatusCodeEnum)[keyof typeof CommunityBannedErrorStatusCodeEnum]

/**
 * @export
 */
export const CommunityBannedErrorCodeEnum = {
  community_banned: 'community_banned',
} as const
export type CommunityBannedErrorCodeEnum =
  (typeof CommunityBannedErrorCodeEnum)[keyof typeof CommunityBannedErrorCodeEnum]

/**
 * @type CommunityBannedErrorSanction
 *
 * @export
 */
export type CommunityBannedErrorSanction =
  | CommunityBannedErrorSanctionOneOf
  | CommunityBannedErrorSanctionOneOf1
/**
 *
 * @export
 * @interface CommunityBannedErrorSanctionOneOf
 */
export interface CommunityBannedErrorSanctionOneOf {
  /**
   *
   * @type {CommunityBannedErrorSanctionOneOfKindEnum}
   * @memberof CommunityBannedErrorSanctionOneOf
   */
  kind: CommunityBannedErrorSanctionOneOfKindEnum
  /**
   *
   * @type {string}
   * @memberof CommunityBannedErrorSanctionOneOf
   */
  expiresAt: string
  /**
   *
   * @type {CommunityBannedErrorSanctionOneOfAppealStatusEnum}
   * @memberof CommunityBannedErrorSanctionOneOf
   */
  appealStatus: CommunityBannedErrorSanctionOneOfAppealStatusEnum
}

/**
 * @export
 */
export const CommunityBannedErrorSanctionOneOfKindEnum = {
  temporary: 'temporary',
} as const
export type CommunityBannedErrorSanctionOneOfKindEnum =
  (typeof CommunityBannedErrorSanctionOneOfKindEnum)[keyof typeof CommunityBannedErrorSanctionOneOfKindEnum]

/**
 * @export
 */
export const CommunityBannedErrorSanctionOneOfAppealStatusEnum = {
  not_requested: 'not_requested',
  requested: 'requested',
  upheld: 'upheld',
  overturned: 'overturned',
} as const
export type CommunityBannedErrorSanctionOneOfAppealStatusEnum =
  (typeof CommunityBannedErrorSanctionOneOfAppealStatusEnum)[keyof typeof CommunityBannedErrorSanctionOneOfAppealStatusEnum]

/**
 *
 * @export
 * @interface CommunityBannedErrorSanctionOneOf1
 */
export interface CommunityBannedErrorSanctionOneOf1 {
  /**
   *
   * @type {CommunityBannedErrorSanctionOneOf1KindEnum}
   * @memberof CommunityBannedErrorSanctionOneOf1
   */
  kind: CommunityBannedErrorSanctionOneOf1KindEnum
  /**
   *
   * @type {null}
   * @memberof CommunityBannedErrorSanctionOneOf1
   */
  expiresAt: null
  /**
   *
   * @type {CommunityBannedErrorSanctionOneOf1AppealStatusEnum}
   * @memberof CommunityBannedErrorSanctionOneOf1
   */
  appealStatus: CommunityBannedErrorSanctionOneOf1AppealStatusEnum
}

/**
 * @export
 */
export const CommunityBannedErrorSanctionOneOf1KindEnum = {
  permanent: 'permanent',
} as const
export type CommunityBannedErrorSanctionOneOf1KindEnum =
  (typeof CommunityBannedErrorSanctionOneOf1KindEnum)[keyof typeof CommunityBannedErrorSanctionOneOf1KindEnum]

/**
 * @export
 */
export const CommunityBannedErrorSanctionOneOf1AppealStatusEnum = {
  not_requested: 'not_requested',
  requested: 'requested',
  upheld: 'upheld',
  overturned: 'overturned',
} as const
export type CommunityBannedErrorSanctionOneOf1AppealStatusEnum =
  (typeof CommunityBannedErrorSanctionOneOf1AppealStatusEnum)[keyof typeof CommunityBannedErrorSanctionOneOf1AppealStatusEnum]

/**
 *
 * @export
 * @interface CommunityChallenge
 */
export interface CommunityChallenge {
  /**
   *
   * @type {string}
   * @memberof CommunityChallenge
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunityChallenge
   */
  slug: string
  /**
   * The climate band this challenge is restricted to, or null if unrestricted.
   * @type {CommunityChallengeClimateBandEnum}
   * @memberof CommunityChallenge
   */
  climateBand: CommunityChallengeClimateBandEnum | null
  /**
   *
   * @type {string}
   * @memberof CommunityChallenge
   */
  startsAt: string
  /**
   *
   * @type {string}
   * @memberof CommunityChallenge
   */
  endsAt: string
  /**
   *
   * @type {string}
   * @memberof CommunityChallenge
   */
  timeZone: string
  /**
   * Localized challenge copy keyed by supported IETF locale tag, for example "en-US". Keys are the tags themselves, hyphenated and case-sensitive. An en-US entry is required as the fallback.
   * @type {{ [key: string]: CommunityChallengeCopyValue; }}
   * @memberof CommunityChallenge
   */
  copy: { [key: string]: CommunityChallengeCopyValue }
  /**
   *
   * @type {boolean}
   * @memberof CommunityChallenge
   */
  isActive: boolean
  /**
   *
   * @type {string}
   * @memberof CommunityChallenge
   */
  createdAt: string
  /**
   *
   * @type {string}
   * @memberof CommunityChallenge
   */
  updatedAt: string
}

/**
 * @export
 */
export const CommunityChallengeClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityChallengeClimateBandEnum =
  (typeof CommunityChallengeClimateBandEnum)[keyof typeof CommunityChallengeClimateBandEnum]

/**
 *
 * @export
 * @interface CommunityChallengeCopyValue
 */
export interface CommunityChallengeCopyValue {
  /**
   *
   * @type {string}
   * @memberof CommunityChallengeCopyValue
   */
  title: string
  /**
   *
   * @type {string}
   * @memberof CommunityChallengeCopyValue
   */
  body: string
}
/**
 *
 * @export
 * @interface CommunityChallengeResponse
 */
export interface CommunityChallengeResponse {
  /**
   *
   * @type {CommunityChallengeResponseData}
   * @memberof CommunityChallengeResponse
   */
  data: CommunityChallengeResponseData
}
/**
 *
 * @export
 * @interface CommunityChallengeResponseData
 */
export interface CommunityChallengeResponseData {
  /**
   *
   * @type {string}
   * @memberof CommunityChallengeResponseData
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunityChallengeResponseData
   */
  slug: string
  /**
   * The climate band this challenge is restricted to, or null if unrestricted.
   * @type {CommunityChallengeResponseDataClimateBandEnum}
   * @memberof CommunityChallengeResponseData
   */
  climateBand: CommunityChallengeResponseDataClimateBandEnum | null
  /**
   *
   * @type {string}
   * @memberof CommunityChallengeResponseData
   */
  startsAt: string
  /**
   *
   * @type {string}
   * @memberof CommunityChallengeResponseData
   */
  endsAt: string
  /**
   *
   * @type {string}
   * @memberof CommunityChallengeResponseData
   */
  timeZone: string
  /**
   * Localized challenge copy keyed by supported IETF locale tag, for example "en-US". Keys are the tags themselves, hyphenated and case-sensitive. An en-US entry is required as the fallback.
   * @type {{ [key: string]: CommunityChallengeCopyValue; }}
   * @memberof CommunityChallengeResponseData
   */
  copy: { [key: string]: CommunityChallengeCopyValue }
  /**
   *
   * @type {boolean}
   * @memberof CommunityChallengeResponseData
   */
  isActive: boolean
  /**
   *
   * @type {string}
   * @memberof CommunityChallengeResponseData
   */
  createdAt: string
  /**
   *
   * @type {string}
   * @memberof CommunityChallengeResponseData
   */
  updatedAt: string
}

/**
 * @export
 */
export const CommunityChallengeResponseDataClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityChallengeResponseDataClimateBandEnum =
  (typeof CommunityChallengeResponseDataClimateBandEnum)[keyof typeof CommunityChallengeResponseDataClimateBandEnum]

/**
 *
 * @export
 * @interface CommunityCommentSubmissionResponse
 */
export interface CommunityCommentSubmissionResponse {
  /**
   *
   * @type {CommunityCommentSubmissionResponseData}
   * @memberof CommunityCommentSubmissionResponse
   */
  data: CommunityCommentSubmissionResponseData
}
/**
 *
 * @export
 * @interface CommunityCommentSubmissionResponseData
 */
export interface CommunityCommentSubmissionResponseData {
  /**
   *
   * @type {string}
   * @memberof CommunityCommentSubmissionResponseData
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunityCommentSubmissionResponseData
   */
  postId: string
  /**
   *
   * @type {string}
   * @memberof CommunityCommentSubmissionResponseData
   */
  parentId: string | null
  /**
   *
   * @type {CommunityCommentSubmissionResponseDataStatusEnum}
   * @memberof CommunityCommentSubmissionResponseData
   */
  status: CommunityCommentSubmissionResponseDataStatusEnum
  /**
   *
   * @type {string}
   * @memberof CommunityCommentSubmissionResponseData
   */
  body: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityCommentSubmissionResponseData
   */
  createdAt: string
  /**
   *
   * @type {number}
   * @memberof CommunityCommentSubmissionResponseData
   */
  publicationSequence: number | null
}

/**
 * @export
 */
export const CommunityCommentSubmissionResponseDataStatusEnum = {
  pending_screening: 'pending_screening',
  published: 'published',
  held_for_review: 'held_for_review',
  blocked: 'blocked',
  screening_failed: 'screening_failed',
  author_deleted: 'author_deleted',
  consent_suspended: 'consent_suspended',
  erased: 'erased',
} as const
export type CommunityCommentSubmissionResponseDataStatusEnum =
  (typeof CommunityCommentSubmissionResponseDataStatusEnum)[keyof typeof CommunityCommentSubmissionResponseDataStatusEnum]

/**
 *
 * @export
 * @interface CommunityCommentSubmissionsResponse
 */
export interface CommunityCommentSubmissionsResponse {
  /**
   *
   * @type {CommunityCommentSubmissionsResponseData}
   * @memberof CommunityCommentSubmissionsResponse
   */
  data: CommunityCommentSubmissionsResponseData
}
/**
 *
 * @export
 * @interface CommunityCommentSubmissionsResponseData
 */
export interface CommunityCommentSubmissionsResponseData {
  /**
   *
   * @type {Array<CommunityCommentSubmissionResponseData>}
   * @memberof CommunityCommentSubmissionsResponseData
   */
  items: Array<CommunityCommentSubmissionResponseData>
  /**
   *
   * @type {string}
   * @memberof CommunityCommentSubmissionsResponseData
   */
  nextCursor: string | null
}
/**
 *
 * @export
 * @interface CommunityCommentsResponse
 */
export interface CommunityCommentsResponse {
  /**
   *
   * @type {CommunityCommentsResponseData}
   * @memberof CommunityCommentsResponse
   */
  data: CommunityCommentsResponseData
}
/**
 *
 * @export
 * @interface CommunityCommentsResponseData
 */
export interface CommunityCommentsResponseData {
  /**
   *
   * @type {Array<CommunityCommentsResponseDataItemsInner>}
   * @memberof CommunityCommentsResponseData
   */
  items: Array<CommunityCommentsResponseDataItemsInner>
  /**
   *
   * @type {string}
   * @memberof CommunityCommentsResponseData
   */
  nextCursor: string | null
  /**
   *
   * @type {number}
   * @memberof CommunityCommentsResponseData
   */
  snapshot: number
  /**
   *
   * @type {boolean}
   * @memberof CommunityCommentsResponseData
   */
  hasNewer: boolean
}
/**
 *
 * @export
 * @interface CommunityCommentsResponseDataItemsInner
 */
export interface CommunityCommentsResponseDataItemsInner {
  /**
   *
   * @type {string}
   * @memberof CommunityCommentsResponseDataItemsInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunityCommentsResponseDataItemsInner
   */
  postId: string
  /**
   *
   * @type {string}
   * @memberof CommunityCommentsResponseDataItemsInner
   */
  parentId: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityCommentsResponseDataItemsInner
   */
  body: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityCommentsResponseDataItemsInner
   */
  author: string | null
  /**
   *
   * @type {boolean}
   * @memberof CommunityCommentsResponseDataItemsInner
   */
  isOwn: boolean
  /**
   *
   * @type {boolean}
   * @memberof CommunityCommentsResponseDataItemsInner
   */
  unavailable: boolean
  /**
   *
   * @type {number}
   * @memberof CommunityCommentsResponseDataItemsInner
   */
  publicationSequence: number
  /**
   *
   * @type {string}
   * @memberof CommunityCommentsResponseDataItemsInner
   */
  publishedAt: string
  /**
   *
   * @type {number}
   * @memberof CommunityCommentsResponseDataItemsInner
   */
  replyCount: number
}

/**
 *
 * @export
 */
export const CommunityExperimentVariant = {
  auto: 'auto',
  all: 'all',
} as const
export type CommunityExperimentVariant =
  (typeof CommunityExperimentVariant)[keyof typeof CommunityExperimentVariant]

/**
 *
 * @export
 * @interface CommunityFeed
 */
export interface CommunityFeed {
  /**
   *
   * @type {Array<CommunityFeedItemsInner>}
   * @memberof CommunityFeed
   */
  items: Array<CommunityFeedItemsInner>
  /**
   *
   * @type {Array<ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner>}
   * @memberof CommunityFeed
   */
  authorStates: Array<ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner>
  /**
   *
   * @type {string}
   * @memberof CommunityFeed
   */
  nextCursor: string | null
  /**
   *
   * @type {CommunityFeedModeEnum}
   * @memberof CommunityFeed
   */
  mode: CommunityFeedModeEnum
  /**
   * The climate band resolved for the viewer, or null if unresolvable.
   * @type {CommunityFeedViewerBandEnum}
   * @memberof CommunityFeed
   */
  viewerBand: CommunityFeedViewerBandEnum | null
  /**
   *
   * @type {boolean}
   * @memberof CommunityFeed
   */
  bandResolved: boolean
  /**
   * Why the viewer band could not be resolved, or null when it resolved. Clients render a localized banner from this.
   * @type {CommunityFeedBandUnresolvedReasonEnum}
   * @memberof CommunityFeed
   */
  bandUnresolvedReason: CommunityFeedBandUnresolvedReasonEnum | null
  /**
   *
   * @type {CommunityFeedExperimentVariantEnum}
   * @memberof CommunityFeed
   */
  experimentVariant: CommunityFeedExperimentVariantEnum
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge}
   * @memberof CommunityFeed
   */
  activeChallenge: ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge | null
}

/**
 * @export
 */
export const CommunityFeedModeEnum = {
  auto: 'auto',
  all: 'all',
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityFeedModeEnum =
  (typeof CommunityFeedModeEnum)[keyof typeof CommunityFeedModeEnum]

/**
 * @export
 */
export const CommunityFeedViewerBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityFeedViewerBandEnum =
  (typeof CommunityFeedViewerBandEnum)[keyof typeof CommunityFeedViewerBandEnum]

/**
 * @export
 */
export const CommunityFeedBandUnresolvedReasonEnum = {
  no_location: 'no_location',
  weather_unavailable: 'weather_unavailable',
  weather_stale: 'weather_stale',
  weather_malformed: 'weather_malformed',
  insufficient_usable_days: 'insufficient_usable_days',
} as const
export type CommunityFeedBandUnresolvedReasonEnum =
  (typeof CommunityFeedBandUnresolvedReasonEnum)[keyof typeof CommunityFeedBandUnresolvedReasonEnum]

/**
 * @export
 */
export const CommunityFeedExperimentVariantEnum = {
  auto: 'auto',
  all: 'all',
} as const
export type CommunityFeedExperimentVariantEnum =
  (typeof CommunityFeedExperimentVariantEnum)[keyof typeof CommunityFeedExperimentVariantEnum]

/**
 *
 * @export
 * @interface CommunityFeedAuthor
 */
export interface CommunityFeedAuthor {
  /**
   *
   * @type {string}
   * @memberof CommunityFeedAuthor
   */
  displayName: string
  /**
   *
   * @type {boolean}
   * @memberof CommunityFeedAuthor
   */
  isSelf: boolean
}
/**
 *
 * @export
 * @interface CommunityFeedItem
 */
export interface CommunityFeedItem {
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItem
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItem
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItem
   */
  title?: string | null
  /**
   *
   * @type {number}
   * @memberof CommunityFeedItem
   */
  textRevision?: number
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItem
   */
  altText: string | null
  /**
   * The climate band stamped when the post was published, or null if unclassified.
   * @type {CommunityFeedItemClimateBandEnum}
   * @memberof CommunityFeedItem
   */
  climateBand: CommunityFeedItemClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof CommunityFeedItem
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItem
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItem
   */
  createdAt: string
  /**
   *
   * @type {CommunityFeedItemStatusEnum}
   * @memberof CommunityFeedItem
   */
  status: CommunityFeedItemStatusEnum
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItem
   */
  challengeId: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor}
   * @memberof CommunityFeedItem
   */
  author: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
}

/**
 * @export
 */
export const CommunityFeedItemClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityFeedItemClimateBandEnum =
  (typeof CommunityFeedItemClimateBandEnum)[keyof typeof CommunityFeedItemClimateBandEnum]

/**
 * @export
 */
export const CommunityFeedItemStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type CommunityFeedItemStatusEnum =
  (typeof CommunityFeedItemStatusEnum)[keyof typeof CommunityFeedItemStatusEnum]

/**
 *
 * @export
 * @interface CommunityFeedItemsInner
 */
export interface CommunityFeedItemsInner {
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItemsInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItemsInner
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItemsInner
   */
  title?: string | null
  /**
   *
   * @type {number}
   * @memberof CommunityFeedItemsInner
   */
  textRevision?: number
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItemsInner
   */
  altText: string | null
  /**
   * The climate band stamped when the post was published, or null if unclassified.
   * @type {CommunityFeedItemsInnerClimateBandEnum}
   * @memberof CommunityFeedItemsInner
   */
  climateBand: CommunityFeedItemsInnerClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof CommunityFeedItemsInner
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItemsInner
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItemsInner
   */
  createdAt: string
  /**
   *
   * @type {CommunityFeedItemsInnerStatusEnum}
   * @memberof CommunityFeedItemsInner
   */
  status: CommunityFeedItemsInnerStatusEnum
  /**
   *
   * @type {string}
   * @memberof CommunityFeedItemsInner
   */
  challengeId: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor}
   * @memberof CommunityFeedItemsInner
   */
  author: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
}

/**
 * @export
 */
export const CommunityFeedItemsInnerClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityFeedItemsInnerClimateBandEnum =
  (typeof CommunityFeedItemsInnerClimateBandEnum)[keyof typeof CommunityFeedItemsInnerClimateBandEnum]

/**
 * @export
 */
export const CommunityFeedItemsInnerStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type CommunityFeedItemsInnerStatusEnum =
  (typeof CommunityFeedItemsInnerStatusEnum)[keyof typeof CommunityFeedItemsInnerStatusEnum]

/**
 *
 * @export
 */
export const CommunityFeedMode = {
  auto: 'auto',
  all: 'all',
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityFeedMode = (typeof CommunityFeedMode)[keyof typeof CommunityFeedMode]

/**
 *
 * @export
 * @interface CommunityFeedResponse
 */
export interface CommunityFeedResponse {
  /**
   *
   * @type {CommunityFeedResponseData}
   * @memberof CommunityFeedResponse
   */
  data: CommunityFeedResponseData
}
/**
 *
 * @export
 * @interface CommunityFeedResponseData
 */
export interface CommunityFeedResponseData {
  /**
   *
   * @type {Array<CommunityFeedItemsInner>}
   * @memberof CommunityFeedResponseData
   */
  items: Array<CommunityFeedItemsInner>
  /**
   *
   * @type {Array<ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner>}
   * @memberof CommunityFeedResponseData
   */
  authorStates: Array<ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner>
  /**
   *
   * @type {string}
   * @memberof CommunityFeedResponseData
   */
  nextCursor: string | null
  /**
   *
   * @type {CommunityFeedResponseDataModeEnum}
   * @memberof CommunityFeedResponseData
   */
  mode: CommunityFeedResponseDataModeEnum
  /**
   * The climate band resolved for the viewer, or null if unresolvable.
   * @type {CommunityFeedResponseDataViewerBandEnum}
   * @memberof CommunityFeedResponseData
   */
  viewerBand: CommunityFeedResponseDataViewerBandEnum | null
  /**
   *
   * @type {boolean}
   * @memberof CommunityFeedResponseData
   */
  bandResolved: boolean
  /**
   * Why the viewer band could not be resolved, or null when it resolved. Clients render a localized banner from this.
   * @type {CommunityFeedResponseDataBandUnresolvedReasonEnum}
   * @memberof CommunityFeedResponseData
   */
  bandUnresolvedReason: CommunityFeedResponseDataBandUnresolvedReasonEnum | null
  /**
   *
   * @type {CommunityFeedResponseDataExperimentVariantEnum}
   * @memberof CommunityFeedResponseData
   */
  experimentVariant: CommunityFeedResponseDataExperimentVariantEnum
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge}
   * @memberof CommunityFeedResponseData
   */
  activeChallenge: ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge | null
}

/**
 * @export
 */
export const CommunityFeedResponseDataModeEnum = {
  auto: 'auto',
  all: 'all',
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityFeedResponseDataModeEnum =
  (typeof CommunityFeedResponseDataModeEnum)[keyof typeof CommunityFeedResponseDataModeEnum]

/**
 * @export
 */
export const CommunityFeedResponseDataViewerBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityFeedResponseDataViewerBandEnum =
  (typeof CommunityFeedResponseDataViewerBandEnum)[keyof typeof CommunityFeedResponseDataViewerBandEnum]

/**
 * @export
 */
export const CommunityFeedResponseDataBandUnresolvedReasonEnum = {
  no_location: 'no_location',
  weather_unavailable: 'weather_unavailable',
  weather_stale: 'weather_stale',
  weather_malformed: 'weather_malformed',
  insufficient_usable_days: 'insufficient_usable_days',
} as const
export type CommunityFeedResponseDataBandUnresolvedReasonEnum =
  (typeof CommunityFeedResponseDataBandUnresolvedReasonEnum)[keyof typeof CommunityFeedResponseDataBandUnresolvedReasonEnum]

/**
 * @export
 */
export const CommunityFeedResponseDataExperimentVariantEnum = {
  auto: 'auto',
  all: 'all',
} as const
export type CommunityFeedResponseDataExperimentVariantEnum =
  (typeof CommunityFeedResponseDataExperimentVariantEnum)[keyof typeof CommunityFeedResponseDataExperimentVariantEnum]

/**
 *
 * @export
 * @interface CommunityImageAccess
 */
export interface CommunityImageAccess {
  /**
   *
   * @type {string}
   * @memberof CommunityImageAccess
   */
  url: string
  /**
   *
   * @type {string}
   * @memberof CommunityImageAccess
   */
  expiresAt: string
}
/**
 *
 * @export
 * @interface CommunityPostResponse
 */
export interface CommunityPostResponse {
  /**
   *
   * @type {CommunityFeedItemsInner}
   * @memberof CommunityPostResponse
   */
  data: CommunityFeedItemsInner
}

/**
 *
 * @export
 */
export const CommunityPostStatus = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type CommunityPostStatus =
  (typeof CommunityPostStatus)[keyof typeof CommunityPostStatus]

/**
 *
 * @export
 * @interface CommunityReactionFeedItem
 */
export interface CommunityReactionFeedItem {
  /**
   *
   * @type {string}
   * @memberof CommunityReactionFeedItem
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunityReactionFeedItem
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityReactionFeedItem
   */
  title?: string | null
  /**
   *
   * @type {number}
   * @memberof CommunityReactionFeedItem
   */
  textRevision?: number
  /**
   *
   * @type {string}
   * @memberof CommunityReactionFeedItem
   */
  altText: string | null
  /**
   * The climate band stamped when the post was published, or null if unclassified.
   * @type {CommunityReactionFeedItemClimateBandEnum}
   * @memberof CommunityReactionFeedItem
   */
  climateBand: CommunityReactionFeedItemClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof CommunityReactionFeedItem
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
  /**
   *
   * @type {string}
   * @memberof CommunityReactionFeedItem
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityReactionFeedItem
   */
  createdAt: string
  /**
   *
   * @type {CommunityReactionFeedItemStatusEnum}
   * @memberof CommunityReactionFeedItem
   */
  status: CommunityReactionFeedItemStatusEnum
  /**
   *
   * @type {string}
   * @memberof CommunityReactionFeedItem
   */
  challengeId: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor}
   * @memberof CommunityReactionFeedItem
   */
  author: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseData}
   * @memberof CommunityReactionFeedItem
   */
  reactions?: ApiV1CommunityPostsPostIdReactionPut409ResponseData
}

/**
 * @export
 */
export const CommunityReactionFeedItemClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityReactionFeedItemClimateBandEnum =
  (typeof CommunityReactionFeedItemClimateBandEnum)[keyof typeof CommunityReactionFeedItemClimateBandEnum]

/**
 * @export
 */
export const CommunityReactionFeedItemStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type CommunityReactionFeedItemStatusEnum =
  (typeof CommunityReactionFeedItemStatusEnum)[keyof typeof CommunityReactionFeedItemStatusEnum]

/**
 *
 * @export
 * @interface CommunityReactionFeedResponse
 */
export interface CommunityReactionFeedResponse {
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfData}
   * @memberof CommunityReactionFeedResponse
   */
  data: ApiV1CommunityFeedGet200ResponseAnyOfData
}
/**
 *
 * @export
 * @interface CommunityReactionPostResponse
 */
export interface CommunityReactionPostResponse {
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner}
   * @memberof CommunityReactionPostResponse
   */
  data: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInner
}
/**
 *
 * @export
 * @interface CommunityReactionResponse
 */
export interface CommunityReactionResponse {
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseData}
   * @memberof CommunityReactionResponse
   */
  data: ApiV1CommunityPostsPostIdReactionPut409ResponseData
}
/**
 *
 * @export
 * @interface CommunityReactionSpotlightItem
 */
export interface CommunityReactionSpotlightItem {
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightItem
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightItem
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightItem
   */
  title?: string | null
  /**
   *
   * @type {number}
   * @memberof CommunityReactionSpotlightItem
   */
  textRevision?: number
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightItem
   */
  altText: string | null
  /**
   * The climate band stamped when the post was published, or null if unclassified.
   * @type {CommunityReactionSpotlightItemClimateBandEnum}
   * @memberof CommunityReactionSpotlightItem
   */
  climateBand: CommunityReactionSpotlightItemClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof CommunityReactionSpotlightItem
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightItem
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightItem
   */
  createdAt: string
  /**
   *
   * @type {CommunityReactionSpotlightItemStatusEnum}
   * @memberof CommunityReactionSpotlightItem
   */
  status: CommunityReactionSpotlightItemStatusEnum
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightItem
   */
  challengeId: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor}
   * @memberof CommunityReactionSpotlightItem
   */
  author: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseData}
   * @memberof CommunityReactionSpotlightItem
   */
  reactions?: ApiV1CommunityPostsPostIdReactionPut409ResponseData
  /**
   * One-based position of the post in the ranked snapshot.
   * @type {number}
   * @memberof CommunityReactionSpotlightItem
   */
  rank: number
}

/**
 * @export
 */
export const CommunityReactionSpotlightItemClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityReactionSpotlightItemClimateBandEnum =
  (typeof CommunityReactionSpotlightItemClimateBandEnum)[keyof typeof CommunityReactionSpotlightItemClimateBandEnum]

/**
 * @export
 */
export const CommunityReactionSpotlightItemStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type CommunityReactionSpotlightItemStatusEnum =
  (typeof CommunityReactionSpotlightItemStatusEnum)[keyof typeof CommunityReactionSpotlightItemStatusEnum]

/**
 *
 * @export
 * @interface CommunityReactionSpotlightResponse
 */
export interface CommunityReactionSpotlightResponse {
  /**
   *
   * @type {CommunityReactionSpotlightResponseData}
   * @memberof CommunityReactionSpotlightResponse
   */
  data: CommunityReactionSpotlightResponseData
}
/**
 *
 * @export
 * @interface CommunityReactionSpotlightResponseData
 */
export interface CommunityReactionSpotlightResponseData {
  /**
   *
   * @type {CommunityReactionSpotlightResponseDataLevelEnum}
   * @memberof CommunityReactionSpotlightResponseData
   */
  level: CommunityReactionSpotlightResponseDataLevelEnum
  /**
   * The viewer's own place name at the ranked level, or null for none. Never derived from authors.
   * @type {string}
   * @memberof CommunityReactionSpotlightResponseData
   */
  label: string | null
  /**
   *
   * @type {Array<CommunityReactionSpotlightResponseDataItemsInner>}
   * @memberof CommunityReactionSpotlightResponseData
   */
  items: Array<CommunityReactionSpotlightResponseDataItemsInner>
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightResponseData
   */
  nextCursor: string | null
}

/**
 * @export
 */
export const CommunityReactionSpotlightResponseDataLevelEnum = {
  city: 'city',
  region: 'region',
  country: 'country',
  none: 'none',
} as const
export type CommunityReactionSpotlightResponseDataLevelEnum =
  (typeof CommunityReactionSpotlightResponseDataLevelEnum)[keyof typeof CommunityReactionSpotlightResponseDataLevelEnum]

/**
 *
 * @export
 * @interface CommunityReactionSpotlightResponseDataItemsInner
 */
export interface CommunityReactionSpotlightResponseDataItemsInner {
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  title?: string | null
  /**
   *
   * @type {number}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  textRevision?: number
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  altText: string | null
  /**
   * The climate band stamped when the post was published, or null if unclassified.
   * @type {CommunityReactionSpotlightResponseDataItemsInnerClimateBandEnum}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  climateBand: CommunityReactionSpotlightResponseDataItemsInnerClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  createdAt: string
  /**
   *
   * @type {CommunityReactionSpotlightResponseDataItemsInnerStatusEnum}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  status: CommunityReactionSpotlightResponseDataItemsInnerStatusEnum
  /**
   *
   * @type {string}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  challengeId: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  author: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseData}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  reactions?: ApiV1CommunityPostsPostIdReactionPut409ResponseData
  /**
   * One-based position of the post in the ranked snapshot.
   * @type {number}
   * @memberof CommunityReactionSpotlightResponseDataItemsInner
   */
  rank: number
}

/**
 * @export
 */
export const CommunityReactionSpotlightResponseDataItemsInnerClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunityReactionSpotlightResponseDataItemsInnerClimateBandEnum =
  (typeof CommunityReactionSpotlightResponseDataItemsInnerClimateBandEnum)[keyof typeof CommunityReactionSpotlightResponseDataItemsInnerClimateBandEnum]

/**
 * @export
 */
export const CommunityReactionSpotlightResponseDataItemsInnerStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type CommunityReactionSpotlightResponseDataItemsInnerStatusEnum =
  (typeof CommunityReactionSpotlightResponseDataItemsInnerStatusEnum)[keyof typeof CommunityReactionSpotlightResponseDataItemsInnerStatusEnum]

/**
 * An authoritative single-snapshot reaction summary. total must equal the sum of applause, love and inspiration counts. revision persists after removal; generation advances on reactions, visibility and erasure changes.
 * @export
 * @interface CommunityReactionSummary
 */
export interface CommunityReactionSummary {
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseDataCounts}
   * @memberof CommunityReactionSummary
   */
  counts: ApiV1CommunityPostsPostIdReactionPut409ResponseDataCounts
  /**
   *
   * @type {number}
   * @memberof CommunityReactionSummary
   */
  total: number
  /**
   *
   * @type {CommunityReactionSummaryViewerReactionEnum}
   * @memberof CommunityReactionSummary
   */
  viewerReaction: CommunityReactionSummaryViewerReactionEnum | null
  /**
   *
   * @type {number}
   * @memberof CommunityReactionSummary
   */
  revision: number
  /**
   *
   * @type {number}
   * @memberof CommunityReactionSummary
   */
  generation: number
}

/**
 * @export
 */
export const CommunityReactionSummaryViewerReactionEnum = {
  applause: 'applause',
  love: 'love',
  inspiration: 'inspiration',
} as const
export type CommunityReactionSummaryViewerReactionEnum =
  (typeof CommunityReactionSummaryViewerReactionEnum)[keyof typeof CommunityReactionSummaryViewerReactionEnum]

/**
 *
 * @export
 */
export const CommunityReportReason = {
  spam: 'spam',
  harassment: 'harassment',
  inappropriate_content: 'inappropriate_content',
  hate_speech: 'hate_speech',
  violence: 'violence',
  other: 'other',
} as const
export type CommunityReportReason =
  (typeof CommunityReportReason)[keyof typeof CommunityReportReason]

/**
 *
 * @export
 * @interface CommunityRolloutDeniedError
 */
export interface CommunityRolloutDeniedError {
  /**
   *
   * @type {CommunityRolloutDeniedErrorStatusCodeEnum}
   * @memberof CommunityRolloutDeniedError
   */
  statusCode: CommunityRolloutDeniedErrorStatusCodeEnum
  /**
   *
   * @type {CommunityRolloutDeniedErrorCodeEnum}
   * @memberof CommunityRolloutDeniedError
   */
  code: CommunityRolloutDeniedErrorCodeEnum
  /**
   *
   * @type {string}
   * @memberof CommunityRolloutDeniedError
   */
  message: string
}

/**
 * @export
 */
export const CommunityRolloutDeniedErrorStatusCodeEnum = {
  NUMBER_403: 403,
} as const
export type CommunityRolloutDeniedErrorStatusCodeEnum =
  (typeof CommunityRolloutDeniedErrorStatusCodeEnum)[keyof typeof CommunityRolloutDeniedErrorStatusCodeEnum]

/**
 * @export
 */
export const CommunityRolloutDeniedErrorCodeEnum = {
  denied: 'denied',
} as const
export type CommunityRolloutDeniedErrorCodeEnum =
  (typeof CommunityRolloutDeniedErrorCodeEnum)[keyof typeof CommunityRolloutDeniedErrorCodeEnum]

/**
 *
 * @export
 * @interface CommunitySponsoredFeedResponse
 */
export interface CommunitySponsoredFeedResponse {
  /**
   *
   * @type {CommunitySponsoredFeedResponseData}
   * @memberof CommunitySponsoredFeedResponse
   */
  data: CommunitySponsoredFeedResponseData
}
/**
 *
 * @export
 * @interface CommunitySponsoredFeedResponseData
 */
export interface CommunitySponsoredFeedResponseData {
  /**
   *
   * @type {Array<CommunitySponsoredFeedResponseDataItemsInner>}
   * @memberof CommunitySponsoredFeedResponseData
   */
  items: Array<CommunitySponsoredFeedResponseDataItemsInner>
  /**
   *
   * @type {Array<ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner>}
   * @memberof CommunitySponsoredFeedResponseData
   */
  authorStates: Array<ApiV1CommunityFeedGet200ResponseAnyOfDataAuthorStatesInner>
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredFeedResponseData
   */
  nextCursor: string | null
  /**
   *
   * @type {CommunitySponsoredFeedResponseDataModeEnum}
   * @memberof CommunitySponsoredFeedResponseData
   */
  mode: CommunitySponsoredFeedResponseDataModeEnum
  /**
   * The climate band resolved for the viewer, or null if unresolvable.
   * @type {CommunitySponsoredFeedResponseDataViewerBandEnum}
   * @memberof CommunitySponsoredFeedResponseData
   */
  viewerBand: CommunitySponsoredFeedResponseDataViewerBandEnum | null
  /**
   *
   * @type {boolean}
   * @memberof CommunitySponsoredFeedResponseData
   */
  bandResolved: boolean
  /**
   * Why the viewer band could not be resolved, or null when it resolved. Clients render a localized banner from this.
   * @type {CommunitySponsoredFeedResponseDataBandUnresolvedReasonEnum}
   * @memberof CommunitySponsoredFeedResponseData
   */
  bandUnresolvedReason: CommunitySponsoredFeedResponseDataBandUnresolvedReasonEnum | null
  /**
   *
   * @type {CommunitySponsoredFeedResponseDataExperimentVariantEnum}
   * @memberof CommunitySponsoredFeedResponseData
   */
  experimentVariant: CommunitySponsoredFeedResponseDataExperimentVariantEnum
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge}
   * @memberof CommunitySponsoredFeedResponseData
   */
  activeChallenge: ApiV1CommunityFeedGet200ResponseAnyOfDataActiveChallenge | null
}

/**
 * @export
 */
export const CommunitySponsoredFeedResponseDataModeEnum = {
  auto: 'auto',
  all: 'all',
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunitySponsoredFeedResponseDataModeEnum =
  (typeof CommunitySponsoredFeedResponseDataModeEnum)[keyof typeof CommunitySponsoredFeedResponseDataModeEnum]

/**
 * @export
 */
export const CommunitySponsoredFeedResponseDataViewerBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunitySponsoredFeedResponseDataViewerBandEnum =
  (typeof CommunitySponsoredFeedResponseDataViewerBandEnum)[keyof typeof CommunitySponsoredFeedResponseDataViewerBandEnum]

/**
 * @export
 */
export const CommunitySponsoredFeedResponseDataBandUnresolvedReasonEnum = {
  no_location: 'no_location',
  weather_unavailable: 'weather_unavailable',
  weather_stale: 'weather_stale',
  weather_malformed: 'weather_malformed',
  insufficient_usable_days: 'insufficient_usable_days',
} as const
export type CommunitySponsoredFeedResponseDataBandUnresolvedReasonEnum =
  (typeof CommunitySponsoredFeedResponseDataBandUnresolvedReasonEnum)[keyof typeof CommunitySponsoredFeedResponseDataBandUnresolvedReasonEnum]

/**
 * @export
 */
export const CommunitySponsoredFeedResponseDataExperimentVariantEnum = {
  auto: 'auto',
  all: 'all',
} as const
export type CommunitySponsoredFeedResponseDataExperimentVariantEnum =
  (typeof CommunitySponsoredFeedResponseDataExperimentVariantEnum)[keyof typeof CommunitySponsoredFeedResponseDataExperimentVariantEnum]

/**
 *
 * @export
 * @interface CommunitySponsoredFeedResponseDataItemsInner
 */
export interface CommunitySponsoredFeedResponseDataItemsInner {
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  title?: string | null
  /**
   *
   * @type {number}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  textRevision?: number
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  altText: string | null
  /**
   * The climate band stamped when the post was published, or null if unclassified.
   * @type {CommunitySponsoredFeedResponseDataItemsInnerClimateBandEnum}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  climateBand: CommunitySponsoredFeedResponseDataItemsInnerClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  createdAt: string
  /**
   *
   * @type {CommunitySponsoredFeedResponseDataItemsInnerStatusEnum}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  status: CommunitySponsoredFeedResponseDataItemsInnerStatusEnum
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  challengeId: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  author: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseData}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  reactions?: ApiV1CommunityPostsPostIdReactionPut409ResponseData
  /**
   *
   * @type {CommunitySponsoredFeedResponseDataItemsInnerSponsorship}
   * @memberof CommunitySponsoredFeedResponseDataItemsInner
   */
  sponsorship?: CommunitySponsoredFeedResponseDataItemsInnerSponsorship
}

/**
 * @export
 */
export const CommunitySponsoredFeedResponseDataItemsInnerClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunitySponsoredFeedResponseDataItemsInnerClimateBandEnum =
  (typeof CommunitySponsoredFeedResponseDataItemsInnerClimateBandEnum)[keyof typeof CommunitySponsoredFeedResponseDataItemsInnerClimateBandEnum]

/**
 * @export
 */
export const CommunitySponsoredFeedResponseDataItemsInnerStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type CommunitySponsoredFeedResponseDataItemsInnerStatusEnum =
  (typeof CommunitySponsoredFeedResponseDataItemsInnerStatusEnum)[keyof typeof CommunitySponsoredFeedResponseDataItemsInnerStatusEnum]

/**
 * Present only when this post has an eligible sponsorship for this viewer right now. Absent means no CTA.
 * @export
 * @interface CommunitySponsoredFeedResponseDataItemsInnerSponsorship
 */
export interface CommunitySponsoredFeedResponseDataItemsInnerSponsorship {
  /**
   * CommercePartner.slug. Stable, safe to log.
   * @type {string}
   * @memberof CommunitySponsoredFeedResponseDataItemsInnerSponsorship
   */
  partnerId: string
  /**
   * Rendered in the Partnered disclosure and the CTA label.
   * @type {string}
   * @memberof CommunitySponsoredFeedResponseDataItemsInnerSponsorship
   */
  partnerDisplayName: string
  /**
   * Pass back to POST /api/v1/commerce/affiliate/clicks with the post id.
   * @type {string}
   * @memberof CommunitySponsoredFeedResponseDataItemsInnerSponsorship
   */
  offerId: string
  /**
   * Partner-authored, already localized by the catalog row.
   * @type {string}
   * @memberof CommunitySponsoredFeedResponseDataItemsInnerSponsorship
   */
  offerTitle: string
}
/**
 *
 * @export
 * @interface CommunitySponsoredPostResponse
 */
export interface CommunitySponsoredPostResponse {
  /**
   *
   * @type {CommunitySponsoredFeedResponseDataItemsInner}
   * @memberof CommunitySponsoredPostResponse
   */
  data: CommunitySponsoredFeedResponseDataItemsInner
}
/**
 *
 * @export
 * @interface CommunitySponsoredSpotlightResponse
 */
export interface CommunitySponsoredSpotlightResponse {
  /**
   *
   * @type {CommunitySponsoredSpotlightResponseData}
   * @memberof CommunitySponsoredSpotlightResponse
   */
  data: CommunitySponsoredSpotlightResponseData
}
/**
 *
 * @export
 * @interface CommunitySponsoredSpotlightResponseData
 */
export interface CommunitySponsoredSpotlightResponseData {
  /**
   *
   * @type {CommunitySponsoredSpotlightResponseDataLevelEnum}
   * @memberof CommunitySponsoredSpotlightResponseData
   */
  level: CommunitySponsoredSpotlightResponseDataLevelEnum
  /**
   * The viewer's own place name at the ranked level, or null for none. Never derived from authors.
   * @type {string}
   * @memberof CommunitySponsoredSpotlightResponseData
   */
  label: string | null
  /**
   *
   * @type {Array<CommunitySponsoredSpotlightResponseDataItemsInner>}
   * @memberof CommunitySponsoredSpotlightResponseData
   */
  items: Array<CommunitySponsoredSpotlightResponseDataItemsInner>
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredSpotlightResponseData
   */
  nextCursor: string | null
}

/**
 * @export
 */
export const CommunitySponsoredSpotlightResponseDataLevelEnum = {
  city: 'city',
  region: 'region',
  country: 'country',
  none: 'none',
} as const
export type CommunitySponsoredSpotlightResponseDataLevelEnum =
  (typeof CommunitySponsoredSpotlightResponseDataLevelEnum)[keyof typeof CommunitySponsoredSpotlightResponseDataLevelEnum]

/**
 *
 * @export
 * @interface CommunitySponsoredSpotlightResponseDataItemsInner
 */
export interface CommunitySponsoredSpotlightResponseDataItemsInner {
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  title?: string | null
  /**
   *
   * @type {number}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  textRevision?: number
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  altText: string | null
  /**
   * The climate band stamped when the post was published, or null if unclassified.
   * @type {CommunitySponsoredSpotlightResponseDataItemsInnerClimateBandEnum}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  climateBand: CommunitySponsoredSpotlightResponseDataItemsInnerClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  createdAt: string
  /**
   *
   * @type {CommunitySponsoredSpotlightResponseDataItemsInnerStatusEnum}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  status: CommunitySponsoredSpotlightResponseDataItemsInnerStatusEnum
  /**
   *
   * @type {string}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  challengeId: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  author: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseData}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  reactions?: ApiV1CommunityPostsPostIdReactionPut409ResponseData
  /**
   *
   * @type {CommunitySponsoredFeedResponseDataItemsInnerSponsorship}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  sponsorship?: CommunitySponsoredFeedResponseDataItemsInnerSponsorship
  /**
   * One-based position of the post in the ranked snapshot.
   * @type {number}
   * @memberof CommunitySponsoredSpotlightResponseDataItemsInner
   */
  rank: number
}

/**
 * @export
 */
export const CommunitySponsoredSpotlightResponseDataItemsInnerClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunitySponsoredSpotlightResponseDataItemsInnerClimateBandEnum =
  (typeof CommunitySponsoredSpotlightResponseDataItemsInnerClimateBandEnum)[keyof typeof CommunitySponsoredSpotlightResponseDataItemsInnerClimateBandEnum]

/**
 * @export
 */
export const CommunitySponsoredSpotlightResponseDataItemsInnerStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type CommunitySponsoredSpotlightResponseDataItemsInnerStatusEnum =
  (typeof CommunitySponsoredSpotlightResponseDataItemsInnerStatusEnum)[keyof typeof CommunitySponsoredSpotlightResponseDataItemsInnerStatusEnum]

/**
 *
 * @export
 * @interface CommunitySponsorship
 */
export interface CommunitySponsorship {
  /**
   * CommercePartner.slug. Stable, safe to log.
   * @type {string}
   * @memberof CommunitySponsorship
   */
  partnerId: string
  /**
   * Rendered in the Partnered disclosure and the CTA label.
   * @type {string}
   * @memberof CommunitySponsorship
   */
  partnerDisplayName: string
  /**
   * Pass back to POST /api/v1/commerce/affiliate/clicks with the post id.
   * @type {string}
   * @memberof CommunitySponsorship
   */
  offerId: string
  /**
   * Partner-authored, already localized by the catalog row.
   * @type {string}
   * @memberof CommunitySponsorship
   */
  offerTitle: string
}
/**
 *
 * @export
 * @interface CommunitySpotlightItem
 */
export interface CommunitySpotlightItem {
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightItem
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightItem
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightItem
   */
  title?: string | null
  /**
   *
   * @type {number}
   * @memberof CommunitySpotlightItem
   */
  textRevision?: number
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightItem
   */
  altText: string | null
  /**
   * The climate band stamped when the post was published, or null if unclassified.
   * @type {CommunitySpotlightItemClimateBandEnum}
   * @memberof CommunitySpotlightItem
   */
  climateBand: CommunitySpotlightItemClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof CommunitySpotlightItem
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightItem
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightItem
   */
  createdAt: string
  /**
   *
   * @type {CommunitySpotlightItemStatusEnum}
   * @memberof CommunitySpotlightItem
   */
  status: CommunitySpotlightItemStatusEnum
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightItem
   */
  challengeId: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor}
   * @memberof CommunitySpotlightItem
   */
  author: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
  /**
   * One-based position of the post in the ranked snapshot.
   * @type {number}
   * @memberof CommunitySpotlightItem
   */
  rank: number
}

/**
 * @export
 */
export const CommunitySpotlightItemClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunitySpotlightItemClimateBandEnum =
  (typeof CommunitySpotlightItemClimateBandEnum)[keyof typeof CommunitySpotlightItemClimateBandEnum]

/**
 * @export
 */
export const CommunitySpotlightItemStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type CommunitySpotlightItemStatusEnum =
  (typeof CommunitySpotlightItemStatusEnum)[keyof typeof CommunitySpotlightItemStatusEnum]

/**
 *
 * @export
 */
export const CommunitySpotlightLevel = {
  city: 'city',
  region: 'region',
  country: 'country',
  none: 'none',
} as const
export type CommunitySpotlightLevel =
  (typeof CommunitySpotlightLevel)[keyof typeof CommunitySpotlightLevel]

/**
 *
 * @export
 * @interface CommunitySpotlightResponse
 */
export interface CommunitySpotlightResponse {
  /**
   *
   * @type {CommunitySpotlightResponseData}
   * @memberof CommunitySpotlightResponse
   */
  data: CommunitySpotlightResponseData
}
/**
 *
 * @export
 * @interface CommunitySpotlightResponseData
 */
export interface CommunitySpotlightResponseData {
  /**
   *
   * @type {CommunitySpotlightResponseDataLevelEnum}
   * @memberof CommunitySpotlightResponseData
   */
  level: CommunitySpotlightResponseDataLevelEnum
  /**
   * The viewer's own place name at the ranked level, or null for none. Never derived from authors.
   * @type {string}
   * @memberof CommunitySpotlightResponseData
   */
  label: string | null
  /**
   *
   * @type {Array<CommunitySpotlightResponseDataItemsInner>}
   * @memberof CommunitySpotlightResponseData
   */
  items: Array<CommunitySpotlightResponseDataItemsInner>
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightResponseData
   */
  nextCursor: string | null
}

/**
 * @export
 */
export const CommunitySpotlightResponseDataLevelEnum = {
  city: 'city',
  region: 'region',
  country: 'country',
  none: 'none',
} as const
export type CommunitySpotlightResponseDataLevelEnum =
  (typeof CommunitySpotlightResponseDataLevelEnum)[keyof typeof CommunitySpotlightResponseDataLevelEnum]

/**
 *
 * @export
 * @interface CommunitySpotlightResponseDataItemsInner
 */
export interface CommunitySpotlightResponseDataItemsInner {
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  title?: string | null
  /**
   *
   * @type {number}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  textRevision?: number
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  altText: string | null
  /**
   * The climate band stamped when the post was published, or null if unclassified.
   * @type {CommunitySpotlightResponseDataItemsInnerClimateBandEnum}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  climateBand: CommunitySpotlightResponseDataItemsInnerClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  createdAt: string
  /**
   *
   * @type {CommunitySpotlightResponseDataItemsInnerStatusEnum}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  status: CommunitySpotlightResponseDataItemsInnerStatusEnum
  /**
   *
   * @type {string}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  challengeId: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  author: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
  /**
   * One-based position of the post in the ranked snapshot.
   * @type {number}
   * @memberof CommunitySpotlightResponseDataItemsInner
   */
  rank: number
}

/**
 * @export
 */
export const CommunitySpotlightResponseDataItemsInnerClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CommunitySpotlightResponseDataItemsInnerClimateBandEnum =
  (typeof CommunitySpotlightResponseDataItemsInnerClimateBandEnum)[keyof typeof CommunitySpotlightResponseDataItemsInnerClimateBandEnum]

/**
 * @export
 */
export const CommunitySpotlightResponseDataItemsInnerStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type CommunitySpotlightResponseDataItemsInnerStatusEnum =
  (typeof CommunitySpotlightResponseDataItemsInnerStatusEnum)[keyof typeof CommunitySpotlightResponseDataItemsInnerStatusEnum]

/**
 *
 * @export
 * @interface ConflictHttpError
 */
export interface ConflictHttpError {
  /**
   *
   * @type {ConflictHttpErrorStatusCodeEnum}
   * @memberof ConflictHttpError
   */
  statusCode: ConflictHttpErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof ConflictHttpError
   */
  message: string
  /**
   *
   * @type {ConflictHttpErrorErrorEnum}
   * @memberof ConflictHttpError
   */
  error: ConflictHttpErrorErrorEnum
}

/**
 * @export
 */
export const ConflictHttpErrorStatusCodeEnum = {
  NUMBER_409: 409,
} as const
export type ConflictHttpErrorStatusCodeEnum =
  (typeof ConflictHttpErrorStatusCodeEnum)[keyof typeof ConflictHttpErrorStatusCodeEnum]

/**
 * @export
 */
export const ConflictHttpErrorErrorEnum = {
  Conflict: 'Conflict',
} as const
export type ConflictHttpErrorErrorEnum =
  (typeof ConflictHttpErrorErrorEnum)[keyof typeof ConflictHttpErrorErrorEnum]

/**
 * Creates a community challenge. startsAt must fall on a Monday in the given timeZone, and endsAt must be exactly seven days after startsAt. A window that fails either rule is rejected.
 * @export
 * @interface CreateCommunityChallengeInput
 */
export interface CreateCommunityChallengeInput {
  /**
   *
   * @type {string}
   * @memberof CreateCommunityChallengeInput
   */
  slug: string
  /**
   * The climate band this challenge is restricted to, or null if unrestricted.
   * @type {CreateCommunityChallengeInputClimateBandEnum}
   * @memberof CreateCommunityChallengeInput
   */
  climateBand?: CreateCommunityChallengeInputClimateBandEnum | null
  /**
   *
   * @type {string}
   * @memberof CreateCommunityChallengeInput
   */
  startsAt: string
  /**
   *
   * @type {string}
   * @memberof CreateCommunityChallengeInput
   */
  endsAt: string
  /**
   * IANA zone the Monday boundary and the seven-day span are evaluated in.
   * @type {string}
   * @memberof CreateCommunityChallengeInput
   */
  timeZone: string
  /**
   * Localized challenge copy keyed by supported IETF locale tag, for example "en-US". Keys are the tags themselves, hyphenated and case-sensitive. An en-US entry is required as the fallback.
   * @type {{ [key: string]: CommunityChallengeCopyValue; }}
   * @memberof CreateCommunityChallengeInput
   */
  copy: { [key: string]: CommunityChallengeCopyValue }
  /**
   *
   * @type {boolean}
   * @memberof CreateCommunityChallengeInput
   */
  isActive?: boolean
}

/**
 * @export
 */
export const CreateCommunityChallengeInputClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type CreateCommunityChallengeInputClimateBandEnum =
  (typeof CreateCommunityChallengeInputClimateBandEnum)[keyof typeof CreateCommunityChallengeInputClimateBandEnum]

/**
 *
 * @export
 * @interface CreateCommunityCommentInput
 */
export interface CreateCommunityCommentInput {
  /**
   *
   * @type {string}
   * @memberof CreateCommunityCommentInput
   */
  mutationId: string
  /**
   * Single-line valid Unicode. Control characters and line separators are rejected before NFC normalization and trimming.
   * @type {string}
   * @memberof CreateCommunityCommentInput
   */
  body: string
  /**
   *
   * @type {CreateCommunityCommentInputLocaleEnum}
   * @memberof CreateCommunityCommentInput
   */
  locale: CreateCommunityCommentInputLocaleEnum
  /**
   *
   * @type {string}
   * @memberof CreateCommunityCommentInput
   */
  parentId?: string | null
}

/**
 * @export
 */
export const CreateCommunityCommentInputLocaleEnum = {
  en_US: 'en-US',
  en_CA: 'en-CA',
  es_419: 'es-419',
  fr_CA: 'fr-CA',
  fr_FR: 'fr-FR',
  tr_TR: 'tr-TR',
  de_DE: 'de-DE',
  it_IT: 'it-IT',
  pt_BR: 'pt-BR',
  pt_PT: 'pt-PT',
} as const
export type CreateCommunityCommentInputLocaleEnum =
  (typeof CreateCommunityCommentInputLocaleEnum)[keyof typeof CreateCommunityCommentInputLocaleEnum]

/**
 *
 * @export
 * @interface CreateGarmentItemInput
 */
export interface CreateGarmentItemInput {
  /**
   *
   * @type {string}
   * @memberof CreateGarmentItemInput
   */
  garmentId: string
  /**
   *
   * @type {string}
   * @memberof CreateGarmentItemInput
   */
  uploadSessionId: string
  /**
   *
   * @type {boolean}
   * @memberof CreateGarmentItemInput
   */
  hasCropping: boolean
  /**
   *
   * @type {boolean}
   * @memberof CreateGarmentItemInput
   */
  hasBgCleanup: boolean
}
/**
 *
 * @export
 * @interface CreateGarmentItemResponse
 */
export interface CreateGarmentItemResponse {
  /**
   *
   * @type {CreateGarmentItemResponseData}
   * @memberof CreateGarmentItemResponse
   */
  data: CreateGarmentItemResponseData
}
/**
 *
 * @export
 * @interface CreateGarmentItemResponseData
 */
export interface CreateGarmentItemResponseData {
  /**
   *
   * @type {string}
   * @memberof CreateGarmentItemResponseData
   */
  id: string
  /**
   * Open set. New lifecycle states are added as the tagging and moderation pipeline evolves, and this property is intentionally exempt from breaking-change enforcement for enum values. Treat an unrecognized status as pass-through rather than an error, and do not exhaustively switch on it without a default branch.
   * @type {CreateGarmentItemResponseDataStatusEnum}
   * @memberof CreateGarmentItemResponseData
   */
  status: CreateGarmentItemResponseDataStatusEnum
  /**
   *
   * @type {CreateGarmentItemResponseDataCategoryEnum}
   * @memberof CreateGarmentItemResponseData
   */
  category: CreateGarmentItemResponseDataCategoryEnum | null
  /**
   *
   * @type {CreateGarmentItemResponseDataMaterialEnum}
   * @memberof CreateGarmentItemResponseData
   */
  material: CreateGarmentItemResponseDataMaterialEnum | null
  /**
   *
   * @type {CreateGarmentItemResponseDataComfortRangeEnum}
   * @memberof CreateGarmentItemResponseData
   */
  comfortRange: CreateGarmentItemResponseDataComfortRangeEnum | null
  /**
   *
   * @type {string}
   * @memberof CreateGarmentItemResponseData
   */
  tagsConfirmedAt: string | null
  /**
   *
   * @type {number}
   * @memberof CreateGarmentItemResponseData
   */
  fileSizeBytes: number | null
  /**
   * Open set. Supported image formats track what the upload pipeline can decode and may gain values, so this property is intentionally exempt from breaking-change enforcement for enum values. Treat an unrecognized MIME type as pass-through rather than an error.
   * @type {CreateGarmentItemResponseDataMimeTypeEnum}
   * @memberof CreateGarmentItemResponseData
   */
  mimeType: CreateGarmentItemResponseDataMimeTypeEnum | null
  /**
   *
   * @type {CreateGarmentItemResponseDataRetentionStatusEnum}
   * @memberof CreateGarmentItemResponseData
   */
  retentionStatus: CreateGarmentItemResponseDataRetentionStatusEnum
  /**
   *
   * @type {string}
   * @memberof CreateGarmentItemResponseData
   */
  createdAt: string
  /**
   *
   * @type {string}
   * @memberof CreateGarmentItemResponseData
   */
  committedAt: string | null
  /**
   *
   * @type {CreateGarmentItemResponseDataImageAccess}
   * @memberof CreateGarmentItemResponseData
   */
  imageAccess: CreateGarmentItemResponseDataImageAccess | null
}

/**
 * @export
 */
export const CreateGarmentItemResponseDataStatusEnum = {
  pending_upload: 'pending_upload',
  bytes_uploaded: 'bytes_uploaded',
  processing: 'processing',
  awaiting_tags: 'awaiting_tags',
  ready: 'ready',
  failed: 'failed',
} as const
export type CreateGarmentItemResponseDataStatusEnum =
  (typeof CreateGarmentItemResponseDataStatusEnum)[keyof typeof CreateGarmentItemResponseDataStatusEnum]

/**
 * @export
 */
export const CreateGarmentItemResponseDataCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type CreateGarmentItemResponseDataCategoryEnum =
  (typeof CreateGarmentItemResponseDataCategoryEnum)[keyof typeof CreateGarmentItemResponseDataCategoryEnum]

/**
 * @export
 */
export const CreateGarmentItemResponseDataMaterialEnum = {
  cotton: 'cotton',
  wool: 'wool',
  linen: 'linen',
  leather: 'leather',
  denim: 'denim',
  fleece: 'fleece',
  synthetic: 'synthetic',
  down: 'down',
  silk: 'silk',
} as const
export type CreateGarmentItemResponseDataMaterialEnum =
  (typeof CreateGarmentItemResponseDataMaterialEnum)[keyof typeof CreateGarmentItemResponseDataMaterialEnum]

/**
 * @export
 */
export const CreateGarmentItemResponseDataComfortRangeEnum = {
  cold: 'cold',
  cool: 'cool',
  mild: 'mild',
  warm: 'warm',
  hot: 'hot',
} as const
export type CreateGarmentItemResponseDataComfortRangeEnum =
  (typeof CreateGarmentItemResponseDataComfortRangeEnum)[keyof typeof CreateGarmentItemResponseDataComfortRangeEnum]

/**
 * @export
 */
export const CreateGarmentItemResponseDataMimeTypeEnum = {
  image_jpeg: 'image/jpeg',
  image_png: 'image/png',
  image_webp: 'image/webp',
} as const
export type CreateGarmentItemResponseDataMimeTypeEnum =
  (typeof CreateGarmentItemResponseDataMimeTypeEnum)[keyof typeof CreateGarmentItemResponseDataMimeTypeEnum]

/**
 * @export
 */
export const CreateGarmentItemResponseDataRetentionStatusEnum = {
  active: 'active',
  deletion_pending: 'deletion_pending',
  legal_hold: 'legal_hold',
} as const
export type CreateGarmentItemResponseDataRetentionStatusEnum =
  (typeof CreateGarmentItemResponseDataRetentionStatusEnum)[keyof typeof CreateGarmentItemResponseDataRetentionStatusEnum]

/**
 *
 * @export
 * @interface CreateGarmentItemResponseDataImageAccess
 */
export interface CreateGarmentItemResponseDataImageAccess {
  /**
   *
   * @type {string}
   * @memberof CreateGarmentItemResponseDataImageAccess
   */
  url: string
  /**
   *
   * @type {string}
   * @memberof CreateGarmentItemResponseDataImageAccess
   */
  expiresAt: string
  /**
   * Capture recorded background cleanup. Returned only to clients opting in to outfit figure media.
   * @type {CreateGarmentItemResponseDataImageAccessCutoutEnum}
   * @memberof CreateGarmentItemResponseDataImageAccess
   */
  cutout?: CreateGarmentItemResponseDataImageAccessCutoutEnum
}

/**
 * @export
 */
export const CreateGarmentItemResponseDataImageAccessCutoutEnum = {
  true: true,
} as const
export type CreateGarmentItemResponseDataImageAccessCutoutEnum =
  (typeof CreateGarmentItemResponseDataImageAccessCutoutEnum)[keyof typeof CreateGarmentItemResponseDataImageAccessCutoutEnum]

/**
 *
 * @export
 * @interface CreateGarmentUploadUrlInput
 */
export interface CreateGarmentUploadUrlInput {
  /**
   *
   * @type {number}
   * @memberof CreateGarmentUploadUrlInput
   */
  fileSizeBytes: number
  /**
   *
   * @type {CreateGarmentUploadUrlInputMimeTypeEnum}
   * @memberof CreateGarmentUploadUrlInput
   */
  mimeType: CreateGarmentUploadUrlInputMimeTypeEnum
  /**
   *
   * @type {string}
   * @memberof CreateGarmentUploadUrlInput
   */
  sha256: string
  /**
   *
   * @type {number}
   * @memberof CreateGarmentUploadUrlInput
   */
  widthPx: number
  /**
   *
   * @type {number}
   * @memberof CreateGarmentUploadUrlInput
   */
  heightPx: number
}

/**
 * @export
 */
export const CreateGarmentUploadUrlInputMimeTypeEnum = {
  image_jpeg: 'image/jpeg',
  image_png: 'image/png',
  image_webp: 'image/webp',
} as const
export type CreateGarmentUploadUrlInputMimeTypeEnum =
  (typeof CreateGarmentUploadUrlInputMimeTypeEnum)[keyof typeof CreateGarmentUploadUrlInputMimeTypeEnum]

/**
 *
 * @export
 * @interface CreateGarmentUploadUrlResponse
 */
export interface CreateGarmentUploadUrlResponse {
  /**
   *
   * @type {CreateGarmentUploadUrlResponseData}
   * @memberof CreateGarmentUploadUrlResponse
   */
  data: CreateGarmentUploadUrlResponseData
}
/**
 *
 * @export
 * @interface CreateGarmentUploadUrlResponseData
 */
export interface CreateGarmentUploadUrlResponseData {
  /**
   *
   * @type {string}
   * @memberof CreateGarmentUploadUrlResponseData
   */
  garmentId: string
  /**
   *
   * @type {string}
   * @memberof CreateGarmentUploadUrlResponseData
   */
  uploadSessionId: string
  /**
   *
   * @type {string}
   * @memberof CreateGarmentUploadUrlResponseData
   */
  uploadUrl: string
  /**
   *
   * @type {string}
   * @memberof CreateGarmentUploadUrlResponseData
   */
  uploadToken: string
  /**
   *
   * @type {CreateGarmentUploadUrlResponseDataRequiredHeaders}
   * @memberof CreateGarmentUploadUrlResponseData
   */
  requiredHeaders: CreateGarmentUploadUrlResponseDataRequiredHeaders
  /**
   *
   * @type {string}
   * @memberof CreateGarmentUploadUrlResponseData
   */
  expiresAt: string
}
/**
 *
 * @export
 * @interface CreateGarmentUploadUrlResponseDataRequiredHeaders
 */
export interface CreateGarmentUploadUrlResponseDataRequiredHeaders {
  /**
   *
   * @type {string}
   * @memberof CreateGarmentUploadUrlResponseDataRequiredHeaders
   */
  contentType: string
}
/**
 *
 * @export
 * @interface CreateOutfitCapsuleInput
 */
export interface CreateOutfitCapsuleInput {
  /**
   * Trimmed and NFC-normalized before validation, then bounded to 1-60 extended grapheme clusters (user-perceived characters), not UTF-16 code units. A JSON Schema maxLength cannot express this: an emoji with a skin-tone modifier counts as one here and as four code units there. null bytes are rejected because PostgreSQL text cannot store them.
   * @type {string}
   * @memberof CreateOutfitCapsuleInput
   */
  name: string
  /**
   * Trimmed and NFC-normalized before validation, then bounded to 0-280 extended grapheme clusters (user-perceived characters), not UTF-16 code units. A JSON Schema maxLength cannot express this: an emoji with a skin-tone modifier counts as one here and as four code units there. null bytes are rejected because PostgreSQL text cannot store them.
   * @type {string}
   * @memberof CreateOutfitCapsuleInput
   */
  description?: string | null
  /**
   *
   * @type {Array<CreateOutfitCapsuleInputOccasionsEnum>}
   * @memberof CreateOutfitCapsuleInput
   */
  occasions: Array<CreateOutfitCapsuleInputOccasionsEnum>
  /**
   * Collection invariant enforced at runtime and NOT expressible in this schema: garmentIds must contain no duplicates. JSON Schema uniqueItems would express this for a plain string array, but it is not emitted here, so the rule is only visible in this description and in the 400 returned when it is violated.
   * @type {Array<string>}
   * @memberof CreateOutfitCapsuleInput
   */
  garmentIds: Array<string>
  /**
   *
   * @type {boolean}
   * @memberof CreateOutfitCapsuleInput
   */
  isFavorite?: boolean
}

/**
 * @export
 */
export const CreateOutfitCapsuleInputOccasionsEnum = {
  work: 'work',
  casual: 'casual',
  formal: 'formal',
  sport: 'sport',
  travel: 'travel',
  evening: 'evening',
  outdoor: 'outdoor',
  home: 'home',
} as const
export type CreateOutfitCapsuleInputOccasionsEnum =
  (typeof CreateOutfitCapsuleInputOccasionsEnum)[keyof typeof CreateOutfitCapsuleInputOccasionsEnum]

/**
 *
 * @export
 * @interface CreatePaletteSelfieUploadUrlInput
 */
export interface CreatePaletteSelfieUploadUrlInput {
  /**
   *
   * @type {number}
   * @memberof CreatePaletteSelfieUploadUrlInput
   */
  fileSizeBytes: number
  /**
   *
   * @type {CreatePaletteSelfieUploadUrlInputMimeTypeEnum}
   * @memberof CreatePaletteSelfieUploadUrlInput
   */
  mimeType: CreatePaletteSelfieUploadUrlInputMimeTypeEnum
  /**
   *
   * @type {string}
   * @memberof CreatePaletteSelfieUploadUrlInput
   */
  sha256: string
  /**
   *
   * @type {number}
   * @memberof CreatePaletteSelfieUploadUrlInput
   */
  widthPx: number
  /**
   *
   * @type {number}
   * @memberof CreatePaletteSelfieUploadUrlInput
   */
  heightPx: number
}

/**
 * @export
 */
export const CreatePaletteSelfieUploadUrlInputMimeTypeEnum = {
  image_jpeg: 'image/jpeg',
  image_png: 'image/png',
  image_webp: 'image/webp',
} as const
export type CreatePaletteSelfieUploadUrlInputMimeTypeEnum =
  (typeof CreatePaletteSelfieUploadUrlInputMimeTypeEnum)[keyof typeof CreatePaletteSelfieUploadUrlInputMimeTypeEnum]

/**
 *
 * @export
 * @interface CreatePaletteSelfieUploadUrlResponse
 */
export interface CreatePaletteSelfieUploadUrlResponse {
  /**
   *
   * @type {CreateSilhouetteUploadUrlResponseData}
   * @memberof CreatePaletteSelfieUploadUrlResponse
   */
  data: CreateSilhouetteUploadUrlResponseData
}
/**
 *
 * @export
 * @interface CreateSavedLocationFromSearchInput
 */
export interface CreateSavedLocationFromSearchInput {
  /**
   *
   * @type {string}
   * @memberof CreateSavedLocationFromSearchInput
   */
  candidateToken: string
  /**
   *
   * @type {string}
   * @memberof CreateSavedLocationFromSearchInput
   */
  label: string
}
/**
 *
 * @export
 * @interface CreateSavedLocationFromSearchResponse
 */
export interface CreateSavedLocationFromSearchResponse {
  /**
   *
   * @type {ListSavedLocationsResponseDataInner}
   * @memberof CreateSavedLocationFromSearchResponse
   */
  data: ListSavedLocationsResponseDataInner
}
/**
 *
 * @export
 * @interface CreateSavedLocationInput
 */
export interface CreateSavedLocationInput {
  /**
   *
   * @type {string}
   * @memberof CreateSavedLocationInput
   */
  label: string
  /**
   *
   * @type {string}
   * @memberof CreateSavedLocationInput
   */
  locationKey: string
  /**
   *
   * @type {number}
   * @memberof CreateSavedLocationInput
   */
  latitude: number
  /**
   *
   * @type {number}
   * @memberof CreateSavedLocationInput
   */
  longitude: number
  /**
   *
   * @type {string}
   * @memberof CreateSavedLocationInput
   */
  timezone: string
  /**
   *
   * @type {string}
   * @memberof CreateSavedLocationInput
   */
  city?: string
  /**
   *
   * @type {string}
   * @memberof CreateSavedLocationInput
   */
  region?: string
  /**
   *
   * @type {string}
   * @memberof CreateSavedLocationInput
   */
  country?: string
}
/**
 *
 * @export
 * @interface CreateSavedLocationResponse
 */
export interface CreateSavedLocationResponse {
  /**
   *
   * @type {ListSavedLocationsResponseDataInner}
   * @memberof CreateSavedLocationResponse
   */
  data: ListSavedLocationsResponseDataInner
}
/**
 * Composition slotIndex values must be unique and sequential starting from 0. style_piece requires anchorGarmentId and a matching anchorSnapshot. home_sample uses catalog slots. today requires wornOn and a dated lookId.
 * @export
 * @interface CreateSavedLookInput
 */
export interface CreateSavedLookInput {
  /**
   *
   * @type {CreateSavedLookInputSourceEnum}
   * @memberof CreateSavedLookInput
   */
  source: CreateSavedLookInputSourceEnum
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInput
   */
  lookId: string
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInput
   */
  weather: string
  /**
   * Today date in the forecast timezone.
   * @type {string}
   * @memberof CreateSavedLookInput
   */
  wornOn?: string
  /**
   * Trimmed and NFC-normalized title bounded to 80 extended grapheme clusters; blank strings normalize to null.
   * @type {string}
   * @memberof CreateSavedLookInput
   */
  title?: string | null
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInput
   */
  anchorGarmentId?: string | null
  /**
   *
   * @type {CreateSavedLookInputAnchorSnapshot}
   * @memberof CreateSavedLookInput
   */
  anchorSnapshot?: CreateSavedLookInputAnchorSnapshot | null
  /**
   *
   * @type {Array<CreateSavedLookInputCompositionInner>}
   * @memberof CreateSavedLookInput
   */
  composition: Array<CreateSavedLookInputCompositionInner>
  /**
   *
   * @type {CreateSavedLookInputSwaps}
   * @memberof CreateSavedLookInput
   */
  swaps?: CreateSavedLookInputSwaps
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInput
   */
  collection?: string | null
  /**
   *
   * @type {CreateSavedLookInputComfort}
   * @memberof CreateSavedLookInput
   */
  comfort?: CreateSavedLookInputComfort | null
}

/**
 * @export
 */
export const CreateSavedLookInputSourceEnum = {
  style_piece: 'style_piece',
  home_sample: 'home_sample',
  today: 'today',
} as const
export type CreateSavedLookInputSourceEnum =
  (typeof CreateSavedLookInputSourceEnum)[keyof typeof CreateSavedLookInputSourceEnum]

/**
 *
 * @export
 * @interface CreateSavedLookInputAnchorSnapshot
 */
export interface CreateSavedLookInputAnchorSnapshot {
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInputAnchorSnapshot
   */
  garmentId: string
  /**
   *
   * @type {CreateSavedLookInputAnchorSnapshotCategoryEnum}
   * @memberof CreateSavedLookInputAnchorSnapshot
   */
  category: CreateSavedLookInputAnchorSnapshotCategoryEnum
  /**
   *
   * @type {CreateSavedLookInputAnchorSnapshotComfortRangeEnum}
   * @memberof CreateSavedLookInputAnchorSnapshot
   */
  comfortRange: CreateSavedLookInputAnchorSnapshotComfortRangeEnum
}

/**
 * @export
 */
export const CreateSavedLookInputAnchorSnapshotCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type CreateSavedLookInputAnchorSnapshotCategoryEnum =
  (typeof CreateSavedLookInputAnchorSnapshotCategoryEnum)[keyof typeof CreateSavedLookInputAnchorSnapshotCategoryEnum]

/**
 * @export
 */
export const CreateSavedLookInputAnchorSnapshotComfortRangeEnum = {
  cold: 'cold',
  cool: 'cool',
  mild: 'mild',
  warm: 'warm',
  hot: 'hot',
} as const
export type CreateSavedLookInputAnchorSnapshotComfortRangeEnum =
  (typeof CreateSavedLookInputAnchorSnapshotComfortRangeEnum)[keyof typeof CreateSavedLookInputAnchorSnapshotComfortRangeEnum]

/**
 *
 * @export
 * @interface CreateSavedLookInputComfort
 */
export interface CreateSavedLookInputComfort {
  /**
   *
   * @type {CreateSavedLookInputComfortRunsColdWarmEnum}
   * @memberof CreateSavedLookInputComfort
   */
  runsColdWarm: CreateSavedLookInputComfortRunsColdWarmEnum
  /**
   *
   * @type {CreateSavedLookInputComfortWindToleranceEnum}
   * @memberof CreateSavedLookInputComfort
   */
  windTolerance: CreateSavedLookInputComfortWindToleranceEnum
  /**
   *
   * @type {CreateSavedLookInputComfortPrecipPreparednessEnum}
   * @memberof CreateSavedLookInputComfort
   */
  precipPreparedness: CreateSavedLookInputComfortPrecipPreparednessEnum
}

/**
 * @export
 */
export const CreateSavedLookInputComfortRunsColdWarmEnum = {
  cold: 'cold',
  neutral: 'neutral',
  warm: 'warm',
} as const
export type CreateSavedLookInputComfortRunsColdWarmEnum =
  (typeof CreateSavedLookInputComfortRunsColdWarmEnum)[keyof typeof CreateSavedLookInputComfortRunsColdWarmEnum]

/**
 * @export
 */
export const CreateSavedLookInputComfortWindToleranceEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type CreateSavedLookInputComfortWindToleranceEnum =
  (typeof CreateSavedLookInputComfortWindToleranceEnum)[keyof typeof CreateSavedLookInputComfortWindToleranceEnum]

/**
 * @export
 */
export const CreateSavedLookInputComfortPrecipPreparednessEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type CreateSavedLookInputComfortPrecipPreparednessEnum =
  (typeof CreateSavedLookInputComfortPrecipPreparednessEnum)[keyof typeof CreateSavedLookInputComfortPrecipPreparednessEnum]

/**
 *
 * @export
 * @interface CreateSavedLookInputCompositionInner
 */
export interface CreateSavedLookInputCompositionInner {
  /**
   *
   * @type {number}
   * @memberof CreateSavedLookInputCompositionInner
   */
  slotIndex: number
  /**
   *
   * @type {CreateSavedLookInputCompositionInnerCategoryEnum}
   * @memberof CreateSavedLookInputCompositionInner
   */
  category: CreateSavedLookInputCompositionInnerCategoryEnum
  /**
   *
   * @type {CreateSavedLookInputCompositionInnerKindEnum}
   * @memberof CreateSavedLookInputCompositionInner
   */
  kind: CreateSavedLookInputCompositionInnerKindEnum
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInputCompositionInner
   */
  itemId: string
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInputCompositionInner
   */
  label?: string | null
}

/**
 * @export
 */
export const CreateSavedLookInputCompositionInnerCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type CreateSavedLookInputCompositionInnerCategoryEnum =
  (typeof CreateSavedLookInputCompositionInnerCategoryEnum)[keyof typeof CreateSavedLookInputCompositionInnerCategoryEnum]

/**
 * @export
 */
export const CreateSavedLookInputCompositionInnerKindEnum = {
  garment: 'garment',
  catalog: 'catalog',
} as const
export type CreateSavedLookInputCompositionInnerKindEnum =
  (typeof CreateSavedLookInputCompositionInnerKindEnum)[keyof typeof CreateSavedLookInputCompositionInnerKindEnum]

/**
 *
 * @export
 * @interface CreateSavedLookInputSwaps
 */
export interface CreateSavedLookInputSwaps {
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInputSwaps
   */
  top?: string
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInputSwaps
   */
  bottom?: string
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInputSwaps
   */
  outerwear?: string
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInputSwaps
   */
  dress?: string
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInputSwaps
   */
  shoes?: string
  /**
   *
   * @type {string}
   * @memberof CreateSavedLookInputSwaps
   */
  accessory?: string
}
/**
 *
 * @export
 * @interface CreateSilhouetteUploadUrlInput
 */
export interface CreateSilhouetteUploadUrlInput {
  /**
   *
   * @type {number}
   * @memberof CreateSilhouetteUploadUrlInput
   */
  fileSizeBytes: number
  /**
   *
   * @type {CreateSilhouetteUploadUrlInputMimeTypeEnum}
   * @memberof CreateSilhouetteUploadUrlInput
   */
  mimeType: CreateSilhouetteUploadUrlInputMimeTypeEnum
  /**
   *
   * @type {string}
   * @memberof CreateSilhouetteUploadUrlInput
   */
  sha256: string
  /**
   *
   * @type {number}
   * @memberof CreateSilhouetteUploadUrlInput
   */
  widthPx: number
  /**
   *
   * @type {number}
   * @memberof CreateSilhouetteUploadUrlInput
   */
  heightPx: number
}

/**
 * @export
 */
export const CreateSilhouetteUploadUrlInputMimeTypeEnum = {
  image_jpeg: 'image/jpeg',
  image_png: 'image/png',
  image_webp: 'image/webp',
} as const
export type CreateSilhouetteUploadUrlInputMimeTypeEnum =
  (typeof CreateSilhouetteUploadUrlInputMimeTypeEnum)[keyof typeof CreateSilhouetteUploadUrlInputMimeTypeEnum]

/**
 *
 * @export
 * @interface CreateSilhouetteUploadUrlResponse
 */
export interface CreateSilhouetteUploadUrlResponse {
  /**
   *
   * @type {CreateSilhouetteUploadUrlResponseData}
   * @memberof CreateSilhouetteUploadUrlResponse
   */
  data: CreateSilhouetteUploadUrlResponseData
}
/**
 *
 * @export
 * @interface CreateSilhouetteUploadUrlResponseData
 */
export interface CreateSilhouetteUploadUrlResponseData {
  /**
   *
   * @type {string}
   * @memberof CreateSilhouetteUploadUrlResponseData
   */
  uploadSessionId: string
  /**
   *
   * @type {string}
   * @memberof CreateSilhouetteUploadUrlResponseData
   */
  uploadUrl: string
  /**
   *
   * @type {string}
   * @memberof CreateSilhouetteUploadUrlResponseData
   */
  uploadToken: string
  /**
   *
   * @type {CreateGarmentUploadUrlResponseDataRequiredHeaders}
   * @memberof CreateSilhouetteUploadUrlResponseData
   */
  requiredHeaders: CreateGarmentUploadUrlResponseDataRequiredHeaders
  /**
   *
   * @type {string}
   * @memberof CreateSilhouetteUploadUrlResponseData
   */
  expiresAt: string
}
/**
 * The start and end form an inclusive span of 1 to 14 destination-local dates. The end is on or after the start.
 * @export
 * @interface CreateTripInput
 */
export interface CreateTripInput {
  /**
   *
   * @type {string}
   * @memberof CreateTripInput
   */
  locationId: string
  /**
   * Destination-local calendar date in YYYY-MM-DD format, with year 0001 through 9999.
   * @type {string}
   * @memberof CreateTripInput
   */
  startDate: string
  /**
   * Destination-local calendar date in YYYY-MM-DD format, with year 0001 through 9999.
   * @type {string}
   * @memberof CreateTripInput
   */
  endDate: string
}
/**
 *
 * @export
 * @interface DeletePaletteAdvisorResponse
 */
export interface DeletePaletteAdvisorResponse {
  /**
   *
   * @type {PaletteAdvisorProfileResponseData}
   * @memberof DeletePaletteAdvisorResponse
   */
  data: PaletteAdvisorProfileResponseData
}
/**
 *
 * @export
 * @interface DeleteSavedLocationResponse
 */
export interface DeleteSavedLocationResponse {
  /**
   *
   * @type {DeleteSavedLocationResponseData}
   * @memberof DeleteSavedLocationResponse
   */
  data: DeleteSavedLocationResponseData
}
/**
 *
 * @export
 * @interface DeleteSavedLocationResponseData
 */
export interface DeleteSavedLocationResponseData {
  /**
   *
   * @type {DeleteSavedLocationResponseDataDeletedEnum}
   * @memberof DeleteSavedLocationResponseData
   */
  deleted: DeleteSavedLocationResponseDataDeletedEnum
}

/**
 * @export
 */
export const DeleteSavedLocationResponseDataDeletedEnum = {
  true: true,
} as const
export type DeleteSavedLocationResponseDataDeletedEnum =
  (typeof DeleteSavedLocationResponseDataDeletedEnum)[keyof typeof DeleteSavedLocationResponseDataDeletedEnum]

/**
 *
 * @export
 * @interface DescribeCommunityDraftInput
 */
export interface DescribeCommunityDraftInput {
  /**
   *
   * @type {string}
   * @memberof DescribeCommunityDraftInput
   */
  postId: string
  /**
   *
   * @type {string}
   * @memberof DescribeCommunityDraftInput
   */
  uploadSessionId: string
}
/**
 *
 * @export
 * @interface DescribeCommunityDraftResponse
 */
export interface DescribeCommunityDraftResponse {
  /**
   *
   * @type {DescribeCommunityDraftResponseData}
   * @memberof DescribeCommunityDraftResponse
   */
  data: DescribeCommunityDraftResponseData
}
/**
 *
 * @export
 * @interface DescribeCommunityDraftResponseData
 */
export interface DescribeCommunityDraftResponseData {
  /**
   * A nonblank, single-line description. Control characters, Unicode line and paragraph separators, and links and email addresses matching the Community caption rules are disallowed.
   * @type {string}
   * @memberof DescribeCommunityDraftResponseData
   */
  caption: string
}
/**
 *
 * @export
 * @interface EditCommunityPostText200Response
 */
export interface EditCommunityPostText200Response {
  /**
   *
   * @type {EditCommunityPostText200ResponseData}
   * @memberof EditCommunityPostText200Response
   */
  data: EditCommunityPostText200ResponseData
}
/**
 *
 * @export
 * @interface EditCommunityPostText200ResponseData
 */
export interface EditCommunityPostText200ResponseData {
  /**
   *
   * @type {string}
   * @memberof EditCommunityPostText200ResponseData
   */
  title: string | null
  /**
   *
   * @type {string}
   * @memberof EditCommunityPostText200ResponseData
   */
  caption: string | null
  /**
   *
   * @type {number}
   * @memberof EditCommunityPostText200ResponseData
   */
  textRevision: number
}
/**
 *
 * @export
 * @interface EditCommunityPostTextRequest
 */
export interface EditCommunityPostTextRequest {
  /**
   *
   * @type {number}
   * @memberof EditCommunityPostTextRequest
   */
  baseRevision: number
  /**
   * An outfit title. Web links and email addresses are disallowed.
   * @type {string}
   * @memberof EditCommunityPostTextRequest
   */
  title: string | null
  /**
   * Caption of at most 280 characters. Applies a best-effort denylist. Anything carrying an http://, https:// or www. prefix is refused whatever its TLD, and so is anything matching a generic email pattern, again whatever its TLD. The fixed TLD list (com, org, net, io, co, app, dev, ai, me, tv, info, biz, uk, ca, de, fr, tr) governs only bare domain-like values carrying no such prefix, so a bare domain outside that list (example.xyz) passes unblocked. Ordinary prose that merely contains a listed TLD as a substring is refused even when it is not actually a URL or email. Nothing downstream re-checks this field, so it should not be treated as a complete boundary control.
   * @type {string}
   * @memberof EditCommunityPostTextRequest
   */
  caption: string | null
}
/**
 *
 * @export
 * @interface EmbeddedCommunityChallenge
 */
export interface EmbeddedCommunityChallenge {
  /**
   *
   * @type {string}
   * @memberof EmbeddedCommunityChallenge
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof EmbeddedCommunityChallenge
   */
  slug: string
  /**
   * The climate band this challenge is restricted to, or null if unrestricted.
   * @type {EmbeddedCommunityChallengeClimateBandEnum}
   * @memberof EmbeddedCommunityChallenge
   */
  climateBand: EmbeddedCommunityChallengeClimateBandEnum | null
  /**
   *
   * @type {string}
   * @memberof EmbeddedCommunityChallenge
   */
  title: string
  /**
   *
   * @type {string}
   * @memberof EmbeddedCommunityChallenge
   */
  body: string
  /**
   *
   * @type {string}
   * @memberof EmbeddedCommunityChallenge
   */
  startsAt: string
  /**
   *
   * @type {string}
   * @memberof EmbeddedCommunityChallenge
   */
  endsAt: string
  /**
   *
   * @type {string}
   * @memberof EmbeddedCommunityChallenge
   */
  timeZone: string
}

/**
 * @export
 */
export const EmbeddedCommunityChallengeClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type EmbeddedCommunityChallengeClimateBandEnum =
  (typeof EmbeddedCommunityChallengeClimateBandEnum)[keyof typeof EmbeddedCommunityChallengeClimateBandEnum]

/**
 *
 * @export
 */
export const EntitlementStore = {
  app_store: 'app_store',
  play_store: 'play_store',
  stripe: 'stripe',
  promotional: 'promotional',
  test_store: 'test_store',
} as const
export type EntitlementStore = (typeof EntitlementStore)[keyof typeof EntitlementStore]

/**
 *
 * @export
 * @interface EventsPollInvalidSinceResponse
 */
export interface EventsPollInvalidSinceResponse {
  /**
   *
   * @type {Array<PolledEvent>}
   * @memberof EventsPollInvalidSinceResponse
   */
  events: Array<PolledEvent>
  /**
   *
   * @type {null}
   * @memberof EventsPollInvalidSinceResponse
   */
  nextSince: null
  /**
   *
   * @type {string}
   * @memberof EventsPollInvalidSinceResponse
   */
  error: string
}
/**
 *
 * @export
 * @interface EventsPollQuery
 */
export interface EventsPollQuery {
  /**
   * Fetch only events created after this ISO timestamp.
   * @type {string}
   * @memberof EventsPollQuery
   */
  since?: string
}
/**
 *
 * @export
 * @interface EventsPollResponse
 */
export interface EventsPollResponse {
  /**
   *
   * @type {Array<PolledEvent>}
   * @memberof EventsPollResponse
   */
  events: Array<PolledEvent>
  /**
   *
   * @type {string}
   * @memberof EventsPollResponse
   */
  nextSince: string | null
}
/**
 *
 * @export
 * @interface EventsPollResult
 */
export interface EventsPollResult {
  /**
   *
   * @type {Array<PolledEvent>}
   * @memberof EventsPollResult
   */
  events: Array<PolledEvent>
  /**
   *
   * @type {null}
   * @memberof EventsPollResult
   */
  nextSince: null
  /**
   *
   * @type {string}
   * @memberof EventsPollResult
   */
  error: string
}
/**
 *
 * @export
 * @interface ExportModerationEvidence200Response
 */
export interface ExportModerationEvidence200Response {
  /**
   *
   * @type {ExportModerationEvidence200ResponseSchemaVersionEnum}
   * @memberof ExportModerationEvidence200Response
   */
  schemaVersion: ExportModerationEvidence200ResponseSchemaVersionEnum
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200Response
   */
  exportId: string
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200Response
   */
  generatedAt: string
  /**
   *
   * @type {ExportModerationEvidence200ResponseScope}
   * @memberof ExportModerationEvidence200Response
   */
  scope: ExportModerationEvidence200ResponseScope
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200Response
   */
  sha256: string
  /**
   *
   * @type {ExportModerationEvidence200ResponseCounts}
   * @memberof ExportModerationEvidence200Response
   */
  counts: ExportModerationEvidence200ResponseCounts
  /**
   *
   * @type {Array<ExportModerationEvidence200ResponseDecisionsInner>}
   * @memberof ExportModerationEvidence200Response
   */
  decisions: Array<ExportModerationEvidence200ResponseDecisionsInner>
  /**
   *
   * @type {Array<ExportModerationEvidence200ResponseReportsInner>}
   * @memberof ExportModerationEvidence200Response
   */
  reports: Array<ExportModerationEvidence200ResponseReportsInner>
  /**
   *
   * @type {Array<ExportModerationEvidence200ResponseAuditEventsInner>}
   * @memberof ExportModerationEvidence200Response
   */
  auditEvents: Array<ExportModerationEvidence200ResponseAuditEventsInner>
  /**
   *
   * @type {Array<ExportModerationEvidence200ResponseAlertsInner>}
   * @memberof ExportModerationEvidence200Response
   */
  alerts: Array<ExportModerationEvidence200ResponseAlertsInner>
}

/**
 * @export
 */
export const ExportModerationEvidence200ResponseSchemaVersionEnum = {
  NUMBER_1: 1,
} as const
export type ExportModerationEvidence200ResponseSchemaVersionEnum =
  (typeof ExportModerationEvidence200ResponseSchemaVersionEnum)[keyof typeof ExportModerationEvidence200ResponseSchemaVersionEnum]

/**
 *
 * @export
 * @interface ExportModerationEvidence200ResponseAlertsInner
 */
export interface ExportModerationEvidence200ResponseAlertsInner {
  /**
   *
   * @type {ExportModerationEvidence200ResponseAlertsInnerKindEnum}
   * @memberof ExportModerationEvidence200ResponseAlertsInner
   */
  kind: ExportModerationEvidence200ResponseAlertsInnerKindEnum
  /**
   *
   * @type {ExportModerationEvidence200ResponseAlertsInnerDeliveryEnum}
   * @memberof ExportModerationEvidence200ResponseAlertsInner
   */
  delivery: ExportModerationEvidence200ResponseAlertsInnerDeliveryEnum
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseAlertsInner
   */
  slaDueAt: string
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseAlertsInner
   */
  detectedAt: string
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseAlertsInner
   */
  deliveredAt: string | null
}

/**
 * @export
 */
export const ExportModerationEvidence200ResponseAlertsInnerKindEnum = {
  at_risk: 'at_risk',
  breached: 'breached',
  escalated: 'escalated',
} as const
export type ExportModerationEvidence200ResponseAlertsInnerKindEnum =
  (typeof ExportModerationEvidence200ResponseAlertsInnerKindEnum)[keyof typeof ExportModerationEvidence200ResponseAlertsInnerKindEnum]

/**
 * @export
 */
export const ExportModerationEvidence200ResponseAlertsInnerDeliveryEnum = {
  pending: 'pending',
  delivered: 'delivered',
  console_only: 'console_only',
  superseded: 'superseded',
} as const
export type ExportModerationEvidence200ResponseAlertsInnerDeliveryEnum =
  (typeof ExportModerationEvidence200ResponseAlertsInnerDeliveryEnum)[keyof typeof ExportModerationEvidence200ResponseAlertsInnerDeliveryEnum]

/**
 *
 * @export
 * @interface ExportModerationEvidence200ResponseAuditEventsInner
 */
export interface ExportModerationEvidence200ResponseAuditEventsInner {
  /**
   *
   * @type {ExportModerationEvidence200ResponseAuditEventsInnerEventTypeEnum}
   * @memberof ExportModerationEvidence200ResponseAuditEventsInner
   */
  eventType: ExportModerationEvidence200ResponseAuditEventsInnerEventTypeEnum
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseAuditEventsInner
   */
  occurredAt: string
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseAuditEventsInner
   */
  actorId: string | null
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseAuditEventsInner
   */
  role: string | null
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseAuditEventsInner
   */
  action: string | null
}

/**
 * @export
 */
export const ExportModerationEvidence200ResponseAuditEventsInnerEventTypeEnum = {
  moderation_decision_applied: 'moderation_decision_applied',
  moderation_appeal_recorded: 'moderation_appeal_recorded',
  moderation_case_viewed: 'moderation_case_viewed',
} as const
export type ExportModerationEvidence200ResponseAuditEventsInnerEventTypeEnum =
  (typeof ExportModerationEvidence200ResponseAuditEventsInnerEventTypeEnum)[keyof typeof ExportModerationEvidence200ResponseAuditEventsInnerEventTypeEnum]

/**
 *
 * @export
 * @interface ExportModerationEvidence200ResponseCounts
 */
export interface ExportModerationEvidence200ResponseCounts {
  /**
   *
   * @type {number}
   * @memberof ExportModerationEvidence200ResponseCounts
   */
  decisions: number
  /**
   *
   * @type {number}
   * @memberof ExportModerationEvidence200ResponseCounts
   */
  reports: number
  /**
   *
   * @type {number}
   * @memberof ExportModerationEvidence200ResponseCounts
   */
  auditEvents: number
  /**
   *
   * @type {number}
   * @memberof ExportModerationEvidence200ResponseCounts
   */
  alerts: number
  /**
   *
   * @type {number}
   * @memberof ExportModerationEvidence200ResponseCounts
   */
  withheldForConflict: number
}
/**
 *
 * @export
 * @interface ExportModerationEvidence200ResponseDecisionsInner
 */
export interface ExportModerationEvidence200ResponseDecisionsInner {
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  decisionId: string
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  caseId: string
  /**
   *
   * @type {number}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  sequence: number
  /**
   *
   * @type {ExportModerationEvidence200ResponseDecisionsInnerSourceEnum}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  source: ExportModerationEvidence200ResponseDecisionsInnerSourceEnum
  /**
   *
   * @type {ExportModerationEvidence200ResponseDecisionsInnerActionEnum}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  action: ExportModerationEvidence200ResponseDecisionsInnerActionEnum
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  reason: string | null
  /**
   *
   * @type {boolean}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  reasonRemoved: boolean
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  moderatorId: string | null
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  moderatorRole: string
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  subjectAlias: string | null
  /**
   *
   * @type {boolean}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  isTerminal: boolean
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  decidedAt: string
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseDecisionsInner
   */
  anonymizedAt: string | null
}

/**
 * @export
 */
export const ExportModerationEvidence200ResponseDecisionsInnerSourceEnum = {
  post: 'post',
  comment: 'comment',
} as const
export type ExportModerationEvidence200ResponseDecisionsInnerSourceEnum =
  (typeof ExportModerationEvidence200ResponseDecisionsInnerSourceEnum)[keyof typeof ExportModerationEvidence200ResponseDecisionsInnerSourceEnum]

/**
 * @export
 */
export const ExportModerationEvidence200ResponseDecisionsInnerActionEnum = {
  resolve: 'resolve',
  release: 'release',
  takedown: 'takedown',
  escalate: 'escalate',
  ban: 'ban',
  appeal_requested: 'appeal_requested',
  appeal_upheld: 'appeal_upheld',
  appeal_overturned: 'appeal_overturned',
} as const
export type ExportModerationEvidence200ResponseDecisionsInnerActionEnum =
  (typeof ExportModerationEvidence200ResponseDecisionsInnerActionEnum)[keyof typeof ExportModerationEvidence200ResponseDecisionsInnerActionEnum]

/**
 *
 * @export
 * @interface ExportModerationEvidence200ResponseReportsInner
 */
export interface ExportModerationEvidence200ResponseReportsInner {
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseReportsInner
   */
  reportId: string
  /**
   *
   * @type {ExportModerationEvidence200ResponseReportsInnerSourceEnum}
   * @memberof ExportModerationEvidence200ResponseReportsInner
   */
  source: ExportModerationEvidence200ResponseReportsInnerSourceEnum
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseReportsInner
   */
  reason: string
  /**
   *
   * @type {ExportModerationEvidence200ResponseReportsInnerOriginEnum}
   * @memberof ExportModerationEvidence200ResponseReportsInner
   */
  origin: ExportModerationEvidence200ResponseReportsInnerOriginEnum
  /**
   *
   * @type {ExportModerationEvidence200ResponseReportsInnerReporterStateEnum}
   * @memberof ExportModerationEvidence200ResponseReportsInner
   */
  reporterState: ExportModerationEvidence200ResponseReportsInnerReporterStateEnum
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseReportsInner
   */
  acceptedAt: string
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseReportsInner
   */
  dueAt: string
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseReportsInner
   */
  resolvedAt: string | null
}

/**
 * @export
 */
export const ExportModerationEvidence200ResponseReportsInnerSourceEnum = {
  post: 'post',
  comment: 'comment',
} as const
export type ExportModerationEvidence200ResponseReportsInnerSourceEnum =
  (typeof ExportModerationEvidence200ResponseReportsInnerSourceEnum)[keyof typeof ExportModerationEvidence200ResponseReportsInnerSourceEnum]

/**
 * @export
 */
export const ExportModerationEvidence200ResponseReportsInnerOriginEnum = {
  member: 'member',
  screening: 'screening',
} as const
export type ExportModerationEvidence200ResponseReportsInnerOriginEnum =
  (typeof ExportModerationEvidence200ResponseReportsInnerOriginEnum)[keyof typeof ExportModerationEvidence200ResponseReportsInnerOriginEnum]

/**
 * @export
 */
export const ExportModerationEvidence200ResponseReportsInnerReporterStateEnum = {
  member: 'member',
  screening: 'screening',
  erased: 'erased',
} as const
export type ExportModerationEvidence200ResponseReportsInnerReporterStateEnum =
  (typeof ExportModerationEvidence200ResponseReportsInnerReporterStateEnum)[keyof typeof ExportModerationEvidence200ResponseReportsInnerReporterStateEnum]

/**
 * @type ExportModerationEvidence200ResponseScope
 *
 * @export
 */
export type ExportModerationEvidence200ResponseScope =
  | ExportModerationEvidence200ResponseScopeOneOf
  | ExportModerationEvidence200ResponseScopeOneOf1
/**
 *
 * @export
 * @interface ExportModerationEvidence200ResponseScopeOneOf
 */
export interface ExportModerationEvidence200ResponseScopeOneOf {
  /**
   *
   * @type {ExportModerationEvidence200ResponseScopeOneOfScopeEnum}
   * @memberof ExportModerationEvidence200ResponseScopeOneOf
   */
  scope: ExportModerationEvidence200ResponseScopeOneOfScopeEnum
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseScopeOneOf
   */
  caseId: string
}

/**
 * @export
 */
export const ExportModerationEvidence200ResponseScopeOneOfScopeEnum = {
  case: 'case',
} as const
export type ExportModerationEvidence200ResponseScopeOneOfScopeEnum =
  (typeof ExportModerationEvidence200ResponseScopeOneOfScopeEnum)[keyof typeof ExportModerationEvidence200ResponseScopeOneOfScopeEnum]

/**
 *
 * @export
 * @interface ExportModerationEvidence200ResponseScopeOneOf1
 */
export interface ExportModerationEvidence200ResponseScopeOneOf1 {
  /**
   *
   * @type {ExportModerationEvidence200ResponseScopeOneOf1ScopeEnum}
   * @memberof ExportModerationEvidence200ResponseScopeOneOf1
   */
  scope: ExportModerationEvidence200ResponseScopeOneOf1ScopeEnum
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseScopeOneOf1
   */
  from: string
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence200ResponseScopeOneOf1
   */
  to: string
}

/**
 * @export
 */
export const ExportModerationEvidence200ResponseScopeOneOf1ScopeEnum = {
  range: 'range',
} as const
export type ExportModerationEvidence200ResponseScopeOneOf1ScopeEnum =
  (typeof ExportModerationEvidence200ResponseScopeOneOf1ScopeEnum)[keyof typeof ExportModerationEvidence200ResponseScopeOneOf1ScopeEnum]

/**
 *
 * @export
 * @interface ExportModerationEvidence503Response
 */
export interface ExportModerationEvidence503Response {
  /**
   *
   * @type {number}
   * @memberof ExportModerationEvidence503Response
   */
  statusCode: number
  /**
   *
   * @type {ExportModerationEvidence503ResponseCodeEnum}
   * @memberof ExportModerationEvidence503Response
   */
  code: ExportModerationEvidence503ResponseCodeEnum
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidence503Response
   */
  message: string
}

/**
 * @export
 */
export const ExportModerationEvidence503ResponseCodeEnum = {
  moderation_history_disabled: 'moderation_history_disabled',
  admin_required: 'admin_required',
  self_review_refused: 'self_review_refused',
  operator_sanctioned: 'operator_sanctioned',
  member_not_found: 'member_not_found',
  case_not_found: 'case_not_found',
  invalid_request: 'invalid_request',
  invalid_range: 'invalid_range',
  export_too_large: 'export_too_large',
  audit_unavailable: 'audit_unavailable',
} as const
export type ExportModerationEvidence503ResponseCodeEnum =
  (typeof ExportModerationEvidence503ResponseCodeEnum)[keyof typeof ExportModerationEvidence503ResponseCodeEnum]

/**
 * @type ExportModerationEvidenceRequest
 *
 * @export
 */
export type ExportModerationEvidenceRequest =
  | ExportModerationEvidenceRequestOneOf
  | ExportModerationEvidenceRequestOneOf1
/**
 *
 * @export
 * @interface ExportModerationEvidenceRequestOneOf
 */
export interface ExportModerationEvidenceRequestOneOf {
  /**
   *
   * @type {ExportModerationEvidenceRequestOneOfScopeEnum}
   * @memberof ExportModerationEvidenceRequestOneOf
   */
  scope: ExportModerationEvidenceRequestOneOfScopeEnum
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidenceRequestOneOf
   */
  caseId: string
}

/**
 * @export
 */
export const ExportModerationEvidenceRequestOneOfScopeEnum = {
  case: 'case',
} as const
export type ExportModerationEvidenceRequestOneOfScopeEnum =
  (typeof ExportModerationEvidenceRequestOneOfScopeEnum)[keyof typeof ExportModerationEvidenceRequestOneOfScopeEnum]

/**
 *
 * @export
 * @interface ExportModerationEvidenceRequestOneOf1
 */
export interface ExportModerationEvidenceRequestOneOf1 {
  /**
   *
   * @type {ExportModerationEvidenceRequestOneOf1ScopeEnum}
   * @memberof ExportModerationEvidenceRequestOneOf1
   */
  scope: ExportModerationEvidenceRequestOneOf1ScopeEnum
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidenceRequestOneOf1
   */
  from: string
  /**
   *
   * @type {string}
   * @memberof ExportModerationEvidenceRequestOneOf1
   */
  to: string
}

/**
 * @export
 */
export const ExportModerationEvidenceRequestOneOf1ScopeEnum = {
  range: 'range',
} as const
export type ExportModerationEvidenceRequestOneOf1ScopeEnum =
  (typeof ExportModerationEvidenceRequestOneOf1ScopeEnum)[keyof typeof ExportModerationEvidenceRequestOneOf1ScopeEnum]

/**
 *
 * @export
 * @interface FavoriteOutfitCapsuleInput
 */
export interface FavoriteOutfitCapsuleInput {
  /**
   *
   * @type {boolean}
   * @memberof FavoriteOutfitCapsuleInput
   */
  isFavorite: boolean
}
/**
 *
 * @export
 * @interface FederatedSignupForbidden
 */
export interface FederatedSignupForbidden {
  /**
   *
   * @type {FederatedSignupForbiddenStatusCodeEnum}
   * @memberof FederatedSignupForbidden
   */
  statusCode: FederatedSignupForbiddenStatusCodeEnum
  /**
   *
   * @type {FederatedSignupForbiddenErrorEnum}
   * @memberof FederatedSignupForbidden
   */
  error: FederatedSignupForbiddenErrorEnum
  /**
   *
   * @type {string}
   * @memberof FederatedSignupForbidden
   */
  message: string
  /**
   *
   * @type {FederatedSignupForbiddenCodeEnum}
   * @memberof FederatedSignupForbidden
   */
  code: FederatedSignupForbiddenCodeEnum
}

/**
 * @export
 */
export const FederatedSignupForbiddenStatusCodeEnum = {
  NUMBER_403: 403,
} as const
export type FederatedSignupForbiddenStatusCodeEnum =
  (typeof FederatedSignupForbiddenStatusCodeEnum)[keyof typeof FederatedSignupForbiddenStatusCodeEnum]

/**
 * @export
 */
export const FederatedSignupForbiddenErrorEnum = {
  Forbidden: 'Forbidden',
} as const
export type FederatedSignupForbiddenErrorEnum =
  (typeof FederatedSignupForbiddenErrorEnum)[keyof typeof FederatedSignupForbiddenErrorEnum]

/**
 * @export
 */
export const FederatedSignupForbiddenCodeEnum = {
  underage: 'underage',
  federated_guardian_minor: 'federated_guardian_minor',
} as const
export type FederatedSignupForbiddenCodeEnum =
  (typeof FederatedSignupForbiddenCodeEnum)[keyof typeof FederatedSignupForbiddenCodeEnum]

/**
 *
 * @export
 * @interface FederatedSignupInput
 */
export interface FederatedSignupInput {
  /**
   * Invariant enforced at runtime and NOT expressible in this schema: beyond the YYYY-MM-DD pattern, the value must be a real calendar date. The pattern alone accepts 2026-02-31 and 2026-13-01; both are rejected here.
   * @type {string}
   * @memberof FederatedSignupInput
   */
  birthdate: string
}
/**
 * needs_birthdate: the verified address matches no account, or one account without a profile, so the finish step applies. complete: one account with a profile matches and the client re-verifies the session. awaiting_guardian: the account is a teen account every signed-in endpoint refuses until a guardian approves; accountId names it for the guardian invitation.
 * @export
 * @interface FederatedSignupStatusResponse
 */
export interface FederatedSignupStatusResponse {
  /**
   *
   * @type {FederatedSignupStatusResponseStatusEnum}
   * @memberof FederatedSignupStatusResponse
   */
  status: FederatedSignupStatusResponseStatusEnum
  /**
   *
   * @type {string}
   * @memberof FederatedSignupStatusResponse
   */
  accountId?: string
}

/**
 * @export
 */
export const FederatedSignupStatusResponseStatusEnum = {
  needs_birthdate: 'needs_birthdate',
  complete: 'complete',
  awaiting_guardian: 'awaiting_guardian',
} as const
export type FederatedSignupStatusResponseStatusEnum =
  (typeof FederatedSignupStatusResponseStatusEnum)[keyof typeof FederatedSignupStatusResponseStatusEnum]

/**
 *
 * @export
 * @interface FlatLayConfirmation
 */
export interface FlatLayConfirmation {
  /**
   *
   * @type {Array<GarmentListResponseDataInner>}
   * @memberof FlatLayConfirmation
   */
  garments: Array<GarmentListResponseDataInner>
}
/**
 *
 * @export
 * @interface FlatLayReview
 */
export interface FlatLayReview {
  /**
   *
   * @type {Array<FlatLayReviewItemsInner>}
   * @memberof FlatLayReview
   */
  items: Array<FlatLayReviewItemsInner>
  /**
   *
   * @type {string}
   * @memberof FlatLayReview
   */
  expiresAt: string
}
/**
 *
 * @export
 * @interface FlatLayReviewItemsInner
 */
export interface FlatLayReviewItemsInner {
  /**
   *
   * @type {string}
   * @memberof FlatLayReviewItemsInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof FlatLayReviewItemsInner
   */
  mask: string
  /**
   *
   * @type {string}
   * @memberof FlatLayReviewItemsInner
   */
  token: string
  /**
   *
   * @type {FlatLayReviewItemsInnerCategoryEnum}
   * @memberof FlatLayReviewItemsInner
   */
  category: FlatLayReviewItemsInnerCategoryEnum | null
}

/**
 * @export
 */
export const FlatLayReviewItemsInnerCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type FlatLayReviewItemsInnerCategoryEnum =
  (typeof FlatLayReviewItemsInnerCategoryEnum)[keyof typeof FlatLayReviewItemsInnerCategoryEnum]

/**
 *
 * @export
 * @interface FlatLaySelection
 */
export interface FlatLaySelection {
  /**
   *
   * @type {Array<FlatLaySelectionItemsInner>}
   * @memberof FlatLaySelection
   */
  items: Array<FlatLaySelectionItemsInner>
}
/**
 *
 * @export
 * @interface FlatLaySelectionItemsInner
 */
export interface FlatLaySelectionItemsInner {
  /**
   *
   * @type {string}
   * @memberof FlatLaySelectionItemsInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof FlatLaySelectionItemsInner
   */
  mask: string
  /**
   *
   * @type {string}
   * @memberof FlatLaySelectionItemsInner
   */
  token: string
  /**
   *
   * @type {FlatLaySelectionItemsInnerTags}
   * @memberof FlatLaySelectionItemsInner
   */
  tags: FlatLaySelectionItemsInnerTags
}
/**
 * A garment subtype must belong to the selected category when set.
 * @export
 * @interface FlatLaySelectionItemsInnerTags
 */
export interface FlatLaySelectionItemsInnerTags {
  /**
   *
   * @type {FlatLaySelectionItemsInnerTagsCategoryEnum}
   * @memberof FlatLaySelectionItemsInnerTags
   */
  category: FlatLaySelectionItemsInnerTagsCategoryEnum | null
  /**
   *
   * @type {FlatLaySelectionItemsInnerTagsSubtypeEnum}
   * @memberof FlatLaySelectionItemsInnerTags
   */
  subtype?: FlatLaySelectionItemsInnerTagsSubtypeEnum | null
  /**
   *
   * @type {FlatLaySelectionItemsInnerTagsMaterialEnum}
   * @memberof FlatLaySelectionItemsInnerTags
   */
  material?: FlatLaySelectionItemsInnerTagsMaterialEnum | null
  /**
   *
   * @type {FlatLaySelectionItemsInnerTagsComfortRangeEnum}
   * @memberof FlatLaySelectionItemsInnerTags
   */
  comfortRange?: FlatLaySelectionItemsInnerTagsComfortRangeEnum | null
}

/**
 * @export
 */
export const FlatLaySelectionItemsInnerTagsCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type FlatLaySelectionItemsInnerTagsCategoryEnum =
  (typeof FlatLaySelectionItemsInnerTagsCategoryEnum)[keyof typeof FlatLaySelectionItemsInnerTagsCategoryEnum]

/**
 * @export
 */
export const FlatLaySelectionItemsInnerTagsSubtypeEnum = {
  camisole: 'camisole',
  tank: 'tank',
  crop_top: 'crop-top',
  mini_skirt: 'mini-skirt',
  midi_skirt: 'midi-skirt',
  maxi_skirt: 'maxi-skirt',
  leggings: 'leggings',
  blazer: 'blazer',
  moto_jacket: 'moto-jacket',
  moto_boots: 'moto-boots',
  ankle_boots: 'ankle-boots',
  knee_boots: 'knee-boots',
  tights: 'tights',
  socks: 'socks',
} as const
export type FlatLaySelectionItemsInnerTagsSubtypeEnum =
  (typeof FlatLaySelectionItemsInnerTagsSubtypeEnum)[keyof typeof FlatLaySelectionItemsInnerTagsSubtypeEnum]

/**
 * @export
 */
export const FlatLaySelectionItemsInnerTagsMaterialEnum = {
  cotton: 'cotton',
  wool: 'wool',
  linen: 'linen',
  leather: 'leather',
  denim: 'denim',
  fleece: 'fleece',
  synthetic: 'synthetic',
  down: 'down',
  silk: 'silk',
} as const
export type FlatLaySelectionItemsInnerTagsMaterialEnum =
  (typeof FlatLaySelectionItemsInnerTagsMaterialEnum)[keyof typeof FlatLaySelectionItemsInnerTagsMaterialEnum]

/**
 * @export
 */
export const FlatLaySelectionItemsInnerTagsComfortRangeEnum = {
  cold: 'cold',
  cool: 'cool',
  mild: 'mild',
  warm: 'warm',
  hot: 'hot',
} as const
export type FlatLaySelectionItemsInnerTagsComfortRangeEnum =
  (typeof FlatLaySelectionItemsInnerTagsComfortRangeEnum)[keyof typeof FlatLaySelectionItemsInnerTagsComfortRangeEnum]

/**
 *
 * @export
 * @interface ForbiddenHttpError
 */
export interface ForbiddenHttpError {
  /**
   *
   * @type {ForbiddenHttpErrorStatusCodeEnum}
   * @memberof ForbiddenHttpError
   */
  statusCode: ForbiddenHttpErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof ForbiddenHttpError
   */
  message: string
  /**
   *
   * @type {ForbiddenHttpErrorErrorEnum}
   * @memberof ForbiddenHttpError
   */
  error: ForbiddenHttpErrorErrorEnum
}

/**
 * @export
 */
export const ForbiddenHttpErrorStatusCodeEnum = {
  NUMBER_403: 403,
} as const
export type ForbiddenHttpErrorStatusCodeEnum =
  (typeof ForbiddenHttpErrorStatusCodeEnum)[keyof typeof ForbiddenHttpErrorStatusCodeEnum]

/**
 * @export
 */
export const ForbiddenHttpErrorErrorEnum = {
  Forbidden: 'Forbidden',
} as const
export type ForbiddenHttpErrorErrorEnum =
  (typeof ForbiddenHttpErrorErrorEnum)[keyof typeof ForbiddenHttpErrorErrorEnum]

/**
 *
 * @export
 * @interface GarmentIdBadRequestError
 */
export interface GarmentIdBadRequestError {
  /**
   *
   * @type {GarmentIdBadRequestErrorStatusCodeEnum}
   * @memberof GarmentIdBadRequestError
   */
  statusCode: GarmentIdBadRequestErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof GarmentIdBadRequestError
   */
  message: string
  /**
   *
   * @type {GarmentIdBadRequestErrorErrorEnum}
   * @memberof GarmentIdBadRequestError
   */
  error: GarmentIdBadRequestErrorErrorEnum
}

/**
 * @export
 */
export const GarmentIdBadRequestErrorStatusCodeEnum = {
  NUMBER_400: 400,
} as const
export type GarmentIdBadRequestErrorStatusCodeEnum =
  (typeof GarmentIdBadRequestErrorStatusCodeEnum)[keyof typeof GarmentIdBadRequestErrorStatusCodeEnum]

/**
 * @export
 */
export const GarmentIdBadRequestErrorErrorEnum = {
  Bad_Request: 'Bad Request',
} as const
export type GarmentIdBadRequestErrorErrorEnum =
  (typeof GarmentIdBadRequestErrorErrorEnum)[keyof typeof GarmentIdBadRequestErrorErrorEnum]

/**
 *
 * @export
 * @interface GarmentListResponse
 */
export interface GarmentListResponse {
  /**
   *
   * @type {Array<GarmentListResponseDataInner>}
   * @memberof GarmentListResponse
   */
  data: Array<GarmentListResponseDataInner>
}
/**
 *
 * @export
 * @interface GarmentListResponseDataInner
 */
export interface GarmentListResponseDataInner {
  /**
   *
   * @type {string}
   * @memberof GarmentListResponseDataInner
   */
  id: string
  /**
   * Open set. New lifecycle states are added as the tagging and moderation pipeline evolves, and this property is intentionally exempt from breaking-change enforcement for enum values. Treat an unrecognized status as pass-through rather than an error, and do not exhaustively switch on it without a default branch.
   * @type {GarmentListResponseDataInnerStatusEnum}
   * @memberof GarmentListResponseDataInner
   */
  status: GarmentListResponseDataInnerStatusEnum
  /**
   *
   * @type {GarmentListResponseDataInnerCategoryEnum}
   * @memberof GarmentListResponseDataInner
   */
  category: GarmentListResponseDataInnerCategoryEnum | null
  /**
   *
   * @type {GarmentListResponseDataInnerMaterialEnum}
   * @memberof GarmentListResponseDataInner
   */
  material: GarmentListResponseDataInnerMaterialEnum | null
  /**
   *
   * @type {GarmentListResponseDataInnerComfortRangeEnum}
   * @memberof GarmentListResponseDataInner
   */
  comfortRange: GarmentListResponseDataInnerComfortRangeEnum | null
  /**
   *
   * @type {string}
   * @memberof GarmentListResponseDataInner
   */
  tagsConfirmedAt: string | null
  /**
   *
   * @type {number}
   * @memberof GarmentListResponseDataInner
   */
  fileSizeBytes: number | null
  /**
   * Open set. Supported image formats track what the upload pipeline can decode and may gain values, so this property is intentionally exempt from breaking-change enforcement for enum values. Treat an unrecognized MIME type as pass-through rather than an error.
   * @type {GarmentListResponseDataInnerMimeTypeEnum}
   * @memberof GarmentListResponseDataInner
   */
  mimeType: GarmentListResponseDataInnerMimeTypeEnum | null
  /**
   *
   * @type {GarmentListResponseDataInnerRetentionStatusEnum}
   * @memberof GarmentListResponseDataInner
   */
  retentionStatus: GarmentListResponseDataInnerRetentionStatusEnum
  /**
   *
   * @type {string}
   * @memberof GarmentListResponseDataInner
   */
  createdAt: string
  /**
   *
   * @type {string}
   * @memberof GarmentListResponseDataInner
   */
  committedAt: string | null
  /**
   *
   * @type {CreateGarmentItemResponseDataImageAccess}
   * @memberof GarmentListResponseDataInner
   */
  imageAccess: CreateGarmentItemResponseDataImageAccess | null
  /**
   * Color family of the stored dominant garment color, null when none was computed. Present only when the request sends x-couture-garment-color: 1.
   * @type {GarmentListResponseDataInnerColorFamilyEnum}
   * @memberof GarmentListResponseDataInner
   */
  colorFamily?: GarmentListResponseDataInnerColorFamilyEnum | null
  /**
   * Garment subtype, or null when unset. Present only when the request sends x-couture-garment-subtype: 1.
   * @type {GarmentListResponseDataInnerSubtypeEnum}
   * @memberof GarmentListResponseDataInner
   */
  subtype?: GarmentListResponseDataInnerSubtypeEnum | null
}

/**
 * @export
 */
export const GarmentListResponseDataInnerStatusEnum = {
  pending_upload: 'pending_upload',
  bytes_uploaded: 'bytes_uploaded',
  processing: 'processing',
  awaiting_tags: 'awaiting_tags',
  ready: 'ready',
  failed: 'failed',
} as const
export type GarmentListResponseDataInnerStatusEnum =
  (typeof GarmentListResponseDataInnerStatusEnum)[keyof typeof GarmentListResponseDataInnerStatusEnum]

/**
 * @export
 */
export const GarmentListResponseDataInnerCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type GarmentListResponseDataInnerCategoryEnum =
  (typeof GarmentListResponseDataInnerCategoryEnum)[keyof typeof GarmentListResponseDataInnerCategoryEnum]

/**
 * @export
 */
export const GarmentListResponseDataInnerMaterialEnum = {
  cotton: 'cotton',
  wool: 'wool',
  linen: 'linen',
  leather: 'leather',
  denim: 'denim',
  fleece: 'fleece',
  synthetic: 'synthetic',
  down: 'down',
  silk: 'silk',
} as const
export type GarmentListResponseDataInnerMaterialEnum =
  (typeof GarmentListResponseDataInnerMaterialEnum)[keyof typeof GarmentListResponseDataInnerMaterialEnum]

/**
 * @export
 */
export const GarmentListResponseDataInnerComfortRangeEnum = {
  cold: 'cold',
  cool: 'cool',
  mild: 'mild',
  warm: 'warm',
  hot: 'hot',
} as const
export type GarmentListResponseDataInnerComfortRangeEnum =
  (typeof GarmentListResponseDataInnerComfortRangeEnum)[keyof typeof GarmentListResponseDataInnerComfortRangeEnum]

/**
 * @export
 */
export const GarmentListResponseDataInnerMimeTypeEnum = {
  image_jpeg: 'image/jpeg',
  image_png: 'image/png',
  image_webp: 'image/webp',
} as const
export type GarmentListResponseDataInnerMimeTypeEnum =
  (typeof GarmentListResponseDataInnerMimeTypeEnum)[keyof typeof GarmentListResponseDataInnerMimeTypeEnum]

/**
 * @export
 */
export const GarmentListResponseDataInnerRetentionStatusEnum = {
  active: 'active',
  deletion_pending: 'deletion_pending',
  legal_hold: 'legal_hold',
} as const
export type GarmentListResponseDataInnerRetentionStatusEnum =
  (typeof GarmentListResponseDataInnerRetentionStatusEnum)[keyof typeof GarmentListResponseDataInnerRetentionStatusEnum]

/**
 * @export
 */
export const GarmentListResponseDataInnerColorFamilyEnum = {
  black: 'black',
  gray: 'gray',
  white: 'white',
  red: 'red',
  orange: 'orange',
  yellow: 'yellow',
  green: 'green',
  blue: 'blue',
  purple: 'purple',
  pink: 'pink',
  brown: 'brown',
} as const
export type GarmentListResponseDataInnerColorFamilyEnum =
  (typeof GarmentListResponseDataInnerColorFamilyEnum)[keyof typeof GarmentListResponseDataInnerColorFamilyEnum]

/**
 * @export
 */
export const GarmentListResponseDataInnerSubtypeEnum = {
  camisole: 'camisole',
  tank: 'tank',
  crop_top: 'crop-top',
  mini_skirt: 'mini-skirt',
  midi_skirt: 'midi-skirt',
  maxi_skirt: 'maxi-skirt',
  leggings: 'leggings',
  blazer: 'blazer',
  moto_jacket: 'moto-jacket',
  moto_boots: 'moto-boots',
  ankle_boots: 'ankle-boots',
  knee_boots: 'knee-boots',
  tights: 'tights',
  socks: 'socks',
} as const
export type GarmentListResponseDataInnerSubtypeEnum =
  (typeof GarmentListResponseDataInnerSubtypeEnum)[keyof typeof GarmentListResponseDataInnerSubtypeEnum]

/**
 *
 * @export
 * @interface GarmentSuggestionConflictError
 */
export interface GarmentSuggestionConflictError {
  /**
   *
   * @type {GarmentSuggestionConflictErrorStatusCodeEnum}
   * @memberof GarmentSuggestionConflictError
   */
  statusCode: GarmentSuggestionConflictErrorStatusCodeEnum
  /**
   *
   * @type {GarmentSuggestionConflictErrorMessageEnum}
   * @memberof GarmentSuggestionConflictError
   */
  message: GarmentSuggestionConflictErrorMessageEnum
  /**
   *
   * @type {GarmentSuggestionConflictErrorErrorEnum}
   * @memberof GarmentSuggestionConflictError
   */
  error: GarmentSuggestionConflictErrorErrorEnum
}

/**
 * @export
 */
export const GarmentSuggestionConflictErrorStatusCodeEnum = {
  NUMBER_409: 409,
} as const
export type GarmentSuggestionConflictErrorStatusCodeEnum =
  (typeof GarmentSuggestionConflictErrorStatusCodeEnum)[keyof typeof GarmentSuggestionConflictErrorStatusCodeEnum]

/**
 * @export
 */
export const GarmentSuggestionConflictErrorMessageEnum = {
  GARMENT_ANALYSIS_PENDING: 'GARMENT_ANALYSIS_PENDING',
  GARMENT_NOT_TAGGABLE: 'GARMENT_NOT_TAGGABLE',
} as const
export type GarmentSuggestionConflictErrorMessageEnum =
  (typeof GarmentSuggestionConflictErrorMessageEnum)[keyof typeof GarmentSuggestionConflictErrorMessageEnum]

/**
 * @export
 */
export const GarmentSuggestionConflictErrorErrorEnum = {
  Conflict: 'Conflict',
} as const
export type GarmentSuggestionConflictErrorErrorEnum =
  (typeof GarmentSuggestionConflictErrorErrorEnum)[keyof typeof GarmentSuggestionConflictErrorErrorEnum]

/**
 *
 * @export
 * @interface GarmentTaggingForbiddenError
 */
export interface GarmentTaggingForbiddenError {
  /**
   *
   * @type {GarmentTaggingForbiddenErrorStatusCodeEnum}
   * @memberof GarmentTaggingForbiddenError
   */
  statusCode: GarmentTaggingForbiddenErrorStatusCodeEnum
  /**
   *
   * @type {GarmentTaggingForbiddenErrorMessageEnum}
   * @memberof GarmentTaggingForbiddenError
   */
  message: GarmentTaggingForbiddenErrorMessageEnum
  /**
   *
   * @type {GarmentTaggingForbiddenErrorErrorEnum}
   * @memberof GarmentTaggingForbiddenError
   */
  error: GarmentTaggingForbiddenErrorErrorEnum
}

/**
 * @export
 */
export const GarmentTaggingForbiddenErrorStatusCodeEnum = {
  NUMBER_403: 403,
} as const
export type GarmentTaggingForbiddenErrorStatusCodeEnum =
  (typeof GarmentTaggingForbiddenErrorStatusCodeEnum)[keyof typeof GarmentTaggingForbiddenErrorStatusCodeEnum]

/**
 * @export
 */
export const GarmentTaggingForbiddenErrorMessageEnum = {
  Guardian_consent_required_before_continuing:
    'Guardian consent required before continuing',
  GUARDIAN_CONSENT_REQUIRED: 'GUARDIAN_CONSENT_REQUIRED',
} as const
export type GarmentTaggingForbiddenErrorMessageEnum =
  (typeof GarmentTaggingForbiddenErrorMessageEnum)[keyof typeof GarmentTaggingForbiddenErrorMessageEnum]

/**
 * @export
 */
export const GarmentTaggingForbiddenErrorErrorEnum = {
  Forbidden: 'Forbidden',
} as const
export type GarmentTaggingForbiddenErrorErrorEnum =
  (typeof GarmentTaggingForbiddenErrorErrorEnum)[keyof typeof GarmentTaggingForbiddenErrorErrorEnum]

/**
 *
 * @export
 * @interface GarmentTaggingNotFoundError
 */
export interface GarmentTaggingNotFoundError {
  /**
   *
   * @type {GarmentTaggingNotFoundErrorStatusCodeEnum}
   * @memberof GarmentTaggingNotFoundError
   */
  statusCode: GarmentTaggingNotFoundErrorStatusCodeEnum
  /**
   *
   * @type {GarmentTaggingNotFoundErrorMessageEnum}
   * @memberof GarmentTaggingNotFoundError
   */
  message: GarmentTaggingNotFoundErrorMessageEnum
  /**
   *
   * @type {GarmentTaggingNotFoundErrorErrorEnum}
   * @memberof GarmentTaggingNotFoundError
   */
  error: GarmentTaggingNotFoundErrorErrorEnum
}

/**
 * @export
 */
export const GarmentTaggingNotFoundErrorStatusCodeEnum = {
  NUMBER_404: 404,
} as const
export type GarmentTaggingNotFoundErrorStatusCodeEnum =
  (typeof GarmentTaggingNotFoundErrorStatusCodeEnum)[keyof typeof GarmentTaggingNotFoundErrorStatusCodeEnum]

/**
 * @export
 */
export const GarmentTaggingNotFoundErrorMessageEnum = {
  GARMENT_NOT_FOUND: 'GARMENT_NOT_FOUND',
} as const
export type GarmentTaggingNotFoundErrorMessageEnum =
  (typeof GarmentTaggingNotFoundErrorMessageEnum)[keyof typeof GarmentTaggingNotFoundErrorMessageEnum]

/**
 * @export
 */
export const GarmentTaggingNotFoundErrorErrorEnum = {
  Not_Found: 'Not Found',
} as const
export type GarmentTaggingNotFoundErrorErrorEnum =
  (typeof GarmentTaggingNotFoundErrorErrorEnum)[keyof typeof GarmentTaggingNotFoundErrorErrorEnum]

/**
 *
 * @export
 * @interface GarmentTaggingUnauthorizedError
 */
export interface GarmentTaggingUnauthorizedError {
  /**
   *
   * @type {GarmentTaggingUnauthorizedErrorStatusCodeEnum}
   * @memberof GarmentTaggingUnauthorizedError
   */
  statusCode: GarmentTaggingUnauthorizedErrorStatusCodeEnum
  /**
   *
   * @type {GarmentTaggingUnauthorizedErrorMessageEnum}
   * @memberof GarmentTaggingUnauthorizedError
   */
  message: GarmentTaggingUnauthorizedErrorMessageEnum
  /**
   *
   * @type {GarmentTaggingUnauthorizedErrorErrorEnum}
   * @memberof GarmentTaggingUnauthorizedError
   */
  error: GarmentTaggingUnauthorizedErrorErrorEnum
}

/**
 * @export
 */
export const GarmentTaggingUnauthorizedErrorStatusCodeEnum = {
  NUMBER_401: 401,
} as const
export type GarmentTaggingUnauthorizedErrorStatusCodeEnum =
  (typeof GarmentTaggingUnauthorizedErrorStatusCodeEnum)[keyof typeof GarmentTaggingUnauthorizedErrorStatusCodeEnum]

/**
 * @export
 */
export const GarmentTaggingUnauthorizedErrorMessageEnum = {
  Missing_or_invalid_bearer_token: 'Missing or invalid bearer token',
  Invalid_access_token: 'Invalid access token',
} as const
export type GarmentTaggingUnauthorizedErrorMessageEnum =
  (typeof GarmentTaggingUnauthorizedErrorMessageEnum)[keyof typeof GarmentTaggingUnauthorizedErrorMessageEnum]

/**
 * @export
 */
export const GarmentTaggingUnauthorizedErrorErrorEnum = {
  Unauthorized: 'Unauthorized',
} as const
export type GarmentTaggingUnauthorizedErrorErrorEnum =
  (typeof GarmentTaggingUnauthorizedErrorErrorEnum)[keyof typeof GarmentTaggingUnauthorizedErrorErrorEnum]

/**
 *
 * @export
 * @interface GarmentTaggingUnavailableError
 */
export interface GarmentTaggingUnavailableError {
  /**
   *
   * @type {GarmentTaggingUnavailableErrorStatusCodeEnum}
   * @memberof GarmentTaggingUnavailableError
   */
  statusCode: GarmentTaggingUnavailableErrorStatusCodeEnum
  /**
   *
   * @type {GarmentTaggingUnavailableErrorMessageEnum}
   * @memberof GarmentTaggingUnavailableError
   */
  message: GarmentTaggingUnavailableErrorMessageEnum
  /**
   *
   * @type {GarmentTaggingUnavailableErrorErrorEnum}
   * @memberof GarmentTaggingUnavailableError
   */
  error: GarmentTaggingUnavailableErrorErrorEnum
}

/**
 * @export
 */
export const GarmentTaggingUnavailableErrorStatusCodeEnum = {
  NUMBER_503: 503,
} as const
export type GarmentTaggingUnavailableErrorStatusCodeEnum =
  (typeof GarmentTaggingUnavailableErrorStatusCodeEnum)[keyof typeof GarmentTaggingUnavailableErrorStatusCodeEnum]

/**
 * @export
 */
export const GarmentTaggingUnavailableErrorMessageEnum = {
  TAGGING_INFERENCE_UNAVAILABLE: 'TAGGING_INFERENCE_UNAVAILABLE',
} as const
export type GarmentTaggingUnavailableErrorMessageEnum =
  (typeof GarmentTaggingUnavailableErrorMessageEnum)[keyof typeof GarmentTaggingUnavailableErrorMessageEnum]

/**
 * @export
 */
export const GarmentTaggingUnavailableErrorErrorEnum = {
  Service_Unavailable: 'Service Unavailable',
} as const
export type GarmentTaggingUnavailableErrorErrorEnum =
  (typeof GarmentTaggingUnavailableErrorErrorEnum)[keyof typeof GarmentTaggingUnavailableErrorErrorEnum]

/**
 *
 * @export
 * @interface GarmentTagsBadRequestError
 */
export interface GarmentTagsBadRequestError {
  /**
   *
   * @type {GarmentTagsBadRequestErrorStatusCodeEnum}
   * @memberof GarmentTagsBadRequestError
   */
  statusCode: GarmentTagsBadRequestErrorStatusCodeEnum
  /**
   *
   * @type {GarmentTagsBadRequestErrorMessage}
   * @memberof GarmentTagsBadRequestError
   */
  message: GarmentTagsBadRequestErrorMessage
  /**
   *
   * @type {GarmentTagsBadRequestErrorErrorEnum}
   * @memberof GarmentTagsBadRequestError
   */
  error: GarmentTagsBadRequestErrorErrorEnum
}

/**
 * @export
 */
export const GarmentTagsBadRequestErrorStatusCodeEnum = {
  NUMBER_400: 400,
} as const
export type GarmentTagsBadRequestErrorStatusCodeEnum =
  (typeof GarmentTagsBadRequestErrorStatusCodeEnum)[keyof typeof GarmentTagsBadRequestErrorStatusCodeEnum]

/**
 * @export
 */
export const GarmentTagsBadRequestErrorErrorEnum = {
  Bad_Request: 'Bad Request',
} as const
export type GarmentTagsBadRequestErrorErrorEnum =
  (typeof GarmentTagsBadRequestErrorErrorEnum)[keyof typeof GarmentTagsBadRequestErrorErrorEnum]

/**
 *
 * @export
 * @interface GarmentTagsBadRequestErrorMessage
 */
export interface GarmentTagsBadRequestErrorMessage {}
/**
 *
 * @export
 * @interface GarmentUpdateConflictError
 */
export interface GarmentUpdateConflictError {
  /**
   *
   * @type {GarmentUpdateConflictErrorStatusCodeEnum}
   * @memberof GarmentUpdateConflictError
   */
  statusCode: GarmentUpdateConflictErrorStatusCodeEnum
  /**
   * Open set. Conflict reasons may gain values; treat an unrecognized message as a generic conflict.
   * @type {GarmentUpdateConflictErrorMessageEnum}
   * @memberof GarmentUpdateConflictError
   */
  message: GarmentUpdateConflictErrorMessageEnum
  /**
   *
   * @type {GarmentUpdateConflictErrorErrorEnum}
   * @memberof GarmentUpdateConflictError
   */
  error: GarmentUpdateConflictErrorErrorEnum
}

/**
 * @export
 */
export const GarmentUpdateConflictErrorStatusCodeEnum = {
  NUMBER_409: 409,
} as const
export type GarmentUpdateConflictErrorStatusCodeEnum =
  (typeof GarmentUpdateConflictErrorStatusCodeEnum)[keyof typeof GarmentUpdateConflictErrorStatusCodeEnum]

/**
 * @export
 */
export const GarmentUpdateConflictErrorMessageEnum = {
  GARMENT_ANALYSIS_PENDING: 'GARMENT_ANALYSIS_PENDING',
  GARMENT_NOT_TAGGABLE: 'GARMENT_NOT_TAGGABLE',
  CONCURRENT_TAG_UPDATE: 'CONCURRENT_TAG_UPDATE',
  GARMENT_TAGS_CHANGED: 'GARMENT_TAGS_CHANGED',
} as const
export type GarmentUpdateConflictErrorMessageEnum =
  (typeof GarmentUpdateConflictErrorMessageEnum)[keyof typeof GarmentUpdateConflictErrorMessageEnum]

/**
 * @export
 */
export const GarmentUpdateConflictErrorErrorEnum = {
  Conflict: 'Conflict',
} as const
export type GarmentUpdateConflictErrorErrorEnum =
  (typeof GarmentUpdateConflictErrorErrorEnum)[keyof typeof GarmentUpdateConflictErrorErrorEnum]

/**
 *
 * @export
 * @interface GarmentUsageResponse
 */
export interface GarmentUsageResponse {
  /**
   *
   * @type {string}
   * @memberof GarmentUsageResponse
   */
  garmentId: string
  /**
   *
   * @type {number}
   * @memberof GarmentUsageResponse
   */
  savedLookCount: number
  /**
   *
   * @type {number}
   * @memberof GarmentUsageResponse
   */
  capsuleCount: number
}
/**
 *
 * @export
 * @interface GetAlertPreferencesResponse
 */
export interface GetAlertPreferencesResponse {
  /**
   *
   * @type {GetAlertPreferencesResponseData}
   * @memberof GetAlertPreferencesResponse
   */
  data: GetAlertPreferencesResponseData
}
/**
 *
 * @export
 * @interface GetAlertPreferencesResponseData
 */
export interface GetAlertPreferencesResponseData {
  /**
   *
   * @type {GetAlertPreferencesResponseDataPreferences}
   * @memberof GetAlertPreferencesResponseData
   */
  preferences: GetAlertPreferencesResponseDataPreferences
  /**
   *
   * @type {Array<UpdateAlertRulesInputRulesInner>}
   * @memberof GetAlertPreferencesResponseData
   */
  rules: Array<UpdateAlertRulesInputRulesInner>
}
/**
 * Cross-field invariant enforced at runtime and NOT expressible in this schema: when quietHoursEnabled is true, quietHoursStart and quietHoursEnd must differ. JSON Schema has no operator comparing two sibling properties, so this rule is only visible here and in the 400 returned when it is violated.
 * @export
 * @interface GetAlertPreferencesResponseDataPreferences
 */
export interface GetAlertPreferencesResponseDataPreferences {
  /**
   *
   * @type {boolean}
   * @memberof GetAlertPreferencesResponseDataPreferences
   */
  quietHoursEnabled: boolean
  /**
   *
   * @type {boolean}
   * @memberof GetAlertPreferencesResponseDataPreferences
   */
  pushEnabled: boolean
  /**
   *
   * @type {string}
   * @memberof GetAlertPreferencesResponseDataPreferences
   */
  quietHoursStart: string
  /**
   *
   * @type {string}
   * @memberof GetAlertPreferencesResponseDataPreferences
   */
  quietHoursEnd: string
  /**
   * Invariant enforced at runtime and NOT expressible in this schema: the value must be a valid IANA timezone name as resolved by the host Intl database (for example America/New_York). Any other bounded string is rejected.
   * @type {string}
   * @memberof GetAlertPreferencesResponseDataPreferences
   */
  timezone: string
}
/**
 * @type GetCommunityComments403Response
 *
 * @export
 */
export type GetCommunityComments403Response =
  | CommunityBannedError
  | CommunityRolloutDeniedError
  | ForbiddenHttpError
/**
 *
 * @export
 * @interface GetCommunityEvents400Response
 */
export interface GetCommunityEvents400Response {
  [key: string]: any | any
  /**
   *
   * @type {GetCommunityEvents400ResponseStatusCodeEnum}
   * @memberof GetCommunityEvents400Response
   */
  statusCode?: GetCommunityEvents400ResponseStatusCodeEnum
  /**
   *
   * @type {GetCommunityEvents400ResponseCodeEnum}
   * @memberof GetCommunityEvents400Response
   */
  code: GetCommunityEvents400ResponseCodeEnum
  /**
   *
   * @type {string}
   * @memberof GetCommunityEvents400Response
   */
  message: string
}

/**
 * @export
 */
export const GetCommunityEvents400ResponseStatusCodeEnum = {
  NUMBER_400: 400,
} as const
export type GetCommunityEvents400ResponseStatusCodeEnum =
  (typeof GetCommunityEvents400ResponseStatusCodeEnum)[keyof typeof GetCommunityEvents400ResponseStatusCodeEnum]

/**
 * @export
 */
export const GetCommunityEvents400ResponseCodeEnum = {
  invalid_request: 'invalid_request',
  invalid_cursor: 'invalid_cursor',
} as const
export type GetCommunityEvents400ResponseCodeEnum =
  (typeof GetCommunityEvents400ResponseCodeEnum)[keyof typeof GetCommunityEvents400ResponseCodeEnum]

/**
 *
 * @export
 * @interface GetCommunityEvents409Response
 */
export interface GetCommunityEvents409Response {
  [key: string]: any | any
  /**
   *
   * @type {GetCommunityEvents409ResponseStatusCodeEnum}
   * @memberof GetCommunityEvents409Response
   */
  statusCode?: GetCommunityEvents409ResponseStatusCodeEnum
  /**
   *
   * @type {GetCommunityEvents409ResponseCodeEnum}
   * @memberof GetCommunityEvents409Response
   */
  code: GetCommunityEvents409ResponseCodeEnum
  /**
   *
   * @type {string}
   * @memberof GetCommunityEvents409Response
   */
  message?: string
  /**
   *
   * @type {GetCommunityEvents409ResponseCurrent}
   * @memberof GetCommunityEvents409Response
   */
  current?: GetCommunityEvents409ResponseCurrent
}

/**
 * @export
 */
export const GetCommunityEvents409ResponseStatusCodeEnum = {
  NUMBER_409: 409,
} as const
export type GetCommunityEvents409ResponseStatusCodeEnum =
  (typeof GetCommunityEvents409ResponseStatusCodeEnum)[keyof typeof GetCommunityEvents409ResponseStatusCodeEnum]

/**
 * @export
 */
export const GetCommunityEvents409ResponseCodeEnum = {
  resync_required: 'resync_required',
  revision_conflict: 'revision_conflict',
  binding_changed: 'binding_changed',
  registration_limit: 'registration_limit',
} as const
export type GetCommunityEvents409ResponseCodeEnum =
  (typeof GetCommunityEvents409ResponseCodeEnum)[keyof typeof GetCommunityEvents409ResponseCodeEnum]

/**
 *
 * @export
 * @interface GetCommunityEvents409ResponseCurrent
 */
export interface GetCommunityEvents409ResponseCurrent {
  /**
   *
   * @type {boolean}
   * @memberof GetCommunityEvents409ResponseCurrent
   */
  enabled: boolean
  /**
   *
   * @type {boolean}
   * @memberof GetCommunityEvents409ResponseCurrent
   */
  timezoneConfigured?: boolean
  /**
   *
   * @type {boolean}
   * @memberof GetCommunityEvents409ResponseCurrent
   */
  quietHoursEnabled: boolean
  /**
   *
   * @type {boolean}
   * @memberof GetCommunityEvents409ResponseCurrent
   */
  pushEnabled: boolean
  /**
   *
   * @type {string}
   * @memberof GetCommunityEvents409ResponseCurrent
   */
  quietHoursStart: string
  /**
   *
   * @type {string}
   * @memberof GetCommunityEvents409ResponseCurrent
   */
  quietHoursEnd: string
  /**
   * Invariant enforced at runtime and NOT expressible in this schema: the value must be a valid IANA timezone name as resolved by the host Intl database (for example America/New_York). Any other bounded string is rejected.
   * @type {string}
   * @memberof GetCommunityEvents409ResponseCurrent
   */
  timezone: string
  /**
   *
   * @type {string}
   * @memberof GetCommunityEvents409ResponseCurrent
   */
  revision: string
}
/**
 *
 * @export
 * @interface GetCommunityEvents503Response
 */
export interface GetCommunityEvents503Response {
  [key: string]: any | any
  /**
   *
   * @type {GetCommunityEvents503ResponseStatusCodeEnum}
   * @memberof GetCommunityEvents503Response
   */
  statusCode: GetCommunityEvents503ResponseStatusCodeEnum
  /**
   *
   * @type {GetCommunityEvents503ResponseCodeEnum}
   * @memberof GetCommunityEvents503Response
   */
  code: GetCommunityEvents503ResponseCodeEnum
  /**
   *
   * @type {number}
   * @memberof GetCommunityEvents503Response
   */
  retryAfterSeconds: number
  /**
   *
   * @type {string}
   * @memberof GetCommunityEvents503Response
   */
  message: string
  /**
   *
   * @type {string}
   * @memberof GetCommunityEvents503Response
   */
  error?: string
}

/**
 * @export
 */
export const GetCommunityEvents503ResponseStatusCodeEnum = {
  NUMBER_503: 503,
} as const
export type GetCommunityEvents503ResponseStatusCodeEnum =
  (typeof GetCommunityEvents503ResponseStatusCodeEnum)[keyof typeof GetCommunityEvents503ResponseStatusCodeEnum]

/**
 * @export
 */
export const GetCommunityEvents503ResponseCodeEnum = {
  unavailable: 'unavailable',
} as const
export type GetCommunityEvents503ResponseCodeEnum =
  (typeof GetCommunityEvents503ResponseCodeEnum)[keyof typeof GetCommunityEvents503ResponseCodeEnum]

/**
 *
 * @export
 * @interface GetCommunityEventsResponse
 */
export interface GetCommunityEventsResponse {
  /**
   *
   * @type {GetCommunityEventsResponseData}
   * @memberof GetCommunityEventsResponse
   */
  data: GetCommunityEventsResponseData
}
/**
 *
 * @export
 * @interface GetCommunityEventsResponseData
 */
export interface GetCommunityEventsResponseData {
  /**
   *
   * @type {Array<GetCommunityEventsResponseDataEventsInner>}
   * @memberof GetCommunityEventsResponseData
   */
  events: Array<GetCommunityEventsResponseDataEventsInner>
  /**
   *
   * @type {string}
   * @memberof GetCommunityEventsResponseData
   */
  nextCursor: string
  /**
   *
   * @type {boolean}
   * @memberof GetCommunityEventsResponseData
   */
  hasMore: boolean
  /**
   *
   * @type {boolean}
   * @memberof GetCommunityEventsResponseData
   */
  resyncRequired: boolean
}
/**
 * @type GetCommunityEventsResponseDataEventsInner
 *
 * @export
 */
export type GetCommunityEventsResponseDataEventsInner =
  | GetCommunityEventsResponseDataEventsInnerOneOf
  | GetCommunityEventsResponseDataEventsInnerOneOf1
  | GetCommunityEventsResponseDataEventsInnerOneOf2
/**
 *
 * @export
 * @interface GetCommunityEventsResponseDataEventsInnerOneOf
 */
export interface GetCommunityEventsResponseDataEventsInnerOneOf {
  /**
   *
   * @type {GetCommunityEventsResponseDataEventsInnerOneOfVersionEnum}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf
   */
  version: GetCommunityEventsResponseDataEventsInnerOneOfVersionEnum
  /**
   *
   * @type {GetCommunityEventsResponseDataEventsInnerOneOfKindEnum}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf
   */
  kind: GetCommunityEventsResponseDataEventsInnerOneOfKindEnum
  /**
   *
   * @type {GetCommunityEventsResponseDataEventsInnerOneOfResyncRequiredEnum}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf
   */
  resyncRequired: GetCommunityEventsResponseDataEventsInnerOneOfResyncRequiredEnum
}

/**
 * @export
 */
export const GetCommunityEventsResponseDataEventsInnerOneOfVersionEnum = {
  NUMBER_1: 1,
} as const
export type GetCommunityEventsResponseDataEventsInnerOneOfVersionEnum =
  (typeof GetCommunityEventsResponseDataEventsInnerOneOfVersionEnum)[keyof typeof GetCommunityEventsResponseDataEventsInnerOneOfVersionEnum]

/**
 * @export
 */
export const GetCommunityEventsResponseDataEventsInnerOneOfKindEnum = {
  resync: 'resync',
} as const
export type GetCommunityEventsResponseDataEventsInnerOneOfKindEnum =
  (typeof GetCommunityEventsResponseDataEventsInnerOneOfKindEnum)[keyof typeof GetCommunityEventsResponseDataEventsInnerOneOfKindEnum]

/**
 * @export
 */
export const GetCommunityEventsResponseDataEventsInnerOneOfResyncRequiredEnum = {
  true: true,
} as const
export type GetCommunityEventsResponseDataEventsInnerOneOfResyncRequiredEnum =
  (typeof GetCommunityEventsResponseDataEventsInnerOneOfResyncRequiredEnum)[keyof typeof GetCommunityEventsResponseDataEventsInnerOneOfResyncRequiredEnum]

/**
 *
 * @export
 * @interface GetCommunityEventsResponseDataEventsInnerOneOf1
 */
export interface GetCommunityEventsResponseDataEventsInnerOneOf1 {
  /**
   *
   * @type {GetCommunityEventsResponseDataEventsInnerOneOf1VersionEnum}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf1
   */
  version: GetCommunityEventsResponseDataEventsInnerOneOf1VersionEnum
  /**
   *
   * @type {GetCommunityEventsResponseDataEventsInnerOneOf1KindEnum}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf1
   */
  kind: GetCommunityEventsResponseDataEventsInnerOneOf1KindEnum
  /**
   *
   * @type {string}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf1
   */
  postId: string
  /**
   *
   * @type {string}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf1
   */
  commentId?: string
  /**
   *
   * @type {string}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf1
   */
  parentId?: string
  /**
   *
   * @type {string}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf1
   */
  communityRevision: string
}

/**
 * @export
 */
export const GetCommunityEventsResponseDataEventsInnerOneOf1VersionEnum = {
  NUMBER_1: 1,
} as const
export type GetCommunityEventsResponseDataEventsInnerOneOf1VersionEnum =
  (typeof GetCommunityEventsResponseDataEventsInnerOneOf1VersionEnum)[keyof typeof GetCommunityEventsResponseDataEventsInnerOneOf1VersionEnum]

/**
 * @export
 */
export const GetCommunityEventsResponseDataEventsInnerOneOf1KindEnum = {
  post_published: 'post.published',
  reactions_changed: 'reactions.changed',
  comment_published: 'comment.published',
  post_text_changed: 'post.text_changed',
} as const
export type GetCommunityEventsResponseDataEventsInnerOneOf1KindEnum =
  (typeof GetCommunityEventsResponseDataEventsInnerOneOf1KindEnum)[keyof typeof GetCommunityEventsResponseDataEventsInnerOneOf1KindEnum]

/**
 *
 * @export
 * @interface GetCommunityEventsResponseDataEventsInnerOneOf2
 */
export interface GetCommunityEventsResponseDataEventsInnerOneOf2 {
  /**
   *
   * @type {GetCommunityEventsResponseDataEventsInnerOneOf2VersionEnum}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf2
   */
  version: GetCommunityEventsResponseDataEventsInnerOneOf2VersionEnum
  /**
   *
   * @type {GetCommunityEventsResponseDataEventsInnerOneOf2KindEnum}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf2
   */
  kind: GetCommunityEventsResponseDataEventsInnerOneOf2KindEnum
  /**
   *
   * @type {string}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf2
   */
  postId: string
  /**
   *
   * @type {string}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf2
   */
  commentId: string
  /**
   *
   * @type {string}
   * @memberof GetCommunityEventsResponseDataEventsInnerOneOf2
   */
  privateRevision: string
}

/**
 * @export
 */
export const GetCommunityEventsResponseDataEventsInnerOneOf2VersionEnum = {
  NUMBER_1: 1,
} as const
export type GetCommunityEventsResponseDataEventsInnerOneOf2VersionEnum =
  (typeof GetCommunityEventsResponseDataEventsInnerOneOf2VersionEnum)[keyof typeof GetCommunityEventsResponseDataEventsInnerOneOf2VersionEnum]

/**
 * @export
 */
export const GetCommunityEventsResponseDataEventsInnerOneOf2KindEnum = {
  comment_status: 'comment.status',
} as const
export type GetCommunityEventsResponseDataEventsInnerOneOf2KindEnum =
  (typeof GetCommunityEventsResponseDataEventsInnerOneOf2KindEnum)[keyof typeof GetCommunityEventsResponseDataEventsInnerOneOf2KindEnum]

/**
 *
 * @export
 * @interface GetCommunityNotificationPreferences409Response
 */
export interface GetCommunityNotificationPreferences409Response {
  [key: string]: any | any
  /**
   *
   * @type {GetCommunityNotificationPreferences409ResponseStatusCodeEnum}
   * @memberof GetCommunityNotificationPreferences409Response
   */
  statusCode?: GetCommunityNotificationPreferences409ResponseStatusCodeEnum
  /**
   *
   * @type {GetCommunityNotificationPreferences409ResponseCodeEnum}
   * @memberof GetCommunityNotificationPreferences409Response
   */
  code: GetCommunityNotificationPreferences409ResponseCodeEnum
  /**
   *
   * @type {string}
   * @memberof GetCommunityNotificationPreferences409Response
   */
  message?: string
  /**
   *
   * @type {GetCommunityNotificationPreferences409ResponseCurrent}
   * @memberof GetCommunityNotificationPreferences409Response
   */
  current?: GetCommunityNotificationPreferences409ResponseCurrent
}

/**
 * @export
 */
export const GetCommunityNotificationPreferences409ResponseStatusCodeEnum = {
  NUMBER_409: 409,
} as const
export type GetCommunityNotificationPreferences409ResponseStatusCodeEnum =
  (typeof GetCommunityNotificationPreferences409ResponseStatusCodeEnum)[keyof typeof GetCommunityNotificationPreferences409ResponseStatusCodeEnum]

/**
 * @export
 */
export const GetCommunityNotificationPreferences409ResponseCodeEnum = {
  resync_required: 'resync_required',
  revision_conflict: 'revision_conflict',
  binding_changed: 'binding_changed',
  registration_limit: 'registration_limit',
} as const
export type GetCommunityNotificationPreferences409ResponseCodeEnum =
  (typeof GetCommunityNotificationPreferences409ResponseCodeEnum)[keyof typeof GetCommunityNotificationPreferences409ResponseCodeEnum]

/**
 *
 * @export
 * @interface GetCommunityNotificationPreferences409ResponseCurrent
 */
export interface GetCommunityNotificationPreferences409ResponseCurrent {
  /**
   *
   * @type {boolean}
   * @memberof GetCommunityNotificationPreferences409ResponseCurrent
   */
  enabled: boolean
  /**
   *
   * @type {boolean}
   * @memberof GetCommunityNotificationPreferences409ResponseCurrent
   */
  timezoneConfigured?: boolean
  /**
   *
   * @type {boolean}
   * @memberof GetCommunityNotificationPreferences409ResponseCurrent
   */
  quietHoursEnabled: boolean
  /**
   *
   * @type {boolean}
   * @memberof GetCommunityNotificationPreferences409ResponseCurrent
   */
  pushEnabled: boolean
  /**
   *
   * @type {string}
   * @memberof GetCommunityNotificationPreferences409ResponseCurrent
   */
  quietHoursStart: string
  /**
   *
   * @type {string}
   * @memberof GetCommunityNotificationPreferences409ResponseCurrent
   */
  quietHoursEnd: string
  /**
   * Invariant enforced at runtime and NOT expressible in this schema: the value must be a valid IANA timezone name as resolved by the host Intl database (for example America/New_York). Any other bounded string is rejected.
   * @type {string}
   * @memberof GetCommunityNotificationPreferences409ResponseCurrent
   */
  timezone: string
  /**
   *
   * @type {string}
   * @memberof GetCommunityNotificationPreferences409ResponseCurrent
   */
  revision: string
}
/**
 *
 * @export
 * @interface GetCommunityNotificationPreferencesResponse
 */
export interface GetCommunityNotificationPreferencesResponse {
  /**
   *
   * @type {GetCommunityNotificationPreferences409ResponseCurrent}
   * @memberof GetCommunityNotificationPreferencesResponse
   */
  data: GetCommunityNotificationPreferences409ResponseCurrent
}
/**
 *
 * @export
 * @interface GetCommunitySpotlight200Response
 */
export interface GetCommunitySpotlight200Response {
  /**
   *
   * @type {CommunitySponsoredSpotlightResponseData}
   * @memberof GetCommunitySpotlight200Response
   */
  data: CommunitySponsoredSpotlightResponseData
}
/**
 *
 * @export
 * @interface GetCommunitySpotlight400Response
 */
export interface GetCommunitySpotlight400Response {
  /**
   *
   * @type {GetCommunitySpotlight400ResponseStatusCodeEnum}
   * @memberof GetCommunitySpotlight400Response
   */
  statusCode: GetCommunitySpotlight400ResponseStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof GetCommunitySpotlight400Response
   */
  message: string
  /**
   *
   * @type {GetCommunitySpotlight400ResponseErrorEnum}
   * @memberof GetCommunitySpotlight400Response
   */
  error: GetCommunitySpotlight400ResponseErrorEnum
  /**
   *
   * @type {GetCommunitySpotlight400ResponseCodeEnum}
   * @memberof GetCommunitySpotlight400Response
   */
  code: GetCommunitySpotlight400ResponseCodeEnum
}

/**
 * @export
 */
export const GetCommunitySpotlight400ResponseStatusCodeEnum = {
  NUMBER_400: 400,
} as const
export type GetCommunitySpotlight400ResponseStatusCodeEnum =
  (typeof GetCommunitySpotlight400ResponseStatusCodeEnum)[keyof typeof GetCommunitySpotlight400ResponseStatusCodeEnum]

/**
 * @export
 */
export const GetCommunitySpotlight400ResponseErrorEnum = {
  Bad_Request: 'Bad Request',
} as const
export type GetCommunitySpotlight400ResponseErrorEnum =
  (typeof GetCommunitySpotlight400ResponseErrorEnum)[keyof typeof GetCommunitySpotlight400ResponseErrorEnum]

/**
 * @export
 */
export const GetCommunitySpotlight400ResponseCodeEnum = {
  invalid_cursor: 'invalid_cursor',
} as const
export type GetCommunitySpotlight400ResponseCodeEnum =
  (typeof GetCommunitySpotlight400ResponseCodeEnum)[keyof typeof GetCommunitySpotlight400ResponseCodeEnum]

/**
 *
 * @export
 * @interface GetCommunitySpotlight400ResponseAnyOf
 */
export interface GetCommunitySpotlight400ResponseAnyOf {
  /**
   *
   * @type {GetCommunitySpotlight400ResponseAnyOfStatusCodeEnum}
   * @memberof GetCommunitySpotlight400ResponseAnyOf
   */
  statusCode: GetCommunitySpotlight400ResponseAnyOfStatusCodeEnum
  /**
   *
   * @type {GetCommunitySpotlight400ResponseAnyOfCodeEnum}
   * @memberof GetCommunitySpotlight400ResponseAnyOf
   */
  code: GetCommunitySpotlight400ResponseAnyOfCodeEnum
  /**
   *
   * @type {string}
   * @memberof GetCommunitySpotlight400ResponseAnyOf
   */
  message: string
}

/**
 * @export
 */
export const GetCommunitySpotlight400ResponseAnyOfStatusCodeEnum = {
  NUMBER_400: 400,
} as const
export type GetCommunitySpotlight400ResponseAnyOfStatusCodeEnum =
  (typeof GetCommunitySpotlight400ResponseAnyOfStatusCodeEnum)[keyof typeof GetCommunitySpotlight400ResponseAnyOfStatusCodeEnum]

/**
 * @export
 */
export const GetCommunitySpotlight400ResponseAnyOfCodeEnum = {
  invalid_cursor: 'invalid_cursor',
} as const
export type GetCommunitySpotlight400ResponseAnyOfCodeEnum =
  (typeof GetCommunitySpotlight400ResponseAnyOfCodeEnum)[keyof typeof GetCommunitySpotlight400ResponseAnyOfCodeEnum]

/**
 *
 * @export
 * @interface GetCommunitySpotlight503Response
 */
export interface GetCommunitySpotlight503Response {
  /**
   *
   * @type {GetCommunitySpotlight503ResponseStatusCodeEnum}
   * @memberof GetCommunitySpotlight503Response
   */
  statusCode: GetCommunitySpotlight503ResponseStatusCodeEnum
  /**
   *
   * @type {GetCommunitySpotlight503ResponseCodeEnum}
   * @memberof GetCommunitySpotlight503Response
   */
  code: GetCommunitySpotlight503ResponseCodeEnum
  /**
   *
   * @type {number}
   * @memberof GetCommunitySpotlight503Response
   */
  retryAfterSeconds: number
  /**
   *
   * @type {string}
   * @memberof GetCommunitySpotlight503Response
   */
  message: string
  /**
   *
   * @type {string}
   * @memberof GetCommunitySpotlight503Response
   */
  error?: string
}

/**
 * @export
 */
export const GetCommunitySpotlight503ResponseStatusCodeEnum = {
  NUMBER_503: 503,
} as const
export type GetCommunitySpotlight503ResponseStatusCodeEnum =
  (typeof GetCommunitySpotlight503ResponseStatusCodeEnum)[keyof typeof GetCommunitySpotlight503ResponseStatusCodeEnum]

/**
 * @export
 */
export const GetCommunitySpotlight503ResponseCodeEnum = {
  unavailable: 'unavailable',
} as const
export type GetCommunitySpotlight503ResponseCodeEnum =
  (typeof GetCommunitySpotlight503ResponseCodeEnum)[keyof typeof GetCommunitySpotlight503ResponseCodeEnum]

/**
 *
 * @export
 * @interface GetModerationCase200Response
 */
export interface GetModerationCase200Response {
  /**
   *
   * @type {GetModerationCase200ResponseData}
   * @memberof GetModerationCase200Response
   */
  data: GetModerationCase200ResponseData
}
/**
 *
 * @export
 * @interface GetModerationCase200ResponseData
 */
export interface GetModerationCase200ResponseData {
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseData
   */
  caseId: string
  /**
   *
   * @type {GetModerationCase200ResponseDataSourceEnum}
   * @memberof GetModerationCase200ResponseData
   */
  source: GetModerationCase200ResponseDataSourceEnum
  /**
   *
   * @type {GetModerationCase200ResponseDataStatusEnum}
   * @memberof GetModerationCase200ResponseData
   */
  status: GetModerationCase200ResponseDataStatusEnum
  /**
   *
   * @type {GetModerationCase200ResponseDataRiskEnum}
   * @memberof GetModerationCase200ResponseData
   */
  risk: GetModerationCase200ResponseDataRiskEnum
  /**
   *
   * @type {GetModerationCase200ResponseDataSlaStateEnum}
   * @memberof GetModerationCase200ResponseData
   */
  slaState: GetModerationCase200ResponseDataSlaStateEnum
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseData
   */
  slaDueAt: string
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseData
   */
  acceptedAt: string
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseData
   */
  serverNow: string
  /**
   *
   * @type {number}
   * @memberof GetModerationCase200ResponseData
   */
  reportCount: number
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseData
   */
  locale: string | null
  /**
   *
   * @type {GetModerationCase200ResponseDataSubject}
   * @memberof GetModerationCase200ResponseData
   */
  subject: GetModerationCase200ResponseDataSubject
  /**
   *
   * @type {GetModerationCase200ResponseDataSnapshot}
   * @memberof GetModerationCase200ResponseData
   */
  snapshot: GetModerationCase200ResponseDataSnapshot
  /**
   *
   * @type {GetModerationCase200ResponseDataTarget}
   * @memberof GetModerationCase200ResponseData
   */
  target: GetModerationCase200ResponseDataTarget
  /**
   *
   * @type {GetModerationCase200ResponseDataFindings}
   * @memberof GetModerationCase200ResponseData
   */
  findings: GetModerationCase200ResponseDataFindings | null
  /**
   *
   * @type {Array<GetModerationCase200ResponseDataReportersInner>}
   * @memberof GetModerationCase200ResponseData
   */
  reporters: Array<GetModerationCase200ResponseDataReportersInner>
  /**
   *
   * @type {Array<GetModerationCase200ResponseDataPriorActionsInner>}
   * @memberof GetModerationCase200ResponseData
   */
  priorActions: Array<GetModerationCase200ResponseDataPriorActionsInner>
  /**
   *
   * @type {GetModerationCase200ResponseDataMedia}
   * @memberof GetModerationCase200ResponseData
   */
  media: GetModerationCase200ResponseDataMedia
  /**
   *
   * @type {boolean}
   * @memberof GetModerationCase200ResponseData
   */
  viewerConflict: boolean
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseData
   */
  revision: string
  /**
   *
   * @type {Array<GetModerationCase200ResponseDataAllowedActionsEnum>}
   * @memberof GetModerationCase200ResponseData
   */
  allowedActions: Array<GetModerationCase200ResponseDataAllowedActionsEnum>
  /**
   *
   * @type {Array<GetModerationCase200ResponseDataBanKindsEnum>}
   * @memberof GetModerationCase200ResponseData
   */
  banKinds: Array<GetModerationCase200ResponseDataBanKindsEnum>
  /**
   *
   * @type {boolean}
   * @memberof GetModerationCase200ResponseData
   */
  escalated: boolean
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseData
   */
  firstDecisionAt: string | null
  /**
   *
   * @type {GetModerationCase200ResponseDataSubjectStanding}
   * @memberof GetModerationCase200ResponseData
   */
  subjectStanding: GetModerationCase200ResponseDataSubjectStanding | null
}

/**
 * @export
 */
export const GetModerationCase200ResponseDataSourceEnum = {
  post: 'post',
  comment: 'comment',
} as const
export type GetModerationCase200ResponseDataSourceEnum =
  (typeof GetModerationCase200ResponseDataSourceEnum)[keyof typeof GetModerationCase200ResponseDataSourceEnum]

/**
 * @export
 */
export const GetModerationCase200ResponseDataStatusEnum = {
  open: 'open',
  resolved: 'resolved',
} as const
export type GetModerationCase200ResponseDataStatusEnum =
  (typeof GetModerationCase200ResponseDataStatusEnum)[keyof typeof GetModerationCase200ResponseDataStatusEnum]

/**
 * @export
 */
export const GetModerationCase200ResponseDataRiskEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type GetModerationCase200ResponseDataRiskEnum =
  (typeof GetModerationCase200ResponseDataRiskEnum)[keyof typeof GetModerationCase200ResponseDataRiskEnum]

/**
 * @export
 */
export const GetModerationCase200ResponseDataSlaStateEnum = {
  on_track: 'on_track',
  at_risk: 'at_risk',
  breached: 'breached',
  resolved: 'resolved',
} as const
export type GetModerationCase200ResponseDataSlaStateEnum =
  (typeof GetModerationCase200ResponseDataSlaStateEnum)[keyof typeof GetModerationCase200ResponseDataSlaStateEnum]

/**
 * @export
 */
export const GetModerationCase200ResponseDataAllowedActionsEnum = {
  resolve: 'resolve',
  release: 'release',
  takedown: 'takedown',
  escalate: 'escalate',
  ban: 'ban',
} as const
export type GetModerationCase200ResponseDataAllowedActionsEnum =
  (typeof GetModerationCase200ResponseDataAllowedActionsEnum)[keyof typeof GetModerationCase200ResponseDataAllowedActionsEnum]

/**
 * @export
 */
export const GetModerationCase200ResponseDataBanKindsEnum = {
  temporary: 'temporary',
  permanent: 'permanent',
} as const
export type GetModerationCase200ResponseDataBanKindsEnum =
  (typeof GetModerationCase200ResponseDataBanKindsEnum)[keyof typeof GetModerationCase200ResponseDataBanKindsEnum]

/**
 *
 * @export
 * @interface GetModerationCase200ResponseDataFindings
 */
export interface GetModerationCase200ResponseDataFindings {
  /**
   *
   * @type {Array<string>}
   * @memberof GetModerationCase200ResponseDataFindings
   */
  codes: Array<string>
  /**
   *
   * @type {Array<string>}
   * @memberof GetModerationCase200ResponseDataFindings
   */
  categories: Array<string>
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataFindings
   */
  engineVersion: string | null
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataFindings
   */
  operatorNote: string | null
}
/**
 * @type GetModerationCase200ResponseDataMedia
 *
 * @export
 */
export type GetModerationCase200ResponseDataMedia =
  | GetModerationCase200ResponseDataMediaOneOf
  | GetModerationCase200ResponseDataMediaOneOf1
/**
 *
 * @export
 * @interface GetModerationCase200ResponseDataMediaOneOf
 */
export interface GetModerationCase200ResponseDataMediaOneOf {
  /**
   *
   * @type {GetModerationCase200ResponseDataMediaOneOfStateEnum}
   * @memberof GetModerationCase200ResponseDataMediaOneOf
   */
  state: GetModerationCase200ResponseDataMediaOneOfStateEnum
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataMediaOneOf
   */
  url: string
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataMediaOneOf
   */
  expiresAt: string
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataMediaOneOf
   */
  altText: string | null
}

/**
 * @export
 */
export const GetModerationCase200ResponseDataMediaOneOfStateEnum = {
  available: 'available',
} as const
export type GetModerationCase200ResponseDataMediaOneOfStateEnum =
  (typeof GetModerationCase200ResponseDataMediaOneOfStateEnum)[keyof typeof GetModerationCase200ResponseDataMediaOneOfStateEnum]

/**
 *
 * @export
 * @interface GetModerationCase200ResponseDataMediaOneOf1
 */
export interface GetModerationCase200ResponseDataMediaOneOf1 {
  /**
   *
   * @type {GetModerationCase200ResponseDataMediaOneOf1StateEnum}
   * @memberof GetModerationCase200ResponseDataMediaOneOf1
   */
  state: GetModerationCase200ResponseDataMediaOneOf1StateEnum
  /**
   *
   * @type {GetModerationCase200ResponseDataMediaOneOf1ReasonEnum}
   * @memberof GetModerationCase200ResponseDataMediaOneOf1
   */
  reason: GetModerationCase200ResponseDataMediaOneOf1ReasonEnum
}

/**
 * @export
 */
export const GetModerationCase200ResponseDataMediaOneOf1StateEnum = {
  unavailable: 'unavailable',
} as const
export type GetModerationCase200ResponseDataMediaOneOf1StateEnum =
  (typeof GetModerationCase200ResponseDataMediaOneOf1StateEnum)[keyof typeof GetModerationCase200ResponseDataMediaOneOf1StateEnum]

/**
 * @export
 */
export const GetModerationCase200ResponseDataMediaOneOf1ReasonEnum = {
  target_erased: 'target_erased',
  anonymized: 'anonymized',
  purged: 'purged',
  no_image: 'no_image',
  signing_failed: 'signing_failed',
} as const
export type GetModerationCase200ResponseDataMediaOneOf1ReasonEnum =
  (typeof GetModerationCase200ResponseDataMediaOneOf1ReasonEnum)[keyof typeof GetModerationCase200ResponseDataMediaOneOf1ReasonEnum]

/**
 *
 * @export
 * @interface GetModerationCase200ResponseDataPriorActionsInner
 */
export interface GetModerationCase200ResponseDataPriorActionsInner {
  /**
   *
   * @type {GetModerationCase200ResponseDataPriorActionsInnerActorKindEnum}
   * @memberof GetModerationCase200ResponseDataPriorActionsInner
   */
  actorKind: GetModerationCase200ResponseDataPriorActionsInnerActorKindEnum
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataPriorActionsInner
   */
  action: string
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataPriorActionsInner
   */
  reason: string | null
  /**
   *
   * @type {boolean}
   * @memberof GetModerationCase200ResponseDataPriorActionsInner
   */
  reasonRemoved: boolean
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataPriorActionsInner
   */
  occurredAt: string
}

/**
 * @export
 */
export const GetModerationCase200ResponseDataPriorActionsInnerActorKindEnum = {
  screening: 'screening',
  reporter: 'reporter',
  operator: 'operator',
} as const
export type GetModerationCase200ResponseDataPriorActionsInnerActorKindEnum =
  (typeof GetModerationCase200ResponseDataPriorActionsInnerActorKindEnum)[keyof typeof GetModerationCase200ResponseDataPriorActionsInnerActorKindEnum]

/**
 *
 * @export
 * @interface GetModerationCase200ResponseDataReportersInner
 */
export interface GetModerationCase200ResponseDataReportersInner {
  /**
   *
   * @type {GetModerationCase200ResponseDataReportersInnerIdentity}
   * @memberof GetModerationCase200ResponseDataReportersInner
   */
  identity: GetModerationCase200ResponseDataReportersInnerIdentity
  /**
   *
   * @type {GetModerationCase200ResponseDataReportersInnerOriginEnum}
   * @memberof GetModerationCase200ResponseDataReportersInner
   */
  origin: GetModerationCase200ResponseDataReportersInnerOriginEnum
  /**
   *
   * @type {GetModerationCase200ResponseDataReportersInnerReasonEnum}
   * @memberof GetModerationCase200ResponseDataReportersInner
   */
  reason: GetModerationCase200ResponseDataReportersInnerReasonEnum
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataReportersInner
   */
  details: string | null
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataReportersInner
   */
  reportedAt: string
  /**
   *
   * @type {boolean}
   * @memberof GetModerationCase200ResponseDataReportersInner
   */
  resolved: boolean
}

/**
 * @export
 */
export const GetModerationCase200ResponseDataReportersInnerOriginEnum = {
  member: 'member',
  screening: 'screening',
} as const
export type GetModerationCase200ResponseDataReportersInnerOriginEnum =
  (typeof GetModerationCase200ResponseDataReportersInnerOriginEnum)[keyof typeof GetModerationCase200ResponseDataReportersInnerOriginEnum]

/**
 * @export
 */
export const GetModerationCase200ResponseDataReportersInnerReasonEnum = {
  spam: 'spam',
  harassment: 'harassment',
  inappropriate_content: 'inappropriate_content',
  hate_speech: 'hate_speech',
  violence: 'violence',
  other: 'other',
} as const
export type GetModerationCase200ResponseDataReportersInnerReasonEnum =
  (typeof GetModerationCase200ResponseDataReportersInnerReasonEnum)[keyof typeof GetModerationCase200ResponseDataReportersInnerReasonEnum]

/**
 *
 * @export
 * @interface GetModerationCase200ResponseDataReportersInnerIdentity
 */
export interface GetModerationCase200ResponseDataReportersInnerIdentity {
  /**
   *
   * @type {GetModerationCase200ResponseDataReportersInnerIdentityStateEnum}
   * @memberof GetModerationCase200ResponseDataReportersInnerIdentity
   */
  state: GetModerationCase200ResponseDataReportersInnerIdentityStateEnum
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataReportersInnerIdentity
   */
  alias: string | null
}

/**
 * @export
 */
export const GetModerationCase200ResponseDataReportersInnerIdentityStateEnum = {
  alias: 'alias',
  erased: 'erased',
  unknown: 'unknown',
} as const
export type GetModerationCase200ResponseDataReportersInnerIdentityStateEnum =
  (typeof GetModerationCase200ResponseDataReportersInnerIdentityStateEnum)[keyof typeof GetModerationCase200ResponseDataReportersInnerIdentityStateEnum]

/**
 *
 * @export
 * @interface GetModerationCase200ResponseDataSnapshot
 */
export interface GetModerationCase200ResponseDataSnapshot {
  /**
   *
   * @type {boolean}
   * @memberof GetModerationCase200ResponseDataSnapshot
   */
  available: boolean
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataSnapshot
   */
  title?: string | null
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataSnapshot
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataSnapshot
   */
  altText: string | null
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataSnapshot
   */
  body: string | null
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataSnapshot
   */
  climateBand: string | null
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataSnapshot
   */
  capturedAt: string | null
}
/**
 *
 * @export
 * @interface GetModerationCase200ResponseDataSubject
 */
export interface GetModerationCase200ResponseDataSubject {
  /**
   *
   * @type {GetModerationCase200ResponseDataSubjectStateEnum}
   * @memberof GetModerationCase200ResponseDataSubject
   */
  state: GetModerationCase200ResponseDataSubjectStateEnum
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataSubject
   */
  alias: string | null
}

/**
 * @export
 */
export const GetModerationCase200ResponseDataSubjectStateEnum = {
  alias: 'alias',
  erased: 'erased',
  unknown: 'unknown',
} as const
export type GetModerationCase200ResponseDataSubjectStateEnum =
  (typeof GetModerationCase200ResponseDataSubjectStateEnum)[keyof typeof GetModerationCase200ResponseDataSubjectStateEnum]

/**
 *
 * @export
 * @interface GetModerationCase200ResponseDataSubjectStanding
 */
export interface GetModerationCase200ResponseDataSubjectStanding {
  /**
   *
   * @type {boolean}
   * @memberof GetModerationCase200ResponseDataSubjectStanding
   */
  active: boolean
  /**
   *
   * @type {GetModerationCase200ResponseDataSubjectStandingSanction}
   * @memberof GetModerationCase200ResponseDataSubjectStanding
   */
  sanction: GetModerationCase200ResponseDataSubjectStandingSanction | null
  /**
   *
   * @type {number}
   * @memberof GetModerationCase200ResponseDataSubjectStanding
   */
  priorBanCount: number
  /**
   *
   * @type {Array<GetModerationCase200ResponseDataSubjectStandingAllowedAppealStepsEnum>}
   * @memberof GetModerationCase200ResponseDataSubjectStanding
   */
  allowedAppealSteps: Array<GetModerationCase200ResponseDataSubjectStandingAllowedAppealStepsEnum>
}

/**
 * @export
 */
export const GetModerationCase200ResponseDataSubjectStandingAllowedAppealStepsEnum = {
  requested: 'requested',
  upheld: 'upheld',
  overturned: 'overturned',
} as const
export type GetModerationCase200ResponseDataSubjectStandingAllowedAppealStepsEnum =
  (typeof GetModerationCase200ResponseDataSubjectStandingAllowedAppealStepsEnum)[keyof typeof GetModerationCase200ResponseDataSubjectStandingAllowedAppealStepsEnum]

/**
 * @type GetModerationCase200ResponseDataSubjectStandingSanction
 *
 * @export
 */
export type GetModerationCase200ResponseDataSubjectStandingSanction =
  | GetModerationCase200ResponseDataSubjectStandingSanctionOneOf
  | GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1
/**
 *
 * @export
 * @interface GetModerationCase200ResponseDataSubjectStandingSanctionOneOf
 */
export interface GetModerationCase200ResponseDataSubjectStandingSanctionOneOf {
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataSubjectStandingSanctionOneOf
   */
  sanctionId: string
  /**
   *
   * @type {GetModerationCase200ResponseDataSubjectStandingSanctionOneOfKindEnum}
   * @memberof GetModerationCase200ResponseDataSubjectStandingSanctionOneOf
   */
  kind: GetModerationCase200ResponseDataSubjectStandingSanctionOneOfKindEnum
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataSubjectStandingSanctionOneOf
   */
  expiresAt: string
  /**
   *
   * @type {GetModerationCase200ResponseDataSubjectStandingSanctionOneOfAppealStatusEnum}
   * @memberof GetModerationCase200ResponseDataSubjectStandingSanctionOneOf
   */
  appealStatus: GetModerationCase200ResponseDataSubjectStandingSanctionOneOfAppealStatusEnum
}

/**
 * @export
 */
export const GetModerationCase200ResponseDataSubjectStandingSanctionOneOfKindEnum = {
  temporary: 'temporary',
} as const
export type GetModerationCase200ResponseDataSubjectStandingSanctionOneOfKindEnum =
  (typeof GetModerationCase200ResponseDataSubjectStandingSanctionOneOfKindEnum)[keyof typeof GetModerationCase200ResponseDataSubjectStandingSanctionOneOfKindEnum]

/**
 * @export
 */
export const GetModerationCase200ResponseDataSubjectStandingSanctionOneOfAppealStatusEnum =
  {
    not_requested: 'not_requested',
    requested: 'requested',
    upheld: 'upheld',
    overturned: 'overturned',
  } as const
export type GetModerationCase200ResponseDataSubjectStandingSanctionOneOfAppealStatusEnum =
  (typeof GetModerationCase200ResponseDataSubjectStandingSanctionOneOfAppealStatusEnum)[keyof typeof GetModerationCase200ResponseDataSubjectStandingSanctionOneOfAppealStatusEnum]

/**
 *
 * @export
 * @interface GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1
 */
export interface GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1 {
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1
   */
  sanctionId: string
  /**
   *
   * @type {GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1KindEnum}
   * @memberof GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1
   */
  kind: GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1KindEnum
  /**
   *
   * @type {null}
   * @memberof GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1
   */
  expiresAt: null
  /**
   *
   * @type {GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1AppealStatusEnum}
   * @memberof GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1
   */
  appealStatus: GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1AppealStatusEnum
}

/**
 * @export
 */
export const GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1KindEnum = {
  permanent: 'permanent',
} as const
export type GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1KindEnum =
  (typeof GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1KindEnum)[keyof typeof GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1KindEnum]

/**
 * @export
 */
export const GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1AppealStatusEnum =
  {
    not_requested: 'not_requested',
    requested: 'requested',
    upheld: 'upheld',
    overturned: 'overturned',
  } as const
export type GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1AppealStatusEnum =
  (typeof GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1AppealStatusEnum)[keyof typeof GetModerationCase200ResponseDataSubjectStandingSanctionOneOf1AppealStatusEnum]

/**
 *
 * @export
 * @interface GetModerationCase200ResponseDataTarget
 */
export interface GetModerationCase200ResponseDataTarget {
  /**
   *
   * @type {GetModerationCase200ResponseDataTargetStateEnum}
   * @memberof GetModerationCase200ResponseDataTarget
   */
  state: GetModerationCase200ResponseDataTargetStateEnum
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataTarget
   */
  status: string | null
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataTarget
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof GetModerationCase200ResponseDataTarget
   */
  parentBody: string | null
}

/**
 * @export
 */
export const GetModerationCase200ResponseDataTargetStateEnum = {
  live: 'live',
  erased: 'erased',
} as const
export type GetModerationCase200ResponseDataTargetStateEnum =
  (typeof GetModerationCase200ResponseDataTargetStateEnum)[keyof typeof GetModerationCase200ResponseDataTargetStateEnum]

/**
 *
 * @export
 * @interface GetModerationEvidenceAvailability200Response
 */
export interface GetModerationEvidenceAvailability200Response {
  /**
   *
   * @type {GetModerationEvidenceAvailability200ResponseData}
   * @memberof GetModerationEvidenceAvailability200Response
   */
  data: GetModerationEvidenceAvailability200ResponseData
}
/**
 *
 * @export
 * @interface GetModerationEvidenceAvailability200ResponseData
 */
export interface GetModerationEvidenceAvailability200ResponseData {
  /**
   *
   * @type {boolean}
   * @memberof GetModerationEvidenceAvailability200ResponseData
   */
  rangeExport: boolean
}
/**
 *
 * @export
 * @interface GetModerationSla200Response
 */
export interface GetModerationSla200Response {
  /**
   *
   * @type {GetModerationSla200ResponseData}
   * @memberof GetModerationSla200Response
   */
  data: GetModerationSla200ResponseData
}
/**
 *
 * @export
 * @interface GetModerationSla200ResponseData
 */
export interface GetModerationSla200ResponseData {
  /**
   *
   * @type {string}
   * @memberof GetModerationSla200ResponseData
   */
  serverNow: string
  /**
   *
   * @type {GetModerationSla200ResponseDataMonitor}
   * @memberof GetModerationSla200ResponseData
   */
  monitor: GetModerationSla200ResponseDataMonitor
  /**
   *
   * @type {GetModerationSla200ResponseDataQueue}
   * @memberof GetModerationSla200ResponseData
   */
  queue: GetModerationSla200ResponseDataQueue
  /**
   *
   * @type {GetModerationSla200ResponseDataResolution}
   * @memberof GetModerationSla200ResponseData
   */
  resolution: GetModerationSla200ResponseDataResolution
  /**
   *
   * @type {GetModerationSla200ResponseDataAlerts}
   * @memberof GetModerationSla200ResponseData
   */
  alerts: GetModerationSla200ResponseDataAlerts
  /**
   *
   * @type {GetModerationSla200ResponseDataScreening}
   * @memberof GetModerationSla200ResponseData
   */
  screening: GetModerationSla200ResponseDataScreening
  /**
   *
   * @type {Array<GetModerationSla200ResponseDataRecentAlertsInner>}
   * @memberof GetModerationSla200ResponseData
   */
  recentAlerts: Array<GetModerationSla200ResponseDataRecentAlertsInner>
}
/**
 *
 * @export
 * @interface GetModerationSla200ResponseDataAlerts
 */
export interface GetModerationSla200ResponseDataAlerts {
  /**
   *
   * @type {number}
   * @memberof GetModerationSla200ResponseDataAlerts
   */
  pending: number
  /**
   *
   * @type {number}
   * @memberof GetModerationSla200ResponseDataAlerts
   */
  failing: number
  /**
   *
   * @type {number}
   * @memberof GetModerationSla200ResponseDataAlerts
   */
  consoleOnly: number
}
/**
 *
 * @export
 * @interface GetModerationSla200ResponseDataMonitor
 */
export interface GetModerationSla200ResponseDataMonitor {
  /**
   *
   * @type {string}
   * @memberof GetModerationSla200ResponseDataMonitor
   */
  lastSweepAt: string | null
  /**
   *
   * @type {boolean}
   * @memberof GetModerationSla200ResponseDataMonitor
   */
  stale: boolean
  /**
   *
   * @type {GetModerationSla200ResponseDataMonitorChannelEnum}
   * @memberof GetModerationSla200ResponseDataMonitor
   */
  channel: GetModerationSla200ResponseDataMonitorChannelEnum | null
}

/**
 * @export
 */
export const GetModerationSla200ResponseDataMonitorChannelEnum = {
  webhook: 'webhook',
  push: 'push',
  console: 'console',
} as const
export type GetModerationSla200ResponseDataMonitorChannelEnum =
  (typeof GetModerationSla200ResponseDataMonitorChannelEnum)[keyof typeof GetModerationSla200ResponseDataMonitorChannelEnum]

/**
 *
 * @export
 * @interface GetModerationSla200ResponseDataQueue
 */
export interface GetModerationSla200ResponseDataQueue {
  /**
   *
   * @type {number}
   * @memberof GetModerationSla200ResponseDataQueue
   */
  onTrack: number
  /**
   *
   * @type {number}
   * @memberof GetModerationSla200ResponseDataQueue
   */
  atRisk: number
  /**
   *
   * @type {number}
   * @memberof GetModerationSla200ResponseDataQueue
   */
  breached: number
  /**
   *
   * @type {number}
   * @memberof GetModerationSla200ResponseDataQueue
   */
  escalated: number
  /**
   *
   * @type {string}
   * @memberof GetModerationSla200ResponseDataQueue
   */
  oldestDueAt: string | null
}
/**
 *
 * @export
 * @interface GetModerationSla200ResponseDataRecentAlertsInner
 */
export interface GetModerationSla200ResponseDataRecentAlertsInner {
  /**
   *
   * @type {string}
   * @memberof GetModerationSla200ResponseDataRecentAlertsInner
   */
  id: string
  /**
   *
   * @type {GetModerationSla200ResponseDataRecentAlertsInnerKindEnum}
   * @memberof GetModerationSla200ResponseDataRecentAlertsInner
   */
  kind: GetModerationSla200ResponseDataRecentAlertsInnerKindEnum
  /**
   *
   * @type {string}
   * @memberof GetModerationSla200ResponseDataRecentAlertsInner
   */
  caseId: string
  /**
   *
   * @type {GetModerationSla200ResponseDataRecentAlertsInnerSourceEnum}
   * @memberof GetModerationSla200ResponseDataRecentAlertsInner
   */
  source: GetModerationSla200ResponseDataRecentAlertsInnerSourceEnum
  /**
   *
   * @type {GetModerationSla200ResponseDataRecentAlertsInnerRiskEnum}
   * @memberof GetModerationSla200ResponseDataRecentAlertsInner
   */
  risk: GetModerationSla200ResponseDataRecentAlertsInnerRiskEnum
  /**
   *
   * @type {string}
   * @memberof GetModerationSla200ResponseDataRecentAlertsInner
   */
  slaDueAt: string
  /**
   *
   * @type {string}
   * @memberof GetModerationSla200ResponseDataRecentAlertsInner
   */
  detectedAt: string
  /**
   *
   * @type {GetModerationSla200ResponseDataRecentAlertsInnerDeliveryEnum}
   * @memberof GetModerationSla200ResponseDataRecentAlertsInner
   */
  delivery: GetModerationSla200ResponseDataRecentAlertsInnerDeliveryEnum
  /**
   *
   * @type {number}
   * @memberof GetModerationSla200ResponseDataRecentAlertsInner
   */
  attempts: number
  /**
   *
   * @type {GetModerationSla200ResponseDataRecentAlertsInnerLastErrorCodeEnum}
   * @memberof GetModerationSla200ResponseDataRecentAlertsInner
   */
  lastErrorCode: GetModerationSla200ResponseDataRecentAlertsInnerLastErrorCodeEnum | null
  /**
   *
   * @type {string}
   * @memberof GetModerationSla200ResponseDataRecentAlertsInner
   */
  deliveredAt: string | null
}

/**
 * @export
 */
export const GetModerationSla200ResponseDataRecentAlertsInnerKindEnum = {
  at_risk: 'at_risk',
  breached: 'breached',
  escalated: 'escalated',
} as const
export type GetModerationSla200ResponseDataRecentAlertsInnerKindEnum =
  (typeof GetModerationSla200ResponseDataRecentAlertsInnerKindEnum)[keyof typeof GetModerationSla200ResponseDataRecentAlertsInnerKindEnum]

/**
 * @export
 */
export const GetModerationSla200ResponseDataRecentAlertsInnerSourceEnum = {
  post: 'post',
  comment: 'comment',
} as const
export type GetModerationSla200ResponseDataRecentAlertsInnerSourceEnum =
  (typeof GetModerationSla200ResponseDataRecentAlertsInnerSourceEnum)[keyof typeof GetModerationSla200ResponseDataRecentAlertsInnerSourceEnum]

/**
 * @export
 */
export const GetModerationSla200ResponseDataRecentAlertsInnerRiskEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type GetModerationSla200ResponseDataRecentAlertsInnerRiskEnum =
  (typeof GetModerationSla200ResponseDataRecentAlertsInnerRiskEnum)[keyof typeof GetModerationSla200ResponseDataRecentAlertsInnerRiskEnum]

/**
 * @export
 */
export const GetModerationSla200ResponseDataRecentAlertsInnerDeliveryEnum = {
  pending: 'pending',
  delivered: 'delivered',
  console_only: 'console_only',
  superseded: 'superseded',
} as const
export type GetModerationSla200ResponseDataRecentAlertsInnerDeliveryEnum =
  (typeof GetModerationSla200ResponseDataRecentAlertsInnerDeliveryEnum)[keyof typeof GetModerationSla200ResponseDataRecentAlertsInnerDeliveryEnum]

/**
 * @export
 */
export const GetModerationSla200ResponseDataRecentAlertsInnerLastErrorCodeEnum = {
  timeout: 'timeout',
  network: 'network',
  http_3xx: 'http_3xx',
  http_4xx: 'http_4xx',
  http_5xx: 'http_5xx',
  invalid_config: 'invalid_config',
  interrupted: 'interrupted',
} as const
export type GetModerationSla200ResponseDataRecentAlertsInnerLastErrorCodeEnum =
  (typeof GetModerationSla200ResponseDataRecentAlertsInnerLastErrorCodeEnum)[keyof typeof GetModerationSla200ResponseDataRecentAlertsInnerLastErrorCodeEnum]

/**
 *
 * @export
 * @interface GetModerationSla200ResponseDataResolution
 */
export interface GetModerationSla200ResponseDataResolution {
  /**
   *
   * @type {GetModerationSla200ResponseDataResolutionWindowDaysEnum}
   * @memberof GetModerationSla200ResponseDataResolution
   */
  windowDays: GetModerationSla200ResponseDataResolutionWindowDaysEnum
  /**
   *
   * @type {number}
   * @memberof GetModerationSla200ResponseDataResolution
   */
  resolved: number
  /**
   *
   * @type {number}
   * @memberof GetModerationSla200ResponseDataResolution
   */
  withinSla: number
  /**
   *
   * @type {number}
   * @memberof GetModerationSla200ResponseDataResolution
   */
  late: number
}

/**
 * @export
 */
export const GetModerationSla200ResponseDataResolutionWindowDaysEnum = {
  NUMBER_7: 7,
} as const
export type GetModerationSla200ResponseDataResolutionWindowDaysEnum =
  (typeof GetModerationSla200ResponseDataResolutionWindowDaysEnum)[keyof typeof GetModerationSla200ResponseDataResolutionWindowDaysEnum]

/**
 *
 * @export
 * @interface GetModerationSla200ResponseDataScreening
 */
export interface GetModerationSla200ResponseDataScreening {
  /**
   *
   * @type {string}
   * @memberof GetModerationSla200ResponseDataScreening
   */
  oldestPendingReviewAt: string | null
}
/**
 *
 * @export
 * @interface GetModerationSla503Response
 */
export interface GetModerationSla503Response {
  /**
   *
   * @type {number}
   * @memberof GetModerationSla503Response
   */
  statusCode: number
  /**
   *
   * @type {GetModerationSla503ResponseCodeEnum}
   * @memberof GetModerationSla503Response
   */
  code: GetModerationSla503ResponseCodeEnum
  /**
   *
   * @type {string}
   * @memberof GetModerationSla503Response
   */
  message: string
}

/**
 * @export
 */
export const GetModerationSla503ResponseCodeEnum = {
  moderation_sla_disabled: 'moderation_sla_disabled',
} as const
export type GetModerationSla503ResponseCodeEnum =
  (typeof GetModerationSla503ResponseCodeEnum)[keyof typeof GetModerationSla503ResponseCodeEnum]

/**
 *
 * @export
 * @interface GetPushRegistrationsResponse
 */
export interface GetPushRegistrationsResponse {
  /**
   *
   * @type {GetPushRegistrationsResponseData}
   * @memberof GetPushRegistrationsResponse
   */
  data: GetPushRegistrationsResponseData
}
/**
 *
 * @export
 * @interface GetPushRegistrationsResponseData
 */
export interface GetPushRegistrationsResponseData {
  /**
   *
   * @type {Array<RegisterPushTokenResponseData>}
   * @memberof GetPushRegistrationsResponseData
   */
  registrations: Array<RegisterPushTokenResponseData>
}
/**
 *
 * @export
 * @interface GetShareCardCapabilities200Response
 */
export interface GetShareCardCapabilities200Response {
  /**
   *
   * @type {GetShareCardCapabilities200ResponseData}
   * @memberof GetShareCardCapabilities200Response
   */
  data: GetShareCardCapabilities200ResponseData
}
/**
 *
 * @export
 * @interface GetShareCardCapabilities200ResponseData
 */
export interface GetShareCardCapabilities200ResponseData {
  /**
   *
   * @type {boolean}
   * @memberof GetShareCardCapabilities200ResponseData
   */
  nativeShare: boolean
}
/**
 *
 * @export
 * @interface GuardianConsentInput
 */
export interface GuardianConsentInput {
  /**
   *
   * @type {string}
   * @memberof GuardianConsentInput
   */
  guardianId: string
  /**
   *
   * @type {string}
   * @memberof GuardianConsentInput
   */
  teenId: string
  /**
   *
   * @type {string}
   * @memberof GuardianConsentInput
   */
  consentLevel: string
  /**
   *
   * @type {string}
   * @memberof GuardianConsentInput
   */
  timestamp?: string
}
/**
 *
 * @export
 * @interface GuardianConsentRevokeInput
 */
export interface GuardianConsentRevokeInput {
  /**
   *
   * @type {string}
   * @memberof GuardianConsentRevokeInput
   */
  guardianId: string
  /**
   *
   * @type {string}
   * @memberof GuardianConsentRevokeInput
   */
  teenId: string
}
/**
 *
 * @export
 * @interface GuardianConsentRevokeResponse
 */
export interface GuardianConsentRevokeResponse {
  /**
   *
   * @type {string}
   * @memberof GuardianConsentRevokeResponse
   */
  guardianId: string
  /**
   *
   * @type {string}
   * @memberof GuardianConsentRevokeResponse
   */
  teenId: string
  /**
   *
   * @type {string}
   * @memberof GuardianConsentRevokeResponse
   */
  revokedAt: string
  /**
   *
   * @type {number}
   * @memberof GuardianConsentRevokeResponse
   */
  remainingActiveGuardians: number
  /**
   *
   * @type {boolean}
   * @memberof GuardianConsentRevokeResponse
   */
  sessionInvalidated: boolean
  /**
   *
   * @type {boolean}
   * @memberof GuardianConsentRevokeResponse
   */
  notificationQueued: boolean
}
/**
 *
 * @export
 * @interface GuardianInvitationAcceptInput
 */
export interface GuardianInvitationAcceptInput {
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationAcceptInput
   */
  token: string
}
/**
 *
 * @export
 * @interface GuardianInvitationAcceptResponse
 */
export interface GuardianInvitationAcceptResponse {
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationAcceptResponse
   */
  teenId: string
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationAcceptResponse
   */
  teenEmail: string
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationAcceptResponse
   */
  guardianId: string
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationAcceptResponse
   */
  guardianEmail: string
  /**
   *
   * @type {GuardianInvitationAcceptResponseConsentLevelEnum}
   * @memberof GuardianInvitationAcceptResponse
   */
  consentLevel: GuardianInvitationAcceptResponseConsentLevelEnum
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationAcceptResponse
   */
  grantedAt: string
}

/**
 * @export
 */
export const GuardianInvitationAcceptResponseConsentLevelEnum = {
  read_only: 'read_only',
  full_access: 'full_access',
} as const
export type GuardianInvitationAcceptResponseConsentLevelEnum =
  (typeof GuardianInvitationAcceptResponseConsentLevelEnum)[keyof typeof GuardianInvitationAcceptResponseConsentLevelEnum]

/**
 *
 * @export
 * @interface GuardianInvitationInput
 */
export interface GuardianInvitationInput {
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationInput
   */
  teenId: string
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationInput
   */
  guardianEmail: string
  /**
   *
   * @type {GuardianInvitationInputConsentLevelEnum}
   * @memberof GuardianInvitationInput
   */
  consentLevel?: GuardianInvitationInputConsentLevelEnum
}

/**
 * @export
 */
export const GuardianInvitationInputConsentLevelEnum = {
  read_only: 'read_only',
  full_access: 'full_access',
} as const
export type GuardianInvitationInputConsentLevelEnum =
  (typeof GuardianInvitationInputConsentLevelEnum)[keyof typeof GuardianInvitationInputConsentLevelEnum]

/**
 *
 * @export
 * @interface GuardianInvitationResponse
 */
export interface GuardianInvitationResponse {
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationResponse
   */
  invitationId: string
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationResponse
   */
  teenId: string
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationResponse
   */
  guardianEmail: string
  /**
   *
   * @type {GuardianInvitationResponseConsentLevelEnum}
   * @memberof GuardianInvitationResponse
   */
  consentLevel: GuardianInvitationResponseConsentLevelEnum
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationResponse
   */
  expiresAt: string
  /**
   *
   * @type {string}
   * @memberof GuardianInvitationResponse
   */
  invitationLink: string
  /**
   *
   * @type {boolean}
   * @memberof GuardianInvitationResponse
   */
  deliveryQueued: boolean
}

/**
 * @export
 */
export const GuardianInvitationResponseConsentLevelEnum = {
  read_only: 'read_only',
  full_access: 'full_access',
} as const
export type GuardianInvitationResponseConsentLevelEnum =
  (typeof GuardianInvitationResponseConsentLevelEnum)[keyof typeof GuardianInvitationResponseConsentLevelEnum]

/**
 *
 * @export
 * @interface InternalServerErrorHttpError
 */
export interface InternalServerErrorHttpError {
  /**
   *
   * @type {InternalServerErrorHttpErrorStatusCodeEnum}
   * @memberof InternalServerErrorHttpError
   */
  statusCode: InternalServerErrorHttpErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof InternalServerErrorHttpError
   */
  message: string
  /**
   *
   * @type {InternalServerErrorHttpErrorErrorEnum}
   * @memberof InternalServerErrorHttpError
   */
  error: InternalServerErrorHttpErrorErrorEnum
}

/**
 * @export
 */
export const InternalServerErrorHttpErrorStatusCodeEnum = {
  NUMBER_500: 500,
} as const
export type InternalServerErrorHttpErrorStatusCodeEnum =
  (typeof InternalServerErrorHttpErrorStatusCodeEnum)[keyof typeof InternalServerErrorHttpErrorStatusCodeEnum]

/**
 * @export
 */
export const InternalServerErrorHttpErrorErrorEnum = {
  Internal_Server_Error: 'Internal Server Error',
} as const
export type InternalServerErrorHttpErrorErrorEnum =
  (typeof InternalServerErrorHttpErrorErrorEnum)[keyof typeof InternalServerErrorHttpErrorErrorEnum]

/**
 *
 * @export
 * @interface LatestWeatherPathParams
 */
export interface LatestWeatherPathParams {
  /**
   * Canonical weather location key.
   * @type {string}
   * @memberof LatestWeatherPathParams
   */
  locationKey: string
}
/**
 *
 * @export
 * @interface LatestWeatherResponse
 */
export interface LatestWeatherResponse {
  /**
   *
   * @type {LatestWeatherResponseData}
   * @memberof LatestWeatherResponse
   */
  data: LatestWeatherResponseData
}
/**
 * @type LatestWeatherResponseData
 *
 * @export
 */
export type LatestWeatherResponseData =
  | LatestWeatherResponseDataOneOf
  | LatestWeatherResponseDataOneOf1
  | LatestWeatherResponseDataOneOf2
  | LatestWeatherResponseDataOneOf3
/**
 *
 * @export
 * @interface LatestWeatherResponseDataOneOf
 */
export interface LatestWeatherResponseDataOneOf {
  /**
   *
   * @type {LatestWeatherResponseDataOneOfStatusEnum}
   * @memberof LatestWeatherResponseDataOneOf
   */
  status: LatestWeatherResponseDataOneOfStatusEnum
  /**
   *
   * @type {LatestWeatherResponseDataOneOfWeather}
   * @memberof LatestWeatherResponseDataOneOf
   */
  weather: LatestWeatherResponseDataOneOfWeather
}

/**
 * @export
 */
export const LatestWeatherResponseDataOneOfStatusEnum = {
  fresh: 'fresh',
} as const
export type LatestWeatherResponseDataOneOfStatusEnum =
  (typeof LatestWeatherResponseDataOneOfStatusEnum)[keyof typeof LatestWeatherResponseDataOneOfStatusEnum]

/**
 *
 * @export
 * @interface LatestWeatherResponseDataOneOf1
 */
export interface LatestWeatherResponseDataOneOf1 {
  /**
   *
   * @type {LatestWeatherResponseDataOneOf1StatusEnum}
   * @memberof LatestWeatherResponseDataOneOf1
   */
  status: LatestWeatherResponseDataOneOf1StatusEnum
  /**
   *
   * @type {LatestWeatherResponseDataOneOfWeather}
   * @memberof LatestWeatherResponseDataOneOf1
   */
  weather: LatestWeatherResponseDataOneOfWeather
  /**
   *
   * @type {LatestWeatherResponseDataOneOf1MessageEnum}
   * @memberof LatestWeatherResponseDataOneOf1
   */
  message: LatestWeatherResponseDataOneOf1MessageEnum
}

/**
 * @export
 */
export const LatestWeatherResponseDataOneOf1StatusEnum = {
  cached: 'cached',
} as const
export type LatestWeatherResponseDataOneOf1StatusEnum =
  (typeof LatestWeatherResponseDataOneOf1StatusEnum)[keyof typeof LatestWeatherResponseDataOneOf1StatusEnum]

/**
 * @export
 */
export const LatestWeatherResponseDataOneOf1MessageEnum = {
  Using_recently_cached_weather_data: 'Using recently cached weather data.',
} as const
export type LatestWeatherResponseDataOneOf1MessageEnum =
  (typeof LatestWeatherResponseDataOneOf1MessageEnum)[keyof typeof LatestWeatherResponseDataOneOf1MessageEnum]

/**
 *
 * @export
 * @interface LatestWeatherResponseDataOneOf2
 */
export interface LatestWeatherResponseDataOneOf2 {
  /**
   *
   * @type {LatestWeatherResponseDataOneOf2StatusEnum}
   * @memberof LatestWeatherResponseDataOneOf2
   */
  status: LatestWeatherResponseDataOneOf2StatusEnum
  /**
   *
   * @type {LatestWeatherResponseDataOneOfWeather}
   * @memberof LatestWeatherResponseDataOneOf2
   */
  weather: LatestWeatherResponseDataOneOfWeather
  /**
   *
   * @type {LatestWeatherResponseDataOneOf2MessageEnum}
   * @memberof LatestWeatherResponseDataOneOf2
   */
  message: LatestWeatherResponseDataOneOf2MessageEnum
}

/**
 * @export
 */
export const LatestWeatherResponseDataOneOf2StatusEnum = {
  stale: 'stale',
} as const
export type LatestWeatherResponseDataOneOf2StatusEnum =
  (typeof LatestWeatherResponseDataOneOf2StatusEnum)[keyof typeof LatestWeatherResponseDataOneOf2StatusEnum]

/**
 * @export
 */
export const LatestWeatherResponseDataOneOf2MessageEnum = {
  Weather_data_is_delayed__Check_again_shortly:
    'Weather data is delayed. Check again shortly.',
} as const
export type LatestWeatherResponseDataOneOf2MessageEnum =
  (typeof LatestWeatherResponseDataOneOf2MessageEnum)[keyof typeof LatestWeatherResponseDataOneOf2MessageEnum]

/**
 *
 * @export
 * @interface LatestWeatherResponseDataOneOf3
 */
export interface LatestWeatherResponseDataOneOf3 {
  /**
   *
   * @type {LatestWeatherResponseDataOneOf3StatusEnum}
   * @memberof LatestWeatherResponseDataOneOf3
   */
  status: LatestWeatherResponseDataOneOf3StatusEnum
  /**
   *
   * @type {null}
   * @memberof LatestWeatherResponseDataOneOf3
   */
  weather: null
  /**
   *
   * @type {LatestWeatherResponseDataOneOf3MessageEnum}
   * @memberof LatestWeatherResponseDataOneOf3
   */
  message: LatestWeatherResponseDataOneOf3MessageEnum
}

/**
 * @export
 */
export const LatestWeatherResponseDataOneOf3StatusEnum = {
  unavailable: 'unavailable',
} as const
export type LatestWeatherResponseDataOneOf3StatusEnum =
  (typeof LatestWeatherResponseDataOneOf3StatusEnum)[keyof typeof LatestWeatherResponseDataOneOf3StatusEnum]

/**
 * @export
 */
export const LatestWeatherResponseDataOneOf3MessageEnum = {
  Weather_data_is_temporarily_unavailable: 'Weather data is temporarily unavailable.',
} as const
export type LatestWeatherResponseDataOneOf3MessageEnum =
  (typeof LatestWeatherResponseDataOneOf3MessageEnum)[keyof typeof LatestWeatherResponseDataOneOf3MessageEnum]

/**
 *
 * @export
 * @interface LatestWeatherResponseDataOneOfWeather
 */
export interface LatestWeatherResponseDataOneOfWeather {
  /**
   *
   * @type {string}
   * @memberof LatestWeatherResponseDataOneOfWeather
   */
  locationKey: string
  /**
   *
   * @type {number}
   * @memberof LatestWeatherResponseDataOneOfWeather
   */
  latitude: number
  /**
   *
   * @type {number}
   * @memberof LatestWeatherResponseDataOneOfWeather
   */
  longitude: number
  /**
   *
   * @type {string}
   * @memberof LatestWeatherResponseDataOneOfWeather
   */
  timezone: string
  /**
   *
   * @type {LatestWeatherResponseDataOneOfWeatherProviderEnum}
   * @memberof LatestWeatherResponseDataOneOfWeather
   */
  provider: LatestWeatherResponseDataOneOfWeatherProviderEnum
  /**
   *
   * @type {string}
   * @memberof LatestWeatherResponseDataOneOfWeather
   */
  providerUpdatedAt: string
  /**
   *
   * @type {string}
   * @memberof LatestWeatherResponseDataOneOfWeather
   */
  fetchedAt: string
  /**
   *
   * @type {WeatherSnapshotCurrent}
   * @memberof LatestWeatherResponseDataOneOfWeather
   */
  current: WeatherSnapshotCurrent
  /**
   *
   * @type {Array<WeatherSnapshotHourlyInner>}
   * @memberof LatestWeatherResponseDataOneOfWeather
   */
  hourly: FixedLengthArray<WeatherSnapshotHourlyInner, 48>
  /**
   *
   * @type {Array<WeatherSnapshotAlertsInner>}
   * @memberof LatestWeatherResponseDataOneOfWeather
   */
  alerts: Array<WeatherSnapshotAlertsInner>
}

/**
 * @export
 */
export const LatestWeatherResponseDataOneOfWeatherProviderEnum = {
  openweather: 'openweather',
  weatherapi: 'weatherapi',
} as const
export type LatestWeatherResponseDataOneOfWeatherProviderEnum =
  (typeof LatestWeatherResponseDataOneOfWeatherProviderEnum)[keyof typeof LatestWeatherResponseDataOneOfWeatherProviderEnum]

/**
 *
 * @export
 * @interface LinkedGuardian
 */
export interface LinkedGuardian {
  /**
   *
   * @type {string}
   * @memberof LinkedGuardian
   */
  guardianId: string
  /**
   *
   * @type {LinkedGuardianStatusEnum}
   * @memberof LinkedGuardian
   */
  status: LinkedGuardianStatusEnum
  /**
   *
   * @type {string}
   * @memberof LinkedGuardian
   */
  consentGrantedAt: string | null
}

/**
 * @export
 */
export const LinkedGuardianStatusEnum = {
  pending: 'pending',
  granted: 'granted',
  revoked: 'revoked',
} as const
export type LinkedGuardianStatusEnum =
  (typeof LinkedGuardianStatusEnum)[keyof typeof LinkedGuardianStatusEnum]

/**
 *
 * @export
 * @interface LinkedTeen
 */
export interface LinkedTeen {
  /**
   *
   * @type {string}
   * @memberof LinkedTeen
   */
  teenId: string
  /**
   *
   * @type {LinkedTeenStatusEnum}
   * @memberof LinkedTeen
   */
  status: LinkedTeenStatusEnum
  /**
   *
   * @type {string}
   * @memberof LinkedTeen
   */
  consentGrantedAt: string | null
}

/**
 * @export
 */
export const LinkedTeenStatusEnum = {
  pending: 'pending',
  granted: 'granted',
  revoked: 'revoked',
} as const
export type LinkedTeenStatusEnum =
  (typeof LinkedTeenStatusEnum)[keyof typeof LinkedTeenStatusEnum]

/**
 *
 * @export
 * @interface ListModerationCases200Response
 */
export interface ListModerationCases200Response {
  /**
   *
   * @type {ListModerationCases200ResponseData}
   * @memberof ListModerationCases200Response
   */
  data: ListModerationCases200ResponseData
}
/**
 *
 * @export
 * @interface ListModerationCases200ResponseData
 */
export interface ListModerationCases200ResponseData {
  /**
   *
   * @type {Array<ListModerationCases200ResponseDataItemsInner>}
   * @memberof ListModerationCases200ResponseData
   */
  items: Array<ListModerationCases200ResponseDataItemsInner>
  /**
   *
   * @type {string}
   * @memberof ListModerationCases200ResponseData
   */
  nextCursor: string | null
  /**
   *
   * @type {string}
   * @memberof ListModerationCases200ResponseData
   */
  serverNow: string
}
/**
 *
 * @export
 * @interface ListModerationCases200ResponseDataItemsInner
 */
export interface ListModerationCases200ResponseDataItemsInner {
  /**
   *
   * @type {string}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  caseId: string
  /**
   *
   * @type {ListModerationCases200ResponseDataItemsInnerSourceEnum}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  source: ListModerationCases200ResponseDataItemsInnerSourceEnum
  /**
   *
   * @type {ListModerationCases200ResponseDataItemsInnerStatusEnum}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  status: ListModerationCases200ResponseDataItemsInnerStatusEnum
  /**
   *
   * @type {ListModerationCases200ResponseDataItemsInnerRiskEnum}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  risk: ListModerationCases200ResponseDataItemsInnerRiskEnum
  /**
   *
   * @type {ListModerationCases200ResponseDataItemsInnerSlaStateEnum}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  slaState: ListModerationCases200ResponseDataItemsInnerSlaStateEnum
  /**
   *
   * @type {string}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  slaDueAt: string
  /**
   *
   * @type {string}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  acceptedAt: string
  /**
   *
   * @type {boolean}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  escalated: boolean
  /**
   *
   * @type {number}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  reportCount: number
  /**
   *
   * @type {Array<ListModerationCases200ResponseDataItemsInnerReasonsEnum>}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  reasons: Array<ListModerationCases200ResponseDataItemsInnerReasonsEnum>
  /**
   *
   * @type {string}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  locale: string | null
  /**
   *
   * @type {boolean}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  hasFinding: boolean
  /**
   *
   * @type {string}
   * @memberof ListModerationCases200ResponseDataItemsInner
   */
  excerpt: string | null
}

/**
 * @export
 */
export const ListModerationCases200ResponseDataItemsInnerSourceEnum = {
  post: 'post',
  comment: 'comment',
} as const
export type ListModerationCases200ResponseDataItemsInnerSourceEnum =
  (typeof ListModerationCases200ResponseDataItemsInnerSourceEnum)[keyof typeof ListModerationCases200ResponseDataItemsInnerSourceEnum]

/**
 * @export
 */
export const ListModerationCases200ResponseDataItemsInnerStatusEnum = {
  open: 'open',
  resolved: 'resolved',
} as const
export type ListModerationCases200ResponseDataItemsInnerStatusEnum =
  (typeof ListModerationCases200ResponseDataItemsInnerStatusEnum)[keyof typeof ListModerationCases200ResponseDataItemsInnerStatusEnum]

/**
 * @export
 */
export const ListModerationCases200ResponseDataItemsInnerRiskEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type ListModerationCases200ResponseDataItemsInnerRiskEnum =
  (typeof ListModerationCases200ResponseDataItemsInnerRiskEnum)[keyof typeof ListModerationCases200ResponseDataItemsInnerRiskEnum]

/**
 * @export
 */
export const ListModerationCases200ResponseDataItemsInnerSlaStateEnum = {
  on_track: 'on_track',
  at_risk: 'at_risk',
  breached: 'breached',
  resolved: 'resolved',
} as const
export type ListModerationCases200ResponseDataItemsInnerSlaStateEnum =
  (typeof ListModerationCases200ResponseDataItemsInnerSlaStateEnum)[keyof typeof ListModerationCases200ResponseDataItemsInnerSlaStateEnum]

/**
 * @export
 */
export const ListModerationCases200ResponseDataItemsInnerReasonsEnum = {
  spam: 'spam',
  harassment: 'harassment',
  inappropriate_content: 'inappropriate_content',
  hate_speech: 'hate_speech',
  violence: 'violence',
  other: 'other',
} as const
export type ListModerationCases200ResponseDataItemsInnerReasonsEnum =
  (typeof ListModerationCases200ResponseDataItemsInnerReasonsEnum)[keyof typeof ListModerationCases200ResponseDataItemsInnerReasonsEnum]

/**
 *
 * @export
 * @interface ListModerationCases400Response
 */
export interface ListModerationCases400Response {
  /**
   *
   * @type {number}
   * @memberof ListModerationCases400Response
   */
  statusCode: number
  /**
   *
   * @type {ListModerationCases400ResponseCodeEnum}
   * @memberof ListModerationCases400Response
   */
  code: ListModerationCases400ResponseCodeEnum
  /**
   *
   * @type {string}
   * @memberof ListModerationCases400Response
   */
  message: string
}

/**
 * @export
 */
export const ListModerationCases400ResponseCodeEnum = {
  invalid_filter: 'invalid_filter',
  invalid_cursor: 'invalid_cursor',
  case_not_found: 'case_not_found',
  moderation_console_disabled: 'moderation_console_disabled',
  audit_unavailable: 'audit_unavailable',
} as const
export type ListModerationCases400ResponseCodeEnum =
  (typeof ListModerationCases400ResponseCodeEnum)[keyof typeof ListModerationCases400ResponseCodeEnum]

/**
 *
 * @export
 * @interface ListSavedLocationsResponse
 */
export interface ListSavedLocationsResponse {
  /**
   *
   * @type {Array<ListSavedLocationsResponseDataInner>}
   * @memberof ListSavedLocationsResponse
   */
  data: Array<ListSavedLocationsResponseDataInner>
}
/**
 *
 * @export
 * @interface ListSavedLocationsResponseDataInner
 */
export interface ListSavedLocationsResponseDataInner {
  /**
   *
   * @type {string}
   * @memberof ListSavedLocationsResponseDataInner
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof ListSavedLocationsResponseDataInner
   */
  label: string
  /**
   *
   * @type {string}
   * @memberof ListSavedLocationsResponseDataInner
   */
  locationKey: string
  /**
   *
   * @type {number}
   * @memberof ListSavedLocationsResponseDataInner
   */
  latitude: number
  /**
   *
   * @type {number}
   * @memberof ListSavedLocationsResponseDataInner
   */
  longitude: number
  /**
   *
   * @type {string}
   * @memberof ListSavedLocationsResponseDataInner
   */
  timezone: string
  /**
   *
   * @type {string}
   * @memberof ListSavedLocationsResponseDataInner
   */
  city: string | null
  /**
   *
   * @type {string}
   * @memberof ListSavedLocationsResponseDataInner
   */
  region: string | null
  /**
   *
   * @type {string}
   * @memberof ListSavedLocationsResponseDataInner
   */
  country: string | null
  /**
   *
   * @type {boolean}
   * @memberof ListSavedLocationsResponseDataInner
   */
  isPrimary: boolean
  /**
   *
   * @type {number}
   * @memberof ListSavedLocationsResponseDataInner
   */
  sortOrder: number
  /**
   *
   * @type {string}
   * @memberof ListSavedLocationsResponseDataInner
   */
  createdAt: string
  /**
   *
   * @type {string}
   * @memberof ListSavedLocationsResponseDataInner
   */
  updatedAt: string
}
/**
 *
 * @export
 * @interface LocationHeaders
 */
export interface LocationHeaders {
  /**
   * Which client is calling. Required on search and save from search; drives the platform property on location analytics.
   * @type {LocationHeadersXCouturePlatformEnum}
   * @memberof LocationHeaders
   */
  xCouturePlatform: LocationHeadersXCouturePlatformEnum
}

/**
 * @export
 */
export const LocationHeadersXCouturePlatformEnum = {
  web: 'web',
  mobile: 'mobile',
} as const
export type LocationHeadersXCouturePlatformEnum =
  (typeof LocationHeadersXCouturePlatformEnum)[keyof typeof LocationHeadersXCouturePlatformEnum]

/**
 *
 * @export
 * @interface LocationRequestErrorResponse
 */
export interface LocationRequestErrorResponse {
  /**
   *
   * @type {LocationRequestErrorResponseStatusCodeEnum}
   * @memberof LocationRequestErrorResponse
   */
  statusCode: LocationRequestErrorResponseStatusCodeEnum
  /**
   *
   * @type {LocationRequestErrorResponseCodeEnum}
   * @memberof LocationRequestErrorResponse
   */
  code: LocationRequestErrorResponseCodeEnum
  /**
   *
   * @type {string}
   * @memberof LocationRequestErrorResponse
   */
  message: string
  /**
   *
   * @type {LocationRequestErrorResponseErrorEnum}
   * @memberof LocationRequestErrorResponse
   */
  error: LocationRequestErrorResponseErrorEnum
}

/**
 * @export
 */
export const LocationRequestErrorResponseStatusCodeEnum = {
  NUMBER_400: 400,
} as const
export type LocationRequestErrorResponseStatusCodeEnum =
  (typeof LocationRequestErrorResponseStatusCodeEnum)[keyof typeof LocationRequestErrorResponseStatusCodeEnum]

/**
 * @export
 */
export const LocationRequestErrorResponseCodeEnum = {
  invalid_request: 'invalid_request',
  invalid_candidate: 'invalid_candidate',
  location_limit_reached: 'location_limit_reached',
  location_duplicate: 'location_duplicate',
} as const
export type LocationRequestErrorResponseCodeEnum =
  (typeof LocationRequestErrorResponseCodeEnum)[keyof typeof LocationRequestErrorResponseCodeEnum]

/**
 * @export
 */
export const LocationRequestErrorResponseErrorEnum = {
  Bad_Request: 'Bad Request',
} as const
export type LocationRequestErrorResponseErrorEnum =
  (typeof LocationRequestErrorResponseErrorEnum)[keyof typeof LocationRequestErrorResponseErrorEnum]

/**
 *
 * @export
 * @interface LocationSearchCandidate
 */
export interface LocationSearchCandidate {
  /**
   * The provider's default place name.
   * @type {string}
   * @memberof LocationSearchCandidate
   */
  city: string
  /**
   *
   * @type {string}
   * @memberof LocationSearchCandidate
   */
  region: string | null
  /**
   * ISO 3166-1 alpha-2 country code.
   * @type {string}
   * @memberof LocationSearchCandidate
   */
  country: string
  /**
   *
   * @type {number}
   * @memberof LocationSearchCandidate
   */
  latitude: number
  /**
   *
   * @type {number}
   * @memberof LocationSearchCandidate
   */
  longitude: number
  /**
   * Localized label for display only. Not part of the signed candidate.
   * @type {string}
   * @memberof LocationSearchCandidate
   */
  displayLabel: string
  /**
   * Signed, identity-free candidate valid for 15 minutes. Pass it to POST /api/v1/locations/from-search.
   * @type {string}
   * @memberof LocationSearchCandidate
   */
  candidateToken: string
}
/**
 *
 * @export
 * @interface LocationSearchQueryParams
 */
export interface LocationSearchQueryParams {
  /**
   * City name to search for. Never logged or sent to analytics.
   * @type {string}
   * @memberof LocationSearchQueryParams
   */
  q: string
  /**
   * Display locale for candidate labels. Never changes stored values.
   * @type {LocationSearchQueryParamsLocaleEnum}
   * @memberof LocationSearchQueryParams
   */
  locale?: LocationSearchQueryParamsLocaleEnum
}

/**
 * @export
 */
export const LocationSearchQueryParamsLocaleEnum = {
  en_US: 'en-US',
  en_CA: 'en-CA',
  es_419: 'es-419',
  fr_CA: 'fr-CA',
  fr_FR: 'fr-FR',
  tr_TR: 'tr-TR',
  de_DE: 'de-DE',
  it_IT: 'it-IT',
  pt_BR: 'pt-BR',
  pt_PT: 'pt-PT',
} as const
export type LocationSearchQueryParamsLocaleEnum =
  (typeof LocationSearchQueryParamsLocaleEnum)[keyof typeof LocationSearchQueryParamsLocaleEnum]

/**
 *
 * @export
 * @interface LocationSearchResponse
 */
export interface LocationSearchResponse {
  /**
   *
   * @type {Array<LocationSearchResponseDataInner>}
   * @memberof LocationSearchResponse
   */
  data: Array<LocationSearchResponseDataInner>
}
/**
 *
 * @export
 * @interface LocationSearchResponseDataInner
 */
export interface LocationSearchResponseDataInner {
  /**
   * The provider's default place name.
   * @type {string}
   * @memberof LocationSearchResponseDataInner
   */
  city: string
  /**
   *
   * @type {string}
   * @memberof LocationSearchResponseDataInner
   */
  region: string | null
  /**
   * ISO 3166-1 alpha-2 country code.
   * @type {string}
   * @memberof LocationSearchResponseDataInner
   */
  country: string
  /**
   *
   * @type {number}
   * @memberof LocationSearchResponseDataInner
   */
  latitude: number
  /**
   *
   * @type {number}
   * @memberof LocationSearchResponseDataInner
   */
  longitude: number
  /**
   * Localized label for display only. Not part of the signed candidate.
   * @type {string}
   * @memberof LocationSearchResponseDataInner
   */
  displayLabel: string
  /**
   * Signed, identity-free candidate valid for 15 minutes. Pass it to POST /api/v1/locations/from-search.
   * @type {string}
   * @memberof LocationSearchResponseDataInner
   */
  candidateToken: string
}
/**
 *
 * @export
 * @interface LocationUnavailableResponse
 */
export interface LocationUnavailableResponse {
  /**
   *
   * @type {LocationUnavailableResponseStatusCodeEnum}
   * @memberof LocationUnavailableResponse
   */
  statusCode: LocationUnavailableResponseStatusCodeEnum
  /**
   *
   * @type {LocationUnavailableResponseCodeEnum}
   * @memberof LocationUnavailableResponse
   */
  code: LocationUnavailableResponseCodeEnum
  /**
   *
   * @type {LocationUnavailableResponseRetryableEnum}
   * @memberof LocationUnavailableResponse
   */
  retryable: LocationUnavailableResponseRetryableEnum
  /**
   *
   * @type {string}
   * @memberof LocationUnavailableResponse
   */
  message: string
  /**
   *
   * @type {LocationUnavailableResponseErrorEnum}
   * @memberof LocationUnavailableResponse
   */
  error: LocationUnavailableResponseErrorEnum
}

/**
 * @export
 */
export const LocationUnavailableResponseStatusCodeEnum = {
  NUMBER_503: 503,
} as const
export type LocationUnavailableResponseStatusCodeEnum =
  (typeof LocationUnavailableResponseStatusCodeEnum)[keyof typeof LocationUnavailableResponseStatusCodeEnum]

/**
 * @export
 */
export const LocationUnavailableResponseCodeEnum = {
  provider_unavailable: 'provider_unavailable',
  location_service_unavailable: 'location_service_unavailable',
} as const
export type LocationUnavailableResponseCodeEnum =
  (typeof LocationUnavailableResponseCodeEnum)[keyof typeof LocationUnavailableResponseCodeEnum]

/**
 * @export
 */
export const LocationUnavailableResponseRetryableEnum = {
  true: true,
} as const
export type LocationUnavailableResponseRetryableEnum =
  (typeof LocationUnavailableResponseRetryableEnum)[keyof typeof LocationUnavailableResponseRetryableEnum]

/**
 * @export
 */
export const LocationUnavailableResponseErrorEnum = {
  Service_Unavailable: 'Service Unavailable',
} as const
export type LocationUnavailableResponseErrorEnum =
  (typeof LocationUnavailableResponseErrorEnum)[keyof typeof LocationUnavailableResponseErrorEnum]

/**
 *
 * @export
 * @interface LocationsFromCoordinatesInput
 */
export interface LocationsFromCoordinatesInput {
  /**
   * Approximate device latitude. Never logged, stored or sent to analytics.
   * @type {number}
   * @memberof LocationsFromCoordinatesInput
   */
  latitude: number
  /**
   * Approximate device longitude. Never logged, stored or sent to analytics.
   * @type {number}
   * @memberof LocationsFromCoordinatesInput
   */
  longitude: number
  /**
   * Display locale for candidate labels. Never changes stored values.
   * @type {LocationsFromCoordinatesInputLocaleEnum}
   * @memberof LocationsFromCoordinatesInput
   */
  locale?: LocationsFromCoordinatesInputLocaleEnum
}

/**
 * @export
 */
export const LocationsFromCoordinatesInputLocaleEnum = {
  en_US: 'en-US',
  en_CA: 'en-CA',
  es_419: 'es-419',
  fr_CA: 'fr-CA',
  fr_FR: 'fr-FR',
  tr_TR: 'tr-TR',
  de_DE: 'de-DE',
  it_IT: 'it-IT',
  pt_BR: 'pt-BR',
  pt_PT: 'pt-PT',
} as const
export type LocationsFromCoordinatesInputLocaleEnum =
  (typeof LocationsFromCoordinatesInputLocaleEnum)[keyof typeof LocationsFromCoordinatesInputLocaleEnum]

/**
 *
 * @export
 * @interface LookIdeasInput
 */
export interface LookIdeasInput {
  /**
   *
   * @type {LookIdeasInputWeatherEnum}
   * @memberof LookIdeasInput
   */
  weather: LookIdeasInputWeatherEnum
  /**
   *
   * @type {StyleProfileResponseData}
   * @memberof LookIdeasInput
   */
  profile: StyleProfileResponseData | null
}

/**
 * @export
 */
export const LookIdeasInputWeatherEnum = {
  cool_windy: 'cool-windy',
  mild_dry: 'mild-dry',
  warm_rainy: 'warm-rainy',
  cool_rainy: 'cool-rainy',
  mild_rainy: 'mild-rainy',
  warm_dry: 'warm-dry',
} as const
export type LookIdeasInputWeatherEnum =
  (typeof LookIdeasInputWeatherEnum)[keyof typeof LookIdeasInputWeatherEnum]

/**
 *
 * @export
 * @interface LookIdeasResponse
 */
export interface LookIdeasResponse {
  /**
   *
   * @type {Array<LookIdeasResponseDataInner>}
   * @memberof LookIdeasResponse
   */
  data: Array<LookIdeasResponseDataInner> | null
}
/**
 *
 * @export
 * @interface LookIdeasResponseDataInner
 */
export interface LookIdeasResponseDataInner {
  /**
   *
   * @type {string}
   * @memberof LookIdeasResponseDataInner
   */
  lookId: string
  /**
   *
   * @type {LookIdeasResponseDataInnerDescriptionEnum}
   * @memberof LookIdeasResponseDataInner
   */
  description: LookIdeasResponseDataInnerDescriptionEnum
}

/**
 * @export
 */
export const LookIdeasResponseDataInnerDescriptionEnum = {
  A_polished_mix_for_the_day: 'A polished mix for the day.',
  A_simple_mix_for_the_day: 'A simple mix for the day.',
  A_cozy_mix_for_the_day: 'A cozy mix for the day.',
  A_sporty_mix_for_the_day: 'A sporty mix for the day.',
  A_classic_mix_for_the_day: 'A classic mix for the day.',
  A_casual_mix_for_the_day: 'A casual mix for the day.',
  A_relaxed_mix_for_the_day: 'A relaxed mix for the day.',
  A_polished_mix_for_a_cool_day: 'A polished mix for a cool day.',
  A_polished_mix_for_a_mild_day: 'A polished mix for a mild day.',
  A_polished_mix_for_a_warm_day: 'A polished mix for a warm day.',
  A_polished_mix_for_a_rainy_day: 'A polished mix for a rainy day.',
  A_simple_mix_for_a_cool_day: 'A simple mix for a cool day.',
  A_simple_mix_for_a_mild_day: 'A simple mix for a mild day.',
  A_simple_mix_for_a_warm_day: 'A simple mix for a warm day.',
  A_simple_mix_for_a_rainy_day: 'A simple mix for a rainy day.',
  A_cozy_mix_for_a_cool_day: 'A cozy mix for a cool day.',
  A_cozy_mix_for_a_mild_day: 'A cozy mix for a mild day.',
  A_cozy_mix_for_a_warm_day: 'A cozy mix for a warm day.',
  A_cozy_mix_for_a_rainy_day: 'A cozy mix for a rainy day.',
  A_sporty_mix_for_a_cool_day: 'A sporty mix for a cool day.',
  A_sporty_mix_for_a_mild_day: 'A sporty mix for a mild day.',
  A_sporty_mix_for_a_warm_day: 'A sporty mix for a warm day.',
  A_sporty_mix_for_a_rainy_day: 'A sporty mix for a rainy day.',
  A_classic_mix_for_a_cool_day: 'A classic mix for a cool day.',
  A_classic_mix_for_a_mild_day: 'A classic mix for a mild day.',
  A_classic_mix_for_a_warm_day: 'A classic mix for a warm day.',
  A_classic_mix_for_a_rainy_day: 'A classic mix for a rainy day.',
  A_casual_mix_for_a_cool_day: 'A casual mix for a cool day.',
  A_casual_mix_for_a_mild_day: 'A casual mix for a mild day.',
  A_casual_mix_for_a_warm_day: 'A casual mix for a warm day.',
  A_casual_mix_for_a_rainy_day: 'A casual mix for a rainy day.',
  A_relaxed_mix_for_a_cool_day: 'A relaxed mix for a cool day.',
  A_relaxed_mix_for_a_mild_day: 'A relaxed mix for a mild day.',
  A_relaxed_mix_for_a_warm_day: 'A relaxed mix for a warm day.',
  A_relaxed_mix_for_a_rainy_day: 'A relaxed mix for a rainy day.',
} as const
export type LookIdeasResponseDataInnerDescriptionEnum =
  (typeof LookIdeasResponseDataInnerDescriptionEnum)[keyof typeof LookIdeasResponseDataInnerDescriptionEnum]

/**
 *
 * @export
 * @interface ModerationActionInput
 */
export interface ModerationActionInput {
  /**
   *
   * @type {string}
   * @memberof ModerationActionInput
   */
  moderatorId: string
  /**
   *
   * @type {string}
   * @memberof ModerationActionInput
   */
  targetId: string
  /**
   *
   * @type {string}
   * @memberof ModerationActionInput
   */
  action: string
  /**
   *
   * @type {string}
   * @memberof ModerationActionInput
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof ModerationActionInput
   */
  contentType?: string
  /**
   *
   * @type {string}
   * @memberof ModerationActionInput
   */
  timestamp?: string
}
/**
 *
 * @export
 * @interface ModerationAppealInput
 */
export interface ModerationAppealInput {
  /**
   *
   * @type {ModerationAppealInputStatusEnum}
   * @memberof ModerationAppealInput
   */
  status: ModerationAppealInputStatusEnum
  /**
   * Plain text from the moderator. A value that matches a screening category, equals the operator takedown marker or the erased marker, or begins with the ban marker prefix is refused.
   * @type {string}
   * @memberof ModerationAppealInput
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof ModerationAppealInput
   */
  mutationId: string
}

/**
 * @export
 */
export const ModerationAppealInputStatusEnum = {
  requested: 'requested',
  upheld: 'upheld',
  overturned: 'overturned',
} as const
export type ModerationAppealInputStatusEnum =
  (typeof ModerationAppealInputStatusEnum)[keyof typeof ModerationAppealInputStatusEnum]

/**
 *
 * @export
 * @interface ModerationAppealResponse
 */
export interface ModerationAppealResponse {
  /**
   *
   * @type {RecordModerationAppeal200ResponseData}
   * @memberof ModerationAppealResponse
   */
  data: RecordModerationAppeal200ResponseData
}
/**
 *
 * @export
 * @interface ModerationCaseDetailResponse
 */
export interface ModerationCaseDetailResponse {
  /**
   *
   * @type {ModerationCaseDetailResponseData}
   * @memberof ModerationCaseDetailResponse
   */
  data: ModerationCaseDetailResponseData
}
/**
 *
 * @export
 * @interface ModerationCaseDetailResponseData
 */
export interface ModerationCaseDetailResponseData {
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseData
   */
  caseId: string
  /**
   *
   * @type {ModerationCaseDetailResponseDataSourceEnum}
   * @memberof ModerationCaseDetailResponseData
   */
  source: ModerationCaseDetailResponseDataSourceEnum
  /**
   *
   * @type {ModerationCaseDetailResponseDataStatusEnum}
   * @memberof ModerationCaseDetailResponseData
   */
  status: ModerationCaseDetailResponseDataStatusEnum
  /**
   *
   * @type {ModerationCaseDetailResponseDataRiskEnum}
   * @memberof ModerationCaseDetailResponseData
   */
  risk: ModerationCaseDetailResponseDataRiskEnum
  /**
   *
   * @type {ModerationCaseDetailResponseDataSlaStateEnum}
   * @memberof ModerationCaseDetailResponseData
   */
  slaState: ModerationCaseDetailResponseDataSlaStateEnum
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseData
   */
  slaDueAt: string
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseData
   */
  acceptedAt: string
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseData
   */
  serverNow: string
  /**
   *
   * @type {number}
   * @memberof ModerationCaseDetailResponseData
   */
  reportCount: number
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseData
   */
  locale: string | null
  /**
   *
   * @type {GetModerationCase200ResponseDataReportersInnerIdentity}
   * @memberof ModerationCaseDetailResponseData
   */
  subject: GetModerationCase200ResponseDataReportersInnerIdentity
  /**
   *
   * @type {ModerationCaseDetailResponseDataSnapshot}
   * @memberof ModerationCaseDetailResponseData
   */
  snapshot: ModerationCaseDetailResponseDataSnapshot
  /**
   *
   * @type {ModerationCaseDetailResponseDataTarget}
   * @memberof ModerationCaseDetailResponseData
   */
  target: ModerationCaseDetailResponseDataTarget
  /**
   *
   * @type {ModerationCaseDetailResponseDataFindings}
   * @memberof ModerationCaseDetailResponseData
   */
  findings: ModerationCaseDetailResponseDataFindings | null
  /**
   *
   * @type {Array<GetModerationCase200ResponseDataReportersInner>}
   * @memberof ModerationCaseDetailResponseData
   */
  reporters: Array<GetModerationCase200ResponseDataReportersInner>
  /**
   *
   * @type {Array<ModerationCaseDetailResponseDataPriorActionsInner>}
   * @memberof ModerationCaseDetailResponseData
   */
  priorActions: Array<ModerationCaseDetailResponseDataPriorActionsInner>
  /**
   *
   * @type {ModerationCaseDetailResponseDataMedia}
   * @memberof ModerationCaseDetailResponseData
   */
  media: ModerationCaseDetailResponseDataMedia
  /**
   *
   * @type {boolean}
   * @memberof ModerationCaseDetailResponseData
   */
  viewerConflict: boolean
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseData
   */
  revision: string
  /**
   *
   * @type {Array<ModerationCaseDetailResponseDataAllowedActionsEnum>}
   * @memberof ModerationCaseDetailResponseData
   */
  allowedActions: Array<ModerationCaseDetailResponseDataAllowedActionsEnum>
  /**
   *
   * @type {Array<ModerationCaseDetailResponseDataBanKindsEnum>}
   * @memberof ModerationCaseDetailResponseData
   */
  banKinds: Array<ModerationCaseDetailResponseDataBanKindsEnum>
  /**
   *
   * @type {boolean}
   * @memberof ModerationCaseDetailResponseData
   */
  escalated: boolean
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseData
   */
  firstDecisionAt: string | null
  /**
   *
   * @type {ModerationCaseDetailResponseDataSubjectStanding}
   * @memberof ModerationCaseDetailResponseData
   */
  subjectStanding: ModerationCaseDetailResponseDataSubjectStanding | null
}

/**
 * @export
 */
export const ModerationCaseDetailResponseDataSourceEnum = {
  post: 'post',
  comment: 'comment',
} as const
export type ModerationCaseDetailResponseDataSourceEnum =
  (typeof ModerationCaseDetailResponseDataSourceEnum)[keyof typeof ModerationCaseDetailResponseDataSourceEnum]

/**
 * @export
 */
export const ModerationCaseDetailResponseDataStatusEnum = {
  open: 'open',
  resolved: 'resolved',
} as const
export type ModerationCaseDetailResponseDataStatusEnum =
  (typeof ModerationCaseDetailResponseDataStatusEnum)[keyof typeof ModerationCaseDetailResponseDataStatusEnum]

/**
 * @export
 */
export const ModerationCaseDetailResponseDataRiskEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type ModerationCaseDetailResponseDataRiskEnum =
  (typeof ModerationCaseDetailResponseDataRiskEnum)[keyof typeof ModerationCaseDetailResponseDataRiskEnum]

/**
 * @export
 */
export const ModerationCaseDetailResponseDataSlaStateEnum = {
  on_track: 'on_track',
  at_risk: 'at_risk',
  breached: 'breached',
  resolved: 'resolved',
} as const
export type ModerationCaseDetailResponseDataSlaStateEnum =
  (typeof ModerationCaseDetailResponseDataSlaStateEnum)[keyof typeof ModerationCaseDetailResponseDataSlaStateEnum]

/**
 * @export
 */
export const ModerationCaseDetailResponseDataAllowedActionsEnum = {
  resolve: 'resolve',
  release: 'release',
  takedown: 'takedown',
  escalate: 'escalate',
  ban: 'ban',
} as const
export type ModerationCaseDetailResponseDataAllowedActionsEnum =
  (typeof ModerationCaseDetailResponseDataAllowedActionsEnum)[keyof typeof ModerationCaseDetailResponseDataAllowedActionsEnum]

/**
 * @export
 */
export const ModerationCaseDetailResponseDataBanKindsEnum = {
  temporary: 'temporary',
  permanent: 'permanent',
} as const
export type ModerationCaseDetailResponseDataBanKindsEnum =
  (typeof ModerationCaseDetailResponseDataBanKindsEnum)[keyof typeof ModerationCaseDetailResponseDataBanKindsEnum]

/**
 *
 * @export
 * @interface ModerationCaseDetailResponseDataFindings
 */
export interface ModerationCaseDetailResponseDataFindings {
  /**
   *
   * @type {Array<string>}
   * @memberof ModerationCaseDetailResponseDataFindings
   */
  codes: Array<string>
  /**
   *
   * @type {Array<string>}
   * @memberof ModerationCaseDetailResponseDataFindings
   */
  categories: Array<string>
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataFindings
   */
  engineVersion: string | null
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataFindings
   */
  operatorNote: string | null
}
/**
 * @type ModerationCaseDetailResponseDataMedia
 *
 * @export
 */
export type ModerationCaseDetailResponseDataMedia =
  | ModerationCaseDetailResponseDataMediaOneOf
  | ModerationCaseDetailResponseDataMediaOneOf1
/**
 *
 * @export
 * @interface ModerationCaseDetailResponseDataMediaOneOf
 */
export interface ModerationCaseDetailResponseDataMediaOneOf {
  /**
   *
   * @type {ModerationCaseDetailResponseDataMediaOneOfStateEnum}
   * @memberof ModerationCaseDetailResponseDataMediaOneOf
   */
  state: ModerationCaseDetailResponseDataMediaOneOfStateEnum
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataMediaOneOf
   */
  url: string
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataMediaOneOf
   */
  expiresAt: string
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataMediaOneOf
   */
  altText: string | null
}

/**
 * @export
 */
export const ModerationCaseDetailResponseDataMediaOneOfStateEnum = {
  available: 'available',
} as const
export type ModerationCaseDetailResponseDataMediaOneOfStateEnum =
  (typeof ModerationCaseDetailResponseDataMediaOneOfStateEnum)[keyof typeof ModerationCaseDetailResponseDataMediaOneOfStateEnum]

/**
 *
 * @export
 * @interface ModerationCaseDetailResponseDataMediaOneOf1
 */
export interface ModerationCaseDetailResponseDataMediaOneOf1 {
  /**
   *
   * @type {ModerationCaseDetailResponseDataMediaOneOf1StateEnum}
   * @memberof ModerationCaseDetailResponseDataMediaOneOf1
   */
  state: ModerationCaseDetailResponseDataMediaOneOf1StateEnum
  /**
   *
   * @type {ModerationCaseDetailResponseDataMediaOneOf1ReasonEnum}
   * @memberof ModerationCaseDetailResponseDataMediaOneOf1
   */
  reason: ModerationCaseDetailResponseDataMediaOneOf1ReasonEnum
}

/**
 * @export
 */
export const ModerationCaseDetailResponseDataMediaOneOf1StateEnum = {
  unavailable: 'unavailable',
} as const
export type ModerationCaseDetailResponseDataMediaOneOf1StateEnum =
  (typeof ModerationCaseDetailResponseDataMediaOneOf1StateEnum)[keyof typeof ModerationCaseDetailResponseDataMediaOneOf1StateEnum]

/**
 * @export
 */
export const ModerationCaseDetailResponseDataMediaOneOf1ReasonEnum = {
  target_erased: 'target_erased',
  anonymized: 'anonymized',
  purged: 'purged',
  no_image: 'no_image',
  signing_failed: 'signing_failed',
} as const
export type ModerationCaseDetailResponseDataMediaOneOf1ReasonEnum =
  (typeof ModerationCaseDetailResponseDataMediaOneOf1ReasonEnum)[keyof typeof ModerationCaseDetailResponseDataMediaOneOf1ReasonEnum]

/**
 *
 * @export
 * @interface ModerationCaseDetailResponseDataPriorActionsInner
 */
export interface ModerationCaseDetailResponseDataPriorActionsInner {
  /**
   *
   * @type {ModerationCaseDetailResponseDataPriorActionsInnerActorKindEnum}
   * @memberof ModerationCaseDetailResponseDataPriorActionsInner
   */
  actorKind: ModerationCaseDetailResponseDataPriorActionsInnerActorKindEnum
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataPriorActionsInner
   */
  action: string
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataPriorActionsInner
   */
  reason: string | null
  /**
   *
   * @type {boolean}
   * @memberof ModerationCaseDetailResponseDataPriorActionsInner
   */
  reasonRemoved: boolean
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataPriorActionsInner
   */
  occurredAt: string
}

/**
 * @export
 */
export const ModerationCaseDetailResponseDataPriorActionsInnerActorKindEnum = {
  screening: 'screening',
  reporter: 'reporter',
  operator: 'operator',
} as const
export type ModerationCaseDetailResponseDataPriorActionsInnerActorKindEnum =
  (typeof ModerationCaseDetailResponseDataPriorActionsInnerActorKindEnum)[keyof typeof ModerationCaseDetailResponseDataPriorActionsInnerActorKindEnum]

/**
 *
 * @export
 * @interface ModerationCaseDetailResponseDataSnapshot
 */
export interface ModerationCaseDetailResponseDataSnapshot {
  /**
   *
   * @type {boolean}
   * @memberof ModerationCaseDetailResponseDataSnapshot
   */
  available: boolean
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataSnapshot
   */
  title?: string | null
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataSnapshot
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataSnapshot
   */
  altText: string | null
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataSnapshot
   */
  body: string | null
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataSnapshot
   */
  climateBand: string | null
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataSnapshot
   */
  capturedAt: string | null
}
/**
 *
 * @export
 * @interface ModerationCaseDetailResponseDataSubjectStanding
 */
export interface ModerationCaseDetailResponseDataSubjectStanding {
  /**
   *
   * @type {boolean}
   * @memberof ModerationCaseDetailResponseDataSubjectStanding
   */
  active: boolean
  /**
   *
   * @type {ApplyModerationDecision200ResponseDataSanction}
   * @memberof ModerationCaseDetailResponseDataSubjectStanding
   */
  sanction: ApplyModerationDecision200ResponseDataSanction | null
  /**
   *
   * @type {number}
   * @memberof ModerationCaseDetailResponseDataSubjectStanding
   */
  priorBanCount: number
  /**
   *
   * @type {Array<ModerationCaseDetailResponseDataSubjectStandingAllowedAppealStepsEnum>}
   * @memberof ModerationCaseDetailResponseDataSubjectStanding
   */
  allowedAppealSteps: Array<ModerationCaseDetailResponseDataSubjectStandingAllowedAppealStepsEnum>
}

/**
 * @export
 */
export const ModerationCaseDetailResponseDataSubjectStandingAllowedAppealStepsEnum = {
  requested: 'requested',
  upheld: 'upheld',
  overturned: 'overturned',
} as const
export type ModerationCaseDetailResponseDataSubjectStandingAllowedAppealStepsEnum =
  (typeof ModerationCaseDetailResponseDataSubjectStandingAllowedAppealStepsEnum)[keyof typeof ModerationCaseDetailResponseDataSubjectStandingAllowedAppealStepsEnum]

/**
 *
 * @export
 * @interface ModerationCaseDetailResponseDataTarget
 */
export interface ModerationCaseDetailResponseDataTarget {
  /**
   *
   * @type {ModerationCaseDetailResponseDataTargetStateEnum}
   * @memberof ModerationCaseDetailResponseDataTarget
   */
  state: ModerationCaseDetailResponseDataTargetStateEnum
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataTarget
   */
  status: string | null
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataTarget
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof ModerationCaseDetailResponseDataTarget
   */
  parentBody: string | null
}

/**
 * @export
 */
export const ModerationCaseDetailResponseDataTargetStateEnum = {
  live: 'live',
  erased: 'erased',
} as const
export type ModerationCaseDetailResponseDataTargetStateEnum =
  (typeof ModerationCaseDetailResponseDataTargetStateEnum)[keyof typeof ModerationCaseDetailResponseDataTargetStateEnum]

/**
 *
 * @export
 * @interface ModerationCasesResponse
 */
export interface ModerationCasesResponse {
  /**
   *
   * @type {ModerationCasesResponseData}
   * @memberof ModerationCasesResponse
   */
  data: ModerationCasesResponseData
}
/**
 *
 * @export
 * @interface ModerationCasesResponseData
 */
export interface ModerationCasesResponseData {
  /**
   *
   * @type {Array<ModerationCasesResponseDataItemsInner>}
   * @memberof ModerationCasesResponseData
   */
  items: Array<ModerationCasesResponseDataItemsInner>
  /**
   *
   * @type {string}
   * @memberof ModerationCasesResponseData
   */
  nextCursor: string | null
  /**
   *
   * @type {string}
   * @memberof ModerationCasesResponseData
   */
  serverNow: string
}
/**
 *
 * @export
 * @interface ModerationCasesResponseDataItemsInner
 */
export interface ModerationCasesResponseDataItemsInner {
  /**
   *
   * @type {string}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  caseId: string
  /**
   *
   * @type {ModerationCasesResponseDataItemsInnerSourceEnum}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  source: ModerationCasesResponseDataItemsInnerSourceEnum
  /**
   *
   * @type {ModerationCasesResponseDataItemsInnerStatusEnum}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  status: ModerationCasesResponseDataItemsInnerStatusEnum
  /**
   *
   * @type {ModerationCasesResponseDataItemsInnerRiskEnum}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  risk: ModerationCasesResponseDataItemsInnerRiskEnum
  /**
   *
   * @type {ModerationCasesResponseDataItemsInnerSlaStateEnum}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  slaState: ModerationCasesResponseDataItemsInnerSlaStateEnum
  /**
   *
   * @type {string}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  slaDueAt: string
  /**
   *
   * @type {string}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  acceptedAt: string
  /**
   *
   * @type {boolean}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  escalated: boolean
  /**
   *
   * @type {number}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  reportCount: number
  /**
   *
   * @type {Array<ModerationCasesResponseDataItemsInnerReasonsEnum>}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  reasons: Array<ModerationCasesResponseDataItemsInnerReasonsEnum>
  /**
   *
   * @type {string}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  locale: string | null
  /**
   *
   * @type {boolean}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  hasFinding: boolean
  /**
   *
   * @type {string}
   * @memberof ModerationCasesResponseDataItemsInner
   */
  excerpt: string | null
}

/**
 * @export
 */
export const ModerationCasesResponseDataItemsInnerSourceEnum = {
  post: 'post',
  comment: 'comment',
} as const
export type ModerationCasesResponseDataItemsInnerSourceEnum =
  (typeof ModerationCasesResponseDataItemsInnerSourceEnum)[keyof typeof ModerationCasesResponseDataItemsInnerSourceEnum]

/**
 * @export
 */
export const ModerationCasesResponseDataItemsInnerStatusEnum = {
  open: 'open',
  resolved: 'resolved',
} as const
export type ModerationCasesResponseDataItemsInnerStatusEnum =
  (typeof ModerationCasesResponseDataItemsInnerStatusEnum)[keyof typeof ModerationCasesResponseDataItemsInnerStatusEnum]

/**
 * @export
 */
export const ModerationCasesResponseDataItemsInnerRiskEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type ModerationCasesResponseDataItemsInnerRiskEnum =
  (typeof ModerationCasesResponseDataItemsInnerRiskEnum)[keyof typeof ModerationCasesResponseDataItemsInnerRiskEnum]

/**
 * @export
 */
export const ModerationCasesResponseDataItemsInnerSlaStateEnum = {
  on_track: 'on_track',
  at_risk: 'at_risk',
  breached: 'breached',
  resolved: 'resolved',
} as const
export type ModerationCasesResponseDataItemsInnerSlaStateEnum =
  (typeof ModerationCasesResponseDataItemsInnerSlaStateEnum)[keyof typeof ModerationCasesResponseDataItemsInnerSlaStateEnum]

/**
 * @export
 */
export const ModerationCasesResponseDataItemsInnerReasonsEnum = {
  spam: 'spam',
  harassment: 'harassment',
  inappropriate_content: 'inappropriate_content',
  hate_speech: 'hate_speech',
  violence: 'violence',
  other: 'other',
} as const
export type ModerationCasesResponseDataItemsInnerReasonsEnum =
  (typeof ModerationCasesResponseDataItemsInnerReasonsEnum)[keyof typeof ModerationCasesResponseDataItemsInnerReasonsEnum]

/**
 *
 * @export
 * @interface ModerationDecisionError
 */
export interface ModerationDecisionError {
  /**
   *
   * @type {number}
   * @memberof ModerationDecisionError
   */
  statusCode: number
  /**
   *
   * @type {ModerationDecisionErrorCodeEnum}
   * @memberof ModerationDecisionError
   */
  code: ModerationDecisionErrorCodeEnum
  /**
   *
   * @type {string}
   * @memberof ModerationDecisionError
   */
  message: string
  /**
   *
   * @type {ModerationDecisionErrorDetailEnum}
   * @memberof ModerationDecisionError
   */
  detail?: ModerationDecisionErrorDetailEnum
  /**
   *
   * @type {string}
   * @memberof ModerationDecisionError
   */
  currentRevision?: string
}

/**
 * @export
 */
export const ModerationDecisionErrorCodeEnum = {
  invalid_decision: 'invalid_decision',
  case_not_found: 'case_not_found',
  sanction_not_found: 'sanction_not_found',
  moderation_console_disabled: 'moderation_console_disabled',
  moderation_decisions_disabled: 'moderation_decisions_disabled',
  self_review_refused: 'self_review_refused',
  admin_required: 'admin_required',
  operator_sanctioned: 'operator_sanctioned',
  case_conflict: 'case_conflict',
  action_not_applicable: 'action_not_applicable',
  idempotency_mismatch: 'idempotency_mismatch',
  appeal_transition_invalid: 'appeal_transition_invalid',
  audit_unavailable: 'audit_unavailable',
} as const
export type ModerationDecisionErrorCodeEnum =
  (typeof ModerationDecisionErrorCodeEnum)[keyof typeof ModerationDecisionErrorCodeEnum]

/**
 * @export
 */
export const ModerationDecisionErrorDetailEnum = {
  no_open_reports: 'no_open_reports',
  target_not_held: 'target_not_held',
  target_not_published: 'target_not_published',
  already_escalated: 'already_escalated',
  target_erased: 'target_erased',
  subject_banned: 'subject_banned',
  already_banned: 'already_banned',
  author_ineligible: 'author_ineligible',
  community_writes_closed: 'community_writes_closed',
} as const
export type ModerationDecisionErrorDetailEnum =
  (typeof ModerationDecisionErrorDetailEnum)[keyof typeof ModerationDecisionErrorDetailEnum]

/**
 * @type ModerationDecisionInput
 *
 * @export
 */
export type ModerationDecisionInput =
  | ModerationDecisionInputOneOf
  | ModerationDecisionInputOneOf1
  | ModerationDecisionInputOneOf2
  | ModerationDecisionInputOneOf3
  | ModerationDecisionInputOneOf4
/**
 *
 * @export
 * @interface ModerationDecisionInputOneOf
 */
export interface ModerationDecisionInputOneOf {
  /**
   *
   * @type {ModerationDecisionInputOneOfActionEnum}
   * @memberof ModerationDecisionInputOneOf
   */
  action: ModerationDecisionInputOneOfActionEnum
  /**
   * Plain text from the moderator. A value that matches a screening category, equals the operator takedown marker or the erased marker, or begins with the ban marker prefix is refused.
   * @type {string}
   * @memberof ModerationDecisionInputOneOf
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof ModerationDecisionInputOneOf
   */
  mutationId: string
  /**
   *
   * @type {string}
   * @memberof ModerationDecisionInputOneOf
   */
  expectedRevision: string
}

/**
 * @export
 */
export const ModerationDecisionInputOneOfActionEnum = {
  resolve: 'resolve',
} as const
export type ModerationDecisionInputOneOfActionEnum =
  (typeof ModerationDecisionInputOneOfActionEnum)[keyof typeof ModerationDecisionInputOneOfActionEnum]

/**
 *
 * @export
 * @interface ModerationDecisionInputOneOf1
 */
export interface ModerationDecisionInputOneOf1 {
  /**
   *
   * @type {ModerationDecisionInputOneOf1ActionEnum}
   * @memberof ModerationDecisionInputOneOf1
   */
  action: ModerationDecisionInputOneOf1ActionEnum
  /**
   * Plain text from the moderator. A value that matches a screening category, equals the operator takedown marker or the erased marker, or begins with the ban marker prefix is refused.
   * @type {string}
   * @memberof ModerationDecisionInputOneOf1
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof ModerationDecisionInputOneOf1
   */
  mutationId: string
  /**
   *
   * @type {string}
   * @memberof ModerationDecisionInputOneOf1
   */
  expectedRevision: string
}

/**
 * @export
 */
export const ModerationDecisionInputOneOf1ActionEnum = {
  release: 'release',
} as const
export type ModerationDecisionInputOneOf1ActionEnum =
  (typeof ModerationDecisionInputOneOf1ActionEnum)[keyof typeof ModerationDecisionInputOneOf1ActionEnum]

/**
 *
 * @export
 * @interface ModerationDecisionInputOneOf2
 */
export interface ModerationDecisionInputOneOf2 {
  /**
   *
   * @type {ModerationDecisionInputOneOf2ActionEnum}
   * @memberof ModerationDecisionInputOneOf2
   */
  action: ModerationDecisionInputOneOf2ActionEnum
  /**
   * Plain text from the moderator. A value that matches a screening category, equals the operator takedown marker or the erased marker, or begins with the ban marker prefix is refused.
   * @type {string}
   * @memberof ModerationDecisionInputOneOf2
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof ModerationDecisionInputOneOf2
   */
  mutationId: string
  /**
   *
   * @type {string}
   * @memberof ModerationDecisionInputOneOf2
   */
  expectedRevision: string
}

/**
 * @export
 */
export const ModerationDecisionInputOneOf2ActionEnum = {
  takedown: 'takedown',
} as const
export type ModerationDecisionInputOneOf2ActionEnum =
  (typeof ModerationDecisionInputOneOf2ActionEnum)[keyof typeof ModerationDecisionInputOneOf2ActionEnum]

/**
 *
 * @export
 * @interface ModerationDecisionInputOneOf3
 */
export interface ModerationDecisionInputOneOf3 {
  /**
   *
   * @type {ModerationDecisionInputOneOf3ActionEnum}
   * @memberof ModerationDecisionInputOneOf3
   */
  action: ModerationDecisionInputOneOf3ActionEnum
  /**
   * Plain text from the moderator. A value that matches a screening category, equals the operator takedown marker or the erased marker, or begins with the ban marker prefix is refused.
   * @type {string}
   * @memberof ModerationDecisionInputOneOf3
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof ModerationDecisionInputOneOf3
   */
  mutationId: string
  /**
   *
   * @type {string}
   * @memberof ModerationDecisionInputOneOf3
   */
  expectedRevision: string
}

/**
 * @export
 */
export const ModerationDecisionInputOneOf3ActionEnum = {
  escalate: 'escalate',
} as const
export type ModerationDecisionInputOneOf3ActionEnum =
  (typeof ModerationDecisionInputOneOf3ActionEnum)[keyof typeof ModerationDecisionInputOneOf3ActionEnum]

/**
 *
 * @export
 * @interface ModerationDecisionInputOneOf4
 */
export interface ModerationDecisionInputOneOf4 {
  /**
   *
   * @type {ModerationDecisionInputOneOf4ActionEnum}
   * @memberof ModerationDecisionInputOneOf4
   */
  action: ModerationDecisionInputOneOf4ActionEnum
  /**
   * Plain text from the moderator. A value that matches a screening category, equals the operator takedown marker or the erased marker, or begins with the ban marker prefix is refused.
   * @type {string}
   * @memberof ModerationDecisionInputOneOf4
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof ModerationDecisionInputOneOf4
   */
  mutationId: string
  /**
   *
   * @type {string}
   * @memberof ModerationDecisionInputOneOf4
   */
  expectedRevision: string
  /**
   *
   * @type {ModerationDecisionInputOneOf4Ban}
   * @memberof ModerationDecisionInputOneOf4
   */
  ban: ModerationDecisionInputOneOf4Ban
}

/**
 * @export
 */
export const ModerationDecisionInputOneOf4ActionEnum = {
  ban: 'ban',
} as const
export type ModerationDecisionInputOneOf4ActionEnum =
  (typeof ModerationDecisionInputOneOf4ActionEnum)[keyof typeof ModerationDecisionInputOneOf4ActionEnum]

/**
 * @type ModerationDecisionInputOneOf4Ban
 *
 * @export
 */
export type ModerationDecisionInputOneOf4Ban =
  | ModerationDecisionInputOneOf4BanOneOf
  | ModerationDecisionInputOneOf4BanOneOf1
/**
 *
 * @export
 * @interface ModerationDecisionInputOneOf4BanOneOf
 */
export interface ModerationDecisionInputOneOf4BanOneOf {
  /**
   *
   * @type {ModerationDecisionInputOneOf4BanOneOfKindEnum}
   * @memberof ModerationDecisionInputOneOf4BanOneOf
   */
  kind: ModerationDecisionInputOneOf4BanOneOfKindEnum
  /**
   *
   * @type {ModerationDecisionInputOneOf4BanOneOfDurationDaysEnum}
   * @memberof ModerationDecisionInputOneOf4BanOneOf
   */
  durationDays: ModerationDecisionInputOneOf4BanOneOfDurationDaysEnum
}

/**
 * @export
 */
export const ModerationDecisionInputOneOf4BanOneOfKindEnum = {
  temporary: 'temporary',
} as const
export type ModerationDecisionInputOneOf4BanOneOfKindEnum =
  (typeof ModerationDecisionInputOneOf4BanOneOfKindEnum)[keyof typeof ModerationDecisionInputOneOf4BanOneOfKindEnum]

/**
 * @export
 */
export const ModerationDecisionInputOneOf4BanOneOfDurationDaysEnum = {
  NUMBER_1: 1,
  NUMBER_7: 7,
  NUMBER_30: 30,
  NUMBER_90: 90,
} as const
export type ModerationDecisionInputOneOf4BanOneOfDurationDaysEnum =
  (typeof ModerationDecisionInputOneOf4BanOneOfDurationDaysEnum)[keyof typeof ModerationDecisionInputOneOf4BanOneOfDurationDaysEnum]

/**
 *
 * @export
 * @interface ModerationDecisionInputOneOf4BanOneOf1
 */
export interface ModerationDecisionInputOneOf4BanOneOf1 {
  /**
   *
   * @type {ModerationDecisionInputOneOf4BanOneOf1KindEnum}
   * @memberof ModerationDecisionInputOneOf4BanOneOf1
   */
  kind: ModerationDecisionInputOneOf4BanOneOf1KindEnum
}

/**
 * @export
 */
export const ModerationDecisionInputOneOf4BanOneOf1KindEnum = {
  permanent: 'permanent',
} as const
export type ModerationDecisionInputOneOf4BanOneOf1KindEnum =
  (typeof ModerationDecisionInputOneOf4BanOneOf1KindEnum)[keyof typeof ModerationDecisionInputOneOf4BanOneOf1KindEnum]

/**
 *
 * @export
 * @interface ModerationDecisionResponse
 */
export interface ModerationDecisionResponse {
  /**
   *
   * @type {ApplyModerationDecision200ResponseData}
   * @memberof ModerationDecisionResponse
   */
  data: ApplyModerationDecision200ResponseData
}
/**
 *
 * @export
 * @interface ModerationErasureRequest
 */
export interface ModerationErasureRequest {
  /**
   *
   * @type {string}
   * @memberof ModerationErasureRequest
   */
  memberId: string
}
/**
 *
 * @export
 * @interface ModerationErasureResponse
 */
export interface ModerationErasureResponse {
  /**
   *
   * @type {ModerationErasureResponseData}
   * @memberof ModerationErasureResponse
   */
  data: ModerationErasureResponseData
}
/**
 *
 * @export
 * @interface ModerationErasureResponseData
 */
export interface ModerationErasureResponseData {
  /**
   *
   * @type {string}
   * @memberof ModerationErasureResponseData
   */
  requestId: string
  /**
   *
   * @type {string}
   * @memberof ModerationErasureResponseData
   */
  requestedAt: string
  /**
   *
   * @type {string}
   * @memberof ModerationErasureResponseData
   */
  deadlineAt: string
  /**
   *
   * @type {boolean}
   * @memberof ModerationErasureResponseData
   */
  replayed: boolean
}
/**
 *
 * @export
 * @interface ModerationEvidenceAvailabilityResponse
 */
export interface ModerationEvidenceAvailabilityResponse {
  /**
   *
   * @type {ModerationEvidenceAvailabilityResponseData}
   * @memberof ModerationEvidenceAvailabilityResponse
   */
  data: ModerationEvidenceAvailabilityResponseData
}
/**
 *
 * @export
 * @interface ModerationEvidenceAvailabilityResponseData
 */
export interface ModerationEvidenceAvailabilityResponseData {
  /**
   *
   * @type {boolean}
   * @memberof ModerationEvidenceAvailabilityResponseData
   */
  rangeExport: boolean
}
/**
 *
 * @export
 * @interface ModerationEvidenceBundle
 */
export interface ModerationEvidenceBundle {
  /**
   *
   * @type {ModerationEvidenceBundleSchemaVersionEnum}
   * @memberof ModerationEvidenceBundle
   */
  schemaVersion: ModerationEvidenceBundleSchemaVersionEnum
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundle
   */
  exportId: string
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundle
   */
  generatedAt: string
  /**
   *
   * @type {ExportModerationEvidence200ResponseScope}
   * @memberof ModerationEvidenceBundle
   */
  scope: ExportModerationEvidence200ResponseScope
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundle
   */
  sha256: string
  /**
   *
   * @type {ModerationEvidenceBundleCounts}
   * @memberof ModerationEvidenceBundle
   */
  counts: ModerationEvidenceBundleCounts
  /**
   *
   * @type {Array<ModerationEvidenceBundleDecisionsInner>}
   * @memberof ModerationEvidenceBundle
   */
  decisions: Array<ModerationEvidenceBundleDecisionsInner>
  /**
   *
   * @type {Array<ModerationEvidenceBundleReportsInner>}
   * @memberof ModerationEvidenceBundle
   */
  reports: Array<ModerationEvidenceBundleReportsInner>
  /**
   *
   * @type {Array<ModerationEvidenceBundleAuditEventsInner>}
   * @memberof ModerationEvidenceBundle
   */
  auditEvents: Array<ModerationEvidenceBundleAuditEventsInner>
  /**
   *
   * @type {Array<ModerationEvidenceBundleAlertsInner>}
   * @memberof ModerationEvidenceBundle
   */
  alerts: Array<ModerationEvidenceBundleAlertsInner>
}

/**
 * @export
 */
export const ModerationEvidenceBundleSchemaVersionEnum = {
  NUMBER_1: 1,
} as const
export type ModerationEvidenceBundleSchemaVersionEnum =
  (typeof ModerationEvidenceBundleSchemaVersionEnum)[keyof typeof ModerationEvidenceBundleSchemaVersionEnum]

/**
 *
 * @export
 * @interface ModerationEvidenceBundleAlertsInner
 */
export interface ModerationEvidenceBundleAlertsInner {
  /**
   *
   * @type {ModerationEvidenceBundleAlertsInnerKindEnum}
   * @memberof ModerationEvidenceBundleAlertsInner
   */
  kind: ModerationEvidenceBundleAlertsInnerKindEnum
  /**
   *
   * @type {ModerationEvidenceBundleAlertsInnerDeliveryEnum}
   * @memberof ModerationEvidenceBundleAlertsInner
   */
  delivery: ModerationEvidenceBundleAlertsInnerDeliveryEnum
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleAlertsInner
   */
  slaDueAt: string
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleAlertsInner
   */
  detectedAt: string
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleAlertsInner
   */
  deliveredAt: string | null
}

/**
 * @export
 */
export const ModerationEvidenceBundleAlertsInnerKindEnum = {
  at_risk: 'at_risk',
  breached: 'breached',
  escalated: 'escalated',
} as const
export type ModerationEvidenceBundleAlertsInnerKindEnum =
  (typeof ModerationEvidenceBundleAlertsInnerKindEnum)[keyof typeof ModerationEvidenceBundleAlertsInnerKindEnum]

/**
 * @export
 */
export const ModerationEvidenceBundleAlertsInnerDeliveryEnum = {
  pending: 'pending',
  delivered: 'delivered',
  console_only: 'console_only',
  superseded: 'superseded',
} as const
export type ModerationEvidenceBundleAlertsInnerDeliveryEnum =
  (typeof ModerationEvidenceBundleAlertsInnerDeliveryEnum)[keyof typeof ModerationEvidenceBundleAlertsInnerDeliveryEnum]

/**
 *
 * @export
 * @interface ModerationEvidenceBundleAuditEventsInner
 */
export interface ModerationEvidenceBundleAuditEventsInner {
  /**
   *
   * @type {ModerationEvidenceBundleAuditEventsInnerEventTypeEnum}
   * @memberof ModerationEvidenceBundleAuditEventsInner
   */
  eventType: ModerationEvidenceBundleAuditEventsInnerEventTypeEnum
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleAuditEventsInner
   */
  occurredAt: string
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleAuditEventsInner
   */
  actorId: string | null
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleAuditEventsInner
   */
  role: string | null
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleAuditEventsInner
   */
  action: string | null
}

/**
 * @export
 */
export const ModerationEvidenceBundleAuditEventsInnerEventTypeEnum = {
  moderation_decision_applied: 'moderation_decision_applied',
  moderation_appeal_recorded: 'moderation_appeal_recorded',
  moderation_case_viewed: 'moderation_case_viewed',
} as const
export type ModerationEvidenceBundleAuditEventsInnerEventTypeEnum =
  (typeof ModerationEvidenceBundleAuditEventsInnerEventTypeEnum)[keyof typeof ModerationEvidenceBundleAuditEventsInnerEventTypeEnum]

/**
 *
 * @export
 * @interface ModerationEvidenceBundleCounts
 */
export interface ModerationEvidenceBundleCounts {
  /**
   *
   * @type {number}
   * @memberof ModerationEvidenceBundleCounts
   */
  decisions: number
  /**
   *
   * @type {number}
   * @memberof ModerationEvidenceBundleCounts
   */
  reports: number
  /**
   *
   * @type {number}
   * @memberof ModerationEvidenceBundleCounts
   */
  auditEvents: number
  /**
   *
   * @type {number}
   * @memberof ModerationEvidenceBundleCounts
   */
  alerts: number
  /**
   *
   * @type {number}
   * @memberof ModerationEvidenceBundleCounts
   */
  withheldForConflict: number
}
/**
 *
 * @export
 * @interface ModerationEvidenceBundleDecisionsInner
 */
export interface ModerationEvidenceBundleDecisionsInner {
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  decisionId: string
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  caseId: string
  /**
   *
   * @type {number}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  sequence: number
  /**
   *
   * @type {ModerationEvidenceBundleDecisionsInnerSourceEnum}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  source: ModerationEvidenceBundleDecisionsInnerSourceEnum
  /**
   *
   * @type {ModerationEvidenceBundleDecisionsInnerActionEnum}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  action: ModerationEvidenceBundleDecisionsInnerActionEnum
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  reason: string | null
  /**
   *
   * @type {boolean}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  reasonRemoved: boolean
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  moderatorId: string | null
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  moderatorRole: string
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  subjectAlias: string | null
  /**
   *
   * @type {boolean}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  isTerminal: boolean
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  decidedAt: string
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleDecisionsInner
   */
  anonymizedAt: string | null
}

/**
 * @export
 */
export const ModerationEvidenceBundleDecisionsInnerSourceEnum = {
  post: 'post',
  comment: 'comment',
} as const
export type ModerationEvidenceBundleDecisionsInnerSourceEnum =
  (typeof ModerationEvidenceBundleDecisionsInnerSourceEnum)[keyof typeof ModerationEvidenceBundleDecisionsInnerSourceEnum]

/**
 * @export
 */
export const ModerationEvidenceBundleDecisionsInnerActionEnum = {
  resolve: 'resolve',
  release: 'release',
  takedown: 'takedown',
  escalate: 'escalate',
  ban: 'ban',
  appeal_requested: 'appeal_requested',
  appeal_upheld: 'appeal_upheld',
  appeal_overturned: 'appeal_overturned',
} as const
export type ModerationEvidenceBundleDecisionsInnerActionEnum =
  (typeof ModerationEvidenceBundleDecisionsInnerActionEnum)[keyof typeof ModerationEvidenceBundleDecisionsInnerActionEnum]

/**
 *
 * @export
 * @interface ModerationEvidenceBundleReportsInner
 */
export interface ModerationEvidenceBundleReportsInner {
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleReportsInner
   */
  reportId: string
  /**
   *
   * @type {ModerationEvidenceBundleReportsInnerSourceEnum}
   * @memberof ModerationEvidenceBundleReportsInner
   */
  source: ModerationEvidenceBundleReportsInnerSourceEnum
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleReportsInner
   */
  reason: string
  /**
   *
   * @type {ModerationEvidenceBundleReportsInnerOriginEnum}
   * @memberof ModerationEvidenceBundleReportsInner
   */
  origin: ModerationEvidenceBundleReportsInnerOriginEnum
  /**
   *
   * @type {ModerationEvidenceBundleReportsInnerReporterStateEnum}
   * @memberof ModerationEvidenceBundleReportsInner
   */
  reporterState: ModerationEvidenceBundleReportsInnerReporterStateEnum
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleReportsInner
   */
  acceptedAt: string
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleReportsInner
   */
  dueAt: string
  /**
   *
   * @type {string}
   * @memberof ModerationEvidenceBundleReportsInner
   */
  resolvedAt: string | null
}

/**
 * @export
 */
export const ModerationEvidenceBundleReportsInnerSourceEnum = {
  post: 'post',
  comment: 'comment',
} as const
export type ModerationEvidenceBundleReportsInnerSourceEnum =
  (typeof ModerationEvidenceBundleReportsInnerSourceEnum)[keyof typeof ModerationEvidenceBundleReportsInnerSourceEnum]

/**
 * @export
 */
export const ModerationEvidenceBundleReportsInnerOriginEnum = {
  member: 'member',
  screening: 'screening',
} as const
export type ModerationEvidenceBundleReportsInnerOriginEnum =
  (typeof ModerationEvidenceBundleReportsInnerOriginEnum)[keyof typeof ModerationEvidenceBundleReportsInnerOriginEnum]

/**
 * @export
 */
export const ModerationEvidenceBundleReportsInnerReporterStateEnum = {
  member: 'member',
  screening: 'screening',
  erased: 'erased',
} as const
export type ModerationEvidenceBundleReportsInnerReporterStateEnum =
  (typeof ModerationEvidenceBundleReportsInnerReporterStateEnum)[keyof typeof ModerationEvidenceBundleReportsInnerReporterStateEnum]

/**
 * @type ModerationEvidenceExportRequest
 *
 * @export
 */
export type ModerationEvidenceExportRequest =
  | ExportModerationEvidence200ResponseScopeOneOf
  | ExportModerationEvidence200ResponseScopeOneOf1
/**
 *
 * @export
 * @interface ModerationHistoryError
 */
export interface ModerationHistoryError {
  /**
   *
   * @type {number}
   * @memberof ModerationHistoryError
   */
  statusCode: number
  /**
   *
   * @type {ModerationHistoryErrorCodeEnum}
   * @memberof ModerationHistoryError
   */
  code: ModerationHistoryErrorCodeEnum
  /**
   *
   * @type {string}
   * @memberof ModerationHistoryError
   */
  message: string
}

/**
 * @export
 */
export const ModerationHistoryErrorCodeEnum = {
  moderation_history_disabled: 'moderation_history_disabled',
  admin_required: 'admin_required',
  self_review_refused: 'self_review_refused',
  operator_sanctioned: 'operator_sanctioned',
  member_not_found: 'member_not_found',
  case_not_found: 'case_not_found',
  invalid_request: 'invalid_request',
  invalid_range: 'invalid_range',
  export_too_large: 'export_too_large',
  audit_unavailable: 'audit_unavailable',
} as const
export type ModerationHistoryErrorCodeEnum =
  (typeof ModerationHistoryErrorCodeEnum)[keyof typeof ModerationHistoryErrorCodeEnum]

/**
 *
 * @export
 * @interface ModerationQueueError
 */
export interface ModerationQueueError {
  /**
   *
   * @type {number}
   * @memberof ModerationQueueError
   */
  statusCode: number
  /**
   *
   * @type {ModerationQueueErrorCodeEnum}
   * @memberof ModerationQueueError
   */
  code: ModerationQueueErrorCodeEnum
  /**
   *
   * @type {string}
   * @memberof ModerationQueueError
   */
  message: string
}

/**
 * @export
 */
export const ModerationQueueErrorCodeEnum = {
  invalid_filter: 'invalid_filter',
  invalid_cursor: 'invalid_cursor',
  case_not_found: 'case_not_found',
  moderation_console_disabled: 'moderation_console_disabled',
  audit_unavailable: 'audit_unavailable',
} as const
export type ModerationQueueErrorCodeEnum =
  (typeof ModerationQueueErrorCodeEnum)[keyof typeof ModerationQueueErrorCodeEnum]

/**
 *
 * @export
 * @interface ModerationSlaError
 */
export interface ModerationSlaError {
  /**
   *
   * @type {number}
   * @memberof ModerationSlaError
   */
  statusCode: number
  /**
   *
   * @type {ModerationSlaErrorCodeEnum}
   * @memberof ModerationSlaError
   */
  code: ModerationSlaErrorCodeEnum
  /**
   *
   * @type {string}
   * @memberof ModerationSlaError
   */
  message: string
}

/**
 * @export
 */
export const ModerationSlaErrorCodeEnum = {
  moderation_sla_disabled: 'moderation_sla_disabled',
} as const
export type ModerationSlaErrorCodeEnum =
  (typeof ModerationSlaErrorCodeEnum)[keyof typeof ModerationSlaErrorCodeEnum]

/**
 *
 * @export
 * @interface ModerationSlaResponse
 */
export interface ModerationSlaResponse {
  /**
   *
   * @type {ModerationSlaResponseData}
   * @memberof ModerationSlaResponse
   */
  data: ModerationSlaResponseData
}
/**
 *
 * @export
 * @interface ModerationSlaResponseData
 */
export interface ModerationSlaResponseData {
  /**
   *
   * @type {string}
   * @memberof ModerationSlaResponseData
   */
  serverNow: string
  /**
   *
   * @type {ModerationSlaResponseDataMonitor}
   * @memberof ModerationSlaResponseData
   */
  monitor: ModerationSlaResponseDataMonitor
  /**
   *
   * @type {ModerationSlaResponseDataQueue}
   * @memberof ModerationSlaResponseData
   */
  queue: ModerationSlaResponseDataQueue
  /**
   *
   * @type {ModerationSlaResponseDataResolution}
   * @memberof ModerationSlaResponseData
   */
  resolution: ModerationSlaResponseDataResolution
  /**
   *
   * @type {ModerationSlaResponseDataAlerts}
   * @memberof ModerationSlaResponseData
   */
  alerts: ModerationSlaResponseDataAlerts
  /**
   *
   * @type {ModerationSlaResponseDataScreening}
   * @memberof ModerationSlaResponseData
   */
  screening: ModerationSlaResponseDataScreening
  /**
   *
   * @type {Array<ModerationSlaResponseDataRecentAlertsInner>}
   * @memberof ModerationSlaResponseData
   */
  recentAlerts: Array<ModerationSlaResponseDataRecentAlertsInner>
}
/**
 *
 * @export
 * @interface ModerationSlaResponseDataAlerts
 */
export interface ModerationSlaResponseDataAlerts {
  /**
   *
   * @type {number}
   * @memberof ModerationSlaResponseDataAlerts
   */
  pending: number
  /**
   *
   * @type {number}
   * @memberof ModerationSlaResponseDataAlerts
   */
  failing: number
  /**
   *
   * @type {number}
   * @memberof ModerationSlaResponseDataAlerts
   */
  consoleOnly: number
}
/**
 *
 * @export
 * @interface ModerationSlaResponseDataMonitor
 */
export interface ModerationSlaResponseDataMonitor {
  /**
   *
   * @type {string}
   * @memberof ModerationSlaResponseDataMonitor
   */
  lastSweepAt: string | null
  /**
   *
   * @type {boolean}
   * @memberof ModerationSlaResponseDataMonitor
   */
  stale: boolean
  /**
   *
   * @type {ModerationSlaResponseDataMonitorChannelEnum}
   * @memberof ModerationSlaResponseDataMonitor
   */
  channel: ModerationSlaResponseDataMonitorChannelEnum | null
}

/**
 * @export
 */
export const ModerationSlaResponseDataMonitorChannelEnum = {
  webhook: 'webhook',
  push: 'push',
  console: 'console',
} as const
export type ModerationSlaResponseDataMonitorChannelEnum =
  (typeof ModerationSlaResponseDataMonitorChannelEnum)[keyof typeof ModerationSlaResponseDataMonitorChannelEnum]

/**
 *
 * @export
 * @interface ModerationSlaResponseDataQueue
 */
export interface ModerationSlaResponseDataQueue {
  /**
   *
   * @type {number}
   * @memberof ModerationSlaResponseDataQueue
   */
  onTrack: number
  /**
   *
   * @type {number}
   * @memberof ModerationSlaResponseDataQueue
   */
  atRisk: number
  /**
   *
   * @type {number}
   * @memberof ModerationSlaResponseDataQueue
   */
  breached: number
  /**
   *
   * @type {number}
   * @memberof ModerationSlaResponseDataQueue
   */
  escalated: number
  /**
   *
   * @type {string}
   * @memberof ModerationSlaResponseDataQueue
   */
  oldestDueAt: string | null
}
/**
 *
 * @export
 * @interface ModerationSlaResponseDataRecentAlertsInner
 */
export interface ModerationSlaResponseDataRecentAlertsInner {
  /**
   *
   * @type {string}
   * @memberof ModerationSlaResponseDataRecentAlertsInner
   */
  id: string
  /**
   *
   * @type {ModerationSlaResponseDataRecentAlertsInnerKindEnum}
   * @memberof ModerationSlaResponseDataRecentAlertsInner
   */
  kind: ModerationSlaResponseDataRecentAlertsInnerKindEnum
  /**
   *
   * @type {string}
   * @memberof ModerationSlaResponseDataRecentAlertsInner
   */
  caseId: string
  /**
   *
   * @type {ModerationSlaResponseDataRecentAlertsInnerSourceEnum}
   * @memberof ModerationSlaResponseDataRecentAlertsInner
   */
  source: ModerationSlaResponseDataRecentAlertsInnerSourceEnum
  /**
   *
   * @type {ModerationSlaResponseDataRecentAlertsInnerRiskEnum}
   * @memberof ModerationSlaResponseDataRecentAlertsInner
   */
  risk: ModerationSlaResponseDataRecentAlertsInnerRiskEnum
  /**
   *
   * @type {string}
   * @memberof ModerationSlaResponseDataRecentAlertsInner
   */
  slaDueAt: string
  /**
   *
   * @type {string}
   * @memberof ModerationSlaResponseDataRecentAlertsInner
   */
  detectedAt: string
  /**
   *
   * @type {ModerationSlaResponseDataRecentAlertsInnerDeliveryEnum}
   * @memberof ModerationSlaResponseDataRecentAlertsInner
   */
  delivery: ModerationSlaResponseDataRecentAlertsInnerDeliveryEnum
  /**
   *
   * @type {number}
   * @memberof ModerationSlaResponseDataRecentAlertsInner
   */
  attempts: number
  /**
   *
   * @type {ModerationSlaResponseDataRecentAlertsInnerLastErrorCodeEnum}
   * @memberof ModerationSlaResponseDataRecentAlertsInner
   */
  lastErrorCode: ModerationSlaResponseDataRecentAlertsInnerLastErrorCodeEnum | null
  /**
   *
   * @type {string}
   * @memberof ModerationSlaResponseDataRecentAlertsInner
   */
  deliveredAt: string | null
}

/**
 * @export
 */
export const ModerationSlaResponseDataRecentAlertsInnerKindEnum = {
  at_risk: 'at_risk',
  breached: 'breached',
  escalated: 'escalated',
} as const
export type ModerationSlaResponseDataRecentAlertsInnerKindEnum =
  (typeof ModerationSlaResponseDataRecentAlertsInnerKindEnum)[keyof typeof ModerationSlaResponseDataRecentAlertsInnerKindEnum]

/**
 * @export
 */
export const ModerationSlaResponseDataRecentAlertsInnerSourceEnum = {
  post: 'post',
  comment: 'comment',
} as const
export type ModerationSlaResponseDataRecentAlertsInnerSourceEnum =
  (typeof ModerationSlaResponseDataRecentAlertsInnerSourceEnum)[keyof typeof ModerationSlaResponseDataRecentAlertsInnerSourceEnum]

/**
 * @export
 */
export const ModerationSlaResponseDataRecentAlertsInnerRiskEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type ModerationSlaResponseDataRecentAlertsInnerRiskEnum =
  (typeof ModerationSlaResponseDataRecentAlertsInnerRiskEnum)[keyof typeof ModerationSlaResponseDataRecentAlertsInnerRiskEnum]

/**
 * @export
 */
export const ModerationSlaResponseDataRecentAlertsInnerDeliveryEnum = {
  pending: 'pending',
  delivered: 'delivered',
  console_only: 'console_only',
  superseded: 'superseded',
} as const
export type ModerationSlaResponseDataRecentAlertsInnerDeliveryEnum =
  (typeof ModerationSlaResponseDataRecentAlertsInnerDeliveryEnum)[keyof typeof ModerationSlaResponseDataRecentAlertsInnerDeliveryEnum]

/**
 * @export
 */
export const ModerationSlaResponseDataRecentAlertsInnerLastErrorCodeEnum = {
  timeout: 'timeout',
  network: 'network',
  http_3xx: 'http_3xx',
  http_4xx: 'http_4xx',
  http_5xx: 'http_5xx',
  invalid_config: 'invalid_config',
  interrupted: 'interrupted',
} as const
export type ModerationSlaResponseDataRecentAlertsInnerLastErrorCodeEnum =
  (typeof ModerationSlaResponseDataRecentAlertsInnerLastErrorCodeEnum)[keyof typeof ModerationSlaResponseDataRecentAlertsInnerLastErrorCodeEnum]

/**
 *
 * @export
 * @interface ModerationSlaResponseDataResolution
 */
export interface ModerationSlaResponseDataResolution {
  /**
   *
   * @type {ModerationSlaResponseDataResolutionWindowDaysEnum}
   * @memberof ModerationSlaResponseDataResolution
   */
  windowDays: ModerationSlaResponseDataResolutionWindowDaysEnum
  /**
   *
   * @type {number}
   * @memberof ModerationSlaResponseDataResolution
   */
  resolved: number
  /**
   *
   * @type {number}
   * @memberof ModerationSlaResponseDataResolution
   */
  withinSla: number
  /**
   *
   * @type {number}
   * @memberof ModerationSlaResponseDataResolution
   */
  late: number
}

/**
 * @export
 */
export const ModerationSlaResponseDataResolutionWindowDaysEnum = {
  NUMBER_7: 7,
} as const
export type ModerationSlaResponseDataResolutionWindowDaysEnum =
  (typeof ModerationSlaResponseDataResolutionWindowDaysEnum)[keyof typeof ModerationSlaResponseDataResolutionWindowDaysEnum]

/**
 *
 * @export
 * @interface ModerationSlaResponseDataScreening
 */
export interface ModerationSlaResponseDataScreening {
  /**
   *
   * @type {string}
   * @memberof ModerationSlaResponseDataScreening
   */
  oldestPendingReviewAt: string | null
}
/**
 *
 * @export
 * @interface NotFoundHttpError
 */
export interface NotFoundHttpError {
  /**
   *
   * @type {NotFoundHttpErrorStatusCodeEnum}
   * @memberof NotFoundHttpError
   */
  statusCode: NotFoundHttpErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof NotFoundHttpError
   */
  message: string
  /**
   *
   * @type {NotFoundHttpErrorErrorEnum}
   * @memberof NotFoundHttpError
   */
  error: NotFoundHttpErrorErrorEnum
}

/**
 * @export
 */
export const NotFoundHttpErrorStatusCodeEnum = {
  NUMBER_404: 404,
} as const
export type NotFoundHttpErrorStatusCodeEnum =
  (typeof NotFoundHttpErrorStatusCodeEnum)[keyof typeof NotFoundHttpErrorStatusCodeEnum]

/**
 * @export
 */
export const NotFoundHttpErrorErrorEnum = {
  Not_Found: 'Not Found',
} as const
export type NotFoundHttpErrorErrorEnum =
  (typeof NotFoundHttpErrorErrorEnum)[keyof typeof NotFoundHttpErrorErrorEnum]

/**
 *
 * @export
 * @interface OnboardingBadRequestError
 */
export interface OnboardingBadRequestError {
  /**
   *
   * @type {OnboardingBadRequestErrorStatusCodeEnum}
   * @memberof OnboardingBadRequestError
   */
  statusCode: OnboardingBadRequestErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof OnboardingBadRequestError
   */
  message: string
  /**
   *
   * @type {OnboardingBadRequestErrorErrorEnum}
   * @memberof OnboardingBadRequestError
   */
  error: OnboardingBadRequestErrorErrorEnum
}

/**
 * @export
 */
export const OnboardingBadRequestErrorStatusCodeEnum = {
  NUMBER_400: 400,
} as const
export type OnboardingBadRequestErrorStatusCodeEnum =
  (typeof OnboardingBadRequestErrorStatusCodeEnum)[keyof typeof OnboardingBadRequestErrorStatusCodeEnum]

/**
 * @export
 */
export const OnboardingBadRequestErrorErrorEnum = {
  Bad_Request: 'Bad Request',
} as const
export type OnboardingBadRequestErrorErrorEnum =
  (typeof OnboardingBadRequestErrorErrorEnum)[keyof typeof OnboardingBadRequestErrorErrorEnum]

/**
 *
 * @export
 * @interface OnboardingConflictError
 */
export interface OnboardingConflictError {
  /**
   *
   * @type {OnboardingConflictErrorStatusCodeEnum}
   * @memberof OnboardingConflictError
   */
  statusCode: OnboardingConflictErrorStatusCodeEnum
  /**
   *
   * @type {OnboardingConflictErrorMessageEnum}
   * @memberof OnboardingConflictError
   */
  message: OnboardingConflictErrorMessageEnum
  /**
   *
   * @type {OnboardingConflictErrorErrorEnum}
   * @memberof OnboardingConflictError
   */
  error: OnboardingConflictErrorErrorEnum
}

/**
 * @export
 */
export const OnboardingConflictErrorStatusCodeEnum = {
  NUMBER_409: 409,
} as const
export type OnboardingConflictErrorStatusCodeEnum =
  (typeof OnboardingConflictErrorStatusCodeEnum)[keyof typeof OnboardingConflictErrorStatusCodeEnum]

/**
 * @export
 */
export const OnboardingConflictErrorMessageEnum = {
  INVALID_STEP_TRANSITION: 'INVALID_STEP_TRANSITION',
} as const
export type OnboardingConflictErrorMessageEnum =
  (typeof OnboardingConflictErrorMessageEnum)[keyof typeof OnboardingConflictErrorMessageEnum]

/**
 * @export
 */
export const OnboardingConflictErrorErrorEnum = {
  Conflict: 'Conflict',
} as const
export type OnboardingConflictErrorErrorEnum =
  (typeof OnboardingConflictErrorErrorEnum)[keyof typeof OnboardingConflictErrorErrorEnum]

/**
 *
 * @export
 * @interface OnboardingForbiddenError
 */
export interface OnboardingForbiddenError {
  /**
   *
   * @type {OnboardingForbiddenErrorStatusCodeEnum}
   * @memberof OnboardingForbiddenError
   */
  statusCode: OnboardingForbiddenErrorStatusCodeEnum
  /**
   *
   * @type {OnboardingForbiddenErrorMessageEnum}
   * @memberof OnboardingForbiddenError
   */
  message: OnboardingForbiddenErrorMessageEnum
  /**
   *
   * @type {OnboardingForbiddenErrorErrorEnum}
   * @memberof OnboardingForbiddenError
   */
  error: OnboardingForbiddenErrorErrorEnum
}

/**
 * @export
 */
export const OnboardingForbiddenErrorStatusCodeEnum = {
  NUMBER_403: 403,
} as const
export type OnboardingForbiddenErrorStatusCodeEnum =
  (typeof OnboardingForbiddenErrorStatusCodeEnum)[keyof typeof OnboardingForbiddenErrorStatusCodeEnum]

/**
 * @export
 */
export const OnboardingForbiddenErrorMessageEnum = {
  GUARDIAN_READ_ONLY: 'GUARDIAN_READ_ONLY',
  GUARDIAN_CONSENT_REQUIRED: 'GUARDIAN_CONSENT_REQUIRED',
} as const
export type OnboardingForbiddenErrorMessageEnum =
  (typeof OnboardingForbiddenErrorMessageEnum)[keyof typeof OnboardingForbiddenErrorMessageEnum]

/**
 * @export
 */
export const OnboardingForbiddenErrorErrorEnum = {
  Forbidden: 'Forbidden',
} as const
export type OnboardingForbiddenErrorErrorEnum =
  (typeof OnboardingForbiddenErrorErrorEnum)[keyof typeof OnboardingForbiddenErrorErrorEnum]

/**
 *
 * @export
 * @interface OnboardingPreconditionFailedError
 */
export interface OnboardingPreconditionFailedError {
  /**
   *
   * @type {OnboardingPreconditionFailedErrorStatusCodeEnum}
   * @memberof OnboardingPreconditionFailedError
   */
  statusCode: OnboardingPreconditionFailedErrorStatusCodeEnum
  /**
   *
   * @type {OnboardingPreconditionFailedErrorMessageEnum}
   * @memberof OnboardingPreconditionFailedError
   */
  message: OnboardingPreconditionFailedErrorMessageEnum
  /**
   *
   * @type {OnboardingPreconditionFailedErrorErrorEnum}
   * @memberof OnboardingPreconditionFailedError
   */
  error: OnboardingPreconditionFailedErrorErrorEnum
}

/**
 * @export
 */
export const OnboardingPreconditionFailedErrorStatusCodeEnum = {
  NUMBER_412: 412,
} as const
export type OnboardingPreconditionFailedErrorStatusCodeEnum =
  (typeof OnboardingPreconditionFailedErrorStatusCodeEnum)[keyof typeof OnboardingPreconditionFailedErrorStatusCodeEnum]

/**
 * @export
 */
export const OnboardingPreconditionFailedErrorMessageEnum = {
  ONBOARDING_REVISION_MISMATCH: 'ONBOARDING_REVISION_MISMATCH',
} as const
export type OnboardingPreconditionFailedErrorMessageEnum =
  (typeof OnboardingPreconditionFailedErrorMessageEnum)[keyof typeof OnboardingPreconditionFailedErrorMessageEnum]

/**
 * @export
 */
export const OnboardingPreconditionFailedErrorErrorEnum = {
  Precondition_Failed: 'Precondition Failed',
} as const
export type OnboardingPreconditionFailedErrorErrorEnum =
  (typeof OnboardingPreconditionFailedErrorErrorEnum)[keyof typeof OnboardingPreconditionFailedErrorErrorEnum]

/**
 *
 * @export
 * @interface OnboardingPreconditionRequiredError
 */
export interface OnboardingPreconditionRequiredError {
  /**
   *
   * @type {OnboardingPreconditionRequiredErrorStatusCodeEnum}
   * @memberof OnboardingPreconditionRequiredError
   */
  statusCode: OnboardingPreconditionRequiredErrorStatusCodeEnum
  /**
   *
   * @type {OnboardingPreconditionRequiredErrorMessageEnum}
   * @memberof OnboardingPreconditionRequiredError
   */
  message: OnboardingPreconditionRequiredErrorMessageEnum
  /**
   *
   * @type {OnboardingPreconditionRequiredErrorErrorEnum}
   * @memberof OnboardingPreconditionRequiredError
   */
  error?: OnboardingPreconditionRequiredErrorErrorEnum
}

/**
 * @export
 */
export const OnboardingPreconditionRequiredErrorStatusCodeEnum = {
  NUMBER_428: 428,
} as const
export type OnboardingPreconditionRequiredErrorStatusCodeEnum =
  (typeof OnboardingPreconditionRequiredErrorStatusCodeEnum)[keyof typeof OnboardingPreconditionRequiredErrorStatusCodeEnum]

/**
 * @export
 */
export const OnboardingPreconditionRequiredErrorMessageEnum = {
  PRECONDITION_REQUIRED: 'PRECONDITION_REQUIRED',
} as const
export type OnboardingPreconditionRequiredErrorMessageEnum =
  (typeof OnboardingPreconditionRequiredErrorMessageEnum)[keyof typeof OnboardingPreconditionRequiredErrorMessageEnum]

/**
 * @export
 */
export const OnboardingPreconditionRequiredErrorErrorEnum = {
  Precondition_Required: 'Precondition Required',
} as const
export type OnboardingPreconditionRequiredErrorErrorEnum =
  (typeof OnboardingPreconditionRequiredErrorErrorEnum)[keyof typeof OnboardingPreconditionRequiredErrorErrorEnum]

/**
 * Either a feed open with experimentVariant, or a spotlight open with surface spotlight or home_teaser, a rank from 1 to 60 and the served level. The two forms never mix.
 * @export
 * @interface OpenCommunityPostInput
 */
export interface OpenCommunityPostInput {
  /**
   *
   * @type {OpenCommunityPostInputExperimentVariantEnum}
   * @memberof OpenCommunityPostInput
   */
  experimentVariant?: OpenCommunityPostInputExperimentVariantEnum
  /**
   *
   * @type {OpenCommunityPostInputSurfaceEnum}
   * @memberof OpenCommunityPostInput
   */
  surface?: OpenCommunityPostInputSurfaceEnum
  /**
   *
   * @type {number}
   * @memberof OpenCommunityPostInput
   */
  rank?: number
  /**
   *
   * @type {OpenCommunityPostInputLevelEnum}
   * @memberof OpenCommunityPostInput
   */
  level?: OpenCommunityPostInputLevelEnum
}

/**
 * @export
 */
export const OpenCommunityPostInputExperimentVariantEnum = {
  auto: 'auto',
  all: 'all',
} as const
export type OpenCommunityPostInputExperimentVariantEnum =
  (typeof OpenCommunityPostInputExperimentVariantEnum)[keyof typeof OpenCommunityPostInputExperimentVariantEnum]

/**
 * @export
 */
export const OpenCommunityPostInputSurfaceEnum = {
  spotlight: 'spotlight',
  home_teaser: 'home_teaser',
} as const
export type OpenCommunityPostInputSurfaceEnum =
  (typeof OpenCommunityPostInputSurfaceEnum)[keyof typeof OpenCommunityPostInputSurfaceEnum]

/**
 * @export
 */
export const OpenCommunityPostInputLevelEnum = {
  city: 'city',
  region: 'region',
  country: 'country',
} as const
export type OpenCommunityPostInputLevelEnum =
  (typeof OpenCommunityPostInputLevelEnum)[keyof typeof OpenCommunityPostInputLevelEnum]

/**
 *
 * @export
 * @interface OutfitCapsuleListResponse
 */
export interface OutfitCapsuleListResponse {
  /**
   *
   * @type {Array<OutfitCapsuleResponseData>}
   * @memberof OutfitCapsuleListResponse
   */
  data: Array<OutfitCapsuleResponseData>
  /**
   *
   * @type {number}
   * @memberof OutfitCapsuleListResponse
   */
  total: number
  /**
   *
   * @type {number}
   * @memberof OutfitCapsuleListResponse
   */
  limit: number
  /**
   *
   * @type {number}
   * @memberof OutfitCapsuleListResponse
   */
  offset: number
}
/**
 *
 * @export
 * @interface OutfitCapsuleResponse
 */
export interface OutfitCapsuleResponse {
  /**
   *
   * @type {OutfitCapsuleResponseData}
   * @memberof OutfitCapsuleResponse
   */
  data: OutfitCapsuleResponseData
}
/**
 *
 * @export
 * @interface OutfitCapsuleResponseData
 */
export interface OutfitCapsuleResponseData {
  /**
   *
   * @type {string}
   * @memberof OutfitCapsuleResponseData
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof OutfitCapsuleResponseData
   */
  ownerUserId: string
  /**
   *
   * @type {string}
   * @memberof OutfitCapsuleResponseData
   */
  name: string
  /**
   *
   * @type {string}
   * @memberof OutfitCapsuleResponseData
   */
  description: string | null
  /**
   *
   * @type {Array<OutfitCapsuleResponseDataOccasionsEnum>}
   * @memberof OutfitCapsuleResponseData
   */
  occasions: Array<OutfitCapsuleResponseDataOccasionsEnum>
  /**
   *
   * @type {boolean}
   * @memberof OutfitCapsuleResponseData
   */
  isFavorite: boolean
  /**
   *
   * @type {number}
   * @memberof OutfitCapsuleResponseData
   */
  revision: number
  /**
   *
   * @type {OutfitCapsuleResponseDataAvailabilityStatusEnum}
   * @memberof OutfitCapsuleResponseData
   */
  availabilityStatus: OutfitCapsuleResponseDataAvailabilityStatusEnum
  /**
   *
   * @type {number}
   * @memberof OutfitCapsuleResponseData
   */
  unavailableGarmentCount: number
  /**
   *
   * @type {Array<OutfitCapsuleResponseDataGarmentsInner>}
   * @memberof OutfitCapsuleResponseData
   */
  garments: Array<OutfitCapsuleResponseDataGarmentsInner>
  /**
   *
   * @type {string}
   * @memberof OutfitCapsuleResponseData
   */
  createdAt: string
  /**
   *
   * @type {string}
   * @memberof OutfitCapsuleResponseData
   */
  updatedAt: string
}

/**
 * @export
 */
export const OutfitCapsuleResponseDataOccasionsEnum = {
  work: 'work',
  casual: 'casual',
  formal: 'formal',
  sport: 'sport',
  travel: 'travel',
  evening: 'evening',
  outdoor: 'outdoor',
  home: 'home',
} as const
export type OutfitCapsuleResponseDataOccasionsEnum =
  (typeof OutfitCapsuleResponseDataOccasionsEnum)[keyof typeof OutfitCapsuleResponseDataOccasionsEnum]

/**
 * @export
 */
export const OutfitCapsuleResponseDataAvailabilityStatusEnum = {
  ready: 'ready',
  needs_repair: 'needs_repair',
} as const
export type OutfitCapsuleResponseDataAvailabilityStatusEnum =
  (typeof OutfitCapsuleResponseDataAvailabilityStatusEnum)[keyof typeof OutfitCapsuleResponseDataAvailabilityStatusEnum]

/**
 *
 * @export
 * @interface OutfitCapsuleResponseDataGarmentsInner
 */
export interface OutfitCapsuleResponseDataGarmentsInner {
  /**
   *
   * @type {string}
   * @memberof OutfitCapsuleResponseDataGarmentsInner
   */
  id: string
  /**
   *
   * @type {OutfitCapsuleResponseDataGarmentsInnerCategoryEnum}
   * @memberof OutfitCapsuleResponseDataGarmentsInner
   */
  category: OutfitCapsuleResponseDataGarmentsInnerCategoryEnum | null
  /**
   *
   * @type {OutfitCapsuleResponseDataGarmentsInnerMaterialEnum}
   * @memberof OutfitCapsuleResponseDataGarmentsInner
   */
  material: OutfitCapsuleResponseDataGarmentsInnerMaterialEnum | null
  /**
   *
   * @type {OutfitCapsuleResponseDataGarmentsInnerComfortRangeEnum}
   * @memberof OutfitCapsuleResponseDataGarmentsInner
   */
  comfortRange: OutfitCapsuleResponseDataGarmentsInnerComfortRangeEnum | null
  /**
   *
   * @type {CreateGarmentItemResponseDataImageAccess}
   * @memberof OutfitCapsuleResponseDataGarmentsInner
   */
  imageAccess: CreateGarmentItemResponseDataImageAccess | null
  /**
   *
   * @type {OutfitCapsuleResponseDataGarmentsInnerAvailabilityStatusEnum}
   * @memberof OutfitCapsuleResponseDataGarmentsInner
   */
  availabilityStatus: OutfitCapsuleResponseDataGarmentsInnerAvailabilityStatusEnum
  /**
   *
   * @type {number}
   * @memberof OutfitCapsuleResponseDataGarmentsInner
   */
  garmentOrder: number
}

/**
 * @export
 */
export const OutfitCapsuleResponseDataGarmentsInnerCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type OutfitCapsuleResponseDataGarmentsInnerCategoryEnum =
  (typeof OutfitCapsuleResponseDataGarmentsInnerCategoryEnum)[keyof typeof OutfitCapsuleResponseDataGarmentsInnerCategoryEnum]

/**
 * @export
 */
export const OutfitCapsuleResponseDataGarmentsInnerMaterialEnum = {
  cotton: 'cotton',
  wool: 'wool',
  linen: 'linen',
  leather: 'leather',
  denim: 'denim',
  fleece: 'fleece',
  synthetic: 'synthetic',
  down: 'down',
  silk: 'silk',
} as const
export type OutfitCapsuleResponseDataGarmentsInnerMaterialEnum =
  (typeof OutfitCapsuleResponseDataGarmentsInnerMaterialEnum)[keyof typeof OutfitCapsuleResponseDataGarmentsInnerMaterialEnum]

/**
 * @export
 */
export const OutfitCapsuleResponseDataGarmentsInnerComfortRangeEnum = {
  cold: 'cold',
  cool: 'cool',
  mild: 'mild',
  warm: 'warm',
  hot: 'hot',
} as const
export type OutfitCapsuleResponseDataGarmentsInnerComfortRangeEnum =
  (typeof OutfitCapsuleResponseDataGarmentsInnerComfortRangeEnum)[keyof typeof OutfitCapsuleResponseDataGarmentsInnerComfortRangeEnum]

/**
 * @export
 */
export const OutfitCapsuleResponseDataGarmentsInnerAvailabilityStatusEnum = {
  ready: 'ready',
  needs_repair: 'needs_repair',
} as const
export type OutfitCapsuleResponseDataGarmentsInnerAvailabilityStatusEnum =
  (typeof OutfitCapsuleResponseDataGarmentsInnerAvailabilityStatusEnum)[keyof typeof OutfitCapsuleResponseDataGarmentsInnerAvailabilityStatusEnum]

/**
 *
 * @export
 * @interface PaletteAdvisorProfile
 */
export interface PaletteAdvisorProfile {
  /**
   *
   * @type {string}
   * @memberof PaletteAdvisorProfile
   */
  profileId: string | null
  /**
   *
   * @type {boolean}
   * @memberof PaletteAdvisorProfile
   */
  isEntitled: boolean
  /**
   *
   * @type {boolean}
   * @memberof PaletteAdvisorProfile
   */
  analysisEnabled: boolean
  /**
   *
   * @type {boolean}
   * @memberof PaletteAdvisorProfile
   */
  hasConsent: boolean
  /**
   *
   * @type {PaletteAdvisorProfileAnalysis}
   * @memberof PaletteAdvisorProfile
   */
  analysis: PaletteAdvisorProfileAnalysis | null
  /**
   *
   * @type {Array<PaletteAdvisorProfileRecommendationsInner>}
   * @memberof PaletteAdvisorProfile
   */
  recommendations: Array<PaletteAdvisorProfileRecommendationsInner>
}
/**
 * @type PaletteAdvisorProfileAnalysis
 * One variant per analysis status. failureReason is present exactly on failed, and the derived scalars are present exactly on ready, with depth nullable within ready for a wardrobe-sourced palette. A combination such as a ready palette with a failureReason is unrepresentable in the generated types.
 * @export
 */
export type PaletteAdvisorProfileAnalysis =
  | PaletteAnalysisOneOf
  | PaletteAnalysisOneOf1
  | PaletteAnalysisOneOf2
  | PaletteAnalysisOneOf3
  | PaletteAnalysisOneOf4
/**
 *
 * @export
 * @interface PaletteAdvisorProfileRecommendationsInner
 */
export interface PaletteAdvisorProfileRecommendationsInner {
  /**
   *
   * @type {PaletteAdvisorProfileRecommendationsInnerSlotEnum}
   * @memberof PaletteAdvisorProfileRecommendationsInner
   */
  slot: PaletteAdvisorProfileRecommendationsInnerSlotEnum
  /**
   *
   * @type {string}
   * @memberof PaletteAdvisorProfileRecommendationsInner
   */
  itemKey: string
  /**
   *
   * @type {string}
   * @memberof PaletteAdvisorProfileRecommendationsInner
   */
  labelKey: string
  /**
   *
   * @type {string}
   * @memberof PaletteAdvisorProfileRecommendationsInner
   */
  swatchHex: string
  /**
   *
   * @type {boolean}
   * @memberof PaletteAdvisorProfileRecommendationsInner
   */
  saved: boolean
  /**
   *
   * @type {AdvisorRecommendationCardSponsored}
   * @memberof PaletteAdvisorProfileRecommendationsInner
   */
  sponsored: AdvisorRecommendationCardSponsored | null
}

/**
 * @export
 */
export const PaletteAdvisorProfileRecommendationsInnerSlotEnum = {
  foundation: 'foundation',
  blush: 'blush',
  jewelry: 'jewelry',
  bag: 'bag',
  eyewear: 'eyewear',
} as const
export type PaletteAdvisorProfileRecommendationsInnerSlotEnum =
  (typeof PaletteAdvisorProfileRecommendationsInnerSlotEnum)[keyof typeof PaletteAdvisorProfileRecommendationsInnerSlotEnum]

/**
 *
 * @export
 * @interface PaletteAdvisorProfileResponse
 */
export interface PaletteAdvisorProfileResponse {
  /**
   *
   * @type {PaletteAdvisorProfileResponseData}
   * @memberof PaletteAdvisorProfileResponse
   */
  data: PaletteAdvisorProfileResponseData
}
/**
 *
 * @export
 * @interface PaletteAdvisorProfileResponseData
 */
export interface PaletteAdvisorProfileResponseData {
  /**
   *
   * @type {string}
   * @memberof PaletteAdvisorProfileResponseData
   */
  profileId: string | null
  /**
   *
   * @type {boolean}
   * @memberof PaletteAdvisorProfileResponseData
   */
  isEntitled: boolean
  /**
   *
   * @type {boolean}
   * @memberof PaletteAdvisorProfileResponseData
   */
  analysisEnabled: boolean
  /**
   *
   * @type {boolean}
   * @memberof PaletteAdvisorProfileResponseData
   */
  hasConsent: boolean
  /**
   *
   * @type {PaletteAdvisorProfileAnalysis}
   * @memberof PaletteAdvisorProfileResponseData
   */
  analysis: PaletteAdvisorProfileAnalysis | null
  /**
   *
   * @type {Array<PaletteAdvisorProfileRecommendationsInner>}
   * @memberof PaletteAdvisorProfileResponseData
   */
  recommendations: Array<PaletteAdvisorProfileRecommendationsInner>
}
/**
 * @type PaletteAnalysis
 * One variant per analysis status. failureReason is present exactly on failed, and the derived scalars are present exactly on ready, with depth nullable within ready for a wardrobe-sourced palette. A combination such as a ready palette with a failureReason is unrepresentable in the generated types.
 * @export
 */
export type PaletteAnalysis =
  | PaletteAnalysisOneOf
  | PaletteAnalysisOneOf1
  | PaletteAnalysisOneOf2
  | PaletteAnalysisOneOf3
  | PaletteAnalysisOneOf4

/**
 *
 * @export
 */
export const PaletteAnalysisFailureReason = {
  no_face: 'no_face',
  low_quality: 'low_quality',
  privacy_violation: 'privacy_violation',
  insufficient_wardrobe: 'insufficient_wardrobe',
  timeout: 'timeout',
  storage_error: 'storage_error',
} as const
export type PaletteAnalysisFailureReason =
  (typeof PaletteAnalysisFailureReason)[keyof typeof PaletteAnalysisFailureReason]

/**
 *
 * @export
 * @interface PaletteAnalysisOneOf
 */
export interface PaletteAnalysisOneOf {
  /**
   *
   * @type {PaletteAnalysisOneOfStatusEnum}
   * @memberof PaletteAnalysisOneOf
   */
  status: PaletteAnalysisOneOfStatusEnum
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf
   */
  failureReason: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf
   */
  source: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf
   */
  undertone: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf
   */
  depth: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf
   */
  confidence: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf
   */
  analysisVersion: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf
   */
  analyzedAt: null
}

/**
 * @export
 */
export const PaletteAnalysisOneOfStatusEnum = {
  pending_upload: 'pending_upload',
} as const
export type PaletteAnalysisOneOfStatusEnum =
  (typeof PaletteAnalysisOneOfStatusEnum)[keyof typeof PaletteAnalysisOneOfStatusEnum]

/**
 *
 * @export
 * @interface PaletteAnalysisOneOf1
 */
export interface PaletteAnalysisOneOf1 {
  /**
   *
   * @type {PaletteAnalysisOneOf1StatusEnum}
   * @memberof PaletteAnalysisOneOf1
   */
  status: PaletteAnalysisOneOf1StatusEnum
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf1
   */
  failureReason: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf1
   */
  source: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf1
   */
  undertone: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf1
   */
  depth: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf1
   */
  confidence: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf1
   */
  analysisVersion: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf1
   */
  analyzedAt: null
}

/**
 * @export
 */
export const PaletteAnalysisOneOf1StatusEnum = {
  bytes_uploaded: 'bytes_uploaded',
} as const
export type PaletteAnalysisOneOf1StatusEnum =
  (typeof PaletteAnalysisOneOf1StatusEnum)[keyof typeof PaletteAnalysisOneOf1StatusEnum]

/**
 *
 * @export
 * @interface PaletteAnalysisOneOf2
 */
export interface PaletteAnalysisOneOf2 {
  /**
   *
   * @type {PaletteAnalysisOneOf2StatusEnum}
   * @memberof PaletteAnalysisOneOf2
   */
  status: PaletteAnalysisOneOf2StatusEnum
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf2
   */
  failureReason: null
  /**
   *
   * @type {PaletteAnalysisOneOf2SourceEnum}
   * @memberof PaletteAnalysisOneOf2
   */
  source: PaletteAnalysisOneOf2SourceEnum
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf2
   */
  undertone: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf2
   */
  depth: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf2
   */
  confidence: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf2
   */
  analysisVersion: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf2
   */
  analyzedAt: null
}

/**
 * @export
 */
export const PaletteAnalysisOneOf2StatusEnum = {
  processing: 'processing',
} as const
export type PaletteAnalysisOneOf2StatusEnum =
  (typeof PaletteAnalysisOneOf2StatusEnum)[keyof typeof PaletteAnalysisOneOf2StatusEnum]

/**
 * @export
 */
export const PaletteAnalysisOneOf2SourceEnum = {
  selfie: 'selfie',
  wardrobe: 'wardrobe',
} as const
export type PaletteAnalysisOneOf2SourceEnum =
  (typeof PaletteAnalysisOneOf2SourceEnum)[keyof typeof PaletteAnalysisOneOf2SourceEnum]

/**
 *
 * @export
 * @interface PaletteAnalysisOneOf3
 */
export interface PaletteAnalysisOneOf3 {
  /**
   *
   * @type {PaletteAnalysisOneOf3StatusEnum}
   * @memberof PaletteAnalysisOneOf3
   */
  status: PaletteAnalysisOneOf3StatusEnum
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf3
   */
  failureReason: null
  /**
   *
   * @type {PaletteAnalysisOneOf3SourceEnum}
   * @memberof PaletteAnalysisOneOf3
   */
  source: PaletteAnalysisOneOf3SourceEnum
  /**
   *
   * @type {PaletteAnalysisOneOf3UndertoneEnum}
   * @memberof PaletteAnalysisOneOf3
   */
  undertone: PaletteAnalysisOneOf3UndertoneEnum
  /**
   *
   * @type {PaletteAnalysisOneOf3DepthEnum}
   * @memberof PaletteAnalysisOneOf3
   */
  depth: PaletteAnalysisOneOf3DepthEnum | null
  /**
   *
   * @type {number}
   * @memberof PaletteAnalysisOneOf3
   */
  confidence: number
  /**
   *
   * @type {string}
   * @memberof PaletteAnalysisOneOf3
   */
  analysisVersion: string
  /**
   *
   * @type {string}
   * @memberof PaletteAnalysisOneOf3
   */
  analyzedAt: string
}

/**
 * @export
 */
export const PaletteAnalysisOneOf3StatusEnum = {
  ready: 'ready',
} as const
export type PaletteAnalysisOneOf3StatusEnum =
  (typeof PaletteAnalysisOneOf3StatusEnum)[keyof typeof PaletteAnalysisOneOf3StatusEnum]

/**
 * @export
 */
export const PaletteAnalysisOneOf3SourceEnum = {
  selfie: 'selfie',
  wardrobe: 'wardrobe',
} as const
export type PaletteAnalysisOneOf3SourceEnum =
  (typeof PaletteAnalysisOneOf3SourceEnum)[keyof typeof PaletteAnalysisOneOf3SourceEnum]

/**
 * @export
 */
export const PaletteAnalysisOneOf3UndertoneEnum = {
  warm: 'warm',
  cool: 'cool',
  neutral: 'neutral',
  olive: 'olive',
} as const
export type PaletteAnalysisOneOf3UndertoneEnum =
  (typeof PaletteAnalysisOneOf3UndertoneEnum)[keyof typeof PaletteAnalysisOneOf3UndertoneEnum]

/**
 * @export
 */
export const PaletteAnalysisOneOf3DepthEnum = {
  fair: 'fair',
  light: 'light',
  medium: 'medium',
  tan: 'tan',
  deep: 'deep',
} as const
export type PaletteAnalysisOneOf3DepthEnum =
  (typeof PaletteAnalysisOneOf3DepthEnum)[keyof typeof PaletteAnalysisOneOf3DepthEnum]

/**
 *
 * @export
 * @interface PaletteAnalysisOneOf4
 */
export interface PaletteAnalysisOneOf4 {
  /**
   *
   * @type {PaletteAnalysisOneOf4StatusEnum}
   * @memberof PaletteAnalysisOneOf4
   */
  status: PaletteAnalysisOneOf4StatusEnum
  /**
   *
   * @type {PaletteAnalysisOneOf4FailureReasonEnum}
   * @memberof PaletteAnalysisOneOf4
   */
  failureReason: PaletteAnalysisOneOf4FailureReasonEnum
  /**
   *
   * @type {PaletteAnalysisOneOf4SourceEnum}
   * @memberof PaletteAnalysisOneOf4
   */
  source: PaletteAnalysisOneOf4SourceEnum
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf4
   */
  undertone: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf4
   */
  depth: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf4
   */
  confidence: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf4
   */
  analysisVersion: null
  /**
   *
   * @type {null}
   * @memberof PaletteAnalysisOneOf4
   */
  analyzedAt: null
}

/**
 * @export
 */
export const PaletteAnalysisOneOf4StatusEnum = {
  failed: 'failed',
} as const
export type PaletteAnalysisOneOf4StatusEnum =
  (typeof PaletteAnalysisOneOf4StatusEnum)[keyof typeof PaletteAnalysisOneOf4StatusEnum]

/**
 * @export
 */
export const PaletteAnalysisOneOf4FailureReasonEnum = {
  no_face: 'no_face',
  low_quality: 'low_quality',
  privacy_violation: 'privacy_violation',
  insufficient_wardrobe: 'insufficient_wardrobe',
  timeout: 'timeout',
  storage_error: 'storage_error',
} as const
export type PaletteAnalysisOneOf4FailureReasonEnum =
  (typeof PaletteAnalysisOneOf4FailureReasonEnum)[keyof typeof PaletteAnalysisOneOf4FailureReasonEnum]

/**
 * @export
 */
export const PaletteAnalysisOneOf4SourceEnum = {
  selfie: 'selfie',
  wardrobe: 'wardrobe',
} as const
export type PaletteAnalysisOneOf4SourceEnum =
  (typeof PaletteAnalysisOneOf4SourceEnum)[keyof typeof PaletteAnalysisOneOf4SourceEnum]

/**
 *
 * @export
 */
export const PaletteAnalysisStatus = {
  pending_upload: 'pending_upload',
  bytes_uploaded: 'bytes_uploaded',
  processing: 'processing',
  ready: 'ready',
  failed: 'failed',
} as const
export type PaletteAnalysisStatus =
  (typeof PaletteAnalysisStatus)[keyof typeof PaletteAnalysisStatus]

/**
 *
 * @export
 */
export const PaletteSource = {
  selfie: 'selfie',
  wardrobe: 'wardrobe',
} as const
export type PaletteSource = (typeof PaletteSource)[keyof typeof PaletteSource]

/**
 *
 * @export
 * @interface PatchCommunityNotificationPreferencesInput
 */
export interface PatchCommunityNotificationPreferencesInput {
  /**
   *
   * @type {string}
   * @memberof PatchCommunityNotificationPreferencesInput
   */
  baseRevision: string
  /**
   *
   * @type {boolean}
   * @memberof PatchCommunityNotificationPreferencesInput
   */
  enabled?: boolean
  /**
   *
   * @type {boolean}
   * @memberof PatchCommunityNotificationPreferencesInput
   */
  quietHoursEnabled?: boolean
  /**
   *
   * @type {string}
   * @memberof PatchCommunityNotificationPreferencesInput
   */
  quietHoursStart?: string
  /**
   *
   * @type {string}
   * @memberof PatchCommunityNotificationPreferencesInput
   */
  quietHoursEnd?: string
  /**
   * Invariant enforced at runtime and NOT expressible in this schema: the value must be a valid IANA timezone name as resolved by the host Intl database (for example America/New_York). Any other bounded string is rejected.
   * @type {string}
   * @memberof PatchCommunityNotificationPreferencesInput
   */
  timezone?: string
}
/**
 *
 * @export
 * @interface PatchCommunityNotificationPreferencesResponse
 */
export interface PatchCommunityNotificationPreferencesResponse {
  /**
   *
   * @type {GetCommunityNotificationPreferences409ResponseCurrent}
   * @memberof PatchCommunityNotificationPreferencesResponse
   */
  data: GetCommunityNotificationPreferences409ResponseCurrent
}
/**
 *
 * @export
 * @interface PhotoAiConsentGrant
 */
export interface PhotoAiConsentGrant {
  /**
   *
   * @type {string}
   * @memberof PhotoAiConsentGrant
   */
  id: string
  /**
   *
   * @type {PhotoAiConsentGrantFeatureEnum}
   * @memberof PhotoAiConsentGrant
   */
  feature: PhotoAiConsentGrantFeatureEnum
  /**
   *
   * @type {PhotoAiConsentGrantInputClassEnum}
   * @memberof PhotoAiConsentGrant
   */
  inputClass: PhotoAiConsentGrantInputClassEnum
  /**
   *
   * @type {string}
   * @memberof PhotoAiConsentGrant
   */
  provider: string
  /**
   *
   * @type {string}
   * @memberof PhotoAiConsentGrant
   */
  policyVersion: string
  /**
   *
   * @type {string}
   * @memberof PhotoAiConsentGrant
   */
  expiresAt: string
}

/**
 * @export
 */
export const PhotoAiConsentGrantFeatureEnum = {
  community_description: 'community-description',
  garment_cutout: 'garment-cutout',
  garment_tags: 'garment-tags',
  flat_lay_garments: 'flat-lay-garments',
} as const
export type PhotoAiConsentGrantFeatureEnum =
  (typeof PhotoAiConsentGrantFeatureEnum)[keyof typeof PhotoAiConsentGrantFeatureEnum]

/**
 * @export
 */
export const PhotoAiConsentGrantInputClassEnum = {
  community_photo: 'community-photo',
  garment_photo: 'garment-photo',
  flat_lay_photo: 'flat-lay-photo',
} as const
export type PhotoAiConsentGrantInputClassEnum =
  (typeof PhotoAiConsentGrantInputClassEnum)[keyof typeof PhotoAiConsentGrantInputClassEnum]

/**
 *
 * @export
 * @interface PhotoAiConsentResponse
 */
export interface PhotoAiConsentResponse {
  /**
   *
   * @type {PhotoAiConsentResponseData}
   * @memberof PhotoAiConsentResponse
   */
  data: PhotoAiConsentResponseData
}
/**
 *
 * @export
 * @interface PhotoAiConsentResponseData
 */
export interface PhotoAiConsentResponseData {
  /**
   *
   * @type {PhotoAiConsentResponseDataExternalProcessingEnabledEnum}
   * @memberof PhotoAiConsentResponseData
   */
  externalProcessingEnabled: PhotoAiConsentResponseDataExternalProcessingEnabledEnum
  /**
   *
   * @type {Array<PhotoAiConsentGrant>}
   * @memberof PhotoAiConsentResponseData
   */
  grants: Array<PhotoAiConsentGrant>
}

/**
 * @export
 */
export const PhotoAiConsentResponseDataExternalProcessingEnabledEnum = {
  false: false,
} as const
export type PhotoAiConsentResponseDataExternalProcessingEnabledEnum =
  (typeof PhotoAiConsentResponseDataExternalProcessingEnabledEnum)[keyof typeof PhotoAiConsentResponseDataExternalProcessingEnabledEnum]

/**
 * @type PlannerDayResult
 *
 * @export
 */
export type PlannerDayResult = PlannerDayResultOneOf | PlannerDayResultOneOf1
/**
 *
 * @export
 * @interface PlannerDayResultOneOf
 */
export interface PlannerDayResultOneOf {
  /**
   *
   * @type {PlannerDayResultOneOfStatusEnum}
   * @memberof PlannerDayResultOneOf
   */
  status: PlannerDayResultOneOfStatusEnum
  /**
   * Runtime invariant NOT expressible in this schema: a real calendar date (e.g. `2026-02-30` fails), not just the `YYYY-MM-DD` digit shape.
   * @type {string}
   * @memberof PlannerDayResultOneOf
   */
  planDate: string
  /**
   *
   * @type {number}
   * @memberof PlannerDayResultOneOf
   */
  version: number
  /**
   *
   * @type {PlannerDayResultOneOfWeather}
   * @memberof PlannerDayResultOneOf
   */
  weather: PlannerDayResultOneOfWeather
  /**
   * True when any scenario fell back to a placeholder garment because the eligible wardrobe had nothing for a required category.
   * @type {boolean}
   * @memberof PlannerDayResultOneOf
   */
  isStarterWardrobe: boolean
  /**
   * Collection invariant enforced at runtime and NOT expressible in this schema: the three outfits always cover three distinct scenarios (morning, midday, evening), one each.
   * @type {Array<PlannerDayResultOneOfOutfitsInner>}
   * @memberof PlannerDayResultOneOf
   */
  outfits: Array<PlannerDayResultOneOfOutfitsInner>
}

/**
 * @export
 */
export const PlannerDayResultOneOfStatusEnum = {
  ready: 'ready',
} as const
export type PlannerDayResultOneOfStatusEnum =
  (typeof PlannerDayResultOneOfStatusEnum)[keyof typeof PlannerDayResultOneOfStatusEnum]

/**
 *
 * @export
 * @interface PlannerDayResultOneOf1
 */
export interface PlannerDayResultOneOf1 {
  /**
   *
   * @type {PlannerDayResultOneOf1StatusEnum}
   * @memberof PlannerDayResultOneOf1
   */
  status: PlannerDayResultOneOf1StatusEnum
  /**
   * Runtime invariant NOT expressible in this schema: a real calendar date (e.g. `2026-02-30` fails), not just the `YYYY-MM-DD` digit shape.
   * @type {string}
   * @memberof PlannerDayResultOneOf1
   */
  planDate: string
  /**
   *
   * @type {PlannerDayResultOneOf1ErrorCodeEnum}
   * @memberof PlannerDayResultOneOf1
   */
  errorCode: PlannerDayResultOneOf1ErrorCodeEnum
  /**
   *
   * @type {PlannerDayResultOneOf1RetryableEnum}
   * @memberof PlannerDayResultOneOf1
   */
  retryable: PlannerDayResultOneOf1RetryableEnum
}

/**
 * @export
 */
export const PlannerDayResultOneOf1StatusEnum = {
  error: 'error',
} as const
export type PlannerDayResultOneOf1StatusEnum =
  (typeof PlannerDayResultOneOf1StatusEnum)[keyof typeof PlannerDayResultOneOf1StatusEnum]

/**
 * @export
 */
export const PlannerDayResultOneOf1ErrorCodeEnum = {
  generation_failed: 'generation_failed',
} as const
export type PlannerDayResultOneOf1ErrorCodeEnum =
  (typeof PlannerDayResultOneOf1ErrorCodeEnum)[keyof typeof PlannerDayResultOneOf1ErrorCodeEnum]

/**
 * @export
 */
export const PlannerDayResultOneOf1RetryableEnum = {
  true: true,
} as const
export type PlannerDayResultOneOf1RetryableEnum =
  (typeof PlannerDayResultOneOf1RetryableEnum)[keyof typeof PlannerDayResultOneOf1RetryableEnum]

/**
 *
 * @export
 * @interface PlannerDayResultOneOfOutfitsInner
 */
export interface PlannerDayResultOneOfOutfitsInner {
  /**
   * Unique identifier for the recommendation card.
   * @type {string}
   * @memberof PlannerDayResultOneOfOutfitsInner
   */
  id: string
  /**
   * The daily scenario: morning, midday, or evening.
   * @type {PlannerDayResultOneOfOutfitsInnerScenarioEnum}
   * @memberof PlannerDayResultOneOfOutfitsInner
   */
  scenario: PlannerDayResultOneOfOutfitsInnerScenarioEnum
  /**
   * The custom or fallback garment identifiers suggested.
   * @type {Array<string>}
   * @memberof PlannerDayResultOneOfOutfitsInner
   */
  garmentIds: Array<string>
  /**
   * Category and fresh signed image access for every real garment id in garmentIds, batched in one lookup per Decision 4 rather than resolved per garment. A starter-wardrobe placeholder id has no entry here.
   * @type {Array<PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInner>}
   * @memberof PlannerDayResultOneOfOutfitsInner
   */
  displayGarments: Array<PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInner>
  /**
   * Reasoning badges justifying the garments chosen.
   * @type {Array<ScenarioOutfitReasoningBadgesInner>}
   * @memberof PlannerDayResultOneOfOutfitsInner
   */
  reasoningBadges: Array<ScenarioOutfitReasoningBadgesInner>
  /**
   * Explanation string based on weather and comfort thresholds.
   * @type {string}
   * @memberof PlannerDayResultOneOfOutfitsInner
   */
  comfortNotes: string
  /**
   * False when the requesting member receives a catalog projection of a private recommendation.
   * @type {boolean}
   * @memberof PlannerDayResultOneOfOutfitsInner
   */
  recommendationActionsAvailable?: boolean
  /**
   * Optional capsule ID if recommendation came from an outfit capsule.
   * @type {string}
   * @memberof PlannerDayResultOneOfOutfitsInner
   */
  capsuleId?: string | null
  /**
   * Optional capsule name if recommendation came from an outfit capsule.
   * @type {string}
   * @memberof PlannerDayResultOneOfOutfitsInner
   */
  capsuleName?: string | null
  /**
   * Optional list of garment IDs auto-filled into a partial capsule.
   * @type {Array<string>}
   * @memberof PlannerDayResultOneOfOutfitsInner
   */
  autoFilledGarmentIds?: Array<string>
  /**
   * Always null. Planner cards never carry an affiliate CTA; this preserves the shared scenario contract while keeping planner affiliate behavior out of scope for this story.
   * @type {null}
   * @memberof PlannerDayResultOneOfOutfitsInner
   */
  shopThisLook: null
}

/**
 * @export
 */
export const PlannerDayResultOneOfOutfitsInnerScenarioEnum = {
  morning: 'morning',
  midday: 'midday',
  evening: 'evening',
} as const
export type PlannerDayResultOneOfOutfitsInnerScenarioEnum =
  (typeof PlannerDayResultOneOfOutfitsInnerScenarioEnum)[keyof typeof PlannerDayResultOneOfOutfitsInnerScenarioEnum]

/**
 *
 * @export
 * @interface PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInner
 */
export interface PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInner {
  /**
   *
   * @type {string}
   * @memberof PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInner
   */
  id: string
  /**
   *
   * @type {PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInnerCategoryEnum}
   * @memberof PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInner
   */
  category: PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInnerCategoryEnum | null
  /**
   *
   * @type {CreateGarmentItemResponseDataImageAccess}
   * @memberof PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInner
   */
  imageAccess: CreateGarmentItemResponseDataImageAccess | null
}

/**
 * @export
 */
export const PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInnerCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInnerCategoryEnum =
  (typeof PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInnerCategoryEnum)[keyof typeof PlannerDayResultOneOfOutfitsInnerDisplayGarmentsInnerCategoryEnum]

/**
 *
 * @export
 * @interface PlannerDayResultOneOfWeather
 */
export interface PlannerDayResultOneOfWeather {
  /**
   * hourly: exact 08:00/13:00/19:00 segments. daily: projected from the provider daily summary. unavailable: no usable weather for this date at all.
   * @type {PlannerDayResultOneOfWeatherConfidenceEnum}
   * @memberof PlannerDayResultOneOfWeather
   */
  confidence: PlannerDayResultOneOfWeatherConfidenceEnum
  /**
   * null exactly when confidence is unavailable; there is no snapshot to date.
   * @type {PlannerDayResultOneOfWeatherFreshnessEnum}
   * @memberof PlannerDayResultOneOfWeather
   */
  freshness: PlannerDayResultOneOfWeatherFreshnessEnum | null
  /**
   *
   * @type {PlannerDayResultOneOfWeatherConditionEnum}
   * @memberof PlannerDayResultOneOfWeather
   */
  condition: PlannerDayResultOneOfWeatherConditionEnum | null
  /**
   *
   * @type {number}
   * @memberof PlannerDayResultOneOfWeather
   */
  temperatureLow: number | null
  /**
   *
   * @type {number}
   * @memberof PlannerDayResultOneOfWeather
   */
  temperatureHigh: number | null
}

/**
 * @export
 */
export const PlannerDayResultOneOfWeatherConfidenceEnum = {
  hourly: 'hourly',
  daily: 'daily',
  unavailable: 'unavailable',
} as const
export type PlannerDayResultOneOfWeatherConfidenceEnum =
  (typeof PlannerDayResultOneOfWeatherConfidenceEnum)[keyof typeof PlannerDayResultOneOfWeatherConfidenceEnum]

/**
 * @export
 */
export const PlannerDayResultOneOfWeatherFreshnessEnum = {
  fresh: 'fresh',
  cached: 'cached',
  stale: 'stale',
} as const
export type PlannerDayResultOneOfWeatherFreshnessEnum =
  (typeof PlannerDayResultOneOfWeatherFreshnessEnum)[keyof typeof PlannerDayResultOneOfWeatherFreshnessEnum]

/**
 * @export
 */
export const PlannerDayResultOneOfWeatherConditionEnum = {
  clear: 'clear',
  partly_cloudy: 'partly_cloudy',
  cloudy: 'cloudy',
  fog: 'fog',
  drizzle: 'drizzle',
  rain: 'rain',
  sleet: 'sleet',
  snow: 'snow',
  thunderstorm: 'thunderstorm',
  wind: 'wind',
  unknown: 'unknown',
} as const
export type PlannerDayResultOneOfWeatherConditionEnum =
  (typeof PlannerDayResultOneOfWeatherConditionEnum)[keyof typeof PlannerDayResultOneOfWeatherConditionEnum]

/**
 *
 * @export
 * @interface PlannerHeaders
 */
export interface PlannerHeaders {
  /**
   * Which client is calling. Required on every planner operation; drives the platform property on both planner analytics events.
   * @type {PlannerHeadersXCouturePlatformEnum}
   * @memberof PlannerHeaders
   */
  xCouturePlatform: PlannerHeadersXCouturePlatformEnum
}

/**
 * @export
 */
export const PlannerHeadersXCouturePlatformEnum = {
  web: 'web',
  mobile: 'mobile',
} as const
export type PlannerHeadersXCouturePlatformEnum =
  (typeof PlannerHeadersXCouturePlatformEnum)[keyof typeof PlannerHeadersXCouturePlatformEnum]

/**
 *
 * @export
 * @interface PlannerQueryParams
 */
export interface PlannerQueryParams {
  /**
   * Optional ID of a saved user location. Defaults to the primary or first location.
   * @type {string}
   * @memberof PlannerQueryParams
   */
  locationId?: string
  /**
   * Optional locale override for this localized planner response.
   * @type {PlannerQueryParamsLocaleEnum}
   * @memberof PlannerQueryParams
   */
  locale?: PlannerQueryParamsLocaleEnum
}

/**
 * @export
 */
export const PlannerQueryParamsLocaleEnum = {
  en_US: 'en-US',
  en_CA: 'en-CA',
  es_419: 'es-419',
  fr_CA: 'fr-CA',
  fr_FR: 'fr-FR',
  tr_TR: 'tr-TR',
  de_DE: 'de-DE',
  it_IT: 'it-IT',
  pt_BR: 'pt-BR',
  pt_PT: 'pt-PT',
} as const
export type PlannerQueryParamsLocaleEnum =
  (typeof PlannerQueryParamsLocaleEnum)[keyof typeof PlannerQueryParamsLocaleEnum]

/**
 *
 * @export
 * @interface PlannerReshuffleInput
 */
export interface PlannerReshuffleInput {
  /**
   * The version currently displayed by the client. Guards against a stale reshuffle.
   * @type {number}
   * @memberof PlannerReshuffleInput
   */
  expectedVersion: number
}
/**
 *
 * @export
 * @interface PlannerReshufflePathParams
 */
export interface PlannerReshufflePathParams {
  /**
   * Runtime invariant NOT expressible in this schema: a real calendar date (e.g. `2026-02-30` fails), not just the `YYYY-MM-DD` digit shape.
   * @type {string}
   * @memberof PlannerReshufflePathParams
   */
  planDate: string
}
/**
 *
 * @export
 * @interface PlannerReshuffleResponse
 */
export interface PlannerReshuffleResponse {
  /**
   *
   * @type {PlannerReshuffleResponseData}
   * @memberof PlannerReshuffleResponse
   */
  data: PlannerReshuffleResponseData
}
/**
 *
 * @export
 * @interface PlannerReshuffleResponseData
 */
export interface PlannerReshuffleResponseData {
  /**
   *
   * @type {PlannerDayResultOneOf}
   * @memberof PlannerReshuffleResponseData
   */
  day: PlannerDayResultOneOf
  /**
   * True only when all three scenario garment sets and capsule choices are identical to the displayed result.
   * @type {boolean}
   * @memberof PlannerReshuffleResponseData
   */
  unchanged: boolean
}
/**
 *
 * @export
 * @interface PlannerResponse
 */
export interface PlannerResponse {
  /**
   *
   * @type {PlannerResponseData}
   * @memberof PlannerResponse
   */
  data: PlannerResponseData
}
/**
 *
 * @export
 * @interface PlannerResponseData
 */
export interface PlannerResponseData {
  /**
   *
   * @type {string}
   * @memberof PlannerResponseData
   */
  locationId: string
  /**
   *
   * @type {string}
   * @memberof PlannerResponseData
   */
  timezone: string
  /**
   * Runtime invariant NOT expressible in this schema: a real calendar date (e.g. `2026-02-30` fails), not just the `YYYY-MM-DD` digit shape.
   * @type {string}
   * @memberof PlannerResponseData
   */
  anchorDate: string
  /**
   *
   * @type {number}
   * @memberof PlannerResponseData
   */
  daysReady: number
  /**
   * Collection invariant enforced at runtime and NOT expressible in this schema: exactly seven unique, consecutive local dates in chronological order, one entry per date. A failed date is represented as status "error" rather than omitted, so the array is always exactly seven long.
   * @type {Array<PlannerResponseDataDaysInner>}
   * @memberof PlannerResponseData
   */
  days: Array<PlannerResponseDataDaysInner>
}
/**
 * @type PlannerResponseDataDaysInner
 *
 * @export
 */
export type PlannerResponseDataDaysInner = PlannerDayResultOneOf | PlannerDayResultOneOf1
/**
 *
 * @export
 * @interface PolledEvent
 */
export interface PolledEvent {
  /**
   *
   * @type {string}
   * @memberof PolledEvent
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof PolledEvent
   */
  channel: string
  /**
   *
   * @type {any}
   * @memberof PolledEvent
   */
  payload?: any | null
  /**
   *
   * @type {string}
   * @memberof PolledEvent
   */
  userId: string | null
  /**
   *
   * @type {string}
   * @memberof PolledEvent
   */
  createdAt: string
}
/**
 *
 * @export
 * @interface PortalSessionResponse
 */
export interface PortalSessionResponse {
  /**
   *
   * @type {PortalSessionResponseData}
   * @memberof PortalSessionResponse
   */
  data: PortalSessionResponseData
}
/**
 *
 * @export
 * @interface PortalSessionResponseData
 */
export interface PortalSessionResponseData {
  /**
   * Stripe Customer Portal URL. Cancel, upgrade, and downgrade for web-managed subscriptions happen there, never in hand-built UI.
   * @type {string}
   * @memberof PortalSessionResponseData
   */
  url: string
}

/**
 *
 * @export
 */
export const PrecipPreparedness = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type PrecipPreparedness =
  (typeof PrecipPreparedness)[keyof typeof PrecipPreparedness]

/**
 * @type PremiumAccess
 * Where premium access comes from. `premium` is true exactly when `source` is not `none`.
 * @export
 */
export type PremiumAccess = PremiumAccessOneOf | PremiumAccessOneOf1 | PremiumAccessOneOf2
/**
 *
 * @export
 * @interface PremiumAccessOneOf
 */
export interface PremiumAccessOneOf {
  /**
   * True when the member passes the premium guard right now.
   * @type {PremiumAccessOneOfPremiumEnum}
   * @memberof PremiumAccessOneOf
   */
  premium: PremiumAccessOneOfPremiumEnum
  /**
   *
   * @type {PremiumAccessOneOfSourceEnum}
   * @memberof PremiumAccessOneOf
   */
  source: PremiumAccessOneOfSourceEnum
}

/**
 * @export
 */
export const PremiumAccessOneOfPremiumEnum = {
  true: true,
} as const
export type PremiumAccessOneOfPremiumEnum =
  (typeof PremiumAccessOneOfPremiumEnum)[keyof typeof PremiumAccessOneOfPremiumEnum]

/**
 * @export
 */
export const PremiumAccessOneOfSourceEnum = {
  subscription: 'subscription',
} as const
export type PremiumAccessOneOfSourceEnum =
  (typeof PremiumAccessOneOfSourceEnum)[keyof typeof PremiumAccessOneOfSourceEnum]

/**
 *
 * @export
 * @interface PremiumAccessOneOf1
 */
export interface PremiumAccessOneOf1 {
  /**
   * True when the member passes the premium guard right now.
   * @type {PremiumAccessOneOf1PremiumEnum}
   * @memberof PremiumAccessOneOf1
   */
  premium: PremiumAccessOneOf1PremiumEnum
  /**
   *
   * @type {PremiumAccessOneOf1SourceEnum}
   * @memberof PremiumAccessOneOf1
   */
  source: PremiumAccessOneOf1SourceEnum
}

/**
 * @export
 */
export const PremiumAccessOneOf1PremiumEnum = {
  true: true,
} as const
export type PremiumAccessOneOf1PremiumEnum =
  (typeof PremiumAccessOneOf1PremiumEnum)[keyof typeof PremiumAccessOneOf1PremiumEnum]

/**
 * @export
 */
export const PremiumAccessOneOf1SourceEnum = {
  complimentary: 'complimentary',
} as const
export type PremiumAccessOneOf1SourceEnum =
  (typeof PremiumAccessOneOf1SourceEnum)[keyof typeof PremiumAccessOneOf1SourceEnum]

/**
 *
 * @export
 * @interface PremiumAccessOneOf2
 */
export interface PremiumAccessOneOf2 {
  /**
   * True when the member passes the premium guard right now.
   * @type {PremiumAccessOneOf2PremiumEnum}
   * @memberof PremiumAccessOneOf2
   */
  premium: PremiumAccessOneOf2PremiumEnum
  /**
   *
   * @type {PremiumAccessOneOf2SourceEnum}
   * @memberof PremiumAccessOneOf2
   */
  source: PremiumAccessOneOf2SourceEnum
}

/**
 * @export
 */
export const PremiumAccessOneOf2PremiumEnum = {
  false: false,
} as const
export type PremiumAccessOneOf2PremiumEnum =
  (typeof PremiumAccessOneOf2PremiumEnum)[keyof typeof PremiumAccessOneOf2PremiumEnum]

/**
 * @export
 */
export const PremiumAccessOneOf2SourceEnum = {
  none: 'none',
} as const
export type PremiumAccessOneOf2SourceEnum =
  (typeof PremiumAccessOneOf2SourceEnum)[keyof typeof PremiumAccessOneOf2SourceEnum]

/**
 *
 * @export
 * @interface PremiumAccessResponse
 */
export interface PremiumAccessResponse {
  /**
   *
   * @type {PremiumAccessResponseData}
   * @memberof PremiumAccessResponse
   */
  data: PremiumAccessResponseData
}
/**
 * @type PremiumAccessResponseData
 * Where premium access comes from. `premium` is true exactly when `source` is not `none`.
 * @export
 */
export type PremiumAccessResponseData =
  | PremiumAccessOneOf
  | PremiumAccessOneOf1
  | PremiumAccessOneOf2

/**
 *
 * @export
 */
export const PremiumAccessSource = {
  subscription: 'subscription',
  complimentary: 'complimentary',
  none: 'none',
} as const
export type PremiumAccessSource =
  (typeof PremiumAccessSource)[keyof typeof PremiumAccessSource]

/**
 *
 * @export
 * @interface PremiumTheme
 */
export interface PremiumTheme {
  /**
   *
   * @type {PremiumThemeKey}
   * @memberof PremiumTheme
   */
  theme: PremiumThemeKey | null
  /**
   * Whether the acting user currently passes the premium entitlement check. False forces theme to null in the same response, so a client never has to combine entitlement with preference itself.
   * @type {boolean}
   * @memberof PremiumTheme
   */
  isEntitled: boolean
  /**
   * Server-evaluated premium_themes_enabled flag. The only flag exposure path: clients render the gallery as selectable only when true. Reading the current theme stays available regardless.
   * @type {boolean}
   * @memberof PremiumTheme
   */
  themesEnabled: boolean
}

/**
 *
 * @export
 */
export const PremiumThemeKey = {
  jewel_radiance: 'jewel_radiance',
  autumn_umber: 'autumn_umber',
  winter_metallic: 'winter_metallic',
} as const
export type PremiumThemeKey = (typeof PremiumThemeKey)[keyof typeof PremiumThemeKey]

/**
 *
 * @export
 * @interface PremiumThemeResponse
 */
export interface PremiumThemeResponse {
  /**
   *
   * @type {PremiumTheme}
   * @memberof PremiumThemeResponse
   */
  data: PremiumTheme
}
/**
 *
 * @export
 * @interface PrepareShareCard200Response
 */
export interface PrepareShareCard200Response {
  /**
   *
   * @type {PrepareShareCard200ResponseData}
   * @memberof PrepareShareCard200Response
   */
  data: PrepareShareCard200ResponseData
}
/**
 *
 * @export
 * @interface PrepareShareCard200ResponseData
 */
export interface PrepareShareCard200ResponseData {
  /**
   *
   * @type {string}
   * @memberof PrepareShareCard200ResponseData
   */
  pngBase64: string
  /**
   *
   * @type {string}
   * @memberof PrepareShareCard200ResponseData
   */
  accessibilityLabel: string
  /**
   *
   * @type {string}
   * @memberof PrepareShareCard200ResponseData
   */
  sha256: string
  /**
   *
   * @type {PrepareShareCard200ResponseDataWidthEnum}
   * @memberof PrepareShareCard200ResponseData
   */
  width: PrepareShareCard200ResponseDataWidthEnum
  /**
   *
   * @type {PrepareShareCard200ResponseDataHeightEnum}
   * @memberof PrepareShareCard200ResponseData
   */
  height: PrepareShareCard200ResponseDataHeightEnum
  /**
   *
   * @type {PrepareShareCard200ResponseDataMimeTypeEnum}
   * @memberof PrepareShareCard200ResponseData
   */
  mimeType: PrepareShareCard200ResponseDataMimeTypeEnum
  /**
   *
   * @type {PrepareShareCard200ResponseDataFilenameEnum}
   * @memberof PrepareShareCard200ResponseData
   */
  filename: PrepareShareCard200ResponseDataFilenameEnum
  /**
   *
   * @type {PrepareShareCard200ResponseDataTemplateVersionEnum}
   * @memberof PrepareShareCard200ResponseData
   */
  templateVersion: PrepareShareCard200ResponseDataTemplateVersionEnum
}

/**
 * @export
 */
export const PrepareShareCard200ResponseDataWidthEnum = {
  NUMBER_1080: 1080,
} as const
export type PrepareShareCard200ResponseDataWidthEnum =
  (typeof PrepareShareCard200ResponseDataWidthEnum)[keyof typeof PrepareShareCard200ResponseDataWidthEnum]

/**
 * @export
 */
export const PrepareShareCard200ResponseDataHeightEnum = {
  NUMBER_1350: 1350,
} as const
export type PrepareShareCard200ResponseDataHeightEnum =
  (typeof PrepareShareCard200ResponseDataHeightEnum)[keyof typeof PrepareShareCard200ResponseDataHeightEnum]

/**
 * @export
 */
export const PrepareShareCard200ResponseDataMimeTypeEnum = {
  image_png: 'image/png',
} as const
export type PrepareShareCard200ResponseDataMimeTypeEnum =
  (typeof PrepareShareCard200ResponseDataMimeTypeEnum)[keyof typeof PrepareShareCard200ResponseDataMimeTypeEnum]

/**
 * @export
 */
export const PrepareShareCard200ResponseDataFilenameEnum = {
  couturecast_card_png: 'couturecast-card.png',
} as const
export type PrepareShareCard200ResponseDataFilenameEnum =
  (typeof PrepareShareCard200ResponseDataFilenameEnum)[keyof typeof PrepareShareCard200ResponseDataFilenameEnum]

/**
 * @export
 */
export const PrepareShareCard200ResponseDataTemplateVersionEnum = {
  NUMBER_1: 1,
} as const
export type PrepareShareCard200ResponseDataTemplateVersionEnum =
  (typeof PrepareShareCard200ResponseDataTemplateVersionEnum)[keyof typeof PrepareShareCard200ResponseDataTemplateVersionEnum]

/**
 * @type PrepareShareCardInput
 *
 * @export
 */
export type PrepareShareCardInput =
  | PrepareShareCardInputOneOf
  | PrepareShareCardRequestOneOf1
/**
 *
 * @export
 * @interface PrepareShareCardInputOneOf
 */
export interface PrepareShareCardInputOneOf {
  /**
   *
   * @type {PrepareShareCardRequestOneOf1Source}
   * @memberof PrepareShareCardInputOneOf
   */
  source: PrepareShareCardRequestOneOf1Source
  /**
   *
   * @type {PrepareShareCardInputOneOfLocaleEnum}
   * @memberof PrepareShareCardInputOneOf
   */
  locale: PrepareShareCardInputOneOfLocaleEnum
  /**
   *
   * @type {boolean}
   * @memberof PrepareShareCardInputOneOf
   */
  watermark: boolean
  /**
   *
   * @type {PrepareShareCardInputOneOfPurposeEnum}
   * @memberof PrepareShareCardInputOneOf
   */
  purpose: PrepareShareCardInputOneOfPurposeEnum
}

/**
 * @export
 */
export const PrepareShareCardInputOneOfLocaleEnum = {
  en_US: 'en-US',
  en_CA: 'en-CA',
  es_419: 'es-419',
  fr_CA: 'fr-CA',
  fr_FR: 'fr-FR',
  tr_TR: 'tr-TR',
  de_DE: 'de-DE',
  it_IT: 'it-IT',
  pt_BR: 'pt-BR',
  pt_PT: 'pt-PT',
} as const
export type PrepareShareCardInputOneOfLocaleEnum =
  (typeof PrepareShareCardInputOneOfLocaleEnum)[keyof typeof PrepareShareCardInputOneOfLocaleEnum]

/**
 * @export
 */
export const PrepareShareCardInputOneOfPurposeEnum = {
  preview: 'preview',
} as const
export type PrepareShareCardInputOneOfPurposeEnum =
  (typeof PrepareShareCardInputOneOfPurposeEnum)[keyof typeof PrepareShareCardInputOneOfPurposeEnum]

/**
 * @type PrepareShareCardRequest
 *
 * @export
 */
export type PrepareShareCardRequest =
  | PrepareShareCardRequestOneOf
  | PrepareShareCardRequestOneOf1
/**
 *
 * @export
 * @interface PrepareShareCardRequestOneOf
 */
export interface PrepareShareCardRequestOneOf {
  /**
   *
   * @type {PrepareShareCardRequestOneOfSource}
   * @memberof PrepareShareCardRequestOneOf
   */
  source: PrepareShareCardRequestOneOfSource
  /**
   *
   * @type {PrepareShareCardRequestOneOfLocaleEnum}
   * @memberof PrepareShareCardRequestOneOf
   */
  locale: PrepareShareCardRequestOneOfLocaleEnum
  /**
   *
   * @type {boolean}
   * @memberof PrepareShareCardRequestOneOf
   */
  watermark: boolean
  /**
   *
   * @type {PrepareShareCardRequestOneOfPurposeEnum}
   * @memberof PrepareShareCardRequestOneOf
   */
  purpose: PrepareShareCardRequestOneOfPurposeEnum
}

/**
 * @export
 */
export const PrepareShareCardRequestOneOfLocaleEnum = {
  en_US: 'en-US',
  en_CA: 'en-CA',
  es_419: 'es-419',
  fr_CA: 'fr-CA',
  fr_FR: 'fr-FR',
  tr_TR: 'tr-TR',
  de_DE: 'de-DE',
  it_IT: 'it-IT',
  pt_BR: 'pt-BR',
  pt_PT: 'pt-PT',
} as const
export type PrepareShareCardRequestOneOfLocaleEnum =
  (typeof PrepareShareCardRequestOneOfLocaleEnum)[keyof typeof PrepareShareCardRequestOneOfLocaleEnum]

/**
 * @export
 */
export const PrepareShareCardRequestOneOfPurposeEnum = {
  preview: 'preview',
} as const
export type PrepareShareCardRequestOneOfPurposeEnum =
  (typeof PrepareShareCardRequestOneOfPurposeEnum)[keyof typeof PrepareShareCardRequestOneOfPurposeEnum]

/**
 *
 * @export
 * @interface PrepareShareCardRequestOneOf1
 */
export interface PrepareShareCardRequestOneOf1 {
  /**
   *
   * @type {PrepareShareCardRequestOneOf1Source}
   * @memberof PrepareShareCardRequestOneOf1
   */
  source: PrepareShareCardRequestOneOf1Source
  /**
   *
   * @type {PrepareShareCardRequestOneOf1LocaleEnum}
   * @memberof PrepareShareCardRequestOneOf1
   */
  locale: PrepareShareCardRequestOneOf1LocaleEnum
  /**
   *
   * @type {boolean}
   * @memberof PrepareShareCardRequestOneOf1
   */
  watermark: boolean
  /**
   *
   * @type {PrepareShareCardRequestOneOf1PurposeEnum}
   * @memberof PrepareShareCardRequestOneOf1
   */
  purpose: PrepareShareCardRequestOneOf1PurposeEnum
  /**
   *
   * @type {string}
   * @memberof PrepareShareCardRequestOneOf1
   */
  expectedSha256: string
}

/**
 * @export
 */
export const PrepareShareCardRequestOneOf1LocaleEnum = {
  en_US: 'en-US',
  en_CA: 'en-CA',
  es_419: 'es-419',
  fr_CA: 'fr-CA',
  fr_FR: 'fr-FR',
  tr_TR: 'tr-TR',
  de_DE: 'de-DE',
  it_IT: 'it-IT',
  pt_BR: 'pt-BR',
  pt_PT: 'pt-PT',
} as const
export type PrepareShareCardRequestOneOf1LocaleEnum =
  (typeof PrepareShareCardRequestOneOf1LocaleEnum)[keyof typeof PrepareShareCardRequestOneOf1LocaleEnum]

/**
 * @export
 */
export const PrepareShareCardRequestOneOf1PurposeEnum = {
  save: 'save',
  share: 'share',
} as const
export type PrepareShareCardRequestOneOf1PurposeEnum =
  (typeof PrepareShareCardRequestOneOf1PurposeEnum)[keyof typeof PrepareShareCardRequestOneOf1PurposeEnum]

/**
 * @type PrepareShareCardRequestOneOf1Source
 *
 * @export
 */
export type PrepareShareCardRequestOneOf1Source =
  | PrepareShareCardRequestOneOf1SourceOneOf
  | PrepareShareCardRequestOneOf1SourceOneOf1
/**
 *
 * @export
 * @interface PrepareShareCardRequestOneOf1SourceOneOf
 */
export interface PrepareShareCardRequestOneOf1SourceOneOf {
  /**
   *
   * @type {PrepareShareCardRequestOneOf1SourceOneOfKindEnum}
   * @memberof PrepareShareCardRequestOneOf1SourceOneOf
   */
  kind: PrepareShareCardRequestOneOf1SourceOneOfKindEnum
  /**
   *
   * @type {string}
   * @memberof PrepareShareCardRequestOneOf1SourceOneOf
   */
  recommendationId: string
}

/**
 * @export
 */
export const PrepareShareCardRequestOneOf1SourceOneOfKindEnum = {
  outfit: 'outfit',
} as const
export type PrepareShareCardRequestOneOf1SourceOneOfKindEnum =
  (typeof PrepareShareCardRequestOneOf1SourceOneOfKindEnum)[keyof typeof PrepareShareCardRequestOneOf1SourceOneOfKindEnum]

/**
 *
 * @export
 * @interface PrepareShareCardRequestOneOf1SourceOneOf1
 */
export interface PrepareShareCardRequestOneOf1SourceOneOf1 {
  /**
   *
   * @type {PrepareShareCardRequestOneOf1SourceOneOf1KindEnum}
   * @memberof PrepareShareCardRequestOneOf1SourceOneOf1
   */
  kind: PrepareShareCardRequestOneOf1SourceOneOf1KindEnum
  /**
   *
   * @type {string}
   * @memberof PrepareShareCardRequestOneOf1SourceOneOf1
   */
  postId: string
}

/**
 * @export
 */
export const PrepareShareCardRequestOneOf1SourceOneOf1KindEnum = {
  community_post: 'community_post',
} as const
export type PrepareShareCardRequestOneOf1SourceOneOf1KindEnum =
  (typeof PrepareShareCardRequestOneOf1SourceOneOf1KindEnum)[keyof typeof PrepareShareCardRequestOneOf1SourceOneOf1KindEnum]

/**
 * @type PrepareShareCardRequestOneOfSource
 *
 * @export
 */
export type PrepareShareCardRequestOneOfSource =
  | PrepareShareCardRequestOneOfSourceOneOf
  | PrepareShareCardRequestOneOfSourceOneOf1
/**
 *
 * @export
 * @interface PrepareShareCardRequestOneOfSourceOneOf
 */
export interface PrepareShareCardRequestOneOfSourceOneOf {
  /**
   *
   * @type {PrepareShareCardRequestOneOfSourceOneOfKindEnum}
   * @memberof PrepareShareCardRequestOneOfSourceOneOf
   */
  kind: PrepareShareCardRequestOneOfSourceOneOfKindEnum
  /**
   *
   * @type {string}
   * @memberof PrepareShareCardRequestOneOfSourceOneOf
   */
  recommendationId: string
}

/**
 * @export
 */
export const PrepareShareCardRequestOneOfSourceOneOfKindEnum = {
  outfit: 'outfit',
} as const
export type PrepareShareCardRequestOneOfSourceOneOfKindEnum =
  (typeof PrepareShareCardRequestOneOfSourceOneOfKindEnum)[keyof typeof PrepareShareCardRequestOneOfSourceOneOfKindEnum]

/**
 *
 * @export
 * @interface PrepareShareCardRequestOneOfSourceOneOf1
 */
export interface PrepareShareCardRequestOneOfSourceOneOf1 {
  /**
   *
   * @type {PrepareShareCardRequestOneOfSourceOneOf1KindEnum}
   * @memberof PrepareShareCardRequestOneOfSourceOneOf1
   */
  kind: PrepareShareCardRequestOneOfSourceOneOf1KindEnum
  /**
   *
   * @type {string}
   * @memberof PrepareShareCardRequestOneOfSourceOneOf1
   */
  postId: string
}

/**
 * @export
 */
export const PrepareShareCardRequestOneOfSourceOneOf1KindEnum = {
  community_post: 'community_post',
} as const
export type PrepareShareCardRequestOneOfSourceOneOf1KindEnum =
  (typeof PrepareShareCardRequestOneOfSourceOneOf1KindEnum)[keyof typeof PrepareShareCardRequestOneOfSourceOneOf1KindEnum]

/**
 *
 * @export
 * @interface PrepareShareCardResponse
 */
export interface PrepareShareCardResponse {
  /**
   *
   * @type {PrepareShareCardResponseData}
   * @memberof PrepareShareCardResponse
   */
  data: PrepareShareCardResponseData
}
/**
 *
 * @export
 * @interface PrepareShareCardResponseData
 */
export interface PrepareShareCardResponseData {
  /**
   *
   * @type {string}
   * @memberof PrepareShareCardResponseData
   */
  pngBase64: string
  /**
   *
   * @type {string}
   * @memberof PrepareShareCardResponseData
   */
  accessibilityLabel: string
  /**
   *
   * @type {string}
   * @memberof PrepareShareCardResponseData
   */
  sha256: string
  /**
   *
   * @type {PrepareShareCardResponseDataWidthEnum}
   * @memberof PrepareShareCardResponseData
   */
  width: PrepareShareCardResponseDataWidthEnum
  /**
   *
   * @type {PrepareShareCardResponseDataHeightEnum}
   * @memberof PrepareShareCardResponseData
   */
  height: PrepareShareCardResponseDataHeightEnum
  /**
   *
   * @type {PrepareShareCardResponseDataMimeTypeEnum}
   * @memberof PrepareShareCardResponseData
   */
  mimeType: PrepareShareCardResponseDataMimeTypeEnum
  /**
   *
   * @type {PrepareShareCardResponseDataFilenameEnum}
   * @memberof PrepareShareCardResponseData
   */
  filename: PrepareShareCardResponseDataFilenameEnum
  /**
   *
   * @type {PrepareShareCardResponseDataTemplateVersionEnum}
   * @memberof PrepareShareCardResponseData
   */
  templateVersion: PrepareShareCardResponseDataTemplateVersionEnum
}

/**
 * @export
 */
export const PrepareShareCardResponseDataWidthEnum = {
  NUMBER_1080: 1080,
} as const
export type PrepareShareCardResponseDataWidthEnum =
  (typeof PrepareShareCardResponseDataWidthEnum)[keyof typeof PrepareShareCardResponseDataWidthEnum]

/**
 * @export
 */
export const PrepareShareCardResponseDataHeightEnum = {
  NUMBER_1350: 1350,
} as const
export type PrepareShareCardResponseDataHeightEnum =
  (typeof PrepareShareCardResponseDataHeightEnum)[keyof typeof PrepareShareCardResponseDataHeightEnum]

/**
 * @export
 */
export const PrepareShareCardResponseDataMimeTypeEnum = {
  image_png: 'image/png',
} as const
export type PrepareShareCardResponseDataMimeTypeEnum =
  (typeof PrepareShareCardResponseDataMimeTypeEnum)[keyof typeof PrepareShareCardResponseDataMimeTypeEnum]

/**
 * @export
 */
export const PrepareShareCardResponseDataFilenameEnum = {
  couturecast_card_png: 'couturecast-card.png',
} as const
export type PrepareShareCardResponseDataFilenameEnum =
  (typeof PrepareShareCardResponseDataFilenameEnum)[keyof typeof PrepareShareCardResponseDataFilenameEnum]

/**
 * @export
 */
export const PrepareShareCardResponseDataTemplateVersionEnum = {
  NUMBER_1: 1,
} as const
export type PrepareShareCardResponseDataTemplateVersionEnum =
  (typeof PrepareShareCardResponseDataTemplateVersionEnum)[keyof typeof PrepareShareCardResponseDataTemplateVersionEnum]

/**
 *
 * @export
 * @interface PublishCommunityPostInput
 */
export interface PublishCommunityPostInput {
  /**
   *
   * @type {string}
   * @memberof PublishCommunityPostInput
   */
  postId: string
  /**
   *
   * @type {string}
   * @memberof PublishCommunityPostInput
   */
  uploadSessionId: string
  /**
   *
   * @type {string}
   * @memberof PublishCommunityPostInput
   */
  altText: string
  /**
   *
   * @type {PublishCommunityPostInputAltTextConfirmedEnum}
   * @memberof PublishCommunityPostInput
   */
  altTextConfirmed: PublishCommunityPostInputAltTextConfirmedEnum
  /**
   * Caption of at most 280 characters. Applies a best-effort denylist. Anything carrying an http://, https:// or www. prefix is refused whatever its TLD, and so is anything matching a generic email pattern, again whatever its TLD. The fixed TLD list (com, org, net, io, co, app, dev, ai, me, tv, info, biz, uk, ca, de, fr, tr) governs only bare domain-like values carrying no such prefix, so a bare domain outside that list (example.xyz) passes unblocked. Ordinary prose that merely contains a listed TLD as a substring is refused even when it is not actually a URL or email. Nothing downstream re-checks this field, so it should not be treated as a complete boundary control.
   * @type {string}
   * @memberof PublishCommunityPostInput
   */
  caption?: string | null
  /**
   * An outfit title. Web links and email addresses are disallowed.
   * @type {string}
   * @memberof PublishCommunityPostInput
   */
  title?: string | null
  /**
   *
   * @type {PublishCommunityPostInputLocaleEnum}
   * @memberof PublishCommunityPostInput
   */
  locale: PublishCommunityPostInputLocaleEnum
  /**
   *
   * @type {string}
   * @memberof PublishCommunityPostInput
   */
  challengeId?: string
}

/**
 * @export
 */
export const PublishCommunityPostInputAltTextConfirmedEnum = {
  true: true,
} as const
export type PublishCommunityPostInputAltTextConfirmedEnum =
  (typeof PublishCommunityPostInputAltTextConfirmedEnum)[keyof typeof PublishCommunityPostInputAltTextConfirmedEnum]

/**
 * @export
 */
export const PublishCommunityPostInputLocaleEnum = {
  en_US: 'en-US',
  en_CA: 'en-CA',
  es_419: 'es-419',
  fr_CA: 'fr-CA',
  fr_FR: 'fr-FR',
  tr_TR: 'tr-TR',
  de_DE: 'de-DE',
  it_IT: 'it-IT',
  pt_BR: 'pt-BR',
  pt_PT: 'pt-PT',
} as const
export type PublishCommunityPostInputLocaleEnum =
  (typeof PublishCommunityPostInputLocaleEnum)[keyof typeof PublishCommunityPostInputLocaleEnum]

/**
 *
 * @export
 * @interface PublishCommunityPostResponse
 */
export interface PublishCommunityPostResponse {
  /**
   *
   * @type {CommunityFeedItemsInner}
   * @memberof PublishCommunityPostResponse
   */
  data: CommunityFeedItemsInner
}

/**
 *
 * @export
 */
export const QueueCountsStatus = {
  available: 'available',
  unavailable: 'unavailable',
} as const
export type QueueCountsStatus = (typeof QueueCountsStatus)[keyof typeof QueueCountsStatus]

/**
 *
 * @export
 * @interface QueueHealthAvailableResponse
 */
export interface QueueHealthAvailableResponse {
  /**
   *
   * @type {QueueHealthAvailableResponseStatusEnum}
   * @memberof QueueHealthAvailableResponse
   */
  status: QueueHealthAvailableResponseStatusEnum
  /**
   *
   * @type {Array<string>}
   * @memberof QueueHealthAvailableResponse
   */
  queues: Array<string>
  /**
   *
   * @type {QueueHealthAvailableResponseCountsStatusEnum}
   * @memberof QueueHealthAvailableResponse
   */
  countsStatus: QueueHealthAvailableResponseCountsStatusEnum
  /**
   *
   * @type {{ [key: string]: ApiV1HealthQueuesGet200ResponseOneOfQueueCountsValue; }}
   * @memberof QueueHealthAvailableResponse
   */
  queueCounts: { [key: string]: ApiV1HealthQueuesGet200ResponseOneOfQueueCountsValue }
  /**
   *
   * @type {ApiV1HealthQueuesGet200ResponseOneOfMetrics}
   * @memberof QueueHealthAvailableResponse
   */
  metrics: ApiV1HealthQueuesGet200ResponseOneOfMetrics
}

/**
 * @export
 */
export const QueueHealthAvailableResponseStatusEnum = {
  ok: 'ok',
} as const
export type QueueHealthAvailableResponseStatusEnum =
  (typeof QueueHealthAvailableResponseStatusEnum)[keyof typeof QueueHealthAvailableResponseStatusEnum]

/**
 * @export
 */
export const QueueHealthAvailableResponseCountsStatusEnum = {
  available: 'available',
} as const
export type QueueHealthAvailableResponseCountsStatusEnum =
  (typeof QueueHealthAvailableResponseCountsStatusEnum)[keyof typeof QueueHealthAvailableResponseCountsStatusEnum]

/**
 * @type QueueHealthResponse
 *
 * @export
 */
export type QueueHealthResponse =
  | ApiV1HealthQueuesGet200ResponseOneOf
  | QueueHealthResponseOneOf
/**
 *
 * @export
 * @interface QueueHealthResponseOneOf
 */
export interface QueueHealthResponseOneOf {
  /**
   *
   * @type {QueueHealthResponseOneOfStatusEnum}
   * @memberof QueueHealthResponseOneOf
   */
  status: QueueHealthResponseOneOfStatusEnum
  /**
   *
   * @type {Array<string>}
   * @memberof QueueHealthResponseOneOf
   */
  queues: Array<string>
  /**
   *
   * @type {QueueHealthResponseOneOfCountsStatusEnum}
   * @memberof QueueHealthResponseOneOf
   */
  countsStatus: QueueHealthResponseOneOfCountsStatusEnum
  /**
   *
   * @type {object}
   * @memberof QueueHealthResponseOneOf
   */
  metrics: object
}

/**
 * @export
 */
export const QueueHealthResponseOneOfStatusEnum = {
  ok: 'ok',
} as const
export type QueueHealthResponseOneOfStatusEnum =
  (typeof QueueHealthResponseOneOfStatusEnum)[keyof typeof QueueHealthResponseOneOfStatusEnum]

/**
 * @export
 */
export const QueueHealthResponseOneOfCountsStatusEnum = {
  unavailable: 'unavailable',
} as const
export type QueueHealthResponseOneOfCountsStatusEnum =
  (typeof QueueHealthResponseOneOfCountsStatusEnum)[keyof typeof QueueHealthResponseOneOfCountsStatusEnum]

/**
 *
 * @export
 * @interface QueueHealthUnavailableResponse
 */
export interface QueueHealthUnavailableResponse {
  /**
   *
   * @type {QueueHealthUnavailableResponseStatusEnum}
   * @memberof QueueHealthUnavailableResponse
   */
  status: QueueHealthUnavailableResponseStatusEnum
  /**
   *
   * @type {Array<string>}
   * @memberof QueueHealthUnavailableResponse
   */
  queues: Array<string>
  /**
   *
   * @type {QueueHealthUnavailableResponseCountsStatusEnum}
   * @memberof QueueHealthUnavailableResponse
   */
  countsStatus: QueueHealthUnavailableResponseCountsStatusEnum
  /**
   *
   * @type {object}
   * @memberof QueueHealthUnavailableResponse
   */
  metrics: object
}

/**
 * @export
 */
export const QueueHealthUnavailableResponseStatusEnum = {
  ok: 'ok',
} as const
export type QueueHealthUnavailableResponseStatusEnum =
  (typeof QueueHealthUnavailableResponseStatusEnum)[keyof typeof QueueHealthUnavailableResponseStatusEnum]

/**
 * @export
 */
export const QueueHealthUnavailableResponseCountsStatusEnum = {
  unavailable: 'unavailable',
} as const
export type QueueHealthUnavailableResponseCountsStatusEnum =
  (typeof QueueHealthUnavailableResponseCountsStatusEnum)[keyof typeof QueueHealthUnavailableResponseCountsStatusEnum]

/**
 *
 * @export
 * @interface QueueJobCounts
 */
export interface QueueJobCounts {
  /**
   *
   * @type {number}
   * @memberof QueueJobCounts
   */
  waiting: number
  /**
   *
   * @type {number}
   * @memberof QueueJobCounts
   */
  active: number
  /**
   *
   * @type {number}
   * @memberof QueueJobCounts
   */
  completed: number
  /**
   *
   * @type {number}
   * @memberof QueueJobCounts
   */
  failed: number
  /**
   *
   * @type {number}
   * @memberof QueueJobCounts
   */
  delayed: number
  /**
   *
   * @type {number}
   * @memberof QueueJobCounts
   */
  paused: number
}
/**
 *
 * @export
 * @interface QueueMetrics
 */
export interface QueueMetrics {
  /**
   *
   * @type {number}
   * @memberof QueueMetrics
   */
  waiting?: number
  /**
   *
   * @type {number}
   * @memberof QueueMetrics
   */
  active?: number
  /**
   *
   * @type {number}
   * @memberof QueueMetrics
   */
  completed?: number
  /**
   *
   * @type {number}
   * @memberof QueueMetrics
   */
  failed?: number
  /**
   *
   * @type {number}
   * @memberof QueueMetrics
   */
  delayed?: number
  /**
   *
   * @type {number}
   * @memberof QueueMetrics
   */
  paused?: number
}
/**
 *
 * @export
 * @interface RecordModerationAppeal200Response
 */
export interface RecordModerationAppeal200Response {
  /**
   *
   * @type {RecordModerationAppeal200ResponseData}
   * @memberof RecordModerationAppeal200Response
   */
  data: RecordModerationAppeal200ResponseData
}
/**
 *
 * @export
 * @interface RecordModerationAppeal200ResponseData
 */
export interface RecordModerationAppeal200ResponseData {
  /**
   *
   * @type {string}
   * @memberof RecordModerationAppeal200ResponseData
   */
  decisionId: string
  /**
   *
   * @type {string}
   * @memberof RecordModerationAppeal200ResponseData
   */
  decidedAt: string
  /**
   *
   * @type {RecordModerationAppeal200ResponseDataSanction}
   * @memberof RecordModerationAppeal200ResponseData
   */
  sanction: RecordModerationAppeal200ResponseDataSanction
  /**
   *
   * @type {boolean}
   * @memberof RecordModerationAppeal200ResponseData
   */
  active: boolean
  /**
   *
   * @type {number}
   * @memberof RecordModerationAppeal200ResponseData
   */
  restoredCount: number
  /**
   *
   * @type {boolean}
   * @memberof RecordModerationAppeal200ResponseData
   */
  replayed: boolean
  /**
   *
   * @type {RecordModerationAppeal200ResponseDataCacheInvalidationEnum}
   * @memberof RecordModerationAppeal200ResponseData
   */
  cacheInvalidation: RecordModerationAppeal200ResponseDataCacheInvalidationEnum
}

/**
 * @export
 */
export const RecordModerationAppeal200ResponseDataCacheInvalidationEnum = {
  completed: 'completed',
  deferred: 'deferred',
} as const
export type RecordModerationAppeal200ResponseDataCacheInvalidationEnum =
  (typeof RecordModerationAppeal200ResponseDataCacheInvalidationEnum)[keyof typeof RecordModerationAppeal200ResponseDataCacheInvalidationEnum]

/**
 * @type RecordModerationAppeal200ResponseDataSanction
 *
 * @export
 */
export type RecordModerationAppeal200ResponseDataSanction =
  | ApplyModerationDecision200ResponseDataSanctionOneOf
  | ApplyModerationDecision200ResponseDataSanctionOneOf1
/**
 *
 * @export
 * @interface RecordModerationAppeal400Response
 */
export interface RecordModerationAppeal400Response {
  /**
   *
   * @type {number}
   * @memberof RecordModerationAppeal400Response
   */
  statusCode: number
  /**
   *
   * @type {RecordModerationAppeal400ResponseCodeEnum}
   * @memberof RecordModerationAppeal400Response
   */
  code: RecordModerationAppeal400ResponseCodeEnum
  /**
   *
   * @type {string}
   * @memberof RecordModerationAppeal400Response
   */
  message: string
  /**
   *
   * @type {RecordModerationAppeal400ResponseDetailEnum}
   * @memberof RecordModerationAppeal400Response
   */
  detail?: RecordModerationAppeal400ResponseDetailEnum
  /**
   *
   * @type {string}
   * @memberof RecordModerationAppeal400Response
   */
  currentRevision?: string
}

/**
 * @export
 */
export const RecordModerationAppeal400ResponseCodeEnum = {
  invalid_decision: 'invalid_decision',
  case_not_found: 'case_not_found',
  sanction_not_found: 'sanction_not_found',
  moderation_console_disabled: 'moderation_console_disabled',
  moderation_decisions_disabled: 'moderation_decisions_disabled',
  self_review_refused: 'self_review_refused',
  admin_required: 'admin_required',
  operator_sanctioned: 'operator_sanctioned',
  case_conflict: 'case_conflict',
  action_not_applicable: 'action_not_applicable',
  idempotency_mismatch: 'idempotency_mismatch',
  appeal_transition_invalid: 'appeal_transition_invalid',
  audit_unavailable: 'audit_unavailable',
} as const
export type RecordModerationAppeal400ResponseCodeEnum =
  (typeof RecordModerationAppeal400ResponseCodeEnum)[keyof typeof RecordModerationAppeal400ResponseCodeEnum]

/**
 * @export
 */
export const RecordModerationAppeal400ResponseDetailEnum = {
  no_open_reports: 'no_open_reports',
  target_not_held: 'target_not_held',
  target_not_published: 'target_not_published',
  already_escalated: 'already_escalated',
  target_erased: 'target_erased',
  subject_banned: 'subject_banned',
  already_banned: 'already_banned',
  author_ineligible: 'author_ineligible',
  community_writes_closed: 'community_writes_closed',
} as const
export type RecordModerationAppeal400ResponseDetailEnum =
  (typeof RecordModerationAppeal400ResponseDetailEnum)[keyof typeof RecordModerationAppeal400ResponseDetailEnum]

/**
 *
 * @export
 * @interface RecordModerationAppealRequest
 */
export interface RecordModerationAppealRequest {
  /**
   *
   * @type {RecordModerationAppealRequestStatusEnum}
   * @memberof RecordModerationAppealRequest
   */
  status: RecordModerationAppealRequestStatusEnum
  /**
   * Plain text from the moderator. A value that matches a screening category, equals the operator takedown marker or the erased marker, or begins with the ban marker prefix is refused.
   * @type {string}
   * @memberof RecordModerationAppealRequest
   */
  reason: string
  /**
   *
   * @type {string}
   * @memberof RecordModerationAppealRequest
   */
  mutationId: string
}

/**
 * @export
 */
export const RecordModerationAppealRequestStatusEnum = {
  requested: 'requested',
  upheld: 'upheld',
  overturned: 'overturned',
} as const
export type RecordModerationAppealRequestStatusEnum =
  (typeof RecordModerationAppealRequestStatusEnum)[keyof typeof RecordModerationAppealRequestStatusEnum]

/**
 *
 * @export
 * @interface RegisterPushTokenInput
 */
export interface RegisterPushTokenInput {
  /**
   *
   * @type {string}
   * @memberof RegisterPushTokenInput
   */
  token: string
  /**
   *
   * @type {string}
   * @memberof RegisterPushTokenInput
   */
  installationId: string
  /**
   *
   * @type {RegisterPushTokenInputPlatformEnum}
   * @memberof RegisterPushTokenInput
   */
  platform: RegisterPushTokenInputPlatformEnum
  /**
   *
   * @type {RegisterPushTokenInputPermissionEnum}
   * @memberof RegisterPushTokenInput
   */
  permission: RegisterPushTokenInputPermissionEnum
  /**
   *
   * @type {RegisterPushTokenInputExpectedBinding}
   * @memberof RegisterPushTokenInput
   */
  expectedBinding?: RegisterPushTokenInputExpectedBinding
  /**
   *
   * @type {boolean}
   * @memberof RegisterPushTokenInput
   */
  transfer?: boolean
}

/**
 * @export
 */
export const RegisterPushTokenInputPlatformEnum = {
  ios: 'ios',
  android: 'android',
} as const
export type RegisterPushTokenInputPlatformEnum =
  (typeof RegisterPushTokenInputPlatformEnum)[keyof typeof RegisterPushTokenInputPlatformEnum]

/**
 * @export
 */
export const RegisterPushTokenInputPermissionEnum = {
  granted: 'granted',
  denied: 'denied',
  undetermined: 'undetermined',
} as const
export type RegisterPushTokenInputPermissionEnum =
  (typeof RegisterPushTokenInputPermissionEnum)[keyof typeof RegisterPushTokenInputPermissionEnum]

/**
 *
 * @export
 * @interface RegisterPushTokenInputExpectedBinding
 */
export interface RegisterPushTokenInputExpectedBinding {
  /**
   *
   * @type {string}
   * @memberof RegisterPushTokenInputExpectedBinding
   */
  registrationId: string
  /**
   *
   * @type {number}
   * @memberof RegisterPushTokenInputExpectedBinding
   */
  bindingGeneration: number
}
/**
 *
 * @export
 * @interface RegisterPushTokenResponse
 */
export interface RegisterPushTokenResponse {
  /**
   *
   * @type {RegisterPushTokenResponseData}
   * @memberof RegisterPushTokenResponse
   */
  data: RegisterPushTokenResponseData
}
/**
 *
 * @export
 * @interface RegisterPushTokenResponseData
 */
export interface RegisterPushTokenResponseData {
  /**
   *
   * @type {string}
   * @memberof RegisterPushTokenResponseData
   */
  registrationId: string
  /**
   *
   * @type {number}
   * @memberof RegisterPushTokenResponseData
   */
  bindingGeneration: number
  /**
   *
   * @type {string}
   * @memberof RegisterPushTokenResponseData
   */
  platform: string | null
  /**
   *
   * @type {RegisterPushTokenResponseDataPermissionEnum}
   * @memberof RegisterPushTokenResponseData
   */
  permission: RegisterPushTokenResponseDataPermissionEnum
  /**
   *
   * @type {string}
   * @memberof RegisterPushTokenResponseData
   */
  lastUsedAt: string
}

/**
 * @export
 */
export const RegisterPushTokenResponseDataPermissionEnum = {
  granted: 'granted',
  denied: 'denied',
  undetermined: 'undetermined',
  unknown: 'unknown',
} as const
export type RegisterPushTokenResponseDataPermissionEnum =
  (typeof RegisterPushTokenResponseDataPermissionEnum)[keyof typeof RegisterPushTokenResponseDataPermissionEnum]

/**
 *
 * @export
 * @interface RemovePushRegistrationResponse
 */
export interface RemovePushRegistrationResponse {
  /**
   *
   * @type {RemovePushRegistrationResponseData}
   * @memberof RemovePushRegistrationResponse
   */
  data: RemovePushRegistrationResponseData
}
/**
 *
 * @export
 * @interface RemovePushRegistrationResponseData
 */
export interface RemovePushRegistrationResponseData {
  /**
   *
   * @type {boolean}
   * @memberof RemovePushRegistrationResponseData
   */
  removed: boolean
}
/**
 *
 * @export
 * @interface ReportCommunityCommentInput
 */
export interface ReportCommunityCommentInput {
  /**
   *
   * @type {ReportCommunityCommentInputReasonEnum}
   * @memberof ReportCommunityCommentInput
   */
  reason: ReportCommunityCommentInputReasonEnum
}

/**
 * @export
 */
export const ReportCommunityCommentInputReasonEnum = {
  spam: 'spam',
  harassment: 'harassment',
  inappropriate_content: 'inappropriate_content',
  hate_speech: 'hate_speech',
  violence: 'violence',
  other: 'other',
} as const
export type ReportCommunityCommentInputReasonEnum =
  (typeof ReportCommunityCommentInputReasonEnum)[keyof typeof ReportCommunityCommentInputReasonEnum]

/**
 *
 * @export
 * @interface ReportCommunityCommentResponse
 */
export interface ReportCommunityCommentResponse {
  /**
   *
   * @type {ReportCommunityCommentResponseData}
   * @memberof ReportCommunityCommentResponse
   */
  data: ReportCommunityCommentResponseData
}
/**
 *
 * @export
 * @interface ReportCommunityCommentResponseData
 */
export interface ReportCommunityCommentResponseData {
  /**
   *
   * @type {ReportCommunityCommentResponseDataReportedEnum}
   * @memberof ReportCommunityCommentResponseData
   */
  reported: ReportCommunityCommentResponseDataReportedEnum
  /**
   *
   * @type {string}
   * @memberof ReportCommunityCommentResponseData
   */
  acceptedAt: string
  /**
   *
   * @type {string}
   * @memberof ReportCommunityCommentResponseData
   */
  routedAt: string
  /**
   *
   * @type {string}
   * @memberof ReportCommunityCommentResponseData
   */
  reviewDueAt: string
}

/**
 * @export
 */
export const ReportCommunityCommentResponseDataReportedEnum = {
  true: true,
} as const
export type ReportCommunityCommentResponseDataReportedEnum =
  (typeof ReportCommunityCommentResponseDataReportedEnum)[keyof typeof ReportCommunityCommentResponseDataReportedEnum]

/**
 *
 * @export
 * @interface ReportCommunityPostInput
 */
export interface ReportCommunityPostInput {
  /**
   *
   * @type {ReportCommunityPostInputReasonEnum}
   * @memberof ReportCommunityPostInput
   */
  reason: ReportCommunityPostInputReasonEnum
  /**
   *
   * @type {string}
   * @memberof ReportCommunityPostInput
   */
  details?: string
}

/**
 * @export
 */
export const ReportCommunityPostInputReasonEnum = {
  spam: 'spam',
  harassment: 'harassment',
  inappropriate_content: 'inappropriate_content',
  hate_speech: 'hate_speech',
  violence: 'violence',
  other: 'other',
} as const
export type ReportCommunityPostInputReasonEnum =
  (typeof ReportCommunityPostInputReasonEnum)[keyof typeof ReportCommunityPostInputReasonEnum]

/**
 *
 * @export
 * @interface RequestModerationErasure200Response
 */
export interface RequestModerationErasure200Response {
  /**
   *
   * @type {RequestModerationErasure200ResponseData}
   * @memberof RequestModerationErasure200Response
   */
  data: RequestModerationErasure200ResponseData
}
/**
 *
 * @export
 * @interface RequestModerationErasure200ResponseData
 */
export interface RequestModerationErasure200ResponseData {
  /**
   *
   * @type {string}
   * @memberof RequestModerationErasure200ResponseData
   */
  requestId: string
  /**
   *
   * @type {string}
   * @memberof RequestModerationErasure200ResponseData
   */
  requestedAt: string
  /**
   *
   * @type {string}
   * @memberof RequestModerationErasure200ResponseData
   */
  deadlineAt: string
  /**
   *
   * @type {boolean}
   * @memberof RequestModerationErasure200ResponseData
   */
  replayed: boolean
}
/**
 *
 * @export
 * @interface RequestModerationErasure400Response
 */
export interface RequestModerationErasure400Response {
  /**
   *
   * @type {number}
   * @memberof RequestModerationErasure400Response
   */
  statusCode: number
  /**
   *
   * @type {RequestModerationErasure400ResponseCodeEnum}
   * @memberof RequestModerationErasure400Response
   */
  code: RequestModerationErasure400ResponseCodeEnum
  /**
   *
   * @type {string}
   * @memberof RequestModerationErasure400Response
   */
  message: string
}

/**
 * @export
 */
export const RequestModerationErasure400ResponseCodeEnum = {
  moderation_history_disabled: 'moderation_history_disabled',
  admin_required: 'admin_required',
  self_review_refused: 'self_review_refused',
  operator_sanctioned: 'operator_sanctioned',
  member_not_found: 'member_not_found',
  case_not_found: 'case_not_found',
  invalid_request: 'invalid_request',
  invalid_range: 'invalid_range',
  export_too_large: 'export_too_large',
  audit_unavailable: 'audit_unavailable',
} as const
export type RequestModerationErasure400ResponseCodeEnum =
  (typeof RequestModerationErasure400ResponseCodeEnum)[keyof typeof RequestModerationErasure400ResponseCodeEnum]

/**
 *
 * @export
 * @interface RequestModerationErasureRequest
 */
export interface RequestModerationErasureRequest {
  /**
   *
   * @type {string}
   * @memberof RequestModerationErasureRequest
   */
  memberId: string
}
/**
 * Resolve one to fifty targets with unique correlation keys. Every parentId requires commentId.
 * @export
 * @interface ResolveCommunityTargetsInput
 */
export interface ResolveCommunityTargetsInput {
  /**
   *
   * @type {Array<ResolveCommunityTargetsInputTargetsInner>}
   * @memberof ResolveCommunityTargetsInput
   */
  targets: Array<ResolveCommunityTargetsInputTargetsInner>
}
/**
 *
 * @export
 * @interface ResolveCommunityTargetsInputTargetsInner
 */
export interface ResolveCommunityTargetsInputTargetsInner {
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsInputTargetsInner
   */
  key: string
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsInputTargetsInner
   */
  postId: string
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsInputTargetsInner
   */
  commentId?: string
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsInputTargetsInner
   */
  parentId?: string
}
/**
 *
 * @export
 * @interface ResolveCommunityTargetsResponse
 */
export interface ResolveCommunityTargetsResponse {
  /**
   *
   * @type {ResolveCommunityTargetsResponseData}
   * @memberof ResolveCommunityTargetsResponse
   */
  data: ResolveCommunityTargetsResponseData
}
/**
 *
 * @export
 * @interface ResolveCommunityTargetsResponseData
 */
export interface ResolveCommunityTargetsResponseData {
  /**
   *
   * @type {Array<ResolveCommunityTargetsResponseDataTargetsInner>}
   * @memberof ResolveCommunityTargetsResponseData
   */
  targets: Array<ResolveCommunityTargetsResponseDataTargetsInner>
}
/**
 * @type ResolveCommunityTargetsResponseDataTargetsInner
 *
 * @export
 */
export type ResolveCommunityTargetsResponseDataTargetsInner =
  | ResolveCommunityTargetsResponseDataTargetsInnerOneOf
  | ResolveCommunityTargetsResponseDataTargetsInnerOneOf1
/**
 *
 * @export
 * @interface ResolveCommunityTargetsResponseDataTargetsInnerOneOf
 */
export interface ResolveCommunityTargetsResponseDataTargetsInnerOneOf {
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf
   */
  key: string
  /**
   *
   * @type {ResolveCommunityTargetsResponseDataTargetsInnerOneOfStatusEnum}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf
   */
  status: ResolveCommunityTargetsResponseDataTargetsInnerOneOfStatusEnum
}

/**
 * @export
 */
export const ResolveCommunityTargetsResponseDataTargetsInnerOneOfStatusEnum = {
  unavailable: 'unavailable',
} as const
export type ResolveCommunityTargetsResponseDataTargetsInnerOneOfStatusEnum =
  (typeof ResolveCommunityTargetsResponseDataTargetsInnerOneOfStatusEnum)[keyof typeof ResolveCommunityTargetsResponseDataTargetsInnerOneOfStatusEnum]

/**
 *
 * @export
 * @interface ResolveCommunityTargetsResponseDataTargetsInnerOneOf1
 */
export interface ResolveCommunityTargetsResponseDataTargetsInnerOneOf1 {
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1
   */
  key: string
  /**
   *
   * @type {ResolveCommunityTargetsResponseDataTargetsInnerOneOf1StatusEnum}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1
   */
  status: ResolveCommunityTargetsResponseDataTargetsInnerOneOf1StatusEnum
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1
   */
  communityRevision: string
  /**
   *
   * @type {ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1
   */
  post: ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
  /**
   *
   * @type {CommunityCommentsResponseDataItemsInner}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1
   */
  comment: CommunityCommentsResponseDataItemsInner | null
  /**
   *
   * @type {CommunityCommentsResponseDataItemsInner}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1
   */
  parent: CommunityCommentsResponseDataItemsInner | null
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1
   */
  pageCursor: string | null
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1
   */
  parentPageCursor: string | null
  /**
   *
   * @type {number}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1
   */
  threadPosition: number | null
}

/**
 * @export
 */
export const ResolveCommunityTargetsResponseDataTargetsInnerOneOf1StatusEnum = {
  available: 'available',
} as const
export type ResolveCommunityTargetsResponseDataTargetsInnerOneOf1StatusEnum =
  (typeof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1StatusEnum)[keyof typeof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1StatusEnum]

/**
 *
 * @export
 * @interface ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
 */
export interface ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post {
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  caption: string | null
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  title?: string | null
  /**
   *
   * @type {number}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  textRevision?: number
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  altText: string | null
  /**
   * The climate band stamped when the post was published, or null if unclassified.
   * @type {ResolveCommunityTargetsResponseDataTargetsInnerOneOf1PostClimateBandEnum}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  climateBand: ResolveCommunityTargetsResponseDataTargetsInnerOneOf1PostClimateBandEnum | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  imageAccess: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerImageAccess
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  publishedAt: string | null
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  createdAt: string
  /**
   *
   * @type {ResolveCommunityTargetsResponseDataTargetsInnerOneOf1PostStatusEnum}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  status: ResolveCommunityTargetsResponseDataTargetsInnerOneOf1PostStatusEnum
  /**
   *
   * @type {string}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  challengeId: string | null
  /**
   *
   * @type {ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  author: ApiV1CommunityFeedGet200ResponseAnyOfDataItemsInnerAuthor
  /**
   *
   * @type {ApiV1CommunityPostsPostIdReactionPut409ResponseData}
   * @memberof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1Post
   */
  reactions: ApiV1CommunityPostsPostIdReactionPut409ResponseData
}

/**
 * @export
 */
export const ResolveCommunityTargetsResponseDataTargetsInnerOneOf1PostClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type ResolveCommunityTargetsResponseDataTargetsInnerOneOf1PostClimateBandEnum =
  (typeof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1PostClimateBandEnum)[keyof typeof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1PostClimateBandEnum]

/**
 * @export
 */
export const ResolveCommunityTargetsResponseDataTargetsInnerOneOf1PostStatusEnum = {
  draft: 'draft',
  uploading: 'uploading',
  pending_review: 'pending_review',
  published: 'published',
  flagged: 'flagged',
  review_failed: 'review_failed',
  withdrawn: 'withdrawn',
  consent_suspended: 'consent_suspended',
} as const
export type ResolveCommunityTargetsResponseDataTargetsInnerOneOf1PostStatusEnum =
  (typeof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1PostStatusEnum)[keyof typeof ResolveCommunityTargetsResponseDataTargetsInnerOneOf1PostStatusEnum]

/**
 *
 * @export
 * @interface ReviewFlatLay422Response
 */
export interface ReviewFlatLay422Response {
  /**
   *
   * @type {ReviewFlatLay422ResponseStatusCodeEnum}
   * @memberof ReviewFlatLay422Response
   */
  statusCode: ReviewFlatLay422ResponseStatusCodeEnum
  /**
   *
   * @type {ReviewFlatLay422ResponseMessageEnum}
   * @memberof ReviewFlatLay422Response
   */
  message: ReviewFlatLay422ResponseMessageEnum
  /**
   *
   * @type {string}
   * @memberof ReviewFlatLay422Response
   */
  error: string
}

/**
 * @export
 */
export const ReviewFlatLay422ResponseStatusCodeEnum = {
  NUMBER_422: 422,
} as const
export type ReviewFlatLay422ResponseStatusCodeEnum =
  (typeof ReviewFlatLay422ResponseStatusCodeEnum)[keyof typeof ReviewFlatLay422ResponseStatusCodeEnum]

/**
 * @export
 */
export const ReviewFlatLay422ResponseMessageEnum = {
  FLAT_LAY_PERSON: 'FLAT_LAY_PERSON',
  FLAT_LAY_UNCERTAIN: 'FLAT_LAY_UNCERTAIN',
} as const
export type ReviewFlatLay422ResponseMessageEnum =
  (typeof ReviewFlatLay422ResponseMessageEnum)[keyof typeof ReviewFlatLay422ResponseMessageEnum]

/**
 *
 * @export
 * @interface RevokePhotoAiConsentInput
 */
export interface RevokePhotoAiConsentInput {
  /**
   *
   * @type {string}
   * @memberof RevokePhotoAiConsentInput
   */
  grantId: string
}
/**
 *
 * @export
 * @interface RitualQueryParams
 */
export interface RitualQueryParams {
  /**
   * Optional ID of a saved user location key or preferences reference.
   * @type {string}
   * @memberof RitualQueryParams
   */
  locationId?: string
  /**
   * Optional locale override for this localized ritual response.
   * @type {RitualQueryParamsLocaleEnum}
   * @memberof RitualQueryParams
   */
  locale?: RitualQueryParamsLocaleEnum
  /**
   * Optional occasion filter for capsule recommendations.
   * @type {RitualQueryParamsOccasionEnum}
   * @memberof RitualQueryParams
   */
  occasion?: RitualQueryParamsOccasionEnum
}

/**
 * @export
 */
export const RitualQueryParamsLocaleEnum = {
  en_US: 'en-US',
  en_CA: 'en-CA',
  es_419: 'es-419',
  fr_CA: 'fr-CA',
  fr_FR: 'fr-FR',
  tr_TR: 'tr-TR',
  de_DE: 'de-DE',
  it_IT: 'it-IT',
  pt_BR: 'pt-BR',
  pt_PT: 'pt-PT',
} as const
export type RitualQueryParamsLocaleEnum =
  (typeof RitualQueryParamsLocaleEnum)[keyof typeof RitualQueryParamsLocaleEnum]

/**
 * @export
 */
export const RitualQueryParamsOccasionEnum = {
  work: 'work',
  casual: 'casual',
  formal: 'formal',
  sport: 'sport',
  travel: 'travel',
  evening: 'evening',
  outdoor: 'outdoor',
  home: 'home',
} as const
export type RitualQueryParamsOccasionEnum =
  (typeof RitualQueryParamsOccasionEnum)[keyof typeof RitualQueryParamsOccasionEnum]

/**
 *
 * @export
 * @interface RitualResponse
 */
export interface RitualResponse {
  /**
   *
   * @type {RitualResponseData}
   * @memberof RitualResponse
   */
  data: RitualResponseData
}
/**
 *
 * @export
 * @interface RitualResponseData
 */
export interface RitualResponseData {
  /**
   *
   * @type {LatestWeatherResponseDataOneOfWeather}
   * @memberof RitualResponseData
   */
  weather: LatestWeatherResponseDataOneOfWeather
  /**
   * Collection invariant enforced at runtime and NOT expressible in this schema: the three outfits always cover three distinct scenarios (morning, midday, evening), one each. The server never emits a repeated scenario, so consumers may key on scenario without deduplicating, and fixtures must not repeat one.
   * @type {Array<RitualResponseDataOutfitsInner>}
   * @memberof RitualResponseData
   */
  outfits: Array<RitualResponseDataOutfitsInner>
  /**
   *
   * @type {Array<string>}
   * @memberof RitualResponseData
   */
  badges: Array<string>
}
/**
 *
 * @export
 * @interface RitualResponseDataOutfitsInner
 */
export interface RitualResponseDataOutfitsInner {
  /**
   * Unique identifier for the recommendation card.
   * @type {string}
   * @memberof RitualResponseDataOutfitsInner
   */
  id: string
  /**
   * The daily scenario: morning, midday, or evening.
   * @type {RitualResponseDataOutfitsInnerScenarioEnum}
   * @memberof RitualResponseDataOutfitsInner
   */
  scenario: RitualResponseDataOutfitsInnerScenarioEnum
  /**
   * The custom or fallback garment identifiers suggested.
   * @type {Array<string>}
   * @memberof RitualResponseDataOutfitsInner
   */
  garmentIds: Array<string>
  /**
   * Category for every real garment id in garmentIds. A starter-wardrobe placeholder id has no entry here.
   * @type {Array<ScenarioOutfitDisplayGarmentsInner>}
   * @memberof RitualResponseDataOutfitsInner
   */
  displayGarments?: Array<ScenarioOutfitDisplayGarmentsInner>
  /**
   * Reasoning badges justifying the garments chosen.
   * @type {Array<ScenarioOutfitReasoningBadgesInner>}
   * @memberof RitualResponseDataOutfitsInner
   */
  reasoningBadges: Array<ScenarioOutfitReasoningBadgesInner>
  /**
   * Explanation string based on weather and comfort thresholds.
   * @type {string}
   * @memberof RitualResponseDataOutfitsInner
   */
  comfortNotes: string
  /**
   * False when the requesting member receives a catalog projection of a private recommendation.
   * @type {boolean}
   * @memberof RitualResponseDataOutfitsInner
   */
  recommendationActionsAvailable?: boolean
  /**
   * Optional capsule ID if recommendation came from an outfit capsule.
   * @type {string}
   * @memberof RitualResponseDataOutfitsInner
   */
  capsuleId?: string | null
  /**
   * Optional capsule name if recommendation came from an outfit capsule.
   * @type {string}
   * @memberof RitualResponseDataOutfitsInner
   */
  capsuleName?: string | null
  /**
   * Optional list of garment IDs auto-filled into a partial capsule.
   * @type {Array<string>}
   * @memberof RitualResponseDataOutfitsInner
   */
  autoFilledGarmentIds?: Array<string>
  /**
   *
   * @type {ScenarioOutfitShopThisLook}
   * @memberof RitualResponseDataOutfitsInner
   */
  shopThisLook: ScenarioOutfitShopThisLook | null
}

/**
 * @export
 */
export const RitualResponseDataOutfitsInnerScenarioEnum = {
  morning: 'morning',
  midday: 'midday',
  evening: 'evening',
} as const
export type RitualResponseDataOutfitsInnerScenarioEnum =
  (typeof RitualResponseDataOutfitsInnerScenarioEnum)[keyof typeof RitualResponseDataOutfitsInnerScenarioEnum]

/**
 *
 * @export
 * @interface RitualWeatherResponse
 */
export interface RitualWeatherResponse {
  /**
   *
   * @type {RitualWeatherResponseData}
   * @memberof RitualWeatherResponse
   */
  data: RitualWeatherResponseData
}
/**
 *
 * @export
 * @interface RitualWeatherResponseData
 */
export interface RitualWeatherResponseData {
  /**
   *
   * @type {RitualWeatherResponseDataCurrent}
   * @memberof RitualWeatherResponseData
   */
  current: RitualWeatherResponseDataCurrent | null
}
/**
 *
 * @export
 * @interface RitualWeatherResponseDataCurrent
 */
export interface RitualWeatherResponseDataCurrent {
  /**
   *
   * @type {number}
   * @memberof RitualWeatherResponseDataCurrent
   */
  temperature: number
  /**
   *
   * @type {RitualWeatherResponseDataCurrentConditionEnum}
   * @memberof RitualWeatherResponseDataCurrent
   */
  condition: RitualWeatherResponseDataCurrentConditionEnum
}

/**
 * @export
 */
export const RitualWeatherResponseDataCurrentConditionEnum = {
  clear: 'clear',
  partly_cloudy: 'partly_cloudy',
  cloudy: 'cloudy',
  fog: 'fog',
  drizzle: 'drizzle',
  rain: 'rain',
  sleet: 'sleet',
  snow: 'snow',
  thunderstorm: 'thunderstorm',
  wind: 'wind',
  unknown: 'unknown',
} as const
export type RitualWeatherResponseDataCurrentConditionEnum =
  (typeof RitualWeatherResponseDataCurrentConditionEnum)[keyof typeof RitualWeatherResponseDataCurrentConditionEnum]

/**
 *
 * @export
 * @interface SavedLocation
 */
export interface SavedLocation {
  /**
   *
   * @type {string}
   * @memberof SavedLocation
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof SavedLocation
   */
  label: string
  /**
   *
   * @type {string}
   * @memberof SavedLocation
   */
  locationKey: string
  /**
   *
   * @type {number}
   * @memberof SavedLocation
   */
  latitude: number
  /**
   *
   * @type {number}
   * @memberof SavedLocation
   */
  longitude: number
  /**
   *
   * @type {string}
   * @memberof SavedLocation
   */
  timezone: string
  /**
   *
   * @type {string}
   * @memberof SavedLocation
   */
  city: string | null
  /**
   *
   * @type {string}
   * @memberof SavedLocation
   */
  region: string | null
  /**
   *
   * @type {string}
   * @memberof SavedLocation
   */
  country: string | null
  /**
   *
   * @type {boolean}
   * @memberof SavedLocation
   */
  isPrimary: boolean
  /**
   *
   * @type {number}
   * @memberof SavedLocation
   */
  sortOrder: number
  /**
   *
   * @type {string}
   * @memberof SavedLocation
   */
  createdAt: string
  /**
   *
   * @type {string}
   * @memberof SavedLocation
   */
  updatedAt: string
}
/**
 *
 * @export
 * @interface SavedLocationIdPathParams
 */
export interface SavedLocationIdPathParams {
  /**
   * Saved location ID.
   * @type {string}
   * @memberof SavedLocationIdPathParams
   */
  locationId: string
}
/**
 *
 * @export
 * @interface SavedLookBadRequestError
 */
export interface SavedLookBadRequestError {
  /**
   *
   * @type {SavedLookBadRequestErrorStatusCodeEnum}
   * @memberof SavedLookBadRequestError
   */
  statusCode: SavedLookBadRequestErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof SavedLookBadRequestError
   */
  message: string
  /**
   *
   * @type {SavedLookBadRequestErrorErrorEnum}
   * @memberof SavedLookBadRequestError
   */
  error: SavedLookBadRequestErrorErrorEnum
}

/**
 * @export
 */
export const SavedLookBadRequestErrorStatusCodeEnum = {
  NUMBER_400: 400,
} as const
export type SavedLookBadRequestErrorStatusCodeEnum =
  (typeof SavedLookBadRequestErrorStatusCodeEnum)[keyof typeof SavedLookBadRequestErrorStatusCodeEnum]

/**
 * @export
 */
export const SavedLookBadRequestErrorErrorEnum = {
  Bad_Request: 'Bad Request',
} as const
export type SavedLookBadRequestErrorErrorEnum =
  (typeof SavedLookBadRequestErrorErrorEnum)[keyof typeof SavedLookBadRequestErrorErrorEnum]

/**
 *
 * @export
 * @interface SavedLookConflictError
 */
export interface SavedLookConflictError {
  /**
   *
   * @type {SavedLookConflictErrorStatusCodeEnum}
   * @memberof SavedLookConflictError
   */
  statusCode: SavedLookConflictErrorStatusCodeEnum
  /**
   *
   * @type {SavedLookConflictErrorMessageEnum}
   * @memberof SavedLookConflictError
   */
  message: SavedLookConflictErrorMessageEnum
  /**
   *
   * @type {SavedLookConflictErrorErrorEnum}
   * @memberof SavedLookConflictError
   */
  error: SavedLookConflictErrorErrorEnum
}

/**
 * @export
 */
export const SavedLookConflictErrorStatusCodeEnum = {
  NUMBER_409: 409,
} as const
export type SavedLookConflictErrorStatusCodeEnum =
  (typeof SavedLookConflictErrorStatusCodeEnum)[keyof typeof SavedLookConflictErrorStatusCodeEnum]

/**
 * @export
 */
export const SavedLookConflictErrorMessageEnum = {
  IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD:
    'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD',
  SAVED_LOOK_ALREADY_REMOVED: 'SAVED_LOOK_ALREADY_REMOVED',
} as const
export type SavedLookConflictErrorMessageEnum =
  (typeof SavedLookConflictErrorMessageEnum)[keyof typeof SavedLookConflictErrorMessageEnum]

/**
 * @export
 */
export const SavedLookConflictErrorErrorEnum = {
  Conflict: 'Conflict',
} as const
export type SavedLookConflictErrorErrorEnum =
  (typeof SavedLookConflictErrorErrorEnum)[keyof typeof SavedLookConflictErrorErrorEnum]

/**
 *
 * @export
 * @interface SavedLookListResponse
 */
export interface SavedLookListResponse {
  /**
   *
   * @type {Array<SavedLookResponseData>}
   * @memberof SavedLookListResponse
   */
  data: Array<SavedLookResponseData>
  /**
   *
   * @type {number}
   * @memberof SavedLookListResponse
   */
  total: number
  /**
   *
   * @type {number}
   * @memberof SavedLookListResponse
   */
  limit: number
  /**
   *
   * @type {number}
   * @memberof SavedLookListResponse
   */
  offset: number
}
/**
 *
 * @export
 * @interface SavedLookNotFoundError
 */
export interface SavedLookNotFoundError {
  /**
   *
   * @type {SavedLookNotFoundErrorStatusCodeEnum}
   * @memberof SavedLookNotFoundError
   */
  statusCode: SavedLookNotFoundErrorStatusCodeEnum
  /**
   *
   * @type {SavedLookNotFoundErrorMessageEnum}
   * @memberof SavedLookNotFoundError
   */
  message: SavedLookNotFoundErrorMessageEnum
  /**
   *
   * @type {SavedLookNotFoundErrorErrorEnum}
   * @memberof SavedLookNotFoundError
   */
  error: SavedLookNotFoundErrorErrorEnum
}

/**
 * @export
 */
export const SavedLookNotFoundErrorStatusCodeEnum = {
  NUMBER_404: 404,
} as const
export type SavedLookNotFoundErrorStatusCodeEnum =
  (typeof SavedLookNotFoundErrorStatusCodeEnum)[keyof typeof SavedLookNotFoundErrorStatusCodeEnum]

/**
 * @export
 */
export const SavedLookNotFoundErrorMessageEnum = {
  SAVED_LOOK_NOT_FOUND: 'SAVED_LOOK_NOT_FOUND',
  GARMENT_NOT_FOUND: 'GARMENT_NOT_FOUND',
} as const
export type SavedLookNotFoundErrorMessageEnum =
  (typeof SavedLookNotFoundErrorMessageEnum)[keyof typeof SavedLookNotFoundErrorMessageEnum]

/**
 * @export
 */
export const SavedLookNotFoundErrorErrorEnum = {
  Not_Found: 'Not Found',
} as const
export type SavedLookNotFoundErrorErrorEnum =
  (typeof SavedLookNotFoundErrorErrorEnum)[keyof typeof SavedLookNotFoundErrorErrorEnum]

/**
 *
 * @export
 * @interface SavedLookPreconditionFailedError
 */
export interface SavedLookPreconditionFailedError {
  /**
   *
   * @type {SavedLookPreconditionFailedErrorStatusCodeEnum}
   * @memberof SavedLookPreconditionFailedError
   */
  statusCode: SavedLookPreconditionFailedErrorStatusCodeEnum
  /**
   *
   * @type {SavedLookPreconditionFailedErrorMessageEnum}
   * @memberof SavedLookPreconditionFailedError
   */
  message: SavedLookPreconditionFailedErrorMessageEnum
  /**
   *
   * @type {SavedLookPreconditionFailedErrorErrorEnum}
   * @memberof SavedLookPreconditionFailedError
   */
  error: SavedLookPreconditionFailedErrorErrorEnum
}

/**
 * @export
 */
export const SavedLookPreconditionFailedErrorStatusCodeEnum = {
  NUMBER_412: 412,
} as const
export type SavedLookPreconditionFailedErrorStatusCodeEnum =
  (typeof SavedLookPreconditionFailedErrorStatusCodeEnum)[keyof typeof SavedLookPreconditionFailedErrorStatusCodeEnum]

/**
 * @export
 */
export const SavedLookPreconditionFailedErrorMessageEnum = {
  SAVED_LOOK_REVISION_MISMATCH: 'SAVED_LOOK_REVISION_MISMATCH',
} as const
export type SavedLookPreconditionFailedErrorMessageEnum =
  (typeof SavedLookPreconditionFailedErrorMessageEnum)[keyof typeof SavedLookPreconditionFailedErrorMessageEnum]

/**
 * @export
 */
export const SavedLookPreconditionFailedErrorErrorEnum = {
  Precondition_Failed: 'Precondition Failed',
} as const
export type SavedLookPreconditionFailedErrorErrorEnum =
  (typeof SavedLookPreconditionFailedErrorErrorEnum)[keyof typeof SavedLookPreconditionFailedErrorErrorEnum]

/**
 *
 * @export
 * @interface SavedLookPreconditionRequiredError
 */
export interface SavedLookPreconditionRequiredError {
  /**
   *
   * @type {SavedLookPreconditionRequiredErrorStatusCodeEnum}
   * @memberof SavedLookPreconditionRequiredError
   */
  statusCode: SavedLookPreconditionRequiredErrorStatusCodeEnum
  /**
   *
   * @type {SavedLookPreconditionRequiredErrorMessageEnum}
   * @memberof SavedLookPreconditionRequiredError
   */
  message: SavedLookPreconditionRequiredErrorMessageEnum
  /**
   *
   * @type {SavedLookPreconditionRequiredErrorErrorEnum}
   * @memberof SavedLookPreconditionRequiredError
   */
  error: SavedLookPreconditionRequiredErrorErrorEnum
}

/**
 * @export
 */
export const SavedLookPreconditionRequiredErrorStatusCodeEnum = {
  NUMBER_428: 428,
} as const
export type SavedLookPreconditionRequiredErrorStatusCodeEnum =
  (typeof SavedLookPreconditionRequiredErrorStatusCodeEnum)[keyof typeof SavedLookPreconditionRequiredErrorStatusCodeEnum]

/**
 * @export
 */
export const SavedLookPreconditionRequiredErrorMessageEnum = {
  PRECONDITION_REQUIRED: 'PRECONDITION_REQUIRED',
} as const
export type SavedLookPreconditionRequiredErrorMessageEnum =
  (typeof SavedLookPreconditionRequiredErrorMessageEnum)[keyof typeof SavedLookPreconditionRequiredErrorMessageEnum]

/**
 * @export
 */
export const SavedLookPreconditionRequiredErrorErrorEnum = {
  Precondition_Required: 'Precondition Required',
} as const
export type SavedLookPreconditionRequiredErrorErrorEnum =
  (typeof SavedLookPreconditionRequiredErrorErrorEnum)[keyof typeof SavedLookPreconditionRequiredErrorErrorEnum]

/**
 *
 * @export
 * @interface SavedLookResponse
 */
export interface SavedLookResponse {
  /**
   *
   * @type {SavedLookResponseData}
   * @memberof SavedLookResponse
   */
  data: SavedLookResponseData
}
/**
 *
 * @export
 * @interface SavedLookResponseData
 */
export interface SavedLookResponseData {
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseData
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseData
   */
  ownerUserId: string
  /**
   *
   * @type {SavedLookResponseDataSourceEnum}
   * @memberof SavedLookResponseData
   */
  source: SavedLookResponseDataSourceEnum
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseData
   */
  lookId: string
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseData
   */
  weather: string
  /**
   * Present on Today snapshots, which use the home_sample response source for compatibility.
   * @type {string}
   * @memberof SavedLookResponseData
   */
  wornOn?: string
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseData
   */
  title: string | null
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseData
   */
  anchorGarmentId: string | null
  /**
   *
   * @type {CreateSavedLookInputAnchorSnapshot}
   * @memberof SavedLookResponseData
   */
  anchorSnapshot: CreateSavedLookInputAnchorSnapshot | null
  /**
   *
   * @type {Array<SavedLookResponseDataCompositionInner>}
   * @memberof SavedLookResponseData
   */
  composition: Array<SavedLookResponseDataCompositionInner>
  /**
   *
   * @type {SavedLookResponseDataSwaps}
   * @memberof SavedLookResponseData
   */
  swaps: SavedLookResponseDataSwaps
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseData
   */
  collection: string | null
  /**
   *
   * @type {CreateSavedLookInputComfort}
   * @memberof SavedLookResponseData
   */
  comfort: CreateSavedLookInputComfort | null
  /**
   *
   * @type {SavedLookResponseDataAvailabilityStatusEnum}
   * @memberof SavedLookResponseData
   */
  availabilityStatus: SavedLookResponseDataAvailabilityStatusEnum
  /**
   *
   * @type {Array<string>}
   * @memberof SavedLookResponseData
   */
  missingGarmentIds: Array<string>
  /**
   *
   * @type {Array<SavedLookResponseDataNeedsReviewReasonsEnum>}
   * @memberof SavedLookResponseData
   */
  needsReviewReasons: Array<SavedLookResponseDataNeedsReviewReasonsEnum>
  /**
   *
   * @type {number}
   * @memberof SavedLookResponseData
   */
  revision: number
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseData
   */
  createdAt: string
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseData
   */
  updatedAt: string
}

/**
 * @export
 */
export const SavedLookResponseDataSourceEnum = {
  style_piece: 'style_piece',
  home_sample: 'home_sample',
} as const
export type SavedLookResponseDataSourceEnum =
  (typeof SavedLookResponseDataSourceEnum)[keyof typeof SavedLookResponseDataSourceEnum]

/**
 * @export
 */
export const SavedLookResponseDataAvailabilityStatusEnum = {
  ready: 'ready',
  missing_garment: 'missing_garment',
  needs_review: 'needs_review',
} as const
export type SavedLookResponseDataAvailabilityStatusEnum =
  (typeof SavedLookResponseDataAvailabilityStatusEnum)[keyof typeof SavedLookResponseDataAvailabilityStatusEnum]

/**
 * @export
 */
export const SavedLookResponseDataNeedsReviewReasonsEnum = {
  category_changed: 'category_changed',
  comfort_range_changed: 'comfort_range_changed',
} as const
export type SavedLookResponseDataNeedsReviewReasonsEnum =
  (typeof SavedLookResponseDataNeedsReviewReasonsEnum)[keyof typeof SavedLookResponseDataNeedsReviewReasonsEnum]

/**
 *
 * @export
 * @interface SavedLookResponseDataCompositionInner
 */
export interface SavedLookResponseDataCompositionInner {
  /**
   *
   * @type {number}
   * @memberof SavedLookResponseDataCompositionInner
   */
  slotIndex: number
  /**
   *
   * @type {SavedLookResponseDataCompositionInnerCategoryEnum}
   * @memberof SavedLookResponseDataCompositionInner
   */
  category: SavedLookResponseDataCompositionInnerCategoryEnum
  /**
   *
   * @type {SavedLookResponseDataCompositionInnerKindEnum}
   * @memberof SavedLookResponseDataCompositionInner
   */
  kind: SavedLookResponseDataCompositionInnerKindEnum
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseDataCompositionInner
   */
  itemId: string
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseDataCompositionInner
   */
  label: string | null
  /**
   *
   * @type {boolean}
   * @memberof SavedLookResponseDataCompositionInner
   */
  missing: boolean
  /**
   *
   * @type {CreateGarmentItemResponseDataImageAccess}
   * @memberof SavedLookResponseDataCompositionInner
   */
  imageAccess: CreateGarmentItemResponseDataImageAccess | null
}

/**
 * @export
 */
export const SavedLookResponseDataCompositionInnerCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type SavedLookResponseDataCompositionInnerCategoryEnum =
  (typeof SavedLookResponseDataCompositionInnerCategoryEnum)[keyof typeof SavedLookResponseDataCompositionInnerCategoryEnum]

/**
 * @export
 */
export const SavedLookResponseDataCompositionInnerKindEnum = {
  garment: 'garment',
  catalog: 'catalog',
} as const
export type SavedLookResponseDataCompositionInnerKindEnum =
  (typeof SavedLookResponseDataCompositionInnerKindEnum)[keyof typeof SavedLookResponseDataCompositionInnerKindEnum]

/**
 *
 * @export
 * @interface SavedLookResponseDataSwaps
 */
export interface SavedLookResponseDataSwaps {
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseDataSwaps
   */
  top?: string
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseDataSwaps
   */
  bottom?: string
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseDataSwaps
   */
  outerwear?: string
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseDataSwaps
   */
  dress?: string
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseDataSwaps
   */
  shoes?: string
  /**
   *
   * @type {string}
   * @memberof SavedLookResponseDataSwaps
   */
  accessory?: string
}
/**
 *
 * @export
 * @interface SavedLookWearSelection
 */
export interface SavedLookWearSelection {
  /**
   *
   * @type {SavedLookWearSelectionKindEnum}
   * @memberof SavedLookWearSelection
   */
  kind: SavedLookWearSelectionKindEnum
  /**
   *
   * @type {string}
   * @memberof SavedLookWearSelection
   */
  savedLookId: string
}

/**
 * @export
 */
export const SavedLookWearSelectionKindEnum = {
  saved_look: 'saved-look',
} as const
export type SavedLookWearSelectionKindEnum =
  (typeof SavedLookWearSelectionKindEnum)[keyof typeof SavedLookWearSelectionKindEnum]

/**
 *
 * @export
 */
export const ScenarioName = {
  morning: 'morning',
  midday: 'midday',
  evening: 'evening',
} as const
export type ScenarioName = (typeof ScenarioName)[keyof typeof ScenarioName]

/**
 *
 * @export
 * @interface ScenarioOutfit
 */
export interface ScenarioOutfit {
  /**
   * Unique identifier for the recommendation card.
   * @type {string}
   * @memberof ScenarioOutfit
   */
  id: string
  /**
   * The daily scenario: morning, midday, or evening.
   * @type {ScenarioOutfitScenarioEnum}
   * @memberof ScenarioOutfit
   */
  scenario: ScenarioOutfitScenarioEnum
  /**
   * The custom or fallback garment identifiers suggested.
   * @type {Array<string>}
   * @memberof ScenarioOutfit
   */
  garmentIds: Array<string>
  /**
   * Category for every real garment id in garmentIds. A starter-wardrobe placeholder id has no entry here.
   * @type {Array<ScenarioOutfitDisplayGarmentsInner>}
   * @memberof ScenarioOutfit
   */
  displayGarments?: Array<ScenarioOutfitDisplayGarmentsInner>
  /**
   * Reasoning badges justifying the garments chosen.
   * @type {Array<ScenarioOutfitReasoningBadgesInner>}
   * @memberof ScenarioOutfit
   */
  reasoningBadges: Array<ScenarioOutfitReasoningBadgesInner>
  /**
   * Explanation string based on weather and comfort thresholds.
   * @type {string}
   * @memberof ScenarioOutfit
   */
  comfortNotes: string
  /**
   * False when the requesting member receives a catalog projection of a private recommendation.
   * @type {boolean}
   * @memberof ScenarioOutfit
   */
  recommendationActionsAvailable?: boolean
  /**
   * Optional capsule ID if recommendation came from an outfit capsule.
   * @type {string}
   * @memberof ScenarioOutfit
   */
  capsuleId?: string | null
  /**
   * Optional capsule name if recommendation came from an outfit capsule.
   * @type {string}
   * @memberof ScenarioOutfit
   */
  capsuleName?: string | null
  /**
   * Optional list of garment IDs auto-filled into a partial capsule.
   * @type {Array<string>}
   * @memberof ScenarioOutfit
   */
  autoFilledGarmentIds?: Array<string>
  /**
   *
   * @type {ScenarioOutfitShopThisLook}
   * @memberof ScenarioOutfit
   */
  shopThisLook: ScenarioOutfitShopThisLook | null
}

/**
 * @export
 */
export const ScenarioOutfitScenarioEnum = {
  morning: 'morning',
  midday: 'midday',
  evening: 'evening',
} as const
export type ScenarioOutfitScenarioEnum =
  (typeof ScenarioOutfitScenarioEnum)[keyof typeof ScenarioOutfitScenarioEnum]

/**
 *
 * @export
 * @interface ScenarioOutfitDisplayGarmentsInner
 */
export interface ScenarioOutfitDisplayGarmentsInner {
  /**
   * Matches an entry in garmentIds.
   * @type {string}
   * @memberof ScenarioOutfitDisplayGarmentsInner
   */
  id: string
  /**
   * Garment category, or null when the garment is untagged.
   * @type {ScenarioOutfitDisplayGarmentsInnerCategoryEnum}
   * @memberof ScenarioOutfitDisplayGarmentsInner
   */
  category: ScenarioOutfitDisplayGarmentsInnerCategoryEnum | null
  /**
   *
   * @type {ScenarioOutfitDisplayGarmentsInnerImageAccess}
   * @memberof ScenarioOutfitDisplayGarmentsInner
   */
  imageAccess?: ScenarioOutfitDisplayGarmentsInnerImageAccess
}

/**
 * @export
 */
export const ScenarioOutfitDisplayGarmentsInnerCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type ScenarioOutfitDisplayGarmentsInnerCategoryEnum =
  (typeof ScenarioOutfitDisplayGarmentsInnerCategoryEnum)[keyof typeof ScenarioOutfitDisplayGarmentsInnerCategoryEnum]

/**
 * Ephemeral photo access scoped to the requesting wardrobe owner.
 * @export
 * @interface ScenarioOutfitDisplayGarmentsInnerImageAccess
 */
export interface ScenarioOutfitDisplayGarmentsInnerImageAccess {
  /**
   *
   * @type {string}
   * @memberof ScenarioOutfitDisplayGarmentsInnerImageAccess
   */
  url: string
  /**
   *
   * @type {string}
   * @memberof ScenarioOutfitDisplayGarmentsInnerImageAccess
   */
  expiresAt: string
  /**
   * Capture recorded background cleanup. Returned only to clients opting in to outfit figure media.
   * @type {ScenarioOutfitDisplayGarmentsInnerImageAccessCutoutEnum}
   * @memberof ScenarioOutfitDisplayGarmentsInnerImageAccess
   */
  cutout?: ScenarioOutfitDisplayGarmentsInnerImageAccessCutoutEnum
}

/**
 * @export
 */
export const ScenarioOutfitDisplayGarmentsInnerImageAccessCutoutEnum = {
  true: true,
} as const
export type ScenarioOutfitDisplayGarmentsInnerImageAccessCutoutEnum =
  (typeof ScenarioOutfitDisplayGarmentsInnerImageAccessCutoutEnum)[keyof typeof ScenarioOutfitDisplayGarmentsInnerImageAccessCutoutEnum]

/**
 *
 * @export
 * @interface ScenarioOutfitReasoningBadgesInner
 */
export interface ScenarioOutfitReasoningBadgesInner {
  /**
   * Unique key for the badge.
   * @type {string}
   * @memberof ScenarioOutfitReasoningBadgesInner
   */
  key: string
  /**
   * Localized default label for the badge.
   * @type {string}
   * @memberof ScenarioOutfitReasoningBadgesInner
   */
  label: string
  /**
   * Explanatory bullet points explaining why the badge triggered.
   * @type {Array<string>}
   * @memberof ScenarioOutfitReasoningBadgesInner
   */
  bullets: Array<string>
}
/**
 * Always present. null means the acting user is not eligible for an affiliate CTA on this card, for any reason: the feature flag is off, the user opted out, or no active in-window offer matched a slot. Never populated from a cached payload.
 * @export
 * @interface ScenarioOutfitShopThisLook
 */
export interface ScenarioOutfitShopThisLook {
  /**
   * CommercePartner.slug. Stable, safe to log.
   * @type {string}
   * @memberof ScenarioOutfitShopThisLook
   */
  partnerId: string
  /**
   * Rendered next to the CTA.
   * @type {string}
   * @memberof ScenarioOutfitShopThisLook
   */
  partnerDisplayName: string
  /**
   * Pass back to POST /api/v1/commerce/affiliate/clicks.
   * @type {string}
   * @memberof ScenarioOutfitShopThisLook
   */
  offerId: string
  /**
   * Partner-authored, already localized by the catalog row.
   * @type {string}
   * @memberof ScenarioOutfitShopThisLook
   */
  offerTitle: string
  /**
   * The outfit slot this offer matched.
   * @type {ScenarioOutfitShopThisLookGarmentCategoryEnum}
   * @memberof ScenarioOutfitShopThisLook
   */
  garmentCategory: ScenarioOutfitShopThisLookGarmentCategoryEnum
}

/**
 * @export
 */
export const ScenarioOutfitShopThisLookGarmentCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type ScenarioOutfitShopThisLookGarmentCategoryEnum =
  (typeof ScenarioOutfitShopThisLookGarmentCategoryEnum)[keyof typeof ScenarioOutfitShopThisLookGarmentCategoryEnum]

/**
 *
 * @export
 * @interface ServiceUnavailableHttpError
 */
export interface ServiceUnavailableHttpError {
  /**
   *
   * @type {ServiceUnavailableHttpErrorStatusCodeEnum}
   * @memberof ServiceUnavailableHttpError
   */
  statusCode: ServiceUnavailableHttpErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof ServiceUnavailableHttpError
   */
  message: string
  /**
   *
   * @type {ServiceUnavailableHttpErrorErrorEnum}
   * @memberof ServiceUnavailableHttpError
   */
  error: ServiceUnavailableHttpErrorErrorEnum
}

/**
 * @export
 */
export const ServiceUnavailableHttpErrorStatusCodeEnum = {
  NUMBER_503: 503,
} as const
export type ServiceUnavailableHttpErrorStatusCodeEnum =
  (typeof ServiceUnavailableHttpErrorStatusCodeEnum)[keyof typeof ServiceUnavailableHttpErrorStatusCodeEnum]

/**
 * @export
 */
export const ServiceUnavailableHttpErrorErrorEnum = {
  Service_Unavailable: 'Service Unavailable',
} as const
export type ServiceUnavailableHttpErrorErrorEnum =
  (typeof ServiceUnavailableHttpErrorErrorEnum)[keyof typeof ServiceUnavailableHttpErrorErrorEnum]

/**
 *
 * @export
 * @interface SetCommunityReactionInput
 */
export interface SetCommunityReactionInput {
  /**
   *
   * @type {SetCommunityReactionInputSelectionEnum}
   * @memberof SetCommunityReactionInput
   */
  selection: SetCommunityReactionInputSelectionEnum | null
  /**
   *
   * @type {string}
   * @memberof SetCommunityReactionInput
   */
  mutationId: string
  /**
   *
   * @type {number}
   * @memberof SetCommunityReactionInput
   */
  baseRevision: number
}

/**
 * @export
 */
export const SetCommunityReactionInputSelectionEnum = {
  applause: 'applause',
  love: 'love',
  inspiration: 'inspiration',
} as const
export type SetCommunityReactionInputSelectionEnum =
  (typeof SetCommunityReactionInputSelectionEnum)[keyof typeof SetCommunityReactionInputSelectionEnum]

/**
 *
 * @export
 * @interface SetPaletteConsentInput
 */
export interface SetPaletteConsentInput {
  /**
   * true grants consent; false revokes it and erases the palette.
   * @type {boolean}
   * @memberof SetPaletteConsentInput
   */
  granted: boolean
}
/**
 *
 * @export
 * @interface SetPaletteConsentResponse
 */
export interface SetPaletteConsentResponse {
  /**
   *
   * @type {PaletteAdvisorProfileResponseData}
   * @memberof SetPaletteConsentResponse
   */
  data: PaletteAdvisorProfileResponseData
}
/**
 *
 * @export
 * @interface SetPrimarySavedLocationResponse
 */
export interface SetPrimarySavedLocationResponse {
  /**
   *
   * @type {ListSavedLocationsResponseDataInner}
   * @memberof SetPrimarySavedLocationResponse
   */
  data: ListSavedLocationsResponseDataInner
}
/**
 *
 * @export
 * @interface ShareCardCapabilitiesResponse
 */
export interface ShareCardCapabilitiesResponse {
  /**
   *
   * @type {ShareCardCapabilitiesResponseData}
   * @memberof ShareCardCapabilitiesResponse
   */
  data: ShareCardCapabilitiesResponseData
}
/**
 *
 * @export
 * @interface ShareCardCapabilitiesResponseData
 */
export interface ShareCardCapabilitiesResponseData {
  /**
   *
   * @type {boolean}
   * @memberof ShareCardCapabilitiesResponseData
   */
  nativeShare: boolean
}
/**
 *
 * @export
 * @interface ShopThisLook
 */
export interface ShopThisLook {
  /**
   * CommercePartner.slug. Stable, safe to log.
   * @type {string}
   * @memberof ShopThisLook
   */
  partnerId: string
  /**
   * Rendered next to the CTA.
   * @type {string}
   * @memberof ShopThisLook
   */
  partnerDisplayName: string
  /**
   * Pass back to POST /api/v1/commerce/affiliate/clicks.
   * @type {string}
   * @memberof ShopThisLook
   */
  offerId: string
  /**
   * Partner-authored, already localized by the catalog row.
   * @type {string}
   * @memberof ShopThisLook
   */
  offerTitle: string
  /**
   * The outfit slot this offer matched.
   * @type {ShopThisLookGarmentCategoryEnum}
   * @memberof ShopThisLook
   */
  garmentCategory: ShopThisLookGarmentCategoryEnum
}

/**
 * @export
 */
export const ShopThisLookGarmentCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type ShopThisLookGarmentCategoryEnum =
  (typeof ShopThisLookGarmentCategoryEnum)[keyof typeof ShopThisLookGarmentCategoryEnum]

/**
 * @type SignupResponse
 * guardianConsentRequired is a function of accountStatus, never independent of it, so each variant fixes both together. Treat accountStatus as the source of truth; a response where the two disagree is unrepresentable.
 * @export
 */
export type SignupResponse = SignupResponseOneOf | SignupResponseOneOf1
/**
 *
 * @export
 * @interface SignupResponseOneOf
 */
export interface SignupResponseOneOf {
  /**
   *
   * @type {string}
   * @memberof SignupResponseOneOf
   */
  userId: string
  /**
   *
   * @type {number}
   * @memberof SignupResponseOneOf
   */
  age: number
  /**
   *
   * @type {SignupResponseOneOfAccountStatusEnum}
   * @memberof SignupResponseOneOf
   */
  accountStatus: SignupResponseOneOfAccountStatusEnum
  /**
   *
   * @type {SignupResponseOneOfGuardianConsentRequiredEnum}
   * @memberof SignupResponseOneOf
   */
  guardianConsentRequired: SignupResponseOneOfGuardianConsentRequiredEnum
}

/**
 * @export
 */
export const SignupResponseOneOfAccountStatusEnum = {
  active: 'active',
} as const
export type SignupResponseOneOfAccountStatusEnum =
  (typeof SignupResponseOneOfAccountStatusEnum)[keyof typeof SignupResponseOneOfAccountStatusEnum]

/**
 * @export
 */
export const SignupResponseOneOfGuardianConsentRequiredEnum = {
  false: false,
} as const
export type SignupResponseOneOfGuardianConsentRequiredEnum =
  (typeof SignupResponseOneOfGuardianConsentRequiredEnum)[keyof typeof SignupResponseOneOfGuardianConsentRequiredEnum]

/**
 *
 * @export
 * @interface SignupResponseOneOf1
 */
export interface SignupResponseOneOf1 {
  /**
   *
   * @type {string}
   * @memberof SignupResponseOneOf1
   */
  userId: string
  /**
   *
   * @type {number}
   * @memberof SignupResponseOneOf1
   */
  age: number
  /**
   *
   * @type {SignupResponseOneOf1AccountStatusEnum}
   * @memberof SignupResponseOneOf1
   */
  accountStatus: SignupResponseOneOf1AccountStatusEnum
  /**
   *
   * @type {SignupResponseOneOf1GuardianConsentRequiredEnum}
   * @memberof SignupResponseOneOf1
   */
  guardianConsentRequired: SignupResponseOneOf1GuardianConsentRequiredEnum
}

/**
 * @export
 */
export const SignupResponseOneOf1AccountStatusEnum = {
  pending_guardian_consent: 'pending_guardian_consent',
} as const
export type SignupResponseOneOf1AccountStatusEnum =
  (typeof SignupResponseOneOf1AccountStatusEnum)[keyof typeof SignupResponseOneOf1AccountStatusEnum]

/**
 * @export
 */
export const SignupResponseOneOf1GuardianConsentRequiredEnum = {
  true: true,
} as const
export type SignupResponseOneOf1GuardianConsentRequiredEnum =
  (typeof SignupResponseOneOf1GuardianConsentRequiredEnum)[keyof typeof SignupResponseOneOf1GuardianConsentRequiredEnum]

/**
 *
 * @export
 * @interface SilhouetteBadRequestError
 */
export interface SilhouetteBadRequestError {
  /**
   *
   * @type {SilhouetteBadRequestErrorStatusCodeEnum}
   * @memberof SilhouetteBadRequestError
   */
  statusCode: SilhouetteBadRequestErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof SilhouetteBadRequestError
   */
  message: string
  /**
   *
   * @type {SilhouetteBadRequestErrorErrorEnum}
   * @memberof SilhouetteBadRequestError
   */
  error: SilhouetteBadRequestErrorErrorEnum
}

/**
 * @export
 */
export const SilhouetteBadRequestErrorStatusCodeEnum = {
  NUMBER_400: 400,
} as const
export type SilhouetteBadRequestErrorStatusCodeEnum =
  (typeof SilhouetteBadRequestErrorStatusCodeEnum)[keyof typeof SilhouetteBadRequestErrorStatusCodeEnum]

/**
 * @export
 */
export const SilhouetteBadRequestErrorErrorEnum = {
  Bad_Request: 'Bad Request',
} as const
export type SilhouetteBadRequestErrorErrorEnum =
  (typeof SilhouetteBadRequestErrorErrorEnum)[keyof typeof SilhouetteBadRequestErrorErrorEnum]

/**
 *
 * @export
 * @interface SilhouetteCommitConflictError
 */
export interface SilhouetteCommitConflictError {
  /**
   *
   * @type {SilhouetteCommitConflictErrorStatusCodeEnum}
   * @memberof SilhouetteCommitConflictError
   */
  statusCode: SilhouetteCommitConflictErrorStatusCodeEnum
  /**
   *
   * @type {SilhouetteCommitConflictErrorMessageEnum}
   * @memberof SilhouetteCommitConflictError
   */
  message: SilhouetteCommitConflictErrorMessageEnum
  /**
   *
   * @type {SilhouetteCommitConflictErrorErrorEnum}
   * @memberof SilhouetteCommitConflictError
   */
  error: SilhouetteCommitConflictErrorErrorEnum
}

/**
 * @export
 */
export const SilhouetteCommitConflictErrorStatusCodeEnum = {
  NUMBER_409: 409,
} as const
export type SilhouetteCommitConflictErrorStatusCodeEnum =
  (typeof SilhouetteCommitConflictErrorStatusCodeEnum)[keyof typeof SilhouetteCommitConflictErrorStatusCodeEnum]

/**
 * @export
 */
export const SilhouetteCommitConflictErrorMessageEnum = {
  CONFIRM_BASEWEAR_GUIDANCE_REQUIRED: 'CONFIRM_BASEWEAR_GUIDANCE_REQUIRED',
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
  UPLOAD_ALREADY_CLAIMED: 'UPLOAD_ALREADY_CLAIMED',
  UPLOAD_BYTES_MISSING: 'UPLOAD_BYTES_MISSING',
  UPLOAD_SESSION_EXPIRED: 'UPLOAD_SESSION_EXPIRED',
  UPLOAD_IN_PROGRESS: 'UPLOAD_IN_PROGRESS',
} as const
export type SilhouetteCommitConflictErrorMessageEnum =
  (typeof SilhouetteCommitConflictErrorMessageEnum)[keyof typeof SilhouetteCommitConflictErrorMessageEnum]

/**
 * @export
 */
export const SilhouetteCommitConflictErrorErrorEnum = {
  Conflict: 'Conflict',
} as const
export type SilhouetteCommitConflictErrorErrorEnum =
  (typeof SilhouetteCommitConflictErrorErrorEnum)[keyof typeof SilhouetteCommitConflictErrorErrorEnum]

/**
 *
 * @export
 * @interface SilhouetteConflictError
 */
export interface SilhouetteConflictError {
  /**
   *
   * @type {SilhouetteConflictErrorStatusCodeEnum}
   * @memberof SilhouetteConflictError
   */
  statusCode: SilhouetteConflictErrorStatusCodeEnum
  /**
   *
   * @type {SilhouetteConflictErrorMessageEnum}
   * @memberof SilhouetteConflictError
   */
  message: SilhouetteConflictErrorMessageEnum
  /**
   *
   * @type {SilhouetteConflictErrorErrorEnum}
   * @memberof SilhouetteConflictError
   */
  error: SilhouetteConflictErrorErrorEnum
}

/**
 * @export
 */
export const SilhouetteConflictErrorStatusCodeEnum = {
  NUMBER_409: 409,
} as const
export type SilhouetteConflictErrorStatusCodeEnum =
  (typeof SilhouetteConflictErrorStatusCodeEnum)[keyof typeof SilhouetteConflictErrorStatusCodeEnum]

/**
 * @export
 */
export const SilhouetteConflictErrorMessageEnum = {
  CONFIRM_BASEWEAR_GUIDANCE_REQUIRED: 'CONFIRM_BASEWEAR_GUIDANCE_REQUIRED',
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
  UPLOAD_SESSION_EXPIRED: 'UPLOAD_SESSION_EXPIRED',
  UPLOAD_BYTES_PRESENT: 'UPLOAD_BYTES_PRESENT',
} as const
export type SilhouetteConflictErrorMessageEnum =
  (typeof SilhouetteConflictErrorMessageEnum)[keyof typeof SilhouetteConflictErrorMessageEnum]

/**
 * @export
 */
export const SilhouetteConflictErrorErrorEnum = {
  Conflict: 'Conflict',
} as const
export type SilhouetteConflictErrorErrorEnum =
  (typeof SilhouetteConflictErrorErrorEnum)[keyof typeof SilhouetteConflictErrorErrorEnum]

/**
 *
 * @export
 * @interface SilhouetteForbiddenError
 */
export interface SilhouetteForbiddenError {
  /**
   *
   * @type {SilhouetteForbiddenErrorStatusCodeEnum}
   * @memberof SilhouetteForbiddenError
   */
  statusCode: SilhouetteForbiddenErrorStatusCodeEnum
  /**
   *
   * @type {SilhouetteForbiddenErrorMessageEnum}
   * @memberof SilhouetteForbiddenError
   */
  message: SilhouetteForbiddenErrorMessageEnum
  /**
   *
   * @type {SilhouetteForbiddenErrorErrorEnum}
   * @memberof SilhouetteForbiddenError
   */
  error: SilhouetteForbiddenErrorErrorEnum
}

/**
 * @export
 */
export const SilhouetteForbiddenErrorStatusCodeEnum = {
  NUMBER_403: 403,
} as const
export type SilhouetteForbiddenErrorStatusCodeEnum =
  (typeof SilhouetteForbiddenErrorStatusCodeEnum)[keyof typeof SilhouetteForbiddenErrorStatusCodeEnum]

/**
 * @export
 */
export const SilhouetteForbiddenErrorMessageEnum = {
  GUARDIAN_READ_ONLY: 'GUARDIAN_READ_ONLY',
  GUARDIAN_CONSENT_REQUIRED: 'GUARDIAN_CONSENT_REQUIRED',
} as const
export type SilhouetteForbiddenErrorMessageEnum =
  (typeof SilhouetteForbiddenErrorMessageEnum)[keyof typeof SilhouetteForbiddenErrorMessageEnum]

/**
 * @export
 */
export const SilhouetteForbiddenErrorErrorEnum = {
  Forbidden: 'Forbidden',
} as const
export type SilhouetteForbiddenErrorErrorEnum =
  (typeof SilhouetteForbiddenErrorErrorEnum)[keyof typeof SilhouetteForbiddenErrorErrorEnum]

/**
 *
 * @export
 * @interface SilhouetteNotFoundError
 */
export interface SilhouetteNotFoundError {
  /**
   *
   * @type {SilhouetteNotFoundErrorStatusCodeEnum}
   * @memberof SilhouetteNotFoundError
   */
  statusCode: SilhouetteNotFoundErrorStatusCodeEnum
  /**
   *
   * @type {SilhouetteNotFoundErrorMessageEnum}
   * @memberof SilhouetteNotFoundError
   */
  message: SilhouetteNotFoundErrorMessageEnum
  /**
   *
   * @type {SilhouetteNotFoundErrorErrorEnum}
   * @memberof SilhouetteNotFoundError
   */
  error: SilhouetteNotFoundErrorErrorEnum
}

/**
 * @export
 */
export const SilhouetteNotFoundErrorStatusCodeEnum = {
  NUMBER_404: 404,
} as const
export type SilhouetteNotFoundErrorStatusCodeEnum =
  (typeof SilhouetteNotFoundErrorStatusCodeEnum)[keyof typeof SilhouetteNotFoundErrorStatusCodeEnum]

/**
 * @export
 */
export const SilhouetteNotFoundErrorMessageEnum = {
  NOT_FOUND: 'NOT_FOUND',
} as const
export type SilhouetteNotFoundErrorMessageEnum =
  (typeof SilhouetteNotFoundErrorMessageEnum)[keyof typeof SilhouetteNotFoundErrorMessageEnum]

/**
 * @export
 */
export const SilhouetteNotFoundErrorErrorEnum = {
  Not_Found: 'Not Found',
} as const
export type SilhouetteNotFoundErrorErrorEnum =
  (typeof SilhouetteNotFoundErrorErrorEnum)[keyof typeof SilhouetteNotFoundErrorErrorEnum]

/**
 *
 * @export
 * @interface SilhouettePreconditionFailedError
 */
export interface SilhouettePreconditionFailedError {
  /**
   *
   * @type {SilhouettePreconditionFailedErrorStatusCodeEnum}
   * @memberof SilhouettePreconditionFailedError
   */
  statusCode: SilhouettePreconditionFailedErrorStatusCodeEnum
  /**
   *
   * @type {SilhouettePreconditionFailedErrorMessageEnum}
   * @memberof SilhouettePreconditionFailedError
   */
  message: SilhouettePreconditionFailedErrorMessageEnum
  /**
   *
   * @type {SilhouettePreconditionFailedErrorErrorEnum}
   * @memberof SilhouettePreconditionFailedError
   */
  error: SilhouettePreconditionFailedErrorErrorEnum
}

/**
 * @export
 */
export const SilhouettePreconditionFailedErrorStatusCodeEnum = {
  NUMBER_412: 412,
} as const
export type SilhouettePreconditionFailedErrorStatusCodeEnum =
  (typeof SilhouettePreconditionFailedErrorStatusCodeEnum)[keyof typeof SilhouettePreconditionFailedErrorStatusCodeEnum]

/**
 * @export
 */
export const SilhouettePreconditionFailedErrorMessageEnum = {
  SILHOUETTE_REVISION_MISMATCH: 'SILHOUETTE_REVISION_MISMATCH',
} as const
export type SilhouettePreconditionFailedErrorMessageEnum =
  (typeof SilhouettePreconditionFailedErrorMessageEnum)[keyof typeof SilhouettePreconditionFailedErrorMessageEnum]

/**
 * @export
 */
export const SilhouettePreconditionFailedErrorErrorEnum = {
  Precondition_Failed: 'Precondition Failed',
} as const
export type SilhouettePreconditionFailedErrorErrorEnum =
  (typeof SilhouettePreconditionFailedErrorErrorEnum)[keyof typeof SilhouettePreconditionFailedErrorErrorEnum]

/**
 *
 * @export
 * @interface SilhouettePreconditionRequiredError
 */
export interface SilhouettePreconditionRequiredError {
  /**
   *
   * @type {SilhouettePreconditionRequiredErrorStatusCodeEnum}
   * @memberof SilhouettePreconditionRequiredError
   */
  statusCode: SilhouettePreconditionRequiredErrorStatusCodeEnum
  /**
   *
   * @type {SilhouettePreconditionRequiredErrorMessageEnum}
   * @memberof SilhouettePreconditionRequiredError
   */
  message: SilhouettePreconditionRequiredErrorMessageEnum
  /**
   *
   * @type {SilhouettePreconditionRequiredErrorErrorEnum}
   * @memberof SilhouettePreconditionRequiredError
   */
  error?: SilhouettePreconditionRequiredErrorErrorEnum
}

/**
 * @export
 */
export const SilhouettePreconditionRequiredErrorStatusCodeEnum = {
  NUMBER_428: 428,
} as const
export type SilhouettePreconditionRequiredErrorStatusCodeEnum =
  (typeof SilhouettePreconditionRequiredErrorStatusCodeEnum)[keyof typeof SilhouettePreconditionRequiredErrorStatusCodeEnum]

/**
 * @export
 */
export const SilhouettePreconditionRequiredErrorMessageEnum = {
  PRECONDITION_REQUIRED: 'PRECONDITION_REQUIRED',
} as const
export type SilhouettePreconditionRequiredErrorMessageEnum =
  (typeof SilhouettePreconditionRequiredErrorMessageEnum)[keyof typeof SilhouettePreconditionRequiredErrorMessageEnum]

/**
 * @export
 */
export const SilhouettePreconditionRequiredErrorErrorEnum = {
  Precondition_Required: 'Precondition Required',
} as const
export type SilhouettePreconditionRequiredErrorErrorEnum =
  (typeof SilhouettePreconditionRequiredErrorErrorEnum)[keyof typeof SilhouettePreconditionRequiredErrorErrorEnum]

/**
 *
 * @export
 * @interface SilhouetteProfileResponse
 */
export interface SilhouetteProfileResponse {
  /**
   *
   * @type {SilhouetteProfileResponseData}
   * @memberof SilhouetteProfileResponse
   */
  data: SilhouetteProfileResponseData
}
/**
 *
 * @export
 * @interface SilhouetteProfileResponseData
 */
export interface SilhouetteProfileResponseData {
  /**
   *
   * @type {SilhouetteProfileResponseDataModeEnum}
   * @memberof SilhouetteProfileResponseData
   */
  mode: SilhouetteProfileResponseDataModeEnum
  /**
   *
   * @type {number}
   * @memberof SilhouetteProfileResponseData
   */
  heightSlider: number | null
  /**
   *
   * @type {number}
   * @memberof SilhouetteProfileResponseData
   */
  buildSlider: number | null
  /**
   *
   * @type {SilhouetteProfileResponseDataMyForm}
   * @memberof SilhouetteProfileResponseData
   */
  myForm: SilhouetteProfileResponseDataMyForm | null
  /**
   *
   * @type {number}
   * @memberof SilhouetteProfileResponseData
   */
  revision: number
  /**
   *
   * @type {string}
   * @memberof SilhouetteProfileResponseData
   */
  updatedAt: string
}

/**
 * @export
 */
export const SilhouetteProfileResponseDataModeEnum = {
  default_mannequin: 'default_mannequin',
  my_form: 'my_form',
} as const
export type SilhouetteProfileResponseDataModeEnum =
  (typeof SilhouetteProfileResponseDataModeEnum)[keyof typeof SilhouetteProfileResponseDataModeEnum]

/**
 * @type SilhouetteProfileResponseDataMyForm
 * One variant per photo status. committedAt is present exactly on the committed statuses, failureReason exactly on failed, and imageAccess exactly on ready. Expressing this as variants rather than an invisible runtime check means a combination such as a ready photo with a null imageAccess is unrepresentable in the generated types.
 * @export
 */
export type SilhouetteProfileResponseDataMyForm =
  | SilhouetteProfileResponseDataMyFormOneOf
  | SilhouetteProfileResponseDataMyFormOneOf1
  | SilhouetteProfileResponseDataMyFormOneOf2
  | SilhouetteProfileResponseDataMyFormOneOf3
  | SilhouetteProfileResponseDataMyFormOneOf4
/**
 *
 * @export
 * @interface SilhouetteProfileResponseDataMyFormOneOf
 */
export interface SilhouetteProfileResponseDataMyFormOneOf {
  /**
   *
   * @type {SilhouetteProfileResponseDataMyFormOneOfStatusEnum}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf
   */
  status: SilhouetteProfileResponseDataMyFormOneOfStatusEnum
  /**
   *
   * @type {null}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf
   */
  failureReason: null
  /**
   *
   * @type {null}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf
   */
  committedAt: null
  /**
   *
   * @type {null}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf
   */
  imageAccess: null
}

/**
 * @export
 */
export const SilhouetteProfileResponseDataMyFormOneOfStatusEnum = {
  pending_upload: 'pending_upload',
} as const
export type SilhouetteProfileResponseDataMyFormOneOfStatusEnum =
  (typeof SilhouetteProfileResponseDataMyFormOneOfStatusEnum)[keyof typeof SilhouetteProfileResponseDataMyFormOneOfStatusEnum]

/**
 *
 * @export
 * @interface SilhouetteProfileResponseDataMyFormOneOf1
 */
export interface SilhouetteProfileResponseDataMyFormOneOf1 {
  /**
   *
   * @type {SilhouetteProfileResponseDataMyFormOneOf1StatusEnum}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf1
   */
  status: SilhouetteProfileResponseDataMyFormOneOf1StatusEnum
  /**
   *
   * @type {null}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf1
   */
  failureReason: null
  /**
   *
   * @type {null}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf1
   */
  committedAt: null
  /**
   *
   * @type {null}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf1
   */
  imageAccess: null
}

/**
 * @export
 */
export const SilhouetteProfileResponseDataMyFormOneOf1StatusEnum = {
  bytes_uploaded: 'bytes_uploaded',
} as const
export type SilhouetteProfileResponseDataMyFormOneOf1StatusEnum =
  (typeof SilhouetteProfileResponseDataMyFormOneOf1StatusEnum)[keyof typeof SilhouetteProfileResponseDataMyFormOneOf1StatusEnum]

/**
 *
 * @export
 * @interface SilhouetteProfileResponseDataMyFormOneOf2
 */
export interface SilhouetteProfileResponseDataMyFormOneOf2 {
  /**
   *
   * @type {SilhouetteProfileResponseDataMyFormOneOf2StatusEnum}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf2
   */
  status: SilhouetteProfileResponseDataMyFormOneOf2StatusEnum
  /**
   *
   * @type {null}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf2
   */
  failureReason: null
  /**
   *
   * @type {string}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf2
   */
  committedAt: string
  /**
   *
   * @type {null}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf2
   */
  imageAccess: null
}

/**
 * @export
 */
export const SilhouetteProfileResponseDataMyFormOneOf2StatusEnum = {
  processing: 'processing',
} as const
export type SilhouetteProfileResponseDataMyFormOneOf2StatusEnum =
  (typeof SilhouetteProfileResponseDataMyFormOneOf2StatusEnum)[keyof typeof SilhouetteProfileResponseDataMyFormOneOf2StatusEnum]

/**
 *
 * @export
 * @interface SilhouetteProfileResponseDataMyFormOneOf3
 */
export interface SilhouetteProfileResponseDataMyFormOneOf3 {
  /**
   *
   * @type {SilhouetteProfileResponseDataMyFormOneOf3StatusEnum}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf3
   */
  status: SilhouetteProfileResponseDataMyFormOneOf3StatusEnum
  /**
   *
   * @type {null}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf3
   */
  failureReason: null
  /**
   *
   * @type {string}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf3
   */
  committedAt: string
  /**
   *
   * @type {CreateGarmentItemResponseDataImageAccess}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf3
   */
  imageAccess: CreateGarmentItemResponseDataImageAccess
}

/**
 * @export
 */
export const SilhouetteProfileResponseDataMyFormOneOf3StatusEnum = {
  ready: 'ready',
} as const
export type SilhouetteProfileResponseDataMyFormOneOf3StatusEnum =
  (typeof SilhouetteProfileResponseDataMyFormOneOf3StatusEnum)[keyof typeof SilhouetteProfileResponseDataMyFormOneOf3StatusEnum]

/**
 *
 * @export
 * @interface SilhouetteProfileResponseDataMyFormOneOf4
 */
export interface SilhouetteProfileResponseDataMyFormOneOf4 {
  /**
   *
   * @type {SilhouetteProfileResponseDataMyFormOneOf4StatusEnum}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf4
   */
  status: SilhouetteProfileResponseDataMyFormOneOf4StatusEnum
  /**
   *
   * @type {SilhouetteProfileResponseDataMyFormOneOf4FailureReasonEnum}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf4
   */
  failureReason: SilhouetteProfileResponseDataMyFormOneOf4FailureReasonEnum
  /**
   *
   * @type {string}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf4
   */
  committedAt: string
  /**
   *
   * @type {null}
   * @memberof SilhouetteProfileResponseDataMyFormOneOf4
   */
  imageAccess: null
}

/**
 * @export
 */
export const SilhouetteProfileResponseDataMyFormOneOf4StatusEnum = {
  failed: 'failed',
} as const
export type SilhouetteProfileResponseDataMyFormOneOf4StatusEnum =
  (typeof SilhouetteProfileResponseDataMyFormOneOf4StatusEnum)[keyof typeof SilhouetteProfileResponseDataMyFormOneOf4StatusEnum]

/**
 * @export
 */
export const SilhouetteProfileResponseDataMyFormOneOf4FailureReasonEnum = {
  contrast: 'contrast',
  privacy_violation: 'privacy_violation',
  timeout: 'timeout',
  storage_error: 'storage_error',
} as const
export type SilhouetteProfileResponseDataMyFormOneOf4FailureReasonEnum =
  (typeof SilhouetteProfileResponseDataMyFormOneOf4FailureReasonEnum)[keyof typeof SilhouetteProfileResponseDataMyFormOneOf4FailureReasonEnum]

/**
 *
 * @export
 */
export const SkinDepth = {
  fair: 'fair',
  light: 'light',
  medium: 'medium',
  tan: 'tan',
  deep: 'deep',
} as const
export type SkinDepth = (typeof SkinDepth)[keyof typeof SkinDepth]

/**
 *
 * @export
 */
export const SkinUndertone = {
  warm: 'warm',
  cool: 'cool',
  neutral: 'neutral',
  olive: 'olive',
} as const
export type SkinUndertone = (typeof SkinUndertone)[keyof typeof SkinUndertone]

/**
 * The authenticated account’s style preferences.
 * @export
 * @interface StyleProfileResponse
 */
export interface StyleProfileResponse {
  /**
   *
   * @type {StyleProfileResponseData}
   * @memberof StyleProfileResponse
   */
  data: StyleProfileResponseData
}
/**
 *
 * @export
 * @interface StyleProfileResponseData
 */
export interface StyleProfileResponseData {
  /**
   *
   * @type {StyleProfileResponseDataMoodEnum}
   * @memberof StyleProfileResponseData
   */
  mood: StyleProfileResponseDataMoodEnum | null
  /**
   *
   * @type {StyleProfileResponseDataPaletteEnum}
   * @memberof StyleProfileResponseData
   */
  palette: StyleProfileResponseDataPaletteEnum | null
  /**
   *
   * @type {StyleProfileResponseDataTextureEnum}
   * @memberof StyleProfileResponseData
   */
  texture: StyleProfileResponseDataTextureEnum | null
  /**
   *
   * @type {StyleProfileResponseDataFitEnum}
   * @memberof StyleProfileResponseData
   */
  fit: StyleProfileResponseDataFitEnum | null
  /**
   * The pieces the member prefers to avoid. Each choice may appear once.
   * @type {Array<StyleProfileResponseDataAvoidEnum>}
   * @memberof StyleProfileResponseData
   */
  avoid: Array<StyleProfileResponseDataAvoidEnum>
}

/**
 * @export
 */
export const StyleProfileResponseDataMoodEnum = {
  active: 'active',
  chic: 'chic',
  cozy: 'cozy',
  classic: 'classic',
} as const
export type StyleProfileResponseDataMoodEnum =
  (typeof StyleProfileResponseDataMoodEnum)[keyof typeof StyleProfileResponseDataMoodEnum]

/**
 * @export
 */
export const StyleProfileResponseDataPaletteEnum = {
  neutral: 'neutral',
  colorful: 'colorful',
} as const
export type StyleProfileResponseDataPaletteEnum =
  (typeof StyleProfileResponseDataPaletteEnum)[keyof typeof StyleProfileResponseDataPaletteEnum]

/**
 * @export
 */
export const StyleProfileResponseDataTextureEnum = {
  smooth: 'smooth',
  textured: 'textured',
} as const
export type StyleProfileResponseDataTextureEnum =
  (typeof StyleProfileResponseDataTextureEnum)[keyof typeof StyleProfileResponseDataTextureEnum]

/**
 * @export
 */
export const StyleProfileResponseDataFitEnum = {
  fitted: 'fitted',
  relaxed: 'relaxed',
} as const
export type StyleProfileResponseDataFitEnum =
  (typeof StyleProfileResponseDataFitEnum)[keyof typeof StyleProfileResponseDataFitEnum]

/**
 * @export
 */
export const StyleProfileResponseDataAvoidEnum = {
  crop_top: 'crop-top',
  mini_skirt: 'mini-skirt',
  leggings: 'leggings',
} as const
export type StyleProfileResponseDataAvoidEnum =
  (typeof StyleProfileResponseDataAvoidEnum)[keyof typeof StyleProfileResponseDataAvoidEnum]

/**
 * @type Subscription
 * One variant per subscription presence. The correlations between status and the entitlement fields are expressed by the variants themselves: a `none` response carries null entitlement fields with the keys still serialized, and an entitled response always carries all of them.
 * @export
 */
export type Subscription = SubscriptionOneOf | SubscriptionOneOf1
/**
 *
 * @export
 * @interface SubscriptionOneOf
 */
export interface SubscriptionOneOf {
  /**
   *
   * @type {SubscriptionOneOfStatusEnum}
   * @memberof SubscriptionOneOf
   */
  status: SubscriptionOneOfStatusEnum
  /**
   *
   * @type {null}
   * @memberof SubscriptionOneOf
   */
  store: null
  /**
   *
   * @type {null}
   * @memberof SubscriptionOneOf
   */
  productId: null
  /**
   *
   * @type {null}
   * @memberof SubscriptionOneOf
   */
  willRenew: null
  /**
   *
   * @type {null}
   * @memberof SubscriptionOneOf
   */
  currentPeriodEnd: null
  /**
   *
   * @type {null}
   * @memberof SubscriptionOneOf
   */
  syncedAt: null
  /**
   * Server-evaluated commerce_subscription_enabled flag. The only flag exposure path: clients render subscribe controls only when true. Status, refresh, and portal stay available regardless.
   * @type {boolean}
   * @memberof SubscriptionOneOf
   */
  purchasesEnabled: boolean
}

/**
 * @export
 */
export const SubscriptionOneOfStatusEnum = {
  none: 'none',
} as const
export type SubscriptionOneOfStatusEnum =
  (typeof SubscriptionOneOfStatusEnum)[keyof typeof SubscriptionOneOfStatusEnum]

/**
 *
 * @export
 * @interface SubscriptionOneOf1
 */
export interface SubscriptionOneOf1 {
  /**
   *
   * @type {SubscriptionOneOf1StatusEnum}
   * @memberof SubscriptionOneOf1
   */
  status: SubscriptionOneOf1StatusEnum
  /**
   *
   * @type {SubscriptionOneOf1StoreEnum}
   * @memberof SubscriptionOneOf1
   */
  store: SubscriptionOneOf1StoreEnum
  /**
   * The provisioned product id, e.g. premium_monthly. Deliberately not the plan enum: the operator can add products without a contract change.
   * @type {string}
   * @memberof SubscriptionOneOf1
   */
  productId: string
  /**
   * False after a cancellation while status stays active: the user keeps what they paid for until currentPeriodEnd.
   * @type {boolean}
   * @memberof SubscriptionOneOf1
   */
  willRenew: boolean
  /**
   *
   * @type {string}
   * @memberof SubscriptionOneOf1
   */
  currentPeriodEnd: string
  /**
   * Last successful sync from the entitlement ledger. Lets a client tell fresh state from a rate-limited refresh that served local state.
   * @type {string}
   * @memberof SubscriptionOneOf1
   */
  syncedAt: string
  /**
   * Server-evaluated commerce_subscription_enabled flag. The only flag exposure path: clients render subscribe controls only when true. Status, refresh, and portal stay available regardless.
   * @type {boolean}
   * @memberof SubscriptionOneOf1
   */
  purchasesEnabled: boolean
}

/**
 * @export
 */
export const SubscriptionOneOf1StatusEnum = {
  active: 'active',
  grace_period: 'grace_period',
  expired: 'expired',
  revoked: 'revoked',
} as const
export type SubscriptionOneOf1StatusEnum =
  (typeof SubscriptionOneOf1StatusEnum)[keyof typeof SubscriptionOneOf1StatusEnum]

/**
 * @export
 */
export const SubscriptionOneOf1StoreEnum = {
  app_store: 'app_store',
  play_store: 'play_store',
  stripe: 'stripe',
  promotional: 'promotional',
  test_store: 'test_store',
} as const
export type SubscriptionOneOf1StoreEnum =
  (typeof SubscriptionOneOf1StoreEnum)[keyof typeof SubscriptionOneOf1StoreEnum]

/**
 *
 * @export
 */
export const SubscriptionPlan = {
  premium_monthly: 'premium_monthly',
  premium_annual: 'premium_annual',
} as const
export type SubscriptionPlan = (typeof SubscriptionPlan)[keyof typeof SubscriptionPlan]

/**
 *
 * @export
 * @interface SubscriptionResponse
 */
export interface SubscriptionResponse {
  /**
   *
   * @type {SubscriptionResponseData}
   * @memberof SubscriptionResponse
   */
  data: SubscriptionResponseData
}
/**
 * @type SubscriptionResponseData
 * One variant per subscription presence. The correlations between status and the entitlement fields are expressed by the variants themselves: a `none` response carries null entitlement fields with the keys still serialized, and an entitled response always carries all of them.
 * @export
 */
export type SubscriptionResponseData = SubscriptionOneOf | SubscriptionOneOf1

/**
 *
 * @export
 */
export const SubscriptionStatus = {
  none: 'none',
  active: 'active',
  grace_period: 'grace_period',
  expired: 'expired',
  revoked: 'revoked',
} as const
export type SubscriptionStatus =
  (typeof SubscriptionStatus)[keyof typeof SubscriptionStatus]

/**
 *
 * @export
 * @interface SuggestGarmentTagsResponse
 */
export interface SuggestGarmentTagsResponse {
  /**
   *
   * @type {SuggestGarmentTagsResponseData}
   * @memberof SuggestGarmentTagsResponse
   */
  data: SuggestGarmentTagsResponseData
}
/**
 *
 * @export
 * @interface SuggestGarmentTagsResponseData
 */
export interface SuggestGarmentTagsResponseData {
  /**
   *
   * @type {SuggestGarmentTagsResponseDataModeEnum}
   * @memberof SuggestGarmentTagsResponseData
   */
  mode: SuggestGarmentTagsResponseDataModeEnum
  /**
   *
   * @type {string}
   * @memberof SuggestGarmentTagsResponseData
   */
  garmentId: string
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnalysisVersionEnum}
   * @memberof SuggestGarmentTagsResponseData
   */
  analysisVersion: SuggestGarmentTagsResponseDataAnalysisVersionEnum
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOfSuggestions}
   * @memberof SuggestGarmentTagsResponseData
   */
  suggestions: SuggestGarmentTagsResponseDataAnyOfSuggestions
}

/**
 * @export
 */
export const SuggestGarmentTagsResponseDataModeEnum = {
  manual: 'manual',
} as const
export type SuggestGarmentTagsResponseDataModeEnum =
  (typeof SuggestGarmentTagsResponseDataModeEnum)[keyof typeof SuggestGarmentTagsResponseDataModeEnum]

/**
 * @export
 */
export const SuggestGarmentTagsResponseDataAnalysisVersionEnum = {
  fashion_clip_7e3ba62ce16b379a1ab479346b66f192e76f51b7_prompts_v1:
    'fashion-clip:7e3ba62ce16b379a1ab479346b66f192e76f51b7:prompts-v1',
} as const
export type SuggestGarmentTagsResponseDataAnalysisVersionEnum =
  (typeof SuggestGarmentTagsResponseDataAnalysisVersionEnum)[keyof typeof SuggestGarmentTagsResponseDataAnalysisVersionEnum]

/**
 *
 * @export
 * @interface SuggestGarmentTagsResponseDataAnyOf
 */
export interface SuggestGarmentTagsResponseDataAnyOf {
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOfModeEnum}
   * @memberof SuggestGarmentTagsResponseDataAnyOf
   */
  mode?: SuggestGarmentTagsResponseDataAnyOfModeEnum
  /**
   *
   * @type {string}
   * @memberof SuggestGarmentTagsResponseDataAnyOf
   */
  garmentId: string
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOfAnalysisVersionEnum}
   * @memberof SuggestGarmentTagsResponseDataAnyOf
   */
  analysisVersion: SuggestGarmentTagsResponseDataAnyOfAnalysisVersionEnum
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOfSuggestions}
   * @memberof SuggestGarmentTagsResponseDataAnyOf
   */
  suggestions: SuggestGarmentTagsResponseDataAnyOfSuggestions
}

/**
 * @export
 */
export const SuggestGarmentTagsResponseDataAnyOfModeEnum = {
  suggested: 'suggested',
} as const
export type SuggestGarmentTagsResponseDataAnyOfModeEnum =
  (typeof SuggestGarmentTagsResponseDataAnyOfModeEnum)[keyof typeof SuggestGarmentTagsResponseDataAnyOfModeEnum]

/**
 * @export
 */
export const SuggestGarmentTagsResponseDataAnyOfAnalysisVersionEnum = {
  fashion_clip_7e3ba62ce16b379a1ab479346b66f192e76f51b7_prompts_v1:
    'fashion-clip:7e3ba62ce16b379a1ab479346b66f192e76f51b7:prompts-v1',
} as const
export type SuggestGarmentTagsResponseDataAnyOfAnalysisVersionEnum =
  (typeof SuggestGarmentTagsResponseDataAnyOfAnalysisVersionEnum)[keyof typeof SuggestGarmentTagsResponseDataAnyOfAnalysisVersionEnum]

/**
 *
 * @export
 * @interface SuggestGarmentTagsResponseDataAnyOf1
 */
export interface SuggestGarmentTagsResponseDataAnyOf1 {
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOf1ModeEnum}
   * @memberof SuggestGarmentTagsResponseDataAnyOf1
   */
  mode: SuggestGarmentTagsResponseDataAnyOf1ModeEnum
  /**
   *
   * @type {string}
   * @memberof SuggestGarmentTagsResponseDataAnyOf1
   */
  garmentId: string
}

/**
 * @export
 */
export const SuggestGarmentTagsResponseDataAnyOf1ModeEnum = {
  manual: 'manual',
} as const
export type SuggestGarmentTagsResponseDataAnyOf1ModeEnum =
  (typeof SuggestGarmentTagsResponseDataAnyOf1ModeEnum)[keyof typeof SuggestGarmentTagsResponseDataAnyOf1ModeEnum]

/**
 *
 * @export
 * @interface SuggestGarmentTagsResponseDataAnyOfSuggestions
 */
export interface SuggestGarmentTagsResponseDataAnyOfSuggestions {
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtype}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestions
   */
  subtype?: SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtype
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOfSuggestionsCategory}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestions
   */
  category: SuggestGarmentTagsResponseDataAnyOfSuggestionsCategory
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterial}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestions
   */
  material: SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterial
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRange}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestions
   */
  comfortRange: SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRange
}
/**
 *
 * @export
 * @interface SuggestGarmentTagsResponseDataAnyOfSuggestionsCategory
 */
export interface SuggestGarmentTagsResponseDataAnyOfSuggestionsCategory {
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOfSuggestionsCategoryValueEnum}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestionsCategory
   */
  value: SuggestGarmentTagsResponseDataAnyOfSuggestionsCategoryValueEnum
  /**
   *
   * @type {number}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestionsCategory
   */
  confidence: number
  /**
   *
   * @type {boolean}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestionsCategory
   */
  isConfident: boolean
}

/**
 * @export
 */
export const SuggestGarmentTagsResponseDataAnyOfSuggestionsCategoryValueEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type SuggestGarmentTagsResponseDataAnyOfSuggestionsCategoryValueEnum =
  (typeof SuggestGarmentTagsResponseDataAnyOfSuggestionsCategoryValueEnum)[keyof typeof SuggestGarmentTagsResponseDataAnyOfSuggestionsCategoryValueEnum]

/**
 *
 * @export
 * @interface SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRange
 */
export interface SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRange {
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRangeValueEnum}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRange
   */
  value: SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRangeValueEnum
  /**
   *
   * @type {number}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRange
   */
  confidence: number
  /**
   *
   * @type {boolean}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRange
   */
  isConfident: boolean
}

/**
 * @export
 */
export const SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRangeValueEnum = {
  cold: 'cold',
  cool: 'cool',
  mild: 'mild',
  warm: 'warm',
  hot: 'hot',
} as const
export type SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRangeValueEnum =
  (typeof SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRangeValueEnum)[keyof typeof SuggestGarmentTagsResponseDataAnyOfSuggestionsComfortRangeValueEnum]

/**
 *
 * @export
 * @interface SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterial
 */
export interface SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterial {
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterialValueEnum}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterial
   */
  value: SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterialValueEnum
  /**
   *
   * @type {number}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterial
   */
  confidence: number
  /**
   *
   * @type {boolean}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterial
   */
  isConfident: boolean
}

/**
 * @export
 */
export const SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterialValueEnum = {
  cotton: 'cotton',
  wool: 'wool',
  linen: 'linen',
  leather: 'leather',
  denim: 'denim',
  fleece: 'fleece',
  synthetic: 'synthetic',
  down: 'down',
  silk: 'silk',
} as const
export type SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterialValueEnum =
  (typeof SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterialValueEnum)[keyof typeof SuggestGarmentTagsResponseDataAnyOfSuggestionsMaterialValueEnum]

/**
 *
 * @export
 * @interface SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtype
 */
export interface SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtype {
  /**
   *
   * @type {SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtypeValueEnum}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtype
   */
  value: SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtypeValueEnum | null
  /**
   *
   * @type {number}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtype
   */
  confidence: number
  /**
   *
   * @type {boolean}
   * @memberof SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtype
   */
  isConfident: boolean
}

/**
 * @export
 */
export const SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtypeValueEnum = {
  camisole: 'camisole',
  tank: 'tank',
  crop_top: 'crop-top',
  mini_skirt: 'mini-skirt',
  midi_skirt: 'midi-skirt',
  maxi_skirt: 'maxi-skirt',
  leggings: 'leggings',
  blazer: 'blazer',
  moto_jacket: 'moto-jacket',
  moto_boots: 'moto-boots',
  ankle_boots: 'ankle-boots',
  knee_boots: 'knee-boots',
  tights: 'tights',
  socks: 'socks',
} as const
export type SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtypeValueEnum =
  (typeof SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtypeValueEnum)[keyof typeof SuggestGarmentTagsResponseDataAnyOfSuggestionsSubtypeValueEnum]

/**
 * Today wear selection. Composition slotIndex values must be unique and sequential starting from 0.
 * @export
 * @interface TodayWearSelection
 */
export interface TodayWearSelection {
  /**
   *
   * @type {TodayWearSelectionKindEnum}
   * @memberof TodayWearSelection
   */
  kind: TodayWearSelectionKindEnum
  /**
   *
   * @type {string}
   * @memberof TodayWearSelection
   */
  outfitId: string
  /**
   *
   * @type {TodayWearSelectionWeatherEnum}
   * @memberof TodayWearSelection
   */
  weather: TodayWearSelectionWeatherEnum
  /**
   * Trimmed and NFC-normalized title bounded to 80 extended grapheme clusters; blank strings normalize to null.
   * @type {string}
   * @memberof TodayWearSelection
   */
  title: string | null
  /**
   *
   * @type {Array<TodayWearSelectionCompositionInner>}
   * @memberof TodayWearSelection
   */
  composition: Array<TodayWearSelectionCompositionInner>
}

/**
 * @export
 */
export const TodayWearSelectionKindEnum = {
  today: 'today',
} as const
export type TodayWearSelectionKindEnum =
  (typeof TodayWearSelectionKindEnum)[keyof typeof TodayWearSelectionKindEnum]

/**
 * @export
 */
export const TodayWearSelectionWeatherEnum = {
  clear: 'clear',
  partly_cloudy: 'partly_cloudy',
  cloudy: 'cloudy',
  fog: 'fog',
  drizzle: 'drizzle',
  rain: 'rain',
  sleet: 'sleet',
  snow: 'snow',
  thunderstorm: 'thunderstorm',
  wind: 'wind',
  unknown: 'unknown',
} as const
export type TodayWearSelectionWeatherEnum =
  (typeof TodayWearSelectionWeatherEnum)[keyof typeof TodayWearSelectionWeatherEnum]

/**
 *
 * @export
 * @interface TodayWearSelectionCompositionInner
 */
export interface TodayWearSelectionCompositionInner {
  /**
   *
   * @type {number}
   * @memberof TodayWearSelectionCompositionInner
   */
  slotIndex: number
  /**
   *
   * @type {TodayWearSelectionCompositionInnerCategoryEnum}
   * @memberof TodayWearSelectionCompositionInner
   */
  category: TodayWearSelectionCompositionInnerCategoryEnum
  /**
   *
   * @type {TodayWearSelectionCompositionInnerKindEnum}
   * @memberof TodayWearSelectionCompositionInner
   */
  kind: TodayWearSelectionCompositionInnerKindEnum
  /**
   *
   * @type {string}
   * @memberof TodayWearSelectionCompositionInner
   */
  itemId: string
  /**
   *
   * @type {string}
   * @memberof TodayWearSelectionCompositionInner
   */
  label?: string | null
}

/**
 * @export
 */
export const TodayWearSelectionCompositionInnerCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type TodayWearSelectionCompositionInnerCategoryEnum =
  (typeof TodayWearSelectionCompositionInnerCategoryEnum)[keyof typeof TodayWearSelectionCompositionInnerCategoryEnum]

/**
 * @export
 */
export const TodayWearSelectionCompositionInnerKindEnum = {
  garment: 'garment',
  catalog: 'catalog',
} as const
export type TodayWearSelectionCompositionInnerKindEnum =
  (typeof TodayWearSelectionCompositionInnerKindEnum)[keyof typeof TodayWearSelectionCompositionInnerKindEnum]

/**
 *
 * @export
 * @interface TooManyRequestsHttpError
 */
export interface TooManyRequestsHttpError {
  /**
   *
   * @type {TooManyRequestsHttpErrorStatusCodeEnum}
   * @memberof TooManyRequestsHttpError
   */
  statusCode: TooManyRequestsHttpErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof TooManyRequestsHttpError
   */
  message: string
  /**
   *
   * @type {TooManyRequestsHttpErrorErrorEnum}
   * @memberof TooManyRequestsHttpError
   */
  error: TooManyRequestsHttpErrorErrorEnum
}

/**
 * @export
 */
export const TooManyRequestsHttpErrorStatusCodeEnum = {
  NUMBER_429: 429,
} as const
export type TooManyRequestsHttpErrorStatusCodeEnum =
  (typeof TooManyRequestsHttpErrorStatusCodeEnum)[keyof typeof TooManyRequestsHttpErrorStatusCodeEnum]

/**
 * @export
 */
export const TooManyRequestsHttpErrorErrorEnum = {
  Too_Many_Requests: 'Too Many Requests',
} as const
export type TooManyRequestsHttpErrorErrorEnum =
  (typeof TooManyRequestsHttpErrorErrorEnum)[keyof typeof TooManyRequestsHttpErrorErrorEnum]

/**
 *
 * @export
 * @interface TrackedResponse
 */
export interface TrackedResponse {
  /**
   *
   * @type {TrackedResponseTrackedEnum}
   * @memberof TrackedResponse
   */
  tracked: TrackedResponseTrackedEnum
}

/**
 * @export
 */
export const TrackedResponseTrackedEnum = {
  true: true,
} as const
export type TrackedResponseTrackedEnum =
  (typeof TrackedResponseTrackedEnum)[keyof typeof TrackedResponseTrackedEnum]

/**
 * Contains one day for each date from startDate through endDate, in order, with no gaps or duplicates.
 * @export
 * @interface Trip
 */
export interface Trip {
  /**
   *
   * @type {string}
   * @memberof Trip
   */
  id: string
  /**
   *
   * @type {TripSummaryDestination}
   * @memberof Trip
   */
  destination: TripSummaryDestination
  /**
   * Destination-local calendar date in YYYY-MM-DD format, with year 0001 through 9999.
   * @type {string}
   * @memberof Trip
   */
  startDate: string
  /**
   * Destination-local calendar date in YYYY-MM-DD format, with year 0001 through 9999.
   * @type {string}
   * @memberof Trip
   */
  endDate: string
  /**
   *
   * @type {Array<TripDay>}
   * @memberof Trip
   */
  days: Array<TripDay>
}
/**
 *
 * @export
 * @interface TripDay
 */
export interface TripDay {
  /**
   * Destination-local calendar date in YYYY-MM-DD format, with year 0001 through 9999.
   * @type {string}
   * @memberof TripDay
   */
  date: string
  /**
   *
   * @type {TripDayForecast}
   * @memberof TripDay
   */
  forecast: TripDayForecast | null
  /**
   *
   * @type {string}
   * @memberof TripDay
   */
  savedLookId: string | null
  /**
   *
   * @type {TripDaySavedLook}
   * @memberof TripDay
   */
  savedLook?: TripDaySavedLook
}
/**
 *
 * @export
 * @interface TripDayForecast
 */
export interface TripDayForecast {
  /**
   *
   * @type {TripDayForecastConditionEnum}
   * @memberof TripDayForecast
   */
  condition: TripDayForecastConditionEnum
  /**
   *
   * @type {number}
   * @memberof TripDayForecast
   */
  highC: number
  /**
   *
   * @type {number}
   * @memberof TripDayForecast
   */
  lowC: number
}

/**
 * @export
 */
export const TripDayForecastConditionEnum = {
  clear: 'clear',
  partly_cloudy: 'partly_cloudy',
  cloudy: 'cloudy',
  fog: 'fog',
  drizzle: 'drizzle',
  rain: 'rain',
  sleet: 'sleet',
  snow: 'snow',
  thunderstorm: 'thunderstorm',
  wind: 'wind',
  unknown: 'unknown',
} as const
export type TripDayForecastConditionEnum =
  (typeof TripDayForecastConditionEnum)[keyof typeof TripDayForecastConditionEnum]

/**
 *
 * @export
 * @interface TripDaySavedLook
 */
export interface TripDaySavedLook {
  /**
   *
   * @type {string}
   * @memberof TripDaySavedLook
   */
  title: string | null
  /**
   *
   * @type {string}
   * @memberof TripDaySavedLook
   */
  lookId: string
}
/**
 *
 * @export
 * @interface TripListResponse
 */
export interface TripListResponse {
  /**
   *
   * @type {Array<TripSummary>}
   * @memberof TripListResponse
   */
  data: Array<TripSummary>
  /**
   *
   * @type {string}
   * @memberof TripListResponse
   */
  nextCursor?: string
}
/**
 *
 * @export
 * @interface TripPackingItem
 */
export interface TripPackingItem {
  /**
   *
   * @type {TripPackingItemKindEnum}
   * @memberof TripPackingItem
   */
  kind: TripPackingItemKindEnum
  /**
   *
   * @type {string}
   * @memberof TripPackingItem
   */
  itemId: string
  /**
   *
   * @type {boolean}
   * @memberof TripPackingItem
   */
  checked: boolean
  /**
   *
   * @type {number}
   * @memberof TripPackingItem
   */
  revision: number
  /**
   *
   * @type {TripPackingItemCategoryEnum}
   * @memberof TripPackingItem
   */
  category: TripPackingItemCategoryEnum
  /**
   *
   * @type {string}
   * @memberof TripPackingItem
   */
  label: string | null
}

/**
 * @export
 */
export const TripPackingItemKindEnum = {
  garment: 'garment',
  catalog: 'catalog',
} as const
export type TripPackingItemKindEnum =
  (typeof TripPackingItemKindEnum)[keyof typeof TripPackingItemKindEnum]

/**
 * @export
 */
export const TripPackingItemCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type TripPackingItemCategoryEnum =
  (typeof TripPackingItemCategoryEnum)[keyof typeof TripPackingItemCategoryEnum]

/**
 *
 * @export
 * @interface TripPackingResponse
 */
export interface TripPackingResponse {
  /**
   *
   * @type {TripPackingResponseData}
   * @memberof TripPackingResponse
   */
  data: TripPackingResponseData
}
/**
 *
 * @export
 * @interface TripPackingResponseData
 */
export interface TripPackingResponseData {
  /**
   *
   * @type {Array<TripPackingItem>}
   * @memberof TripPackingResponseData
   */
  items: Array<TripPackingItem>
}
/**
 *
 * @export
 * @interface TripResponse
 */
export interface TripResponse {
  /**
   *
   * @type {Trip}
   * @memberof TripResponse
   */
  data: Trip
}
/**
 *
 * @export
 * @interface TripSummary
 */
export interface TripSummary {
  /**
   *
   * @type {string}
   * @memberof TripSummary
   */
  id: string
  /**
   *
   * @type {TripSummaryDestination}
   * @memberof TripSummary
   */
  destination: TripSummaryDestination
  /**
   * Destination-local calendar date in YYYY-MM-DD format, with year 0001 through 9999.
   * @type {string}
   * @memberof TripSummary
   */
  startDate: string
  /**
   * Destination-local calendar date in YYYY-MM-DD format, with year 0001 through 9999.
   * @type {string}
   * @memberof TripSummary
   */
  endDate: string
}
/**
 *
 * @export
 * @interface TripSummaryDestination
 */
export interface TripSummaryDestination {
  /**
   *
   * @type {string}
   * @memberof TripSummaryDestination
   */
  label: string
  /**
   *
   * @type {string}
   * @memberof TripSummaryDestination
   */
  timeZone: string
}
/**
 *
 * @export
 * @interface UnauthorizedHttpError
 */
export interface UnauthorizedHttpError {
  /**
   *
   * @type {UnauthorizedHttpErrorStatusCodeEnum}
   * @memberof UnauthorizedHttpError
   */
  statusCode: UnauthorizedHttpErrorStatusCodeEnum
  /**
   *
   * @type {string}
   * @memberof UnauthorizedHttpError
   */
  message: string
  /**
   *
   * @type {UnauthorizedHttpErrorErrorEnum}
   * @memberof UnauthorizedHttpError
   */
  error: UnauthorizedHttpErrorErrorEnum
}

/**
 * @export
 */
export const UnauthorizedHttpErrorStatusCodeEnum = {
  NUMBER_401: 401,
} as const
export type UnauthorizedHttpErrorStatusCodeEnum =
  (typeof UnauthorizedHttpErrorStatusCodeEnum)[keyof typeof UnauthorizedHttpErrorStatusCodeEnum]

/**
 * @export
 */
export const UnauthorizedHttpErrorErrorEnum = {
  Unauthorized: 'Unauthorized',
} as const
export type UnauthorizedHttpErrorErrorEnum =
  (typeof UnauthorizedHttpErrorErrorEnum)[keyof typeof UnauthorizedHttpErrorErrorEnum]

/**
 *
 * @export
 * @interface UpdateAdvisorRecommendationInput
 */
export interface UpdateAdvisorRecommendationInput {
  /**
   *
   * @type {string}
   * @memberof UpdateAdvisorRecommendationInput
   */
  itemKey: string
  /**
   *
   * @type {UpdateAdvisorRecommendationInputSlotEnum}
   * @memberof UpdateAdvisorRecommendationInput
   */
  slot: UpdateAdvisorRecommendationInputSlotEnum
  /**
   *
   * @type {UpdateAdvisorRecommendationInputActionEnum}
   * @memberof UpdateAdvisorRecommendationInput
   */
  action: UpdateAdvisorRecommendationInputActionEnum | null
}

/**
 * @export
 */
export const UpdateAdvisorRecommendationInputSlotEnum = {
  foundation: 'foundation',
  blush: 'blush',
  jewelry: 'jewelry',
  bag: 'bag',
  eyewear: 'eyewear',
} as const
export type UpdateAdvisorRecommendationInputSlotEnum =
  (typeof UpdateAdvisorRecommendationInputSlotEnum)[keyof typeof UpdateAdvisorRecommendationInputSlotEnum]

/**
 * @export
 */
export const UpdateAdvisorRecommendationInputActionEnum = {
  saved: 'saved',
  dismissed: 'dismissed',
} as const
export type UpdateAdvisorRecommendationInputActionEnum =
  (typeof UpdateAdvisorRecommendationInputActionEnum)[keyof typeof UpdateAdvisorRecommendationInputActionEnum]

/**
 *
 * @export
 * @interface UpdateAdvisorRecommendationResponse
 */
export interface UpdateAdvisorRecommendationResponse {
  /**
   *
   * @type {PaletteAdvisorProfileResponseData}
   * @memberof UpdateAdvisorRecommendationResponse
   */
  data: PaletteAdvisorProfileResponseData
}
/**
 * Collection invariant enforced at runtime and NOT expressible in this schema: ruleType must be unique across rules. JSON Schema uniqueItems compares whole items, so two rules sharing a ruleType but differing elsewhere would pass it while being rejected here.
 * @export
 * @interface UpdateAlertRulesInput
 */
export interface UpdateAlertRulesInput {
  /**
   *
   * @type {Array<UpdateAlertRulesInputRulesInner>}
   * @memberof UpdateAlertRulesInput
   */
  rules: Array<UpdateAlertRulesInputRulesInner>
}
/**
 * @type UpdateAlertRulesInputRulesInner
 *
 * @export
 */
export type UpdateAlertRulesInputRulesInner =
  | AlertRuleOneOf
  | AlertRuleOneOf1
  | AlertRuleOneOf2
/**
 *
 * @export
 * @interface UpdateAlertRulesResponse
 */
export interface UpdateAlertRulesResponse {
  /**
   *
   * @type {UpdateAlertRulesResponseData}
   * @memberof UpdateAlertRulesResponse
   */
  data: UpdateAlertRulesResponseData
}
/**
 *
 * @export
 * @interface UpdateAlertRulesResponseData
 */
export interface UpdateAlertRulesResponseData {
  /**
   *
   * @type {Array<UpdateAlertRulesInputRulesInner>}
   * @memberof UpdateAlertRulesResponseData
   */
  rules: Array<UpdateAlertRulesInputRulesInner>
}
/**
 *
 * @export
 * @interface UpdateComfortPreferencesInput
 */
export interface UpdateComfortPreferencesInput {
  /**
   *
   * @type {UpdateComfortPreferencesInputRunsColdWarmEnum}
   * @memberof UpdateComfortPreferencesInput
   */
  runsColdWarm: UpdateComfortPreferencesInputRunsColdWarmEnum
  /**
   *
   * @type {UpdateComfortPreferencesInputWindToleranceEnum}
   * @memberof UpdateComfortPreferencesInput
   */
  windTolerance: UpdateComfortPreferencesInputWindToleranceEnum
  /**
   *
   * @type {UpdateComfortPreferencesInputPrecipPreparednessEnum}
   * @memberof UpdateComfortPreferencesInput
   */
  precipPreparedness: UpdateComfortPreferencesInputPrecipPreparednessEnum
}

/**
 * @export
 */
export const UpdateComfortPreferencesInputRunsColdWarmEnum = {
  cold: 'cold',
  neutral: 'neutral',
  warm: 'warm',
} as const
export type UpdateComfortPreferencesInputRunsColdWarmEnum =
  (typeof UpdateComfortPreferencesInputRunsColdWarmEnum)[keyof typeof UpdateComfortPreferencesInputRunsColdWarmEnum]

/**
 * @export
 */
export const UpdateComfortPreferencesInputWindToleranceEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type UpdateComfortPreferencesInputWindToleranceEnum =
  (typeof UpdateComfortPreferencesInputWindToleranceEnum)[keyof typeof UpdateComfortPreferencesInputWindToleranceEnum]

/**
 * @export
 */
export const UpdateComfortPreferencesInputPrecipPreparednessEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type UpdateComfortPreferencesInputPrecipPreparednessEnum =
  (typeof UpdateComfortPreferencesInputPrecipPreparednessEnum)[keyof typeof UpdateComfortPreferencesInputPrecipPreparednessEnum]

/**
 *
 * @export
 * @interface UpdateComfortPreferencesResponse
 */
export interface UpdateComfortPreferencesResponse {
  /**
   *
   * @type {ComfortPreferencesResponseData}
   * @memberof UpdateComfortPreferencesResponse
   */
  data: ComfortPreferencesResponseData
}
/**
 *
 * @export
 * @interface UpdateCommercePreferenceInput
 */
export interface UpdateCommercePreferenceInput {
  /**
   * False hides every affiliate CTA. Defaults true; a user with no stored row reads as true.
   * @type {boolean}
   * @memberof UpdateCommercePreferenceInput
   */
  affiliateCtasEnabled: boolean
}
/**
 *
 * @export
 * @interface UpdateCommercePreferenceResponse
 */
export interface UpdateCommercePreferenceResponse {
  /**
   *
   * @type {CommercePreferenceResponseData}
   * @memberof UpdateCommercePreferenceResponse
   */
  data: CommercePreferenceResponseData
}
/**
 * Updates a community challenge. At least one field must be present. Moving the window requires startsAt, endsAt and timeZone together, and the result must start on a Monday in that zone and span exactly seven days.
 * @export
 * @interface UpdateCommunityChallengeInput
 */
export interface UpdateCommunityChallengeInput {
  /**
   *
   * @type {string}
   * @memberof UpdateCommunityChallengeInput
   */
  slug?: string
  /**
   * The climate band this challenge is restricted to, or null if unrestricted.
   * @type {UpdateCommunityChallengeInputClimateBandEnum}
   * @memberof UpdateCommunityChallengeInput
   */
  climateBand?: UpdateCommunityChallengeInputClimateBandEnum | null
  /**
   *
   * @type {string}
   * @memberof UpdateCommunityChallengeInput
   */
  startsAt?: string
  /**
   *
   * @type {string}
   * @memberof UpdateCommunityChallengeInput
   */
  endsAt?: string
  /**
   * IANA time zone identifier, for example Europe/Istanbul. Validated against the host tz database; an unknown zone is rejected.
   * @type {string}
   * @memberof UpdateCommunityChallengeInput
   */
  timeZone?: string
  /**
   * Localized challenge copy keyed by supported IETF locale tag, for example "en-US". Keys are the tags themselves, hyphenated and case-sensitive. An en-US entry is required as the fallback.
   * @type {{ [key: string]: CommunityChallengeCopyValue; }}
   * @memberof UpdateCommunityChallengeInput
   */
  copy?: { [key: string]: CommunityChallengeCopyValue }
  /**
   *
   * @type {boolean}
   * @memberof UpdateCommunityChallengeInput
   */
  isActive?: boolean
}

/**
 * @export
 */
export const UpdateCommunityChallengeInputClimateBandEnum = {
  cold_wet: 'cold_wet',
  cold_dry: 'cold_dry',
  temperate_wet: 'temperate_wet',
  temperate_dry: 'temperate_dry',
  warm_wet: 'warm_wet',
  warm_dry: 'warm_dry',
} as const
export type UpdateCommunityChallengeInputClimateBandEnum =
  (typeof UpdateCommunityChallengeInputClimateBandEnum)[keyof typeof UpdateCommunityChallengeInputClimateBandEnum]

/**
 * A garment subtype must belong to the selected category when set.
 * @export
 * @interface UpdateGarmentTagsInput
 */
export interface UpdateGarmentTagsInput {
  /**
   *
   * @type {UpdateGarmentTagsInputCategoryEnum}
   * @memberof UpdateGarmentTagsInput
   */
  category: UpdateGarmentTagsInputCategoryEnum
  /**
   * Optional subtype for the selected category. null clears the subtype. Omission keeps a compatible subtype.
   * @type {UpdateGarmentTagsInputSubtypeEnum}
   * @memberof UpdateGarmentTagsInput
   */
  subtype?: UpdateGarmentTagsInputSubtypeEnum | null
  /**
   *
   * @type {UpdateGarmentTagsInputMaterialEnum}
   * @memberof UpdateGarmentTagsInput
   */
  material?: UpdateGarmentTagsInputMaterialEnum | null
  /**
   *
   * @type {UpdateGarmentTagsInputComfortRangeEnum}
   * @memberof UpdateGarmentTagsInput
   */
  comfortRange: UpdateGarmentTagsInputComfortRangeEnum
  /**
   *
   * @type {UpdateGarmentTagsInputExpected}
   * @memberof UpdateGarmentTagsInput
   */
  expected?: UpdateGarmentTagsInputExpected
}

/**
 * @export
 */
export const UpdateGarmentTagsInputCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type UpdateGarmentTagsInputCategoryEnum =
  (typeof UpdateGarmentTagsInputCategoryEnum)[keyof typeof UpdateGarmentTagsInputCategoryEnum]

/**
 * @export
 */
export const UpdateGarmentTagsInputSubtypeEnum = {
  camisole: 'camisole',
  tank: 'tank',
  crop_top: 'crop-top',
  mini_skirt: 'mini-skirt',
  midi_skirt: 'midi-skirt',
  maxi_skirt: 'maxi-skirt',
  leggings: 'leggings',
  blazer: 'blazer',
  moto_jacket: 'moto-jacket',
  moto_boots: 'moto-boots',
  ankle_boots: 'ankle-boots',
  knee_boots: 'knee-boots',
  tights: 'tights',
  socks: 'socks',
} as const
export type UpdateGarmentTagsInputSubtypeEnum =
  (typeof UpdateGarmentTagsInputSubtypeEnum)[keyof typeof UpdateGarmentTagsInputSubtypeEnum]

/**
 * @export
 */
export const UpdateGarmentTagsInputMaterialEnum = {
  cotton: 'cotton',
  wool: 'wool',
  linen: 'linen',
  leather: 'leather',
  denim: 'denim',
  fleece: 'fleece',
  synthetic: 'synthetic',
  down: 'down',
  silk: 'silk',
} as const
export type UpdateGarmentTagsInputMaterialEnum =
  (typeof UpdateGarmentTagsInputMaterialEnum)[keyof typeof UpdateGarmentTagsInputMaterialEnum]

/**
 * @export
 */
export const UpdateGarmentTagsInputComfortRangeEnum = {
  cold: 'cold',
  cool: 'cool',
  mild: 'mild',
  warm: 'warm',
  hot: 'hot',
} as const
export type UpdateGarmentTagsInputComfortRangeEnum =
  (typeof UpdateGarmentTagsInputComfortRangeEnum)[keyof typeof UpdateGarmentTagsInputComfortRangeEnum]

/**
 * The tags the editor last saw. When present and the stored tags differ, the update is refused with 409 GARMENT_TAGS_CHANGED. Omitted, the update applies as before.
 * @export
 * @interface UpdateGarmentTagsInputExpected
 */
export interface UpdateGarmentTagsInputExpected {
  /**
   *
   * @type {UpdateGarmentTagsInputExpectedCategoryEnum}
   * @memberof UpdateGarmentTagsInputExpected
   */
  category?: UpdateGarmentTagsInputExpectedCategoryEnum | null
  /**
   *
   * @type {UpdateGarmentTagsInputExpectedSubtypeEnum}
   * @memberof UpdateGarmentTagsInputExpected
   */
  subtype?: UpdateGarmentTagsInputExpectedSubtypeEnum | null
  /**
   *
   * @type {UpdateGarmentTagsInputExpectedMaterialEnum}
   * @memberof UpdateGarmentTagsInputExpected
   */
  material?: UpdateGarmentTagsInputExpectedMaterialEnum | null
  /**
   *
   * @type {UpdateGarmentTagsInputExpectedComfortRangeEnum}
   * @memberof UpdateGarmentTagsInputExpected
   */
  comfortRange?: UpdateGarmentTagsInputExpectedComfortRangeEnum | null
}

/**
 * @export
 */
export const UpdateGarmentTagsInputExpectedCategoryEnum = {
  top: 'top',
  bottom: 'bottom',
  outerwear: 'outerwear',
  dress: 'dress',
  shoes: 'shoes',
  accessory: 'accessory',
} as const
export type UpdateGarmentTagsInputExpectedCategoryEnum =
  (typeof UpdateGarmentTagsInputExpectedCategoryEnum)[keyof typeof UpdateGarmentTagsInputExpectedCategoryEnum]

/**
 * @export
 */
export const UpdateGarmentTagsInputExpectedSubtypeEnum = {
  camisole: 'camisole',
  tank: 'tank',
  crop_top: 'crop-top',
  mini_skirt: 'mini-skirt',
  midi_skirt: 'midi-skirt',
  maxi_skirt: 'maxi-skirt',
  leggings: 'leggings',
  blazer: 'blazer',
  moto_jacket: 'moto-jacket',
  moto_boots: 'moto-boots',
  ankle_boots: 'ankle-boots',
  knee_boots: 'knee-boots',
  tights: 'tights',
  socks: 'socks',
} as const
export type UpdateGarmentTagsInputExpectedSubtypeEnum =
  (typeof UpdateGarmentTagsInputExpectedSubtypeEnum)[keyof typeof UpdateGarmentTagsInputExpectedSubtypeEnum]

/**
 * @export
 */
export const UpdateGarmentTagsInputExpectedMaterialEnum = {
  cotton: 'cotton',
  wool: 'wool',
  linen: 'linen',
  leather: 'leather',
  denim: 'denim',
  fleece: 'fleece',
  synthetic: 'synthetic',
  down: 'down',
  silk: 'silk',
} as const
export type UpdateGarmentTagsInputExpectedMaterialEnum =
  (typeof UpdateGarmentTagsInputExpectedMaterialEnum)[keyof typeof UpdateGarmentTagsInputExpectedMaterialEnum]

/**
 * @export
 */
export const UpdateGarmentTagsInputExpectedComfortRangeEnum = {
  cold: 'cold',
  cool: 'cool',
  mild: 'mild',
  warm: 'warm',
  hot: 'hot',
} as const
export type UpdateGarmentTagsInputExpectedComfortRangeEnum =
  (typeof UpdateGarmentTagsInputExpectedComfortRangeEnum)[keyof typeof UpdateGarmentTagsInputExpectedComfortRangeEnum]

/**
 *
 * @export
 * @interface UpdateGarmentTagsResponse
 */
export interface UpdateGarmentTagsResponse {
  /**
   *
   * @type {GarmentListResponseDataInner}
   * @memberof UpdateGarmentTagsResponse
   */
  data: GarmentListResponseDataInner
}
/**
 * Cross-field invariant enforced at runtime and NOT expressible in this schema: when quietHoursEnabled is true, quietHoursStart and quietHoursEnd must differ. JSON Schema has no operator comparing two sibling properties, so this rule is only visible here and in the 400 returned when it is violated.
 * @export
 * @interface UpdateNotificationPreferencesInput
 */
export interface UpdateNotificationPreferencesInput {
  /**
   *
   * @type {boolean}
   * @memberof UpdateNotificationPreferencesInput
   */
  quietHoursEnabled: boolean
  /**
   *
   * @type {boolean}
   * @memberof UpdateNotificationPreferencesInput
   */
  pushEnabled: boolean
  /**
   *
   * @type {string}
   * @memberof UpdateNotificationPreferencesInput
   */
  quietHoursStart: string
  /**
   *
   * @type {string}
   * @memberof UpdateNotificationPreferencesInput
   */
  quietHoursEnd: string
  /**
   * Invariant enforced at runtime and NOT expressible in this schema: the value must be a valid IANA timezone name as resolved by the host Intl database (for example America/New_York). Any other bounded string is rejected.
   * @type {string}
   * @memberof UpdateNotificationPreferencesInput
   */
  timezone: string
}
/**
 *
 * @export
 * @interface UpdateNotificationPreferencesResponse
 */
export interface UpdateNotificationPreferencesResponse {
  /**
   *
   * @type {UpdateNotificationPreferencesResponseData}
   * @memberof UpdateNotificationPreferencesResponse
   */
  data: UpdateNotificationPreferencesResponseData
}
/**
 *
 * @export
 * @interface UpdateNotificationPreferencesResponseData
 */
export interface UpdateNotificationPreferencesResponseData {
  /**
   *
   * @type {GetAlertPreferencesResponseDataPreferences}
   * @memberof UpdateNotificationPreferencesResponseData
   */
  preferences: GetAlertPreferencesResponseDataPreferences
}
/**
 *
 * @export
 * @interface UpdateOutfitCapsuleInput
 */
export interface UpdateOutfitCapsuleInput {
  /**
   * Trimmed and NFC-normalized before validation, then bounded to 1-60 extended grapheme clusters (user-perceived characters), not UTF-16 code units. A JSON Schema maxLength cannot express this: an emoji with a skin-tone modifier counts as one here and as four code units there. null bytes are rejected because PostgreSQL text cannot store them.
   * @type {string}
   * @memberof UpdateOutfitCapsuleInput
   */
  name?: string
  /**
   * Trimmed and NFC-normalized before validation, then bounded to 0-280 extended grapheme clusters (user-perceived characters), not UTF-16 code units. A JSON Schema maxLength cannot express this: an emoji with a skin-tone modifier counts as one here and as four code units there. null bytes are rejected because PostgreSQL text cannot store them.
   * @type {string}
   * @memberof UpdateOutfitCapsuleInput
   */
  description?: string | null
  /**
   *
   * @type {Array<UpdateOutfitCapsuleInputOccasionsEnum>}
   * @memberof UpdateOutfitCapsuleInput
   */
  occasions?: Array<UpdateOutfitCapsuleInputOccasionsEnum>
  /**
   * Collection invariant enforced at runtime and NOT expressible in this schema: garmentIds must contain no duplicates. JSON Schema uniqueItems would express this for a plain string array, but it is not emitted here, so the rule is only visible in this description and in the 400 returned when it is violated.
   * @type {Array<string>}
   * @memberof UpdateOutfitCapsuleInput
   */
  garmentIds?: Array<string>
  /**
   *
   * @type {boolean}
   * @memberof UpdateOutfitCapsuleInput
   */
  isFavorite?: boolean
}

/**
 * @export
 */
export const UpdateOutfitCapsuleInputOccasionsEnum = {
  work: 'work',
  casual: 'casual',
  formal: 'formal',
  sport: 'sport',
  travel: 'travel',
  evening: 'evening',
  outdoor: 'outdoor',
  home: 'home',
} as const
export type UpdateOutfitCapsuleInputOccasionsEnum =
  (typeof UpdateOutfitCapsuleInputOccasionsEnum)[keyof typeof UpdateOutfitCapsuleInputOccasionsEnum]

/**
 *
 * @export
 * @interface UpdatePremiumThemeInput
 */
export interface UpdatePremiumThemeInput {
  /**
   *
   * @type {PremiumThemeKey}
   * @memberof UpdatePremiumThemeInput
   */
  theme: PremiumThemeKey | null
}

/**
 *
 * @export
 * @interface UpdatePremiumThemeResponse
 */
export interface UpdatePremiumThemeResponse {
  /**
   *
   * @type {PremiumTheme}
   * @memberof UpdatePremiumThemeResponse
   */
  data: PremiumTheme
}
/**
 * Cross-field invariants enforced at runtime and NOT expressible in this schema: (1) at least one property must be present, so an empty patch body is rejected rather than treated as a no-op; (2) locationKey, latitude, longitude, and timezone form one identity group and must be sent all together or not at all, because updating a coordinate without its key would leave the row internally inconsistent.
 * @export
 * @interface UpdateSavedLocationInput
 */
export interface UpdateSavedLocationInput {
  /**
   *
   * @type {string}
   * @memberof UpdateSavedLocationInput
   */
  label?: string
  /**
   *
   * @type {string}
   * @memberof UpdateSavedLocationInput
   */
  locationKey?: string
  /**
   *
   * @type {number}
   * @memberof UpdateSavedLocationInput
   */
  latitude?: number
  /**
   *
   * @type {number}
   * @memberof UpdateSavedLocationInput
   */
  longitude?: number
  /**
   *
   * @type {string}
   * @memberof UpdateSavedLocationInput
   */
  timezone?: string
  /**
   *
   * @type {string}
   * @memberof UpdateSavedLocationInput
   */
  city?: string | null
  /**
   *
   * @type {string}
   * @memberof UpdateSavedLocationInput
   */
  region?: string | null
  /**
   *
   * @type {string}
   * @memberof UpdateSavedLocationInput
   */
  country?: string | null
  /**
   *
   * @type {number}
   * @memberof UpdateSavedLocationInput
   */
  sortOrder?: number
}
/**
 *
 * @export
 * @interface UpdateSavedLocationResponse
 */
export interface UpdateSavedLocationResponse {
  /**
   *
   * @type {ListSavedLocationsResponseDataInner}
   * @memberof UpdateSavedLocationResponse
   */
  data: ListSavedLocationsResponseDataInner
}
/**
 *
 * @export
 * @interface UpdateSilhouetteSlidersInput
 */
export interface UpdateSilhouetteSlidersInput {
  /**
   *
   * @type {number}
   * @memberof UpdateSilhouetteSlidersInput
   */
  heightSlider: number
  /**
   *
   * @type {number}
   * @memberof UpdateSilhouetteSlidersInput
   */
  buildSlider: number
}
/**
 * Only supplied style preference fields are updated.
 * @export
 * @interface UpdateStyleProfileInput
 */
export interface UpdateStyleProfileInput {
  /**
   *
   * @type {UpdateStyleProfileInputMoodEnum}
   * @memberof UpdateStyleProfileInput
   */
  mood?: UpdateStyleProfileInputMoodEnum | null
  /**
   *
   * @type {UpdateStyleProfileInputPaletteEnum}
   * @memberof UpdateStyleProfileInput
   */
  palette?: UpdateStyleProfileInputPaletteEnum | null
  /**
   *
   * @type {UpdateStyleProfileInputTextureEnum}
   * @memberof UpdateStyleProfileInput
   */
  texture?: UpdateStyleProfileInputTextureEnum | null
  /**
   *
   * @type {UpdateStyleProfileInputFitEnum}
   * @memberof UpdateStyleProfileInput
   */
  fit?: UpdateStyleProfileInputFitEnum | null
  /**
   * The pieces the member prefers to avoid. Each choice may appear once.
   * @type {Array<UpdateStyleProfileInputAvoidEnum>}
   * @memberof UpdateStyleProfileInput
   */
  avoid?: Array<UpdateStyleProfileInputAvoidEnum>
}

/**
 * @export
 */
export const UpdateStyleProfileInputMoodEnum = {
  active: 'active',
  chic: 'chic',
  cozy: 'cozy',
  classic: 'classic',
} as const
export type UpdateStyleProfileInputMoodEnum =
  (typeof UpdateStyleProfileInputMoodEnum)[keyof typeof UpdateStyleProfileInputMoodEnum]

/**
 * @export
 */
export const UpdateStyleProfileInputPaletteEnum = {
  neutral: 'neutral',
  colorful: 'colorful',
} as const
export type UpdateStyleProfileInputPaletteEnum =
  (typeof UpdateStyleProfileInputPaletteEnum)[keyof typeof UpdateStyleProfileInputPaletteEnum]

/**
 * @export
 */
export const UpdateStyleProfileInputTextureEnum = {
  smooth: 'smooth',
  textured: 'textured',
} as const
export type UpdateStyleProfileInputTextureEnum =
  (typeof UpdateStyleProfileInputTextureEnum)[keyof typeof UpdateStyleProfileInputTextureEnum]

/**
 * @export
 */
export const UpdateStyleProfileInputFitEnum = {
  fitted: 'fitted',
  relaxed: 'relaxed',
} as const
export type UpdateStyleProfileInputFitEnum =
  (typeof UpdateStyleProfileInputFitEnum)[keyof typeof UpdateStyleProfileInputFitEnum]

/**
 * @export
 */
export const UpdateStyleProfileInputAvoidEnum = {
  crop_top: 'crop-top',
  mini_skirt: 'mini-skirt',
  leggings: 'leggings',
} as const
export type UpdateStyleProfileInputAvoidEnum =
  (typeof UpdateStyleProfileInputAvoidEnum)[keyof typeof UpdateStyleProfileInputAvoidEnum]

/**
 *
 * @export
 * @interface UpdateTripPackingInput
 */
export interface UpdateTripPackingInput {
  /**
   *
   * @type {UpdateTripPackingInputKindEnum}
   * @memberof UpdateTripPackingInput
   */
  kind: UpdateTripPackingInputKindEnum
  /**
   *
   * @type {string}
   * @memberof UpdateTripPackingInput
   */
  itemId: string
  /**
   *
   * @type {boolean}
   * @memberof UpdateTripPackingInput
   */
  checked: boolean
  /**
   *
   * @type {number}
   * @memberof UpdateTripPackingInput
   */
  revision: number
}

/**
 * @export
 */
export const UpdateTripPackingInputKindEnum = {
  garment: 'garment',
  catalog: 'catalog',
} as const
export type UpdateTripPackingInputKindEnum =
  (typeof UpdateTripPackingInputKindEnum)[keyof typeof UpdateTripPackingInputKindEnum]

/**
 *
 * @export
 * @interface UpdateWardrobeOnboardingStateInput
 */
export interface UpdateWardrobeOnboardingStateInput {
  /**
   *
   * @type {UpdateWardrobeOnboardingStateInputTargetStepEnum}
   * @memberof UpdateWardrobeOnboardingStateInput
   */
  targetStep: UpdateWardrobeOnboardingStateInputTargetStepEnum
  /**
   *
   * @type {boolean}
   * @memberof UpdateWardrobeOnboardingStateInput
   */
  usedStarterWardrobe?: boolean
}

/**
 * @export
 */
export const UpdateWardrobeOnboardingStateInputTargetStepEnum = {
  permission: 'permission',
  capture: 'capture',
  tagging: 'tagging',
  silhouette: 'silhouette',
  complete: 'complete',
} as const
export type UpdateWardrobeOnboardingStateInputTargetStepEnum =
  (typeof UpdateWardrobeOnboardingStateInputTargetStepEnum)[keyof typeof UpdateWardrobeOnboardingStateInputTargetStepEnum]

/**
 *
 * @export
 * @interface UploadCommitConflictError
 */
export interface UploadCommitConflictError {
  /**
   *
   * @type {UploadCommitConflictErrorStatusCodeEnum}
   * @memberof UploadCommitConflictError
   */
  statusCode: UploadCommitConflictErrorStatusCodeEnum
  /**
   *
   * @type {UploadCommitConflictErrorMessageEnum}
   * @memberof UploadCommitConflictError
   */
  message: UploadCommitConflictErrorMessageEnum
  /**
   *
   * @type {UploadCommitConflictErrorErrorEnum}
   * @memberof UploadCommitConflictError
   */
  error: UploadCommitConflictErrorErrorEnum
}

/**
 * @export
 */
export const UploadCommitConflictErrorStatusCodeEnum = {
  NUMBER_409: 409,
} as const
export type UploadCommitConflictErrorStatusCodeEnum =
  (typeof UploadCommitConflictErrorStatusCodeEnum)[keyof typeof UploadCommitConflictErrorStatusCodeEnum]

/**
 * @export
 */
export const UploadCommitConflictErrorMessageEnum = {
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED',
  UPLOAD_ALREADY_CLAIMED: 'UPLOAD_ALREADY_CLAIMED',
  UPLOAD_BYTES_MISSING: 'UPLOAD_BYTES_MISSING',
  UPLOAD_SESSION_EXPIRED: 'UPLOAD_SESSION_EXPIRED',
  UPLOAD_IN_PROGRESS: 'UPLOAD_IN_PROGRESS',
} as const
export type UploadCommitConflictErrorMessageEnum =
  (typeof UploadCommitConflictErrorMessageEnum)[keyof typeof UploadCommitConflictErrorMessageEnum]

/**
 * @export
 */
export const UploadCommitConflictErrorErrorEnum = {
  Conflict: 'Conflict',
} as const
export type UploadCommitConflictErrorErrorEnum =
  (typeof UploadCommitConflictErrorErrorEnum)[keyof typeof UploadCommitConflictErrorErrorEnum]

/**
 *
 * @export
 * @interface UploadCommitUnprocessableError
 */
export interface UploadCommitUnprocessableError {
  /**
   *
   * @type {UploadCommitUnprocessableErrorStatusCodeEnum}
   * @memberof UploadCommitUnprocessableError
   */
  statusCode: UploadCommitUnprocessableErrorStatusCodeEnum
  /**
   *
   * @type {UploadCommitUnprocessableErrorMessageEnum}
   * @memberof UploadCommitUnprocessableError
   */
  message: UploadCommitUnprocessableErrorMessageEnum
  /**
   *
   * @type {UploadCommitUnprocessableErrorErrorEnum}
   * @memberof UploadCommitUnprocessableError
   */
  error: UploadCommitUnprocessableErrorErrorEnum
}

/**
 * @export
 */
export const UploadCommitUnprocessableErrorStatusCodeEnum = {
  NUMBER_422: 422,
} as const
export type UploadCommitUnprocessableErrorStatusCodeEnum =
  (typeof UploadCommitUnprocessableErrorStatusCodeEnum)[keyof typeof UploadCommitUnprocessableErrorStatusCodeEnum]

/**
 * @export
 */
export const UploadCommitUnprocessableErrorMessageEnum = {
  IMAGE_SIZE_MISMATCH: 'IMAGE_SIZE_MISMATCH',
  IMAGE_CHECKSUM_MISMATCH: 'IMAGE_CHECKSUM_MISMATCH',
  IMAGE_DIMENSIONS_INVALID: 'IMAGE_DIMENSIONS_INVALID',
  IMAGE_NOT_PORTRAIT_FRAMED: 'IMAGE_NOT_PORTRAIT_FRAMED',
  IMAGE_DECODE_FAILED: 'IMAGE_DECODE_FAILED',
} as const
export type UploadCommitUnprocessableErrorMessageEnum =
  (typeof UploadCommitUnprocessableErrorMessageEnum)[keyof typeof UploadCommitUnprocessableErrorMessageEnum]

/**
 * @export
 */
export const UploadCommitUnprocessableErrorErrorEnum = {
  Unprocessable_Entity: 'Unprocessable Entity',
} as const
export type UploadCommitUnprocessableErrorErrorEnum =
  (typeof UploadCommitUnprocessableErrorErrorEnum)[keyof typeof UploadCommitUnprocessableErrorErrorEnum]

/**
 *
 * @export
 * @interface UploadCommitUnsupportedMediaTypeError
 */
export interface UploadCommitUnsupportedMediaTypeError {
  /**
   *
   * @type {UploadCommitUnsupportedMediaTypeErrorStatusCodeEnum}
   * @memberof UploadCommitUnsupportedMediaTypeError
   */
  statusCode: UploadCommitUnsupportedMediaTypeErrorStatusCodeEnum
  /**
   *
   * @type {UploadCommitUnsupportedMediaTypeErrorMessageEnum}
   * @memberof UploadCommitUnsupportedMediaTypeError
   */
  message: UploadCommitUnsupportedMediaTypeErrorMessageEnum
  /**
   *
   * @type {UploadCommitUnsupportedMediaTypeErrorErrorEnum}
   * @memberof UploadCommitUnsupportedMediaTypeError
   */
  error: UploadCommitUnsupportedMediaTypeErrorErrorEnum
}

/**
 * @export
 */
export const UploadCommitUnsupportedMediaTypeErrorStatusCodeEnum = {
  NUMBER_415: 415,
} as const
export type UploadCommitUnsupportedMediaTypeErrorStatusCodeEnum =
  (typeof UploadCommitUnsupportedMediaTypeErrorStatusCodeEnum)[keyof typeof UploadCommitUnsupportedMediaTypeErrorStatusCodeEnum]

/**
 * @export
 */
export const UploadCommitUnsupportedMediaTypeErrorMessageEnum = {
  UNSUPPORTED_IMAGE_TYPE: 'UNSUPPORTED_IMAGE_TYPE',
} as const
export type UploadCommitUnsupportedMediaTypeErrorMessageEnum =
  (typeof UploadCommitUnsupportedMediaTypeErrorMessageEnum)[keyof typeof UploadCommitUnsupportedMediaTypeErrorMessageEnum]

/**
 * @export
 */
export const UploadCommitUnsupportedMediaTypeErrorErrorEnum = {
  Unsupported_Media_Type: 'Unsupported Media Type',
} as const
export type UploadCommitUnsupportedMediaTypeErrorErrorEnum =
  (typeof UploadCommitUnsupportedMediaTypeErrorErrorEnum)[keyof typeof UploadCommitUnsupportedMediaTypeErrorErrorEnum]

/**
 *
 * @export
 * @interface UserPreferencesInput
 */
export interface UserPreferencesInput {
  /**
   *
   * @type {UserPreferencesInputLocaleEnum}
   * @memberof UserPreferencesInput
   */
  locale: UserPreferencesInputLocaleEnum
}

/**
 * @export
 */
export const UserPreferencesInputLocaleEnum = {
  en_US: 'en-US',
  en_CA: 'en-CA',
  es_419: 'es-419',
  fr_CA: 'fr-CA',
  fr_FR: 'fr-FR',
  tr_TR: 'tr-TR',
  de_DE: 'de-DE',
  it_IT: 'it-IT',
  pt_BR: 'pt-BR',
  pt_PT: 'pt-PT',
} as const
export type UserPreferencesInputLocaleEnum =
  (typeof UserPreferencesInputLocaleEnum)[keyof typeof UserPreferencesInputLocaleEnum]

/**
 *
 * @export
 * @interface UserPreferencesResponse
 */
export interface UserPreferencesResponse {
  /**
   *
   * @type {UserPreferencesResponseSuccessEnum}
   * @memberof UserPreferencesResponse
   */
  success: UserPreferencesResponseSuccessEnum
}

/**
 * @export
 */
export const UserPreferencesResponseSuccessEnum = {
  true: true,
} as const
export type UserPreferencesResponseSuccessEnum =
  (typeof UserPreferencesResponseSuccessEnum)[keyof typeof UserPreferencesResponseSuccessEnum]

/**
 *
 * @export
 * @interface UserProfileResponse
 */
export interface UserProfileResponse {
  /**
   *
   * @type {UserProfileResponseUser}
   * @memberof UserProfileResponse
   */
  user: UserProfileResponseUser
  /**
   *
   * @type {Array<UserProfileResponseLinkedGuardiansInner>}
   * @memberof UserProfileResponse
   */
  linkedGuardians: Array<UserProfileResponseLinkedGuardiansInner>
  /**
   *
   * @type {Array<UserProfileResponseLinkedTeensInner>}
   * @memberof UserProfileResponse
   */
  linkedTeens: Array<UserProfileResponseLinkedTeensInner>
}
/**
 *
 * @export
 * @interface UserProfileResponseLinkedGuardiansInner
 */
export interface UserProfileResponseLinkedGuardiansInner {
  /**
   *
   * @type {string}
   * @memberof UserProfileResponseLinkedGuardiansInner
   */
  guardianId: string
  /**
   *
   * @type {UserProfileResponseLinkedGuardiansInnerStatusEnum}
   * @memberof UserProfileResponseLinkedGuardiansInner
   */
  status: UserProfileResponseLinkedGuardiansInnerStatusEnum
  /**
   *
   * @type {string}
   * @memberof UserProfileResponseLinkedGuardiansInner
   */
  consentGrantedAt: string | null
}

/**
 * @export
 */
export const UserProfileResponseLinkedGuardiansInnerStatusEnum = {
  pending: 'pending',
  granted: 'granted',
  revoked: 'revoked',
} as const
export type UserProfileResponseLinkedGuardiansInnerStatusEnum =
  (typeof UserProfileResponseLinkedGuardiansInnerStatusEnum)[keyof typeof UserProfileResponseLinkedGuardiansInnerStatusEnum]

/**
 *
 * @export
 * @interface UserProfileResponseLinkedTeensInner
 */
export interface UserProfileResponseLinkedTeensInner {
  /**
   *
   * @type {string}
   * @memberof UserProfileResponseLinkedTeensInner
   */
  teenId: string
  /**
   *
   * @type {UserProfileResponseLinkedTeensInnerStatusEnum}
   * @memberof UserProfileResponseLinkedTeensInner
   */
  status: UserProfileResponseLinkedTeensInnerStatusEnum
  /**
   *
   * @type {string}
   * @memberof UserProfileResponseLinkedTeensInner
   */
  consentGrantedAt: string | null
}

/**
 * @export
 */
export const UserProfileResponseLinkedTeensInnerStatusEnum = {
  pending: 'pending',
  granted: 'granted',
  revoked: 'revoked',
} as const
export type UserProfileResponseLinkedTeensInnerStatusEnum =
  (typeof UserProfileResponseLinkedTeensInnerStatusEnum)[keyof typeof UserProfileResponseLinkedTeensInnerStatusEnum]

/**
 *
 * @export
 * @interface UserProfileResponseUser
 */
export interface UserProfileResponseUser {
  /**
   *
   * @type {string}
   * @memberof UserProfileResponseUser
   */
  id: string
  /**
   *
   * @type {string}
   * @memberof UserProfileResponseUser
   */
  email: string
  /**
   *
   * @type {string}
   * @memberof UserProfileResponseUser
   */
  displayName: string | null
  /**
   *
   * @type {string}
   * @memberof UserProfileResponseUser
   */
  birthdate: string | null
  /**
   *
   * @type {UserProfileResponseUserRoleEnum}
   * @memberof UserProfileResponseUser
   */
  role: UserProfileResponseUserRoleEnum
}

/**
 * @export
 */
export const UserProfileResponseUserRoleEnum = {
  guardian: 'guardian',
  teen: 'teen',
  moderator: 'moderator',
  admin: 'admin',
} as const
export type UserProfileResponseUserRoleEnum =
  (typeof UserProfileResponseUserRoleEnum)[keyof typeof UserProfileResponseUserRoleEnum]

/**
 *
 * @export
 * @interface WardrobeOnboardingStateResponse
 */
export interface WardrobeOnboardingStateResponse {
  /**
   *
   * @type {WardrobeOnboardingStateResponseData}
   * @memberof WardrobeOnboardingStateResponse
   */
  data: WardrobeOnboardingStateResponseData
}
/**
 * @type WardrobeOnboardingStateResponseData
 * One variant per lifecycle status. The correlations between status, currentStep, startedAt, completedAt and revision are expressed by the variants themselves rather than enforced by an invisible runtime check, so an invalid combination such as a completed state with a null completedAt is unrepresentable in the generated types.
 * @export
 */
export type WardrobeOnboardingStateResponseData =
  | WardrobeOnboardingStateResponseDataOneOf
  | WardrobeOnboardingStateResponseDataOneOf1
  | WardrobeOnboardingStateResponseDataOneOf2
/**
 *
 * @export
 * @interface WardrobeOnboardingStateResponseDataOneOf
 */
export interface WardrobeOnboardingStateResponseDataOneOf {
  /**
   *
   * @type {WardrobeOnboardingStateResponseDataOneOfStatusEnum}
   * @memberof WardrobeOnboardingStateResponseDataOneOf
   */
  status: WardrobeOnboardingStateResponseDataOneOfStatusEnum
  /**
   *
   * @type {WardrobeOnboardingStateResponseDataOneOfCurrentStepEnum}
   * @memberof WardrobeOnboardingStateResponseDataOneOf
   */
  currentStep: WardrobeOnboardingStateResponseDataOneOfCurrentStepEnum
  /**
   *
   * @type {boolean}
   * @memberof WardrobeOnboardingStateResponseDataOneOf
   */
  usedStarterWardrobe: boolean
  /**
   *
   * @type {number}
   * @memberof WardrobeOnboardingStateResponseDataOneOf
   */
  garmentsCapturedCount: number
  /**
   *
   * @type {null}
   * @memberof WardrobeOnboardingStateResponseDataOneOf
   */
  startedAt: null
  /**
   *
   * @type {null}
   * @memberof WardrobeOnboardingStateResponseDataOneOf
   */
  completedAt: null
  /**
   *
   * @type {WardrobeOnboardingStateResponseDataOneOfRevisionEnum}
   * @memberof WardrobeOnboardingStateResponseDataOneOf
   */
  revision: WardrobeOnboardingStateResponseDataOneOfRevisionEnum
}

/**
 * @export
 */
export const WardrobeOnboardingStateResponseDataOneOfStatusEnum = {
  not_started: 'not_started',
} as const
export type WardrobeOnboardingStateResponseDataOneOfStatusEnum =
  (typeof WardrobeOnboardingStateResponseDataOneOfStatusEnum)[keyof typeof WardrobeOnboardingStateResponseDataOneOfStatusEnum]

/**
 * @export
 */
export const WardrobeOnboardingStateResponseDataOneOfCurrentStepEnum = {
  permission: 'permission',
} as const
export type WardrobeOnboardingStateResponseDataOneOfCurrentStepEnum =
  (typeof WardrobeOnboardingStateResponseDataOneOfCurrentStepEnum)[keyof typeof WardrobeOnboardingStateResponseDataOneOfCurrentStepEnum]

/**
 * @export
 */
export const WardrobeOnboardingStateResponseDataOneOfRevisionEnum = {
  NUMBER_0: 0,
} as const
export type WardrobeOnboardingStateResponseDataOneOfRevisionEnum =
  (typeof WardrobeOnboardingStateResponseDataOneOfRevisionEnum)[keyof typeof WardrobeOnboardingStateResponseDataOneOfRevisionEnum]

/**
 *
 * @export
 * @interface WardrobeOnboardingStateResponseDataOneOf1
 */
export interface WardrobeOnboardingStateResponseDataOneOf1 {
  /**
   *
   * @type {WardrobeOnboardingStateResponseDataOneOf1StatusEnum}
   * @memberof WardrobeOnboardingStateResponseDataOneOf1
   */
  status: WardrobeOnboardingStateResponseDataOneOf1StatusEnum
  /**
   *
   * @type {WardrobeOnboardingStateResponseDataOneOf1CurrentStepEnum}
   * @memberof WardrobeOnboardingStateResponseDataOneOf1
   */
  currentStep: WardrobeOnboardingStateResponseDataOneOf1CurrentStepEnum
  /**
   *
   * @type {boolean}
   * @memberof WardrobeOnboardingStateResponseDataOneOf1
   */
  usedStarterWardrobe: boolean
  /**
   *
   * @type {number}
   * @memberof WardrobeOnboardingStateResponseDataOneOf1
   */
  garmentsCapturedCount: number
  /**
   *
   * @type {string}
   * @memberof WardrobeOnboardingStateResponseDataOneOf1
   */
  startedAt: string
  /**
   *
   * @type {null}
   * @memberof WardrobeOnboardingStateResponseDataOneOf1
   */
  completedAt: null
  /**
   *
   * @type {number}
   * @memberof WardrobeOnboardingStateResponseDataOneOf1
   */
  revision: number
}

/**
 * @export
 */
export const WardrobeOnboardingStateResponseDataOneOf1StatusEnum = {
  in_progress: 'in_progress',
} as const
export type WardrobeOnboardingStateResponseDataOneOf1StatusEnum =
  (typeof WardrobeOnboardingStateResponseDataOneOf1StatusEnum)[keyof typeof WardrobeOnboardingStateResponseDataOneOf1StatusEnum]

/**
 * @export
 */
export const WardrobeOnboardingStateResponseDataOneOf1CurrentStepEnum = {
  permission: 'permission',
  capture: 'capture',
  tagging: 'tagging',
  silhouette: 'silhouette',
} as const
export type WardrobeOnboardingStateResponseDataOneOf1CurrentStepEnum =
  (typeof WardrobeOnboardingStateResponseDataOneOf1CurrentStepEnum)[keyof typeof WardrobeOnboardingStateResponseDataOneOf1CurrentStepEnum]

/**
 *
 * @export
 * @interface WardrobeOnboardingStateResponseDataOneOf2
 */
export interface WardrobeOnboardingStateResponseDataOneOf2 {
  /**
   *
   * @type {WardrobeOnboardingStateResponseDataOneOf2StatusEnum}
   * @memberof WardrobeOnboardingStateResponseDataOneOf2
   */
  status: WardrobeOnboardingStateResponseDataOneOf2StatusEnum
  /**
   *
   * @type {WardrobeOnboardingStateResponseDataOneOf2CurrentStepEnum}
   * @memberof WardrobeOnboardingStateResponseDataOneOf2
   */
  currentStep: WardrobeOnboardingStateResponseDataOneOf2CurrentStepEnum
  /**
   *
   * @type {boolean}
   * @memberof WardrobeOnboardingStateResponseDataOneOf2
   */
  usedStarterWardrobe: boolean
  /**
   *
   * @type {number}
   * @memberof WardrobeOnboardingStateResponseDataOneOf2
   */
  garmentsCapturedCount: number
  /**
   *
   * @type {string}
   * @memberof WardrobeOnboardingStateResponseDataOneOf2
   */
  startedAt: string
  /**
   *
   * @type {string}
   * @memberof WardrobeOnboardingStateResponseDataOneOf2
   */
  completedAt: string
  /**
   *
   * @type {number}
   * @memberof WardrobeOnboardingStateResponseDataOneOf2
   */
  revision: number
}

/**
 * @export
 */
export const WardrobeOnboardingStateResponseDataOneOf2StatusEnum = {
  completed: 'completed',
} as const
export type WardrobeOnboardingStateResponseDataOneOf2StatusEnum =
  (typeof WardrobeOnboardingStateResponseDataOneOf2StatusEnum)[keyof typeof WardrobeOnboardingStateResponseDataOneOf2StatusEnum]

/**
 * @export
 */
export const WardrobeOnboardingStateResponseDataOneOf2CurrentStepEnum = {
  complete: 'complete',
} as const
export type WardrobeOnboardingStateResponseDataOneOf2CurrentStepEnum =
  (typeof WardrobeOnboardingStateResponseDataOneOf2CurrentStepEnum)[keyof typeof WardrobeOnboardingStateResponseDataOneOf2CurrentStepEnum]

/**
 *
 * @export
 * @interface WearLogInput
 */
export interface WearLogInput {
  /**
   *
   * @type {WearLogSelection}
   * @memberof WearLogInput
   */
  selection: WearLogSelection
  /**
   * IANA time zone identifier, for example Europe/Istanbul. Validated against the host tz database; an unknown zone is rejected.
   * @type {string}
   * @memberof WearLogInput
   */
  timeZone: string
  /**
   * The member-local date from the wear status read.
   * @type {string}
   * @memberof WearLogInput
   */
  wornOn: string
}
/**
 *
 * @export
 * @interface WearLogResponse
 */
export interface WearLogResponse {
  /**
   *
   * @type {WearLogResponseData}
   * @memberof WearLogResponse
   */
  data: WearLogResponseData
}
/**
 *
 * @export
 * @interface WearLogResponseData
 */
export interface WearLogResponseData {
  /**
   * The member-local date from the wear status read.
   * @type {string}
   * @memberof WearLogResponseData
   */
  wornOn: string
  /**
   *
   * @type {boolean}
   * @memberof WearLogResponseData
   */
  logged: boolean
  /**
   *
   * @type {string}
   * @memberof WearLogResponseData
   */
  savedLookId: string | null
  /**
   *
   * @type {string}
   * @memberof WearLogResponseData
   */
  actionId: string | null
}
/**
 * @type WearLogSelection
 *
 * @export
 */
export type WearLogSelection =
  | ({ kind: 'saved-look' } & SavedLookWearSelection)
  | ({ kind: 'today' } & TodayWearSelection)
/**
 *
 * @export
 * @interface WearLogStatusInput
 */
export interface WearLogStatusInput {
  /**
   *
   * @type {WearLogSelection}
   * @memberof WearLogStatusInput
   */
  selection: WearLogSelection
  /**
   * IANA time zone identifier, for example Europe/Istanbul. Validated against the host tz database; an unknown zone is rejected.
   * @type {string}
   * @memberof WearLogStatusInput
   */
  timeZone: string
}
/**
 *
 * @export
 * @interface WearLogUndoInput
 */
export interface WearLogUndoInput {
  /**
   *
   * @type {WearLogSelection}
   * @memberof WearLogUndoInput
   */
  selection: WearLogSelection
  /**
   * IANA time zone identifier, for example Europe/Istanbul. Validated against the host tz database; an unknown zone is rejected.
   * @type {string}
   * @memberof WearLogUndoInput
   */
  timeZone: string
  /**
   * The member-local date from the wear status read.
   * @type {string}
   * @memberof WearLogUndoInput
   */
  wornOn: string
  /**
   *
   * @type {string}
   * @memberof WearLogUndoInput
   */
  actionId: string
}
/**
 *
 * @export
 * @interface WeatherAlert
 */
export interface WeatherAlert {
  /**
   *
   * @type {string}
   * @memberof WeatherAlert
   */
  event: string
  /**
   *
   * @type {string}
   * @memberof WeatherAlert
   */
  description: string
  /**
   *
   * @type {string}
   * @memberof WeatherAlert
   */
  start: string
  /**
   *
   * @type {string}
   * @memberof WeatherAlert
   */
  end: string
  /**
   *
   * @type {WeatherAlertSeverityEnum}
   * @memberof WeatherAlert
   */
  severity?: WeatherAlertSeverityEnum
}

/**
 * @export
 */
export const WeatherAlertSeverityEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type WeatherAlertSeverityEnum =
  (typeof WeatherAlertSeverityEnum)[keyof typeof WeatherAlertSeverityEnum]

/**
 *
 * @export
 */
export const WeatherCondition = {
  clear: 'clear',
  partly_cloudy: 'partly_cloudy',
  cloudy: 'cloudy',
  fog: 'fog',
  drizzle: 'drizzle',
  rain: 'rain',
  sleet: 'sleet',
  snow: 'snow',
  thunderstorm: 'thunderstorm',
  wind: 'wind',
  unknown: 'unknown',
} as const
export type WeatherCondition = (typeof WeatherCondition)[keyof typeof WeatherCondition]

/**
 *
 * @export
 * @interface WeatherCurrent
 */
export interface WeatherCurrent {
  /**
   *
   * @type {number}
   * @memberof WeatherCurrent
   */
  temperature: number
  /**
   *
   * @type {WeatherCurrentConditionEnum}
   * @memberof WeatherCurrent
   */
  condition: WeatherCurrentConditionEnum
}

/**
 * @export
 */
export const WeatherCurrentConditionEnum = {
  clear: 'clear',
  partly_cloudy: 'partly_cloudy',
  cloudy: 'cloudy',
  fog: 'fog',
  drizzle: 'drizzle',
  rain: 'rain',
  sleet: 'sleet',
  snow: 'snow',
  thunderstorm: 'thunderstorm',
  wind: 'wind',
  unknown: 'unknown',
} as const
export type WeatherCurrentConditionEnum =
  (typeof WeatherCurrentConditionEnum)[keyof typeof WeatherCurrentConditionEnum]

/**
 *
 * @export
 * @interface WeatherHourlyEntry
 */
export interface WeatherHourlyEntry {
  /**
   *
   * @type {string}
   * @memberof WeatherHourlyEntry
   */
  forecastAt: string
  /**
   *
   * @type {number}
   * @memberof WeatherHourlyEntry
   */
  temperature: number
  /**
   *
   * @type {number}
   * @memberof WeatherHourlyEntry
   */
  feelsLike: number
  /**
   *
   * @type {number}
   * @memberof WeatherHourlyEntry
   */
  precipitationProbability: number
  /**
   *
   * @type {number}
   * @memberof WeatherHourlyEntry
   */
  precipitationAmount: number
  /**
   *
   * @type {number}
   * @memberof WeatherHourlyEntry
   */
  windSpeed: number
  /**
   *
   * @type {number}
   * @memberof WeatherHourlyEntry
   */
  windGust: number | null
  /**
   *
   * @type {WeatherHourlyEntryConditionEnum}
   * @memberof WeatherHourlyEntry
   */
  condition: WeatherHourlyEntryConditionEnum
  /**
   *
   * @type {string}
   * @memberof WeatherHourlyEntry
   */
  providerWeatherCode: string
}

/**
 * @export
 */
export const WeatherHourlyEntryConditionEnum = {
  clear: 'clear',
  partly_cloudy: 'partly_cloudy',
  cloudy: 'cloudy',
  fog: 'fog',
  drizzle: 'drizzle',
  rain: 'rain',
  sleet: 'sleet',
  snow: 'snow',
  thunderstorm: 'thunderstorm',
  wind: 'wind',
  unknown: 'unknown',
} as const
export type WeatherHourlyEntryConditionEnum =
  (typeof WeatherHourlyEntryConditionEnum)[keyof typeof WeatherHourlyEntryConditionEnum]

/**
 *
 * @export
 */
export const WeatherProvider = {
  openweather: 'openweather',
  weatherapi: 'weatherapi',
} as const
export type WeatherProvider = (typeof WeatherProvider)[keyof typeof WeatherProvider]

/**
 *
 * @export
 * @interface WeatherSnapshot
 */
export interface WeatherSnapshot {
  /**
   *
   * @type {string}
   * @memberof WeatherSnapshot
   */
  locationKey: string
  /**
   *
   * @type {number}
   * @memberof WeatherSnapshot
   */
  latitude: number
  /**
   *
   * @type {number}
   * @memberof WeatherSnapshot
   */
  longitude: number
  /**
   *
   * @type {string}
   * @memberof WeatherSnapshot
   */
  timezone: string
  /**
   *
   * @type {WeatherSnapshotProviderEnum}
   * @memberof WeatherSnapshot
   */
  provider: WeatherSnapshotProviderEnum
  /**
   *
   * @type {string}
   * @memberof WeatherSnapshot
   */
  providerUpdatedAt: string
  /**
   *
   * @type {string}
   * @memberof WeatherSnapshot
   */
  fetchedAt: string
  /**
   *
   * @type {WeatherSnapshotCurrent}
   * @memberof WeatherSnapshot
   */
  current: WeatherSnapshotCurrent
  /**
   *
   * @type {Array<WeatherSnapshotHourlyInner>}
   * @memberof WeatherSnapshot
   */
  hourly: FixedLengthArray<WeatherSnapshotHourlyInner, 48>
  /**
   *
   * @type {Array<WeatherSnapshotAlertsInner>}
   * @memberof WeatherSnapshot
   */
  alerts: Array<WeatherSnapshotAlertsInner>
}

/**
 * @export
 */
export const WeatherSnapshotProviderEnum = {
  openweather: 'openweather',
  weatherapi: 'weatherapi',
} as const
export type WeatherSnapshotProviderEnum =
  (typeof WeatherSnapshotProviderEnum)[keyof typeof WeatherSnapshotProviderEnum]

/**
 *
 * @export
 * @interface WeatherSnapshotAlertsInner
 */
export interface WeatherSnapshotAlertsInner {
  /**
   *
   * @type {string}
   * @memberof WeatherSnapshotAlertsInner
   */
  event: string
  /**
   *
   * @type {string}
   * @memberof WeatherSnapshotAlertsInner
   */
  description: string
  /**
   *
   * @type {string}
   * @memberof WeatherSnapshotAlertsInner
   */
  start: string
  /**
   *
   * @type {string}
   * @memberof WeatherSnapshotAlertsInner
   */
  end: string
  /**
   *
   * @type {WeatherSnapshotAlertsInnerSeverityEnum}
   * @memberof WeatherSnapshotAlertsInner
   */
  severity?: WeatherSnapshotAlertsInnerSeverityEnum
}

/**
 * @export
 */
export const WeatherSnapshotAlertsInnerSeverityEnum = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type WeatherSnapshotAlertsInnerSeverityEnum =
  (typeof WeatherSnapshotAlertsInnerSeverityEnum)[keyof typeof WeatherSnapshotAlertsInnerSeverityEnum]

/**
 *
 * @export
 * @interface WeatherSnapshotCurrent
 */
export interface WeatherSnapshotCurrent {
  /**
   *
   * @type {number}
   * @memberof WeatherSnapshotCurrent
   */
  temperature: number
  /**
   *
   * @type {WeatherSnapshotCurrentConditionEnum}
   * @memberof WeatherSnapshotCurrent
   */
  condition: WeatherSnapshotCurrentConditionEnum
}

/**
 * @export
 */
export const WeatherSnapshotCurrentConditionEnum = {
  clear: 'clear',
  partly_cloudy: 'partly_cloudy',
  cloudy: 'cloudy',
  fog: 'fog',
  drizzle: 'drizzle',
  rain: 'rain',
  sleet: 'sleet',
  snow: 'snow',
  thunderstorm: 'thunderstorm',
  wind: 'wind',
  unknown: 'unknown',
} as const
export type WeatherSnapshotCurrentConditionEnum =
  (typeof WeatherSnapshotCurrentConditionEnum)[keyof typeof WeatherSnapshotCurrentConditionEnum]

/**
 *
 * @export
 * @interface WeatherSnapshotHourlyInner
 */
export interface WeatherSnapshotHourlyInner {
  /**
   *
   * @type {string}
   * @memberof WeatherSnapshotHourlyInner
   */
  forecastAt: string
  /**
   *
   * @type {number}
   * @memberof WeatherSnapshotHourlyInner
   */
  temperature: number
  /**
   *
   * @type {number}
   * @memberof WeatherSnapshotHourlyInner
   */
  feelsLike: number
  /**
   *
   * @type {number}
   * @memberof WeatherSnapshotHourlyInner
   */
  precipitationProbability: number
  /**
   *
   * @type {number}
   * @memberof WeatherSnapshotHourlyInner
   */
  precipitationAmount: number
  /**
   *
   * @type {number}
   * @memberof WeatherSnapshotHourlyInner
   */
  windSpeed: number
  /**
   *
   * @type {number}
   * @memberof WeatherSnapshotHourlyInner
   */
  windGust: number | null
  /**
   *
   * @type {WeatherSnapshotHourlyInnerConditionEnum}
   * @memberof WeatherSnapshotHourlyInner
   */
  condition: WeatherSnapshotHourlyInnerConditionEnum
  /**
   *
   * @type {string}
   * @memberof WeatherSnapshotHourlyInner
   */
  providerWeatherCode: string
}

/**
 * @export
 */
export const WeatherSnapshotHourlyInnerConditionEnum = {
  clear: 'clear',
  partly_cloudy: 'partly_cloudy',
  cloudy: 'cloudy',
  fog: 'fog',
  drizzle: 'drizzle',
  rain: 'rain',
  sleet: 'sleet',
  snow: 'snow',
  thunderstorm: 'thunderstorm',
  wind: 'wind',
  unknown: 'unknown',
} as const
export type WeatherSnapshotHourlyInnerConditionEnum =
  (typeof WeatherSnapshotHourlyInnerConditionEnum)[keyof typeof WeatherSnapshotHourlyInnerConditionEnum]

/**
 *
 * @export
 */
export const WindTolerance = {
  low: 'low',
  medium: 'medium',
  high: 'high',
} as const
export type WindTolerance = (typeof WindTolerance)[keyof typeof WindTolerance]
