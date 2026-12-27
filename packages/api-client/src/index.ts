/* eslint-disable import/export -- the rule reads `export type *` beside a named list as a duplicate;
   TypeScript rejects real duplicates. Lists stay explicit: see testing/shared-entry-points.spec.ts
   in @couture/api-client. */
// Step 15 step 4 owner:
// re-export the stable package surface here so apps do not import generated internals directly.
export {
  garmentCategoryEnum,
  garmentMaterialEnum,
  garmentComfortRangeEnum,
  capsuleOccasionEnum,
  GARMENT_TAGGING_ANALYSIS_VERSION,
  garmentTagSuggestionSnapshotSchema,
  garmentListResponseSchema,
  suggestGarmentTagsDataSchema,
  suggestGarmentTagsResponseSchema,
  updateGarmentTagsInputSchema,
  updateGarmentTagsResponseSchema,
  ownerUserIdPathParamsSchema,
  capsuleIdPathParamsSchema,
  createOutfitCapsuleInputSchema,
  capsuleGarmentSchema,
  outfitCapsuleSchema,
  outfitCapsuleResponseSchema,
  listOutfitCapsulesQuerySchema,
  outfitCapsuleListResponseSchema,
  updateOutfitCapsuleInputSchema,
  favoriteOutfitCapsuleInputSchema,
  type GarmentItemContract,
  type SuggestGarmentTagsData,
  type SuggestGarmentTagsSuggestedData,
  type SuggestGarmentTagsManualData,
  type GarmentCategory,
  type GarmentMaterial,
  type GarmentComfortRange,
  type CapsuleOccasion,
  type CapsuleGarmentContract,
  type OutfitCapsuleContract,
  type ListOutfitCapsulesQuery,
} from './contracts/http/wardrobe'
export {
  savedLookSourceEnum,
  savedLookAvailabilityStatusEnum,
  savedLookSlotKindEnum,
  savedLookNeedsReviewReasonEnum,
  savedLookCompositionSlotInputSchema,
  savedLookCompositionSlotSchema,
  savedLookAnchorSnapshotSchema,
  savedLookComfortSchema,
  createSavedLookInputSchema,
  savedLookSchema,
  listSavedLooksQuerySchema,
  savedLookIdPathParamsSchema,
  savedLookResponseSchema,
  savedLookListResponseSchema,
  savedLookBadRequestErrorSchema,
  savedLookNotFoundErrorSchema,
  savedLookConflictErrorSchema,
  savedLookPreconditionFailedErrorSchema,
  savedLookPreconditionRequiredErrorSchema,
  registerSavedLooksContracts,
  type SavedLookSource,
  type SavedLookAvailabilityStatus,
  type SavedLookSlotKind,
  type SavedLookNeedsReviewReason,
  type SavedLookCompositionSlotInput,
  type SavedLookCompositionSlotContract,
  type SavedLookAnchorSnapshotContract,
  type SavedLookComfortContract,
  type ParsedCreateSavedLookInput,
  type SavedLookContract,
  type ListSavedLooksQuery,
} from './contracts/http/saved-looks'
export * from './generated'
export {
  closetInsightsInventoryKey,
  readClosetInsights,
  isClosetInsightsDenied,
} from './closet-insights-client'
export {
  photoAiConsentResponseSchema,
  type PhotoAiFeature,
  type PhotoAiInputClass,
} from './contracts/http/photo-ai-consent'
export { requestPhotoAiConsent } from './photo-ai-consent-client'
export { createDenialGate, onMemberDenial, reportMemberDenial } from './member-denial'
export {
  PENDING_DELETION_KEY,
  fetchAccountDeletionNotice,
  parsePendingDeletions,
  settlePendingDeletion,
  storageKeyNames,
  readAccountDeletionStatus,
  submitAccountDeletion,
  type AccountDeletionOutcome,
  type AccountDeletionStatusOutcome,
  type PendingDeletion,
  type PendingDeletionOutcome,
} from './account-deletion-client'
export { createApiClient, communityCommentsClient } from './client'
export type { ApiClientAccessToken, ApiClientOptions } from './client'
export type * from './types/analytics-events'
export {
  analyticsEventNameSchema,
  ritualCreatedEventSchema,
  wardrobeUploadStartedEventSchema,
  alertReceivedEventSchema,
  moderationActionEventSchema,
  guardianConsentGrantedEventSchema,
  profileCompletedEventSchema,
  firstOutfitGeneratedEventSchema,
  forecastViewedEventSchema,
  alertSentEventSchema,
  locationSwitchedEventSchema,
  locationSavedOutcomeSchema,
  locationSavedEventSchema,
  locationSearchFailedOutcomeSchema,
  locationSearchFailedEventSchema,
  apiErrorOccurredEventSchema,
  localeSwitchedEventSchema,
  garmentUploadCompletedEventSchema,
  garmentTaggingCompletedEventSchema,
  wardrobeCapsuleCreatedEventSchema,
  wardrobeCapsuleUpdatedEventSchema,
  wardrobeCapsuleDeletedEventSchema,
  wardrobeCapsuleFavoriteChangedEventSchema,
  wardrobeCapsuleRecommendedEventSchema,
  wardrobeCapsuleRecommendationViewedEventSchema,
  wardrobeCapsuleRecommendationSelectedEventSchema,
  wardrobeOnboardingStartedEventSchema,
  wardrobeOnboardingCompletedEventSchema,
  affiliateCtaShownRecommendationEventSchema,
  affiliateCtaShownCommunityEventSchema,
  affiliateCtaShownEventSchema,
  affiliateCtaClickedRecommendationEventSchema,
  affiliateCtaClickedCommunityEventSchema,
  affiliateCtaClickedEventSchema,
  affiliateConversionRecordedEventSchema,
  premiumSubscribeTappedEventSchema,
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
  communityPostAllocatedEventSchema,
  communityPostSubmittedEventSchema,
  communityPostPublishedEventSchema,
  communityPostReportedEventSchema,
  communityPostWithdrawnEventSchema,
  communitySpotlightViewedEventSchema,
  communitySpotlightOpenedEventSchema,
  communityChallengeParticipatedEventSchema,
  communityReactionEventNameSchema,
  communityReactionEventPropertiesSchema,
  communityReactionSinkPropertiesSchema,
  communityReactionEventSchema,
  SHARE_CARD_SHARED_EVENT,
  shareCardShareClientSchema,
  shareCardShareTargetSchema,
  shareCardShareOutcomeSchema,
  SHARE_CARD_SHARE_VALID_TARGETS,
  SHARE_CARD_SHARE_OUTCOME_CLIENTS,
  shareCardSharedEventSchema,
  shareCardSharedPropertiesSchema,
  GUEST_PREVIEW_STARTED_EVENT,
  GUEST_PREVIEW_INTERACTED_EVENT,
  GUEST_PREVIEW_SIGNUP_CLICKED_EVENT,
  guestPreviewPlatformSchema,
  guestPreviewCatalogVersionSchema,
  guestPreviewActionSchema,
  guestPreviewControlSchema,
  guestPreviewSignupActionSchema,
  guestPreviewStartedEventSchema,
  guestPreviewInteractedEventSchema,
  guestPreviewSignupClickedEventSchema,
  analyticsEventSchemas,
  ritualCreatedPropertiesSchema,
  wardrobeUploadStartedPropertiesSchema,
  alertReceivedPropertiesSchema,
  moderationActionPropertiesSchema,
  guardianConsentGrantedPropertiesSchema,
  profileCompletedPropertiesSchema,
  firstOutfitGeneratedPropertiesSchema,
  forecastViewedPropertiesSchema,
  alertSentPropertiesSchema,
  locationSwitchedPropertiesSchema,
  locationSavedPropertiesSchema,
  locationSearchFailedPropertiesSchema,
  apiErrorOccurredPropertiesSchema,
  localeSwitchedPropertiesSchema,
  garmentUploadCompletedPropertiesSchema,
  garmentTaggingCompletedPropertiesSchema,
  wardrobeCapsuleCreatedPropertiesSchema,
  wardrobeCapsuleUpdatedPropertiesSchema,
  wardrobeCapsuleDeletedPropertiesSchema,
  wardrobeCapsuleFavoriteChangedPropertiesSchema,
  wardrobeCapsuleRecommendedPropertiesSchema,
  wardrobeCapsuleRecommendationViewedPropertiesSchema,
  wardrobeCapsuleRecommendationSelectedPropertiesSchema,
  wardrobeOnboardingStartedPropertiesSchema,
  wardrobeOnboardingCompletedPropertiesSchema,
  affiliateCtaShownPropertiesSchema,
  affiliateCtaClickedPropertiesSchema,
  affiliateConversionRecordedPropertiesSchema,
  premiumSubscribeTappedPropertiesSchema,
  premiumCheckoutStartedPropertiesSchema,
  premiumEntitlementActivatedPropertiesSchema,
  premiumEntitlementDeactivatedPropertiesSchema,
  premiumThemeSelectedPropertiesSchema,
  paletteAnalysisCompletedPropertiesSchema,
  advisorOfferClickedPropertiesSchema,
  advisorRecommendationActedPropertiesSchema,
  premiumPlannerViewedPropertiesSchema,
  premiumPlannerDayReshuffledPropertiesSchema,
  communityFeedViewedPropertiesSchema,
  communityCardOpenedPropertiesSchema,
  communityPostAllocatedPropertiesSchema,
  communityPostSubmittedPropertiesSchema,
  communityPostPublishedPropertiesSchema,
  communityPostReportedPropertiesSchema,
  communityPostWithdrawnPropertiesSchema,
  communitySpotlightViewedPropertiesSchema,
  communitySpotlightOpenedPropertiesSchema,
  communityChallengeParticipatedPropertiesSchema,
  SHARE_CARD_SHARED_ALLOWED_PROPERTIES,
  communityCommentEventNameSchema,
  communityCommentEventPropertiesSchema,
  trackGuestPreviewStarted,
  trackGuestPreviewInteracted,
  trackGuestPreviewSignupClicked,
  trackRitualCreated,
  trackWardrobeUploadStarted,
  trackAlertReceived,
  trackModerationAction,
  trackGuardianConsentGranted,
  trackProfileCompleted,
  trackFirstOutfitGenerated,
  trackForecastViewed,
  trackAlertSent,
  trackLocationSwitched,
  trackLocationSaved,
  trackLocationSearchFailed,
  trackApiErrorOccurred,
  trackLocaleSwitched,
  trackGarmentUploadCompleted,
  trackGarmentTaggingCompleted,
  trackWardrobeCapsuleCreated,
  trackWardrobeCapsuleUpdated,
  trackWardrobeCapsuleDeleted,
  trackWardrobeCapsuleFavoriteChanged,
  trackWardrobeCapsuleRecommended,
  trackWardrobeCapsuleRecommendationViewed,
  trackWardrobeCapsuleRecommendationSelected,
  trackWardrobeOnboardingStarted,
  trackWardrobeOnboardingCompleted,
  trackAffiliateCtaShown,
  trackAffiliateCtaClicked,
  trackAffiliateConversionRecorded,
  trackShareCardShared,
  sanitizeShareCardSharedProperties,
  trackPremiumSubscribeTapped,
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
  trackCommunityPostAllocated,
  trackCommunityPostSubmitted,
  trackCommunityPostPublished,
  trackCommunityPostReported,
  trackCommunityPostWithdrawn,
  trackCommunitySpotlightViewed,
  trackCommunitySpotlightOpened,
  trackCommunityChallengeParticipated,
  trackCommunityReaction,
} from './types/analytics-events'
export type * from './analytics-privacy'
export {
  EXCEPTION_MESSAGE_PLACEHOLDER,
  ANALYTICS_EVENT_PROPERTIES,
  webAnalyticsPrivacyFilter,
  mobileAnalyticsPrivacyFilter,
  analyticsRouteUrl,
  analyticsOriginUrl,
  analyticsEventNames,
  createAnalyticsPrivacyFilter,
} from './analytics-privacy'
export type * from './analytics-routes'
export {
  WEB_ANALYTICS_ROUTES,
  MOBILE_ANALYTICS_ROUTES,
  UNKNOWN_ANALYTICS_ROUTE,
  ANALYTICS_ROUTE_PARAMETER,
  templateAnalyticsRoute,
} from './analytics-routes'
export type * from './types/deep-link-targets'
export {
  resolveWeatherAlertDeepLinkTarget,
  resolveCommunityCardDeepLinkTarget,
} from './types/deep-link-targets'
export type * from './types/socket-events'
export {
  lookbookNewEventSchema,
  ritualUpdateEventSchema,
  alertWeatherEventSchema,
  socketEventSchemas,
  communityDoorbellSchema,
  communityAvailabilitySchema,
} from './types/socket-events'
export type * from './realtime/polling-service'
export { PollingService } from './realtime/polling-service'
export { CommunityReactionState } from './community-reaction-state'
export type { ReactionControls, ReactionControlState } from './community-reaction-state'

