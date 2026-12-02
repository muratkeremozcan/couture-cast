// Story 4.4 Task 7 step 1 owner: wire real provider verification for onboarding and silhouette in pact/http/provider/provider-helper.ts
import { ModerationDecisionsController } from '../../../apps/api/src/modules/moderation/moderation-decisions.controller'
import { ModerationDecisionsService } from '../../../apps/api/src/modules/moderation/moderation-decisions.service'
import { ModerationSanctionsService } from '../../../apps/api/src/modules/moderation/moderation-sanctions.service'
import { ModerationQueueCacheHeadersMiddleware } from '../../../apps/api/src/modules/moderation/moderation-queue-cache-headers.middleware'
import { ModerationQueueController } from '../../../apps/api/src/modules/moderation/moderation-queue.controller'
import { ModerationQueueService } from '../../../apps/api/src/modules/moderation/moderation-queue.service'
import { ModerationHistoryController } from '../../../apps/api/src/modules/moderation/moderation-history.controller'
import { ModerationHistoryService } from '../../../apps/api/src/modules/moderation/moderation-history.service'
import { ModerationSlaController } from '../../../apps/api/src/modules/moderation/moderation-sla.controller'
import { ModerationSlaService } from '../../../apps/api/src/modules/moderation/moderation-sla.service'
import { FeatureFlagsService } from '../../../apps/api/src/modules/feature-flags/feature-flags.service'
import {
  moderationDecisionsServiceDouble,
  moderationFlagsDouble,
  moderationQueueServiceDouble,
  moderationSanctionsServiceDouble,
  moderationHistoryServiceDouble,
  moderationSlaServiceDouble,
  resetModerationState,
  withCommunityBan,
} from './doubles/moderation'
import { ShareCardsController } from '../../../apps/api/src/modules/share-cards/share-cards.controller'
import { ShareCardsService } from '../../../apps/api/src/modules/share-cards/share-cards.service'
import { resetShareCardOutcome, shareCardServiceDouble } from './doubles/share-cards'
import { CommunitySyncController } from '../../../apps/api/src/modules/community/community-sync.controller.js'
import { CommunityPreferencesService } from '../../../apps/api/src/modules/community/community-preferences.service.js'
import { CommunitySyncService } from '../../../apps/api/src/modules/community/community-sync.service.js'
import { CommunityTargetsService } from '../../../apps/api/src/modules/community/community-targets.service.js'
import { PushRegistrationController } from '../../../apps/api/src/modules/notifications/push-registration.controller.js'
import { PushRegistrationService } from '../../../apps/api/src/modules/notifications/push-registration.service.js'
import { AlertsController } from '../../../apps/api/src/modules/alerts/alerts.controller'
import { AlertsService } from '../../../apps/api/src/modules/alerts/alerts.service'
import { createCommunityEngagementDoubles } from './doubles/community-engagement'
import { CommunityCommentsController } from '../../../apps/api/src/modules/community/community-comments.controller'
import { CommunityCommentsService } from '../../../apps/api/src/modules/community/community-comments.service'
import { createCommunityCommentsDouble } from './doubles/community-comments'
// Step 22 step 6 owner: mock localized database state response in Pact provider tests in pact/http/provider/provider-helper.ts

