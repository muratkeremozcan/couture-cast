import type { Prisma, PrismaClient } from '@prisma/client'

export declare function resetMobileE2EFlowState(
  prisma: PrismaClient,
  userId: string
): Promise<void>

export declare const MOBILE_E2E_BASELINE_LOCATION: {
  label: string
  location_key: string
  latitude: number
  longitude: number
  timezone: string
  city: string
  region: string
  country: string
}

export declare function mobileE2EBaselineLocationRequestBody(): {
  label: string
  locationKey: string
  latitude: number
  longitude: number
  timezone: string
  city: string
  region: string
  country: string
}

export declare function clearMobileE2ELocations(
  prisma: PrismaClient,
  userId: string,
  sentinelKeySuffix: string
): Promise<void>

export declare function restoreMobileE2EBaselineLocation(
  prisma: PrismaClient,
  userId: string
): Promise<void>

export declare function locationCaptureWeatherDoubleCause(observed: {
  before: { geocoding: number; forecast: number }
  requests: {
    geocoding: { seq: number; query: string }[]
    forecast: { seq: number; latitude: number | null; longitude: number | null }[]
  }
  query: string
  place: { lat: number; lon: number }
}): string | undefined

export declare const LOCATION_CAPTURE_FLOW: 'maestro/location-capture.yaml'

export declare const COMMUNITY_COMMENTS_FLOW: 'maestro/community-comments.yaml'

export declare const USE_MY_LOCATION_FLOW: 'maestro/location-use-my-location.yaml'

/** Story 7.6: the flow that deletes its own seeded dress (7.6-MAE-001). */
export declare const GARMENT_DELETE_FLOW: 'maestro/garment-delete-flow.yaml'

/** Story CC-9.2: the flow that ends with the closet import steps. */
export declare const GARMENT_CAPTURE_FLOW: 'maestro/garment-capture-flow.yaml'

export declare const CLOSET_IMPORT_KEY_PREFIX: 'closet-import:'

export declare function removeImportedGarments(
  prisma: PrismaClient,
  userId: string
): Promise<void>

/** Why an API cannot run the closet import steps, or undefined when it can. */
export declare function closetImportSourceCause(
  apiBaseUrl: string,
  accessToken: string | undefined,
  request?: typeof fetch
): Promise<string | undefined>

export declare const PREMIUM_THEME_GALLERY_FLOW: 'maestro/premium-theme-gallery.yaml'

export declare const PREMIUM_THEME_LOCKED_FLOW: 'maestro/premium-theme-locked.yaml'

export declare const PREMIUM_PLANNER_WEEK_FLOW: 'maestro/premium-planner-week.yaml'

export declare const PALETTE_ADVISOR_ENTITLED_FLOW: 'maestro/palette-advisor-entitled.yaml'

export declare function assertMobileE2EPlannerWeekReshuffled(
  prisma: PrismaClient,
  userId: string
): Promise<void>

export declare function assertMobileE2EPaletteConsent(
  prisma: PrismaClient,
  userId: string
): Promise<void>

/** Story 8.8: a flow's repository-relative path with forward slashes. */
export declare function canonicalFlowPath(flowPath: string, root?: string): string

/** Story 8.8: the flows with per-flow state hooks, which a multi-device run runs serially. */
export declare const FLOW_STATE_HOOKED_FLOWS: readonly string[]

export declare function partitionParallelSuiteFlows(
  flows: string[],
  serialFlows: readonly string[]
): { sharded: string[]; serial: string[] }

export declare function mobileE2EPremiumEntitlement(
  userId: string,
  now?: Date
): Record<string, unknown>

export declare function seedMobileE2EPremiumEntitlement(
  prisma: PrismaClient,
  userId: string
): Promise<void>

export declare function removeMobileE2EPremiumState(
  prisma: PrismaClient,
  userId: string
): Promise<void>

/** Story 8.8: the premium rows the final identity cleanup deletes first. */
export declare function removeMobileE2EPremiumRows(
  tx: PrismaClient,
  userId: string
): Promise<void>

export declare const GARMENT_DELETE_TARGET_CATEGORY: 'dress'

/** The fixture's reserved garment ID for this member. */
export declare function garmentDeleteFixtureId(userId: string): string

export declare function seedGarmentDeleteTarget(
  prisma: PrismaClient,
  userId: string
): Promise<string>

export declare function removeGarmentDeleteTarget(
  prisma: PrismaClient,
  userId: string
): Promise<void>

export declare function waitForGarmentDeleteTargetGone(
  prisma: PrismaClient,
  userId: string,
  options?: {
    timeoutMs?: number
    intervalMs?: number
    sleep?: (ms: number) => Promise<void>
  }
): Promise<void>

export declare const USE_MY_LOCATION_DEVICE: Readonly<{
  latitude: number
  longitude: number
}>

export declare const USE_MY_LOCATION_ROUNDED: Readonly<{
  latitude: number
  longitude: number
}>

export declare function useMyLocationWeatherDoubleCause(observed: {
  before: { geocoding: number }
  requests: {
    geocoding: { seq: number; query: string; latitude?: number; longitude?: number }[]
  }
  device?: { latitude: number; longitude: number }
  city?: string
}): string | undefined

export declare const COMMUNITY_COMMENTS_LONG_ROOT: string

export type CommunityCommentsLongRootTarget = { postId: string; authorId: string }

export declare const COMMUNITY_COMMENTS_LONG_ROOT_TARGET: Readonly<CommunityCommentsLongRootTarget>

export type CommunityCommentFixtureCleanup = (
  tx: Prisma.TransactionClient,
  commentIds: string[]
) => Promise<void>

export declare function seedCommunityCommentsLongRoot(
  prisma: PrismaClient,
  cleanupComments: CommunityCommentFixtureCleanup,
  target?: CommunityCommentsLongRootTarget
): Promise<void>

export declare function removeCommunityCommentsLongRoot(
  prisma: PrismaClient,
  cleanupComments: CommunityCommentFixtureCleanup,
  target?: CommunityCommentsLongRootTarget
): Promise<void>

export type MobileE2EFlowStateHook = {
  before: (prisma: PrismaClient, userId: string) => Promise<void>
  /** Runs only after a passing flow, before `after`. */
  verify?: (prisma: PrismaClient, userId: string) => Promise<void>
  after: (prisma: PrismaClient, userId: string) => Promise<void>
}

export declare function settleMobileE2EFlowState(
  hook: MobileE2EFlowStateHook,
  prisma: PrismaClient,
  userId: string,
  options: { passed: boolean }
): Promise<void>

export declare function mobileE2EFlowStateHooks(options: {
  locationSentinelKeySuffix: string
  cleanupComments: CommunityCommentFixtureCleanup
  longRootTarget?: CommunityCommentsLongRootTarget
  garmentDeleteSettle?: {
    timeoutMs?: number
    intervalMs?: number
    sleep?: (ms: number) => Promise<void>
  }
}): Record<string, MobileE2EFlowStateHook>
