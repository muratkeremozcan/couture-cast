// Story 2.1 Task 2 step 1 owner: scaffold the NestJS personalization module in `apps/api/src/modules/personalization/personalization.module.ts`
import { Module } from '@nestjs/common'
import { AnalyticsModule } from '../../analytics/analytics.module.js'
import { PrismaModule } from '../../prisma/prisma.module.js'
import { AuthStateModule } from '../auth/auth-state.module.js'
import { RequestAuthGuard } from '../auth/security.guards.js'
import { AlertsModule } from '../alerts/alerts.module.js'
import { WeatherAlertProcessingService } from '../alerts/weather-alert-processing.service.js'
import { WeatherRefreshOnRead } from '../weather/weather-refresh-on-read.js'
import { WeatherRepository } from '../weather/weather.repository.js'
import { WeatherQueryService } from '../weather/weather-query.service.js'
import { LOCATION_FORECAST_PROVIDER } from '../location-preferences/location-capture.service.js'
import type { IWeatherProvider } from '../weather/providers/weather-provider.interface.js'
import { WeatherModule } from '../weather/weather.module.js'
import { LocationPreferencesModule } from '../location-preferences/location-preferences.module.js'
import { CommerceModule } from '../commerce/commerce.module.js'
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module.js'
import { TelemetryModule } from '../telemetry/telemetry.module.js'
import { SupabaseWardrobeStorageAdapter } from '../wardrobe/wardrobe-storage.adapter.js'
import { RitualController } from './ritual.controller.js'
import { RitualGarmentPhotoService } from './ritual-garment-photo.service.js'
import { RitualService, RITUAL_REDIS_CLIENT } from './ritual.service.js'
import { RITUAL_CACHE_INVALIDATOR } from './ritual-cache.js'
import { ComfortController } from './comfort.controller.js'
import { ComfortService } from './comfort.service.js'
import { StyleProfileController } from './style-profile.controller.js'
import { DatabaseLookIdeaBudget, LOOK_IDEA_BUDGET } from './look-ideas.budget.js'
import { LookIdeasController } from './look-ideas.controller.js'
import { GatewayLookIdeaProvider, LOOK_IDEA_PROVIDER } from './look-ideas.provider.js'
import { LookIdeasService } from './look-ideas.service.js'
import { PlannerController } from './planner.controller.js'
import { PlannerService } from './planner.service.js'
import { TripsController } from './trips.controller.js'
import { TripsService } from './trips.service.js'
import Redis from 'ioredis'
import { getRedisConfig, redisOptionsFromConfig } from '../../config/redis.js'

@Module({
  imports: [
    AnalyticsModule,
    PrismaModule,
    AuthStateModule,
    AlertsModule,
    WeatherModule,
    LocationPreferencesModule,
    // Story 5.1: one-way. CommerceModule must never import this module back.
    CommerceModule,
    // Story 5.5 Decision 6: CommerceModule exports PremiumEntitlementService/
    // Guard but not FeatureFlagsService/TelemetryService, so the planner
    // imports both directly rather than reaching through CommerceModule.
    FeatureFlagsModule,
    TelemetryModule,
  ],
  controllers: [
    RitualController,
    ComfortController,
    PlannerController,
    TripsController,
    StyleProfileController,
    LookIdeasController,
  ],
  providers: [
    RitualService,
    {
      provide: WeatherRefreshOnRead,
      useFactory: (
        redis: Redis,
        provider: IWeatherProvider,
        repository: WeatherRepository,
        weather: WeatherQueryService,
        alerts: WeatherAlertProcessingService
      ) =>
        new WeatherRefreshOnRead(
          redis,
          provider,
          repository,
          weather,
          undefined,
          undefined,
          alerts
        ),
      inject: [
        RITUAL_REDIS_CLIENT,
        LOCATION_FORECAST_PROVIDER,
        WeatherRepository,
        WeatherQueryService,
        WeatherAlertProcessingService,
      ],
    },
    RitualGarmentPhotoService,
    ComfortService,
    PlannerService,
    TripsService,
    LookIdeasService,
    { provide: LOOK_IDEA_BUDGET, useClass: DatabaseLookIdeaBudget },
    { provide: LOOK_IDEA_PROVIDER, useClass: GatewayLookIdeaProvider },
    // Story 5.5: also provided directly by CommerceModule and WardrobeModule,
    // which each register their own instance of this stateless, self-
    // configuring (env-var-only constructor) adapter rather than exporting
    // one across modules.
    SupabaseWardrobeStorageAdapter,
    RequestAuthGuard,
    // The wardrobe retention purge only ever clears a user's ritual cache, so
    // it depends on this narrow token instead of the whole `RitualService`.
    // That is what lets the purge run in the worker runtime, where the full
    // ritual graph (weather, locations, commerce) has no reason to exist.
    {
      provide: RITUAL_CACHE_INVALIDATOR,
      useExisting: RitualService,
    },
    {
      provide: RITUAL_REDIS_CLIENT,
      useFactory: () => {
        const config = getRedisConfig()
        const baseOptions = redisOptionsFromConfig(config)
        return new Redis(config.url, {
          ...baseOptions,
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
          connectTimeout: 1000,
        })
      },
    },
  ],
  exports: [RitualService, ComfortService, RITUAL_CACHE_INVALIDATOR],
})
export class PersonalizationModule {}
