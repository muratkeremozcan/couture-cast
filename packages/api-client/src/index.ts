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
export { createApiClient, communityCommentsClient } from './client'
export type { ApiClientAccessToken, ApiClientOptions } from './client'
export * from './types/analytics-events'
export * from './analytics-privacy'
export * from './analytics-routes'
export * from './types/deep-link-targets'
export * from './types/socket-events'
export * from './realtime/polling-service'
export { CommunityReactionState } from './community-reaction-state'
export type { ReactionControls, ReactionControlState } from './community-reaction-state'

export * from './community-comments-state'

export * from './community-sync-client'
export * from './community-sync-state'
export * from './community-verification'
export * from './community-notification-responses'
export * from './realtime/community-transport'
export * from './realtime/premium-transport'

export * from './community-notification-settings'
export * from './request-deadline'
export * from './http-response'
export * from './community-unavailable-retry'
export * from './community-spotlight-teaser-state'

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
export * from './share-cards-client'
export * from './share-card-png'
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