export type * from './community-comments-state'
export {
  CommunityCommentsState,
  commentSessionIdentity,
} from './community-comments-state'
export type * from './community-sync-client'
export { communitySyncClient } from './community-sync-client'
export type * from './community-sync-state'
export { CommunityRequestSuperseded, CommunitySyncState } from './community-sync-state'
export type * from './community-verification'
export {
  COMMUNITY_VERIFICATION_BOUND_MS,
  COMMUNITY_SOCKET_REVALIDATION_MS,
  CommunityVerification,
} from './community-verification'
export type * from './community-notification-responses'
export { CommunityNotificationResponses } from './community-notification-responses'
export type * from './realtime/community-transport'
export { connectCommunityTransport } from './realtime/community-transport'
export type * from './realtime/premium-transport'
export {
  connectPremiumTransport,
  createSharedPremiumTransport,
  coalescePremiumReads,
} from './realtime/premium-transport'
export type * from './community-notification-settings'
export {
  communityPreferenceChanges,
  communityDeviceTimezoneDraft,
  isCommunityPreferenceConflict,
  communityPreferenceFailureKey,
  rebaseCommunityPreferenceDraft,
} from './community-notification-settings'
export type * from './request-deadline'
export {
  abortError,
  withRequestDeadline,
  withCommunityDescriptionDeadline,
} from './request-deadline'
export type * from './http-response'
export { isHttpResponse, errorResponse } from './http-response'
export type * from './community-unavailable-retry'
export {
  COMMUNITY_UNAVAILABLE_MAX_RETRY_SECONDS,
  retryOnceWhenCommunityUnavailable,
  communityUnavailableRetrySeconds,
} from './community-unavailable-retry'
export type * from './community-spotlight-teaser-state'
export {
  SPOTLIGHT_TEASER_EXPIRY_MS,
  SPOTLIGHT_TEASER_REREAD_MS,
  SPOTLIGHT_TEASER_READ_FLOOR_MS,
  SpotlightTeaserState,
  spotlightTeaserValueOf,
} from './community-spotlight-teaser-state'
export {
  SHARE_CARD_MAX_BYTES,
  shareCardSourceSchema,
  shareCardDigestSchema,
  prepareShareCardInputSchema,
  preparedShareCardSchema,
  prepareShareCardResponseSchema,
  shareCardCapabilitiesSchema,
  shareCardCapabilitiesResponseSchema,
  registerShareCardsContracts,
} from './contracts/http/share-cards'
export type {
  ShareCardSource,
  PreparedShareCard,
  ShareCardCapabilities,
} from './contracts/http/share-cards'
export type * from './share-cards-client'
export {
  SHARE_CARD_CAPABILITIES_DEADLINE_MS,
  shareCardsClient,
} from './share-cards-client'
export type * from './share-card-png'
export { validateShareCardPng, decodeShareCardBase64 } from './share-card-png'
export { requestStyleProfile } from './style-profile-client'
export { requestLookIdeas } from './look-ideas-client'
export { createTodayWearSelection, createWearLogControl } from './wear-log-client'
export {
  createFlatLayClient,
  FlatLayCapture,
  type FlatLayCaptureState,
} from './flat-lay-capture'
export {
  createClosetImportClient,
  ClosetImportCapture,
  isClosetImportRowOpen,
  type ClosetImportError,
  type ClosetImportRow,
  type ClosetImportState,
} from './closet-import-capture'
export { createTripsClient, TripsPlan } from './trips-client'

export { outfitFigureMediaRequest } from './outfit-figure-media'
