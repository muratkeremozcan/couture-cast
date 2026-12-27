import { ShareCardsModule } from './modules/share-cards/share-cards.module.js'
import {
  Module,
  RequestMethod,
  type MiddlewareConsumer,
  type NestModule,
} from '@nestjs/common'
import { ApiCacheHeadersMiddleware } from './common/api-cache-headers.middleware'
import { AnalyticsModule } from './analytics/analytics.module'
import { AppController } from './app.controller'
import { AppService } from './app.service'
import { ApiHealthController } from './controllers/api-health.controller'
import { HealthController } from './controllers/health.controller'
import { QueueHealthService } from './health/queue-health.service'
import { AdminController } from './admin/admin.controller'
import { AdminService } from './admin/admin.service'
import { AlertsModule } from './modules/alerts/alerts.module'
import { GatewayModule } from './modules/gateway/gateway.module'
import { NotificationsModule } from './modules/notifications/notifications.module'
import { EventsModule } from './modules/events/events.module'
import { AccountDeletionModule } from './modules/account-deletion/account-deletion.module.js'
import { AuthModule } from './modules/auth/auth.module'
import { FeatureFlagsModule } from './modules/feature-flags/feature-flags.module'
import { GuardianModule } from './modules/guardian/guardian.module'
import { ModerationModule } from './modules/moderation/moderation.module'
import { UserModule } from './modules/user/user.module'
import { WeatherModule } from './modules/weather/weather.module'
import { LocationPreferencesModule } from './modules/location-preferences/location-preferences.module'
import { TelemetryModule } from './modules/telemetry/telemetry.module'
import { PersonalizationModule } from './modules/personalization/personalization.module.js'
import { PhotoAiModule } from './modules/photo-ai/photo-ai.module.js'
import { WardrobeModule } from './modules/wardrobe/wardrobe.module'
import { CommerceModule } from './modules/commerce/commerce.module.js'
import { CommunityModule } from './modules/community/community.module'
import { AuthStateModule } from './modules/auth/auth-state.module'
import { guardianConsentPolicyBootCheck } from './modules/auth/guardian-consent-policy'

// `ScheduleModule` is deliberately absent. Every periodic sweep this app used
// to declare with `@Cron` now runs as a BullMQ Job Scheduler in the worker
// runtime (`workers/maintenance.scheduler.ts`). This app is deployed as a
// Vercel serverless function, which has no process alive between requests to
// hold a timer, so a `@Cron` here has never provably fired in production.

// Disable websockets by setting DISABLE_WEBSOCKETS=true (e.g., in specific tests)
const websocketModules = process.env.DISABLE_WEBSOCKETS === 'true' ? [] : [GatewayModule]

@Module({
  imports: [
    AnalyticsModule,
    AlertsModule,
    ...websocketModules,
    NotificationsModule,
    EventsModule,
    AuthModule,
    // RequestAuthGuard on AdminController resolves its identity and consent services here.
    AuthStateModule,
    GuardianModule,
    FeatureFlagsModule,
    ModerationModule,
    UserModule,
    LocationPreferencesModule,
    WeatherModule,
    TelemetryModule,
    PersonalizationModule,
    PhotoAiModule,
    WardrobeModule,
    CommerceModule,
    CommunityModule,
    ShareCardsModule,
    AccountDeletionModule,
  ],
  controllers: [AppController, ApiHealthController, HealthController, AdminController],
  providers: [
    AppService,
    AdminService,
    QueueHealthService,
    // Boot fails on an unknown GUARDIAN_CONSENT_POLICY, or on required_13_15 outside test
    // environments (teen-path finding B-1).
    guardianConsentPolicyBootCheck,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Versioned API responses answer for the bearer's account (or carry per-viewer
    // state such as isSelf), so none may be stored by the browser or a shared cache.
    consumer.apply(ApiCacheHeadersMiddleware).forRoutes({
      path: '/api/v1{/*path}',
      method: RequestMethod.ALL,
    })
  }
}