import { type INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import type { Prisma } from '@prisma/client'
import { existsSync, mkdirSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import type { NextFunction, Request, Response } from 'express'
import { ApiHealthController } from '../../../apps/api/src/controllers/api-health.controller'
import { HealthController } from '../../../apps/api/src/controllers/health.controller'
import { QueueHealthService } from '../../../apps/api/src/health/queue-health.service'
import { queueConfigs } from '../../../apps/api/src/config/queues'
import { AccessTokenIdentityService } from '../../../apps/api/src/modules/auth/access-token-identity.service'
import { GuardianConsentStateService } from '../../../apps/api/src/modules/auth/guardian-consent-state.service'
import { GuardianService } from '../../../apps/api/src/modules/guardian/guardian.service'
import { RequestAuthGuard } from '../../../apps/api/src/modules/auth/security.guards'
import { ModerationOperatorGuard } from '../../../apps/api/src/modules/moderation/moderation-operator.guard'
import { EventsController } from '../../../apps/api/src/modules/events/events.controller'
import { EventsRepository } from '../../../apps/api/src/modules/events/events.repository'
import { EventsService } from '../../../apps/api/src/modules/events/events.service'
import { RitualController } from '../../../apps/api/src/modules/personalization/ritual.controller'
import { RitualGarmentPhotoService } from '../../../apps/api/src/modules/personalization/ritual-garment-photo.service.js'
import { RitualService } from '../../../apps/api/src/modules/personalization/ritual.service'
import { PlannerController } from '../../../apps/api/src/modules/personalization/planner.controller'
import { PlannerService } from '../../../apps/api/src/modules/personalization/planner.service'
import { TripsController } from '../../../apps/api/src/modules/personalization/trips.controller.js'
import { TripsService } from '../../../apps/api/src/modules/personalization/trips.service.js'
import { tripsDouble } from './doubles/trips'
import { CommunityController } from '../../../apps/api/src/modules/community/community.controller'
import { CommunityService } from '../../../apps/api/src/modules/community/community.service'
import { CommunitySpotlightService } from '../../../apps/api/src/modules/community/community-spotlight.service'
import { ComfortController } from '../../../apps/api/src/modules/personalization/comfort.controller'
import { ComfortService } from '../../../apps/api/src/modules/personalization/comfort.service'
import { UserController } from '../../../apps/api/src/modules/user/user.controller'
import { UserService } from '../../../apps/api/src/modules/user/user.service'
import { WardrobeController } from '../../../apps/api/src/modules/wardrobe/wardrobe.controller'
import { WardrobeService } from '../../../apps/api/src/modules/wardrobe/wardrobe.service'
import { WardrobeRetentionService } from '../../../apps/api/src/modules/wardrobe/wardrobe-retention.service'
import { WardrobeUploadGuard } from '../../../apps/api/src/modules/wardrobe/wardrobe.guard'
import { WardrobeCapsuleController } from '../../../apps/api/src/modules/wardrobe/wardrobe-capsule.controller'
import { WardrobeGarmentRemovalController } from '../../../apps/api/src/modules/wardrobe/wardrobe-garment-removal.controller'
// The `.js` specifier must match how wardrobe-capsule.controller.ts imports this
// module. Resolving it both ways yields two distinct class objects, and the
// controller's injection token then never matches this provider.
import { WardrobeCapsuleService } from '../../../apps/api/src/modules/wardrobe/wardrobe-capsule.service.js'
import { CapsuleCacheHeadersMiddleware } from '../../../apps/api/src/modules/wardrobe/wardrobe-capsule.cache-headers.middleware'
import { WardrobeOnboardingController } from '../../../apps/api/src/modules/wardrobe/wardrobe-onboarding.controller'
import { WardrobeOnboardingService } from '../../../apps/api/src/modules/wardrobe/wardrobe-onboarding.service'
import { WardrobeSavedLookController } from '../../../apps/api/src/modules/wardrobe/wardrobe-saved-look.controller'
import { WardrobeSavedLookService } from '../../../apps/api/src/modules/wardrobe/wardrobe-saved-look.service.js'
import { WardrobeWearLogController } from '../../../apps/api/src/modules/wardrobe/wardrobe-wear-log.controller.js'
import { WardrobeWearLogService } from '../../../apps/api/src/modules/wardrobe/wardrobe-wear-log.service.js'
import { WardrobeClosetInsightsController } from '../../../apps/api/src/modules/wardrobe/wardrobe-closet-insights.controller.js'
import { WardrobeClosetInsightsService } from '../../../apps/api/src/modules/wardrobe/wardrobe-closet-insights.service.js'
import { closetInsightsDouble } from './doubles/closet-insights'
import { wearLogDouble } from './doubles/wear-log'
import { WardrobeSilhouetteController } from '../../../apps/api/src/modules/wardrobe/wardrobe-silhouette.controller'
import { AffiliateClickController } from '../../../apps/api/src/modules/commerce/affiliate-click.controller'
import { AffiliateClickService } from '../../../apps/api/src/modules/commerce/affiliate-click.service'
// The `.js` specifier matches how community.controller.ts imports it, so the
// controller's injection token is this class object.
import { CommunitySponsorshipService } from '../../../apps/api/src/modules/commerce/community-sponsorship.service.js'
import { AffiliateOfferService } from '../../../apps/api/src/modules/commerce/affiliate-offer.service'
import { AffiliateWebhookController } from '../../../apps/api/src/modules/commerce/affiliate-webhook.controller'
import { AffiliateWebhookService } from '../../../apps/api/src/modules/commerce/affiliate-webhook.service'
import { CommerceCacheHeadersMiddleware } from '../../../apps/api/src/modules/commerce/commerce-cache-headers.middleware'
import { CommercePreferencesController } from '../../../apps/api/src/modules/commerce/commerce-preferences.controller'
import { CommercePreferencesService } from '../../../apps/api/src/modules/commerce/commerce-preferences.service'
import { SubscriptionController } from '../../../apps/api/src/modules/commerce/subscription.controller'
import { PremiumAccessController } from '../../../apps/api/src/modules/commerce/premium-access.controller'
import { SubscriptionService } from '../../../apps/api/src/modules/commerce/subscription.service'
import { StripeBillingService } from '../../../apps/api/src/modules/commerce/stripe-billing.service'
import { PremiumThemeController } from '../../../apps/api/src/modules/commerce/premium-theme.controller'
import { PremiumThemeService } from '../../../apps/api/src/modules/commerce/premium-theme.service'
import { PaletteAdvisorController } from '../../../apps/api/src/modules/commerce/palette-advisor.controller'
import { PaletteAdvisorService } from '../../../apps/api/src/modules/commerce/palette-advisor.service'
import { PremiumEntitlementGuard } from '../../../apps/api/src/modules/commerce/premium-entitlement.guard'
import { PremiumEntitlementService } from '../../../apps/api/src/modules/commerce/premium-entitlement.service'
import { WardrobeSilhouetteService } from '../../../apps/api/src/modules/wardrobe/wardrobe-silhouette.service'
// `SilhouettePhotoFailureReason` is not part of the curated top-level
// @couture/api-client barrel (packages/api-client/src/index.ts); the
// contracts/http subpath re-exports everything from wardrobe.ts instead.

import { createIdentityDoubles } from './doubles/identity'
import { createRitualDoubles } from './doubles/ritual'
import { createWardrobeDoubles } from './doubles/wardrobe'
import { createCapsulesDoubles } from './doubles/capsules'
import { createOnboardingDoubles } from './doubles/onboarding'
import {
  configureProviderSavedLookState,
  createSavedLookDoubles,
  resetProviderSavedLookState,
} from './doubles/saved-looks'
import { createSilhouetteDoubles } from './doubles/silhouette'
import { createGuardianDoubles } from './doubles/guardian'
import { createCommerceAffiliateDoubles } from './doubles/commerce-affiliate'
import { createCommunitySponsorshipDoubles } from './doubles/community-sponsorship'
import { createSubscriptionDoubles } from './doubles/subscription'
import { createPremiumThemeDoubles } from './doubles/premium-theme'
import { createPremiumEntitlementDouble } from './doubles/premium-entitlement'
import { createPaletteAdvisorDoubles } from './doubles/palette-advisor'
import { createPlannerDoubles } from './doubles/planner'
import { createCommunityDoubles } from './doubles/community'
import { createLocationDoubles } from './doubles/locations'
import { LocationPreferencesController } from '../../../apps/api/src/modules/location-preferences/location-preferences.controller'
import { LocationPreferencesService } from '../../../apps/api/src/modules/location-preferences/location-preferences.service'
import {
  LOCATION_FORECAST_PROVIDER,
  LOCATION_GEOCODER,
  LocationCaptureService,
} from '../../../apps/api/src/modules/location-preferences/location-capture.service'
import { LOCATION_CLOCK } from '../../../apps/api/src/modules/location-preferences/location-clock.js'
import { PrismaLocationPreferencesRepository } from '../../../apps/api/src/modules/location-preferences/location-preferences.repository.js'
import { TelemetryService } from '../../../apps/api/src/modules/telemetry/telemetry.service.js'
import { WeatherRefreshQueue } from '../../../apps/api/src/modules/weather/weather-refresh.queue.js'
import { WeatherRepository } from '../../../apps/api/src/modules/weather/weather.repository.js'
import {
  resetProviderEngagementState,
  resetProviderCapsuleState,
  resetProviderCommerceState,
  resetProviderOnboardingState,
  resetProviderPaletteAdvisorState,
  resetProviderPlannerState,
  resetProviderCommunityState,
  resetProviderLocationState,
  resetProviderPremiumThemeState,
  resetProviderSilhouetteState,
  resetProviderSubscriptionState,
  resetProviderPremiumAccessState,
  resetProviderWardrobeState,
} from './state'

/**
 * Re-exported so `state-handlers.ts` and every other caller keeps importing
 * scenario state from this module exactly as before.
 */
export * from './state'
export { configureProviderSavedLookState }

export type PactEvent = {
  id: string
  channel: string
  payload: Prisma.JsonValue
  userId: string | null
  createdAt: string
}

type ProviderEventEnvelope = {
  id: string
  channel: string
  payload: Prisma.JsonValue
  user_id: string | null
  created_at: Date
  updated_at: Date
}

type StartedPactProvider = {
  app: INestApplication
  providerBaseUrl: string
}

let providerEvents: ProviderEventEnvelope[] = []

export function resetProviderState() {
  providerEvents = []
  resetProviderWardrobeState()
  resetProviderOnboardingState()
  resetProviderSavedLookState()
  resetProviderSilhouetteState()
  resetProviderCapsuleState()
  resetProviderCommerceState()
  resetProviderSubscriptionState()
  resetProviderPremiumAccessState()
  resetProviderPremiumThemeState()
  resetProviderPaletteAdvisorState()
  resetProviderPlannerState()
  resetProviderCommunityState()
  resetProviderEngagementState()
  resetProviderLocationState()
  resetShareCardOutcome()
  resetModerationState()
}

export function parsePactEvent(event: PactEvent | string) {
  if (typeof event === 'string') {
    return JSON.parse(event) as PactEvent
  }

  return event
}

export function configureProviderEvent(event: PactEvent) {
  providerEvents = [
    {
      id: event.id,
      channel: event.channel,
      payload: event.payload,
      user_id: event.userId,
      created_at: new Date(event.createdAt),
      updated_at: new Date(event.createdAt),
    },
  ]
}

const eventsRepository = {
  findSince(userId: string, since?: Date) {
    return Promise.resolve(
      providerEvents.filter(
        (event) =>
          (event.user_id === userId || event.user_id === null) &&
          (!since || event.created_at > since)
      )
    )
  },
  create() {
    return Promise.reject(
      new Error('Pact provider verification does not seed events through create()')
    )
  },
} satisfies Pick<EventsRepository, 'findSince' | 'create'>

function assertPactFilesExist(pactFiles: string[]) {
  const missing = pactFiles.filter((pactFile) => !existsSync(pactFile))

  if (missing.length > 0) {
    throw new Error(
      `Missing local pact file(s):\n${missing.join('\n')}\nRun npm run test:pact:consumer first.`
    )
  }
}

function resolveProviderBaseUrl(app: INestApplication) {
  const server = app.getHttpServer() as { address(): AddressInfo | string | null }
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Pact provider did not start on a TCP port')
  }

  return `http://127.0.0.1:${address.port}`
}

export async function startLocalPactProvider({
  artifactsDir,
  pactFiles,
}: {
  artifactsDir: string
  pactFiles: string[]
}): Promise<StartedPactProvider> {
  assertPactFilesExist(pactFiles)
  mkdirSync(artifactsDir, { recursive: true })
  resetProviderState()
  // Every double the fixture registers, composed from `doubles/`.
  const { guardianConsentStateService, accessTokenIdentityService } =
    createIdentityDoubles()
  const { mockRitualService, mockComfortService, mockUserService } = createRitualDoubles()
  const { mockWardrobeService, mockWardrobeRetentionService } = createWardrobeDoubles()
  const { mockWardrobeCapsuleService } = createCapsulesDoubles()
  const { mockWardrobeOnboardingService } = createOnboardingDoubles()
  const { mockWardrobeSavedLookService } = createSavedLookDoubles()
  const { mockWardrobeSilhouetteService } = createSilhouetteDoubles()
  const { mockGuardianService } = createGuardianDoubles()
  const { communitySponsorshipService } = createCommunitySponsorshipDoubles()
  const {
    mockAffiliateOfferService,
    mockCommercePreferencesService,
    mockAffiliateClickService,
    mockAffiliateWebhookService,
  } = createCommerceAffiliateDoubles(communitySponsorshipService)
  const { mockSubscriptionService, mockStripeBillingService } =
    createSubscriptionDoubles()
  const { mockPremiumThemeService } = createPremiumThemeDoubles()
  const { mockPremiumEntitlementService } = createPremiumEntitlementDouble()
  const { mockPaletteAdvisorService } = createPaletteAdvisorDoubles()
  const { mockPlannerService } = createPlannerDoubles()
  const { mockCommunityService, mockCommunitySpotlightService } = createCommunityDoubles()
  const engagement = createCommunityEngagementDoubles()
  const locationSeams = createLocationDoubles()
  const moduleFixture = await Test.createTestingModule({
    controllers: [
      ModerationQueueController,
      ModerationDecisionsController,
      ModerationSlaController,
      ModerationHistoryController,
      ShareCardsController,
      CommunitySyncController,
      PushRegistrationController,
      AlertsController,
      ApiHealthController,
      HealthController,
      EventsController,
      RitualController,
      ComfortController,
      UserController,
      WardrobeController,
      WardrobeGarmentRemovalController,
      WardrobeCapsuleController,
      WardrobeOnboardingController,
      WardrobeSavedLookController,
      WardrobeWearLogController,
      WardrobeClosetInsightsController,
      WardrobeSilhouetteController,
      CommercePreferencesController,
      AffiliateClickController,
      AffiliateWebhookController,
      SubscriptionController,
      PremiumAccessController,
      PremiumThemeController,
      PaletteAdvisorController,
      PlannerController,
      TripsController,
      CommunityController,
      CommunityCommentsController,
      LocationPreferencesController,
    ],
    providers: [
      // Story 8.3: no pact covers the queue health route, and the provider run has no Redis to
      // count, so the double answers the contract's unavailable shape without opening a client.
      {
        provide: QueueHealthService,
        useValue: {
          snapshot: () =>
            Promise.resolve({
              status: 'ok',
              queues: queueConfigs.map((queue) => queue.name),
              countsStatus: 'unavailable',
              metrics: {},
            }),
        },
      },
      { provide: ShareCardsService, useValue: shareCardServiceDouble },
      { provide: ModerationQueueService, useValue: moderationQueueServiceDouble },
      { provide: ModerationDecisionsService, useValue: moderationDecisionsServiceDouble },
      { provide: ModerationSlaService, useValue: moderationSlaServiceDouble },
      { provide: ModerationHistoryService, useValue: moderationHistoryServiceDouble },
      { provide: ModerationSanctionsService, useValue: moderationSanctionsServiceDouble },
      { provide: FeatureFlagsService, useValue: moderationFlagsDouble },
      { provide: CommunityPreferencesService, useValue: engagement.preferences },
      { provide: CommunitySyncService, useValue: engagement.sync },
      { provide: CommunityTargetsService, useValue: engagement.targets },
      { provide: PushRegistrationService, useValue: engagement.registrations },
      { provide: AlertsService, useValue: engagement.alerts },
      { provide: CommunityCommentsService, useValue: createCommunityCommentsDouble() },
      // Story 1.2b: the real location services run; only their injected seams
      // are faked, so the contract's statuses and codes come from service logic.
      LocationPreferencesService,
      LocationCaptureService,
      {
        provide: PrismaLocationPreferencesRepository,
        useValue: locationSeams.repository,
      },
      { provide: WeatherRepository, useValue: locationSeams.weatherRepository },
      { provide: LOCATION_GEOCODER, useValue: locationSeams.geocoder },
      { provide: LOCATION_FORECAST_PROVIDER, useValue: locationSeams.forecastProvider },
      { provide: TelemetryService, useValue: locationSeams.telemetry },
      { provide: LOCATION_CLOCK, useValue: locationSeams.clock },
      { provide: WeatherRefreshQueue, useValue: locationSeams.weatherRefresh },
      EventsService,
      {
        provide: EventsRepository,
        useValue: eventsRepository,
      },
      {
        provide: GuardianConsentStateService,
        useValue: guardianConsentStateService,
      },
      {
        provide: GuardianService,
        useValue: mockGuardianService,
      },
      {
        provide: AccessTokenIdentityService,
        useValue: accessTokenIdentityService,
      },
      {
        provide: RitualService,
        useValue: mockRitualService,
      },
      {
        provide: RitualGarmentPhotoService,
        useValue: { resolve: () => Promise.resolve(new Map()) },
      },
      {
        provide: ComfortService,
        useValue: mockComfortService,
      },
      {
        provide: UserService,
        useValue: mockUserService,
      },
      {
        provide: WardrobeService,
        useValue: mockWardrobeService,
      },
      {
        provide: WardrobeRetentionService,
        useValue: mockWardrobeRetentionService,
      },
      {
        provide: WardrobeUploadGuard,
        useFactory: () => new WardrobeUploadGuard(mockGuardianService),
      },
      {
        provide: WardrobeCapsuleService,
        useValue: mockWardrobeCapsuleService,
      },
      {
        provide: WardrobeOnboardingService,
        useValue: mockWardrobeOnboardingService,
      },
      {
        provide: WardrobeSavedLookService,
        useValue: mockWardrobeSavedLookService,
      },
      { provide: WardrobeWearLogService, useValue: wearLogDouble },
      { provide: WardrobeClosetInsightsService, useValue: closetInsightsDouble },
      { provide: TripsService, useValue: tripsDouble },
      {
        provide: WardrobeSilhouetteService,
        useValue: mockWardrobeSilhouetteService,
      },
      {
        provide: AffiliateOfferService,
        useValue: mockAffiliateOfferService,
      },
      {
        provide: CommercePreferencesService,
        useValue: mockCommercePreferencesService,
      },
      {
        provide: AffiliateClickService,
        useValue: mockAffiliateClickService,
      },
      {
        provide: AffiliateWebhookService,
        useValue: mockAffiliateWebhookService,
      },
      {
        provide: SubscriptionService,
        useValue: mockSubscriptionService,
      },
      {
        provide: StripeBillingService,
        useValue: mockStripeBillingService,
      },
      {
        provide: PremiumThemeService,
        useValue: mockPremiumThemeService,
      },
      {
        provide: PaletteAdvisorService,
        useValue: mockPaletteAdvisorService,
      },
      {
        provide: PlannerService,
        useValue: mockPlannerService,
      },
      {
        provide: CommunityService,
        useValue: withCommunityBan(mockCommunityService),
      },
      {
        provide: CommunitySpotlightService,
        useValue: mockCommunitySpotlightService,
      },
      // Story 6.7b: a real CommunitySponsorshipService over faked flag and
      // repository seams, shared with the click double; see
      // doubles/community-sponsorship.ts.
      {
        provide: CommunitySponsorshipService,
        useValue: communitySponsorshipService,
      },
      {
        provide: PremiumEntitlementService,
        useValue: mockPremiumEntitlementService,
      },
      // Deliberately NOT overridden with a mock/useValue, unlike every
      // service above: the guard's own `canActivate` logic must actually run
      // in this fixture, exercised against the mocked
      // `PremiumEntitlementService` above -- same real-instance stance as
      // `RequestAuthGuard`, which is likewise never given a fake
      // implementation (it is overridden below only to hand it its real
      // constructor args explicitly; here plain Nest DI already has
      // `PremiumEntitlementService` in this module's providers, so
      // registering the bare class is enough for DI to construct a real
      // instance with it wired in).
      PremiumEntitlementGuard,
    ],
  })
    // No database in this harness. `moderation-history-route-period` proves the guard on the real one.
    .overrideGuard(ModerationOperatorGuard)
    .useValue({ canActivate: () => true })
    .overrideGuard(RequestAuthGuard)
    .useValue(
      new RequestAuthGuard(guardianConsentStateService, accessTokenIdentityService)
    )
    .compile()

  /**
   * `rawBody: true` matches all three real bootstraps (`src/main.ts`,
   * `api/index.ts`, and the webhook integration spec). Without it
   * `request.rawBody` is undefined here, the webhook double would read an empty
   * body, and the 400 interaction would pass for the wrong reason.
   */
  const localApp = moduleFixture.createNestApplication({ rawBody: true })

  // WardrobeModule applies this through `configure`, which a bare testing module
  // never calls. Without it every capsule response, including errors, would be
  // missing the `Cache-Control: private, no-store` the contract pins.
  // Story 4.4: `wardrobe.module.ts`'s real `configure()` applies this same
  // middleware to `/api/v1/wardrobe/onboarding{/*path}` and
  // `/api/v1/wardrobe/silhouette{/*path}` too (not just capsules), for the
  // identical reason -- reused as-is here rather than reimplemented.
  const capsuleCacheHeaders = new CapsuleCacheHeadersMiddleware()
  localApp.use('/api/v1/wardrobe', (req: Request, res: Response, next: NextFunction) => {
    if (
      /^\/[^/]+\/capsules(\/|$|\?)/.test(req.url) ||
      /^\/onboarding(\/|$|\?)/.test(req.url) ||
      /^\/silhouette(\/|$|\?)/.test(req.url) ||
      /^\/(saved-looks|wear-log|closet-insights)(\/|$|\?)/.test(req.url)
    ) {
      capsuleCacheHeaders.use(req, res, next)
      return
    }
    next()
  })

  /**
   * `commerce.module.ts` applies this through `configure`, which a bare testing
   * module never calls. Without it every commerce response, including the 403,
   * 404, and 503 the contract records, would be missing the
   * `Cache-Control: private, no-store` those interactions pin.
   */
  const commerceCacheHeaders = new CommerceCacheHeadersMiddleware()
  localApp.use('/api/v1/commerce', (req: Request, res: Response, next: NextFunction) => {
    commerceCacheHeaders.use(req, res, next)
  })

  // ModerationModule applies this through `configure`, which a bare testing module never
  // calls. Without it the 401, 403 and 503 the contract records would miss the headers.
  const moderationCacheHeaders = new ModerationQueueCacheHeadersMiddleware()
  localApp.use(
    [
      '/api/v1/moderation/cases',
      '/api/v1/moderation/sanctions',
      '/api/v1/moderation/sla',
      '/api/v1/moderation/evidence-exports',
      '/api/v1/moderation/erasure-requests',
    ],
    (req: Request, res: Response, next: NextFunction) => {
      moderationCacheHeaders.use(req, res, next)
    }
  )

  await localApp.init()
  await localApp.listen(0, '127.0.0.1')

  return {
    app: localApp,
    providerBaseUrl: resolveProviderBaseUrl(localApp),
  }
}
