/* eslint-disable import/export -- the rule reads `export type *` beside a named list as a duplicate;
   TypeScript rejects real duplicates. Lists stay explicit: see testing/shared-entry-points.spec.ts
   in @couture/api-client. */
// Story 6.16 guest wardrobe and outfit preview: catalog, art, policy, state and strings
// shared by web and mobile.
export type * from './types'
export {
  SAMPLE_GARMENT_CATEGORIES,
  SAMPLE_GARMENT_MATERIALS,
  SAMPLE_COLLECTIONS,
  SAMPLE_COLLECTION_FILTERS,
  SAMPLE_STYLE_OPTIONS,
  sampleStylePreferencesSchema,
  SAMPLE_ART_KEYS,
  SAMPLE_GARMENT_ID_PATTERN,
  SAMPLE_LOOK_ID_PATTERN,
  sampleProvenanceSchema,
  sampleGarmentSchema,
  sampleLookSchema,
  sampleCatalogSchema,
} from './types'
export { SAMPLE_CATALOG, SAMPLE_CATALOG_VERSION } from './catalog'
export type * from './art'
export {
  SAMPLE_ART_VIEWBOX,
  SAMPLE_ART,
  SAMPLE_CATEGORY_FALLBACK_ART,
  SAMPLE_FALLBACK_COLORS,
  resolveSampleArt,
} from './art'
export type * from './selector'
export {
  SAMPLE_POLICY_VERSION,
  SAMPLE_WEATHER_KEYS,
  COMMUNITY_SAMPLE_WEATHER_KEYS,
  SAMPLE_WEATHER,
  DEFAULT_SAMPLE_COMFORT,
  buildSampleContext,
  garmentSuitsRange,
  sampleSwapCandidates,
  selectSampleOutfit,
  nextSampleLook,
  hasAppliedSampleSwaps,
  sampleFeedbackProgress,
  toggleSampleVote,
} from './selector'
export type * from './display'
export {
  SAMPLE_SWAP_INITIAL_LIMIT,
  sampleGarmentType,
  sampleWardrobeCategories,
  sampleWardrobeItems,
  sampleOutfitSwapOptions,
  sampleSwapDisplay,
} from './display'
export type * from './state'
export {
  GUEST_PREVIEW_SCHEMA_VERSION,
  GUEST_PREVIEW_RETENTION_MS,
  GUEST_PREVIEW_MAX_BYTES,
  GUEST_PREVIEW_VIEWS,
  GUEST_PREVIEW_CONVERSION_INTENT,
  GUEST_PREVIEW_GARMENT_INTENT,
  guestPreviewStateSchema,
  createGuestPreviewState,
  resetGuestPreviewState,
  isGuestPreviewExpired,
  parseGuestPreviewState,
  normalizeGuestPreviewState,
  serializeGuestPreviewState,
  toSampleSelectionInput,
  parsePreviewFrom,
  evaluateGuestPreviewGate,
  withoutConversionIntent,
} from './state'
export type * from './store'
export { createGuestPreviewStore } from './store'
export type * from './birthdate-handoff'
export { createGuestPreviewBirthdateHandoff } from './birthdate-handoff'
export type * from './format'
export {
  resolveGuestPreviewLocale,
  getGuestPreviewStrings,
  formatPreviewString,
  formatSampleTemperature,
  getWeatherChance,
  formatRainChance,
  sampleGarmentText,
  sampleLookText,
  formatSampleExplanation,
} from './format'
export type * from './carryover'
export { sameComfort, applyComfortCarryover } from './carryover'
export type * from './first-run-save'
export {
  GUEST_PREVIEW_SAVE_INTENT,
  guestPreviewComfortSchema,
  guestLookSaveIntentSchema,
  guestLookStyleRows,
  beginGuestLookSave,
  isGuestLookAvailable,
  guestPreviewReviewProposal,
  completeGuestLookSave,
} from './first-run-save'
export type * from './member-outfit'
export {
  COMMUNITY_SAMPLE_WEATHER_BY_BAND,
  createMemberSampleOutfit,
  communitySampleOutfits,
  updateMemberSampleOutfit,
  reopenMemberSampleOutfit,
  rotateMemberSampleOutfit,
  swapMemberSampleGarment,
  memberSampleWardrobeChoices,
  applyMemberSampleGarment,
  undoMemberSampleSwaps,
} from './member-outfit'
export type * from './member-lookbook'
export {
  TODAY_WARDROBE_READ_TIMEOUT_MS,
  memberLookbookDraftKey,
  readMemberLookbookDraft,
  createMemberLookbook,
  memberLookbookOutfitDraft,
  resolveMemberLookbookDraft,
  isMemberLookbookDraftEdited,
  canShuffleMemberLookbook,
  shuffleMemberLookbook,
  memberLookbookWeatherReason,
  isSmallLookbookCloset,
} from './member-lookbook'
export type * from './member-lookbook-ranking'
export {
  MEMBER_LOOKBOOK_DESCRIPTION_CHOICES,
  memberLookbookRankingSchema,
  memberLookbookRankingInput,
  memberLookbookRankingCandidates,
  validateMemberLookbookRanking,
  createMemberLookbookRanking,
  presentMemberLookbookRanking,
} from './member-lookbook-ranking'
export type * from './member-lookbook-strings'
export { getMemberLookbookStrings } from './member-lookbook-strings'
export type * from './bookmarks'
export {
  MAX_SAMPLE_BOOKMARK_BYTES,
  sampleBookmarksSchema,
  parseSampleBookmarks,
  keepSampleBookmarks,
  saveSampleBookmark,
  openSampleBookmark,
} from './bookmarks'
export type * from './saved-looks'
export {
  createIdempotencyKey,
  createDeterministicIdempotencyKey,
  memberSampleBookmarksStorageKeys,
  parseMemberSampleBookmarksStorageKey,
  parseStylePieceStorageKey,
  doesSavedLookResolve,
  parseLegacyHomeSampleBookmarksForImport,
  parseLegacyStylePieceRecipesForImport,
  buildStylePieceSavedLookInput,
  buildHomeSampleSavedLookInput,
  savedLookToStylePieceRecipe,
  savedStylePieceEditorRecipe,
  reopenStylePieceRecipe,
  reopenStylePieceAnchor,
  stylePieceLookHasCurrentCompanions,
  savedLookToSampleBookmark,
  savedLookMatchesStylePiece,
  savedLookMatchesHomeSample,
} from './saved-looks'
export type * from './today-outfit'
export {
  todayCatalogSlot,
  buildTodaySlots,
  todaySwapOptions,
  todaySlotCatalogItem,
  todaySlotSignature,
  applyTodaySlotEdits,
  todayLocalDate,
  todayForecastPeriods,
  todayRitualAnchorDate,
  todayScenarioWeather,
  todayLookNameKey,
  buildTodaySaveAttempt,
} from './today-outfit'
export type * from './outfit-figure'
export {
  OUTFIT_FIGURE_WIDTH,
  OUTFIT_FIGURE_HEIGHT,
  OUTFIT_FIGURE_VIEWBOX,
  OUTFIT_FIGURE_FORM,
  outfitFigureLayers,
  plannerOutfitFigurePieces,
} from './outfit-figure'
export type * from './today-strings'
export { getTodayOutfitStrings, formatTodayWornOn } from './today-strings'
export type * from './style-one-piece'
export {
  STYLE_PIECE_WEATHER_KEYS,
  MAX_STYLE_PIECE_STORAGE_BYTES,
  isStylePieceTagged,
  stylePieceAnchor,
  nextStylePiecePhotoExpiry,
  stylePieceOwnedCompanions,
  selectStylePieceAnchor,
  scheduleStylePiecePhotoExpiry,
  createStylePieceRefresh,
  isStylePieceOwnedCompanion,
  stylePieceLooks,
  initialStylePieceWeather,
  stylePieceSwapOptions,
  stylePieceCompanionSuitsWeather,
  stylePieceCompanionOptions,
  applyStylePieceRecipe,
  visibleStylePieceLooks,
  stylePieceOccasionLooks,
  stylePieceRecipeKey,
  parseStylePieceRecipes,
  saveStylePieceRecipe,
  stylePieceStorageKey,
} from './style-one-piece'
export type * from './style-one-piece-strings'
export { getStylePieceStrings } from './style-one-piece-strings'
export type * from './garment-alt'
export {
  GARMENT_ALT_STRINGS,
  formatGarmentCategory,
  formatGarmentAlt,
} from './garment-alt'
export type * from './garment-detail'
export {
  garmentTagDraft,
  garmentTagsEqual,
  formatGarmentTagLabels,
  classifyGarmentTagSaveError,
} from './garment-detail'
export type * from './closet-filters'
export { resetUnavailableClosetSubtype, filterCloset } from './closet-filters'
export type * from './garment-subtypes'
export {
  GARMENT_SUBTYPES_BY_CATEGORY,
  GARMENT_SUBTYPES,
  garmentSubtypesForCategory,
  garmentSubtypeMatchesCategory,
  preferGarmentSubtypes,
} from './garment-subtypes'
export type * from './garment-subtype-strings'
export { garmentSubtypeStrings } from './garment-subtype-strings'
export type * from './garment-tag-selection'
export {
  confidentGarmentTag,
  resolveGarmentSubtypeSelection,
} from './garment-tag-selection'
export type * from './garment-tagging-strings'
export { garmentTaggingStrings } from './garment-tagging-strings'
export { GUEST_PREVIEW_LOCALES, GUEST_PREVIEW_STRINGS } from './strings'
export type { GuestPreviewLocale, GuestPreviewStrings } from './strings'
export type * from './style-profile'
export {
  STYLE_AVOID_OPTIONS,
  STYLE_TEMPERATURE_OPTIONS,
  STYLE_PALETTE_SWATCHES,
  STYLE_TUNE_GROUPS,
  STYLE_TUNE_STEPS,
  styleLocalDay,
  activeStyleDay,
  shouldShowStyleSample,
  styleProfileSelection,
  styleSampleWeather,
  styleForecastSampleWeather,
  styleChoiceGarment,
  toggleStyleTuneChoice,
  styleTuneSelected,
  styleTunePatch,
} from './style-profile'
export type * from './style-profile-store'
export { createStyleProfileStore } from './style-profile-store'
export type * from './style-profile-strings'
export { getStyleProfileStrings } from './style-profile-strings'
