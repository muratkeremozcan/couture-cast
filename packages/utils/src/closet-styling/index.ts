/* eslint-disable import/export -- the rule reads `export type *` beside a named list as a duplicate;
   TypeScript rejects real duplicates. Lists stay explicit: see testing/shared-entry-points.spec.ts
   in @couture/api-client. */
// Story CC-9.1: Style my closet, shared by web, native and the API.
export type * from './request'
export {
  CLOSET_REQUEST_MAX_LENGTH,
  CLOSET_FORECAST_DAYS,
  CLOSET_OCCASIONS,
  CLOSET_PERIODS,
  CLOSET_WEATHER,
  CLOSET_WEATHER_KEYS,
  closetTermKey,
  closetClearedKey,
  emptyClosetConstraints,
  addClosetDays,
  parseClosetRequest,
} from './request'
export type * from './forecast'
export { closetForecast } from './forecast'
export type * from './select'
export {
  CLOSET_SLOT_ORDER,
  isCompleteClosetOutfit,
  matchClosetTerm,
  closetWeatherUsed,
  styleCloset,
  closetSwapOptions,
  swapClosetPiece,
  isClosetLookCurrent,
  editedClosetLooks,
} from './select'
export type * from './saved'
export {
  isClosetLookId,
  closetLookId,
  isClosetExampleWeather,
  closetSavedWeather,
  buildClosetSavedLookInput,
} from './saved'
export type * from './strings'
export {
  formatClosetString,
  getClosetStylingStrings,
  closetRequestTextSupported,
  closetTermLabel,
} from './strings'
export type * from './view'
export {
  CLOSET_TERM_GROUPS,
  closetOccasionLabel,
  closetWeatherLabel,
  closetLookTitle,
  closetPieceName,
  closetIssueText,
  closetIssueTerms,
  closetNoticeText,
  closetTermText,
  closetMissingText,
  editClosetConstraints,
  addClosetTerm,
  removeClosetTerm,
  pickClosetPiece,
  closetDayOptions,
  closetTermOptions,
  clearClosetPiece,
  closetResultSummary,
} from './view'
export type { ClosetGarmentWord } from './vocabulary'
