// Story 0.4 Task 4 owner: apply per-queue concurrency and rate-limit policy during worker startup in `apps/api/src/workers/bootstrap.ts`
// Story 0.4 Task 5 owner: bootstrap and shut down the dedicated worker process group cleanly in `apps/api/src/workers/bootstrap.ts`
// Story 1.1 Task 4 step 4 owner: wire the real weather worker processor and scheduler startup in `apps/api/src/workers/bootstrap.ts`
// Story 1.4 Task 3 step 2 owner: coordinate posthogService cleanup in worker shutdown routine in `apps/api/src/workers/bootstrap.ts`
import type { PrismaClient } from '@prisma/client'
import type { AlertRealtimePublisher } from '../modules/alerts/alert-fanout.types.js'
import { startCommunityEngagementRuntime } from '../modules/community/community-engagement.runtime.js'
import { CommunityFlagEvaluationService } from '../modules/feature-flags/community-flag-evaluation.service.js'
import '../load-env'
import type { Queue, Worker } from 'bullmq'
import { Expo } from 'expo-server-sdk'
import Redis from 'ioredis'
import { AdminService } from '../admin/admin.service'
import { GuardianConsentStateService } from '../modules/auth/guardian-consent-state.service'
import { UserSessionService } from '../modules/auth/user-session.service'
import { ComplimentaryAccessService } from '../modules/feature-flags/complimentary-access.service'
import { FeatureFlagsRepository } from '../modules/feature-flags/feature-flags.repository'
import { FeatureFlagsService } from '../modules/feature-flags/feature-flags.service'
import { GuardianService } from '../modules/guardian/guardian.service'
import { invalidateRitualCacheForUser } from '../modules/personalization/ritual-cache'
import { WardrobeRetentionService } from '../modules/wardrobe/wardrobe-retention.service'
import { SupabaseWardrobeStorageAdapter } from '../modules/wardrobe/wardrobe-storage.adapter'
import { createCommunityWorkerRuntime } from '../modules/community/community-worker-runtime'
import {
  gateCommunityMaintenanceSweeps,
  registerCommunityMaintenanceSchedulers,
  syncCommunityOrphanObjectSweepScheduler,
} from '../modules/community/community-maintenance.scheduler'
import { createModerationHistoryRetention } from '../modules/moderation/moderation-history.retention'
import { createModerationSlaSweep } from '../modules/moderation/moderation-sla.sweep'
import { initializeOpenTelemetry, shutdownOpenTelemetry } from '../instrumentation'
import { createMaintenanceProcessor } from './maintenance.processor'
import {
  registerMaintenanceSchedulers,
  registerModerationHistoryScheduler,
  registerModerationSlaScheduler,
  registerOrphanAuthUserSweepScheduler,
  removeOrphanAuthUserSweepScheduler,
} from './maintenance.scheduler'
import {
  createOrphanAuthUserSweep,
  orphanAuthUserSweepEnabled,
} from '../modules/auth/orphan-auth-user-sweep'
import { SupabaseAuthAdmin } from '../modules/auth/supabase-auth-admin'
import { createQueues, queueConfigs } from '../config/queues'
import { getRedisConfig, redisOptionsFromConfig } from '../config/redis'
import { AlertFanoutProcessor } from '../modules/alerts/alert-fanout.processor'
import { TelemetryService } from '../modules/telemetry/telemetry.service.js'
import { PostHogService } from '../posthog/posthog.service.js'
import { PrismaAlertFanoutRepository } from '../modules/alerts/alert-fanout.repository'
import {
  ALERT_REALTIME_PUBLISH_TIMEOUT_MS,
  RedisAlertRealtimePublisher,
} from '../modules/alerts/redis-alert-realtime.publisher'
import { PrismaWeatherAlertProcessingRepository } from '../modules/alerts/weather-alert-processing.repository'
import { WeatherAlertProcessingService } from '../modules/alerts/weather-alert-processing.service'
import {
  WeatherAlertFanoutQueue,
  type AlertFanoutJobData,
} from '../modules/alerts/weather-alert-fanout.queue'
import { AffiliateCatalogValidationService } from '../modules/commerce/affiliate-catalog-validation.service'
import {
  AFFILIATE_CATALOG_VALIDATION_JOB_NAME,
  BILLING_RECONCILIATION_JOB_NAME,
  COMMERCE_RETENTION_JOB_NAME,
  registerBillingReconciliationSchedulers,
} from '../modules/commerce/billing-reconciliation.scheduler'
import { BillingReconciliationService } from '../modules/commerce/billing-reconciliation.service'
import { CommerceRepository } from '../modules/commerce/commerce.repository'
import { CommerceRetentionService } from '../modules/commerce/commerce-retention.service'
import { PremiumEntitlementService } from '../modules/commerce/premium-entitlement.service'
import { resolveRevenueCatClient } from '../modules/commerce/revenuecat-client'
import { resolveStripeClient } from '../modules/commerce/stripe-client'
import { PushNotificationService } from '../modules/notifications/push-notification.service'
import { PushTokenRepository } from '../modules/notifications/push-token.repository'
import { loadWeatherConfig } from '../modules/weather/providers/weather.config'
import { OpenWeatherProvider } from '../modules/weather/providers/openweather.provider'
import { WeatherApiProvider } from '../modules/weather/providers/weatherapi.provider'
import { WeatherIngestionService } from '../modules/weather/weather-ingestion.service'
import { createWeatherJobProcessor } from '../modules/weather/weather-processor'
import { WeatherQueryService } from '../modules/weather/weather-query.service'
import { WeatherRepository } from '../modules/weather/weather.repository'
import { registerWeatherRefreshScheduler } from '../modules/weather/weather-scheduler'
import {
  CombinedWeatherTargetSource,
  ConfiguredWeatherTargetSource,
  SavedLocationWeatherTargetSource,
} from '../modules/weather/weather-target-source'
import { createBaseLogger } from '../logger/pino.config.js'
import { SilhouettePhotoProcessingQueue } from '../modules/wardrobe/silhouette-photo-processing.queue'
import { WardrobeProcessingQueue } from '../modules/wardrobe/wardrobe-processing.queue'
import { PaletteAnalysisProcessingQueue } from '../modules/commerce/palette-analysis-processing.queue'
import { createWorker, defaultWorkerOptions } from './base.worker'
import { disconnectPrismaClient, getPrismaClient } from './prisma'
import { shutdownWorkerResources, type ShutdownQueue } from './shutdown-resources'
import { resolveGuardianConsentPolicy } from '../modules/auth/guardian-consent-policy.js'
import {
  assertGeneralWorkerMayRunWardrobeMaintenance,
  lockedWardrobeRetention,
} from './wardrobe-maintenance'

const logger = createBaseLogger().child({ feature: 'workers' })

/**
 * Flow ref S0.4/T5: the worker/queue instances one process started, for its
 * coordinated shutdown. Owned by the caller, so each start gets its own lists.
 *
 * `closeables` holds resources that close like a queue but are not BullMQ
 * `Queue` objects.
 *
 * The community runtime is the one that matters: `CommunityModerationQueue`
 * creates its own BullMQ `Queue`, and therefore its own Redis connection, the
 * first time the outbox dispatcher enqueues. That connection is invisible to
 * `createQueues()`, so before this list existed the process pushed
 * `community.worker` onto the shutdown list and DISCARDED `community.close`,
 * and `SIGTERM` closed the consumer while leaving the producer's connection
 * open for the lifetime of the container. `community.bootstrap.ts` had always
 * retained that hook; this process had not.
 */
export type WorkerProcessState = {
  readonly workers: Worker[]
  readonly queues: Queue[]
  readonly closeables: ShutdownQueue[]
  readonly redisClients: Redis[]
  posthogService?: PostHogService
}

export function createWorkerProcessState(): WorkerProcessState {
  return { workers: [], queues: [], closeables: [], redisClients: [] }
}

// One standalone weather composition shared by startup and isolated provider-boundary proof.
export function createStandaloneWeatherFanout(
  prisma: PrismaClient,
  realtime: AlertRealtimePublisher,
  telemetry: TelemetryService,
  expo: ConstructorParameters<typeof PushNotificationService>[1] = new Expo({
    accessToken: process.env.EXPO_PUSH_ACCESS_TOKEN,
  })
) {
  return new AlertFanoutProcessor(
    new PrismaAlertFanoutRepository(prisma),
    realtime,
    new PushNotificationService(new PushTokenRepository(prisma), expo),
    telemetry
  )
}

export async function startWorkers(state: WorkerProcessState) {
  const { workers, queues, closeables, redisClients } = state
  try {
    // The general worker runs the wardrobe retention purge and deletion drain from `maintenance`;
    // where the hosted wardrobe worker owns them it must not start.
    assertGeneralWorkerMayRunWardrobeMaintenance()
    // Refuse to start on a guardian consent policy this deployment may not run, as the API's
    // AppModule does (TEA sign-off F-4).
    resolveGuardianConsentPolicy()
    // Story 6.12: worker meters export nothing without this, and only `main.ts` started it.
    // The hosted community worker exports traces only (`community-tracing.ts`, Story 8.10), so
    // PostHog stays its metric signal.
    initializeOpenTelemetry()
    // Flow ref S0.4/T5: create queue clients for the known queues before any
    // workers start consuming jobs.
    const startedQueues = createQueues()
    queues.push(...startedQueues)
    const weatherQueue = startedQueues.find((queue) => queue.name === 'weather-ingestion')
    const alertFanoutQueue = startedQueues.find((queue) => queue.name === 'alert-fanout')
    const colorExtractionQueue = startedQueues.find(
      (queue) => queue.name === 'color-extraction'
    )
    const billingReconciliationQueue = startedQueues.find(
      (queue) => queue.name === 'billing-reconciliation'
    )
    const maintenanceQueue = startedQueues.find((queue) => queue.name === 'maintenance')
    const communityModerationQueue = startedQueues.find(
      (queue) => queue.name === 'community-moderation'
    )

    if (
      !weatherQueue ||
      !alertFanoutQueue ||
      !colorExtractionQueue ||
      !billingReconciliationQueue ||
      !maintenanceQueue ||
      !communityModerationQueue
    ) {
      throw new Error(
        'Required weather-ingestion, alert-fanout, color-extraction, billing-reconciliation, maintenance, and community-moderation queues were not created'
      )
    }

    const weatherConfig = loadWeatherConfig()
    const prisma = getPrismaClient()
    const redisConfig = getRedisConfig()
    const alertRelayRedis = new Redis(redisConfig.url, {
      ...redisOptionsFromConfig(redisConfig),
      commandTimeout: ALERT_REALTIME_PUBLISH_TIMEOUT_MS,
      connectTimeout: ALERT_REALTIME_PUBLISH_TIMEOUT_MS,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
    })
    redisClients.push(alertRelayRedis)
    const posthogService = new PostHogService()
    // Story 6.14 D2: one complimentary seam for every evaluator this worker builds.
    const complimentaryAccess = new ComplimentaryAccessService(prisma, posthogService)
    state.posthogService = posthogService
    const telemetryService = new TelemetryService(prisma, posthogService)
    try {
      const engagement = await startCommunityEngagementRuntime(prisma, posthogService)
      closeables.push({ close: engagement.close, disconnect: engagement.close })
    } catch {
      logger.error(
        { reason: 'community_capability_unavailable' },
        'Community engagement startup failed; weather startup continues'
      )
    }
    const alertFanoutProcessor = createStandaloneWeatherFanout(
      prisma,
      new RedisAlertRealtimePublisher(alertRelayRedis),
      telemetryService
    )
    const weatherRepository = new WeatherRepository(prisma)
    const weatherQueryService = new WeatherQueryService(weatherRepository)
    const weatherAlertProcessor = new WeatherAlertProcessingService(
      new PrismaWeatherAlertProcessingRepository(prisma),
      undefined,
      new WeatherAlertFanoutQueue(alertFanoutQueue)
    )
    const weatherIngestionService = new WeatherIngestionService(
      new OpenWeatherProvider(),
      new WeatherApiProvider(),
      weatherRepository,
      weatherQueryService,
      undefined,
      undefined,
      undefined,
      undefined,
      weatherAlertProcessor
    )
    const baseLogger = logger
    const weatherProcessor = createWeatherJobProcessor({
      queue: weatherQueue,
      targetSource: new CombinedWeatherTargetSource([
        new SavedLocationWeatherTargetSource(prisma),
        new ConfiguredWeatherTargetSource(),
      ]),
      ingestionService: weatherIngestionService,
      alertDispatcher: weatherAlertProcessor,
      refreshMinutes: weatherConfig.refreshMinutes,
      logger: baseLogger,
    })

    await registerWeatherRefreshScheduler(weatherQueue, weatherConfig)

    // Story 5.2 Decision 4a: billing reconciliation + commerce retention run
    // here — the worker runtime is the only substrate in this repo where
    // schedules provably fire (the serverless API's @Cron never has).
    const revenueCatClient = resolveRevenueCatClient()
    const premiumEntitlementService = new PremiumEntitlementService(
      prisma,
      revenueCatClient,
      resolveStripeClient(),
      complimentaryAccess
    )
    const billingReconciliationService = new BillingReconciliationService(
      prisma,
      revenueCatClient,
      premiumEntitlementService,
      telemetryService
    )
    const commerceRepository = new CommerceRepository(prisma)
    const commerceRetentionService = new CommerceRetentionService(commerceRepository)
    const affiliateCatalogValidationService = new AffiliateCatalogValidationService(
      commerceRepository
    )

    await registerBillingReconciliationSchedulers(billingReconciliationQueue)

    // Flow ref S0.4/T4: start one worker per queue with the queue-specific
    // concurrency and optional rate limiter policy.
    workers.push(
      // Weather provider calls are bounded in-service; worker concurrency stays capped.
      createWorker('weather-ingestion', weatherProcessor, {
        ...defaultWorkerOptions(5),
        limiter: { max: 60, duration: 60_000 },
      })
    )

    workers.push(
      // Fanout is lightweight enough for higher parallelism and no extra rate limiter.
      createWorker(
        'alert-fanout',
        async (job) => {
          await alertFanoutProcessor.process(job.data as AlertFanoutJobData)
        },
        {
          ...defaultWorkerOptions(20),
        }
      )
    )

    workers.push(
      // One consumer, one process group (the bootstrap.ts:144-151 rule): every
      // job on this queue is a DB/HTTP-bound sweep, serial on purpose so a slow
      // ledger cannot stack concurrent sweeps against RC's rate limits, and so
      // two catalog validation runs never overlap on one worker.
      createWorker(
        'billing-reconciliation',
        async (job) => {
          if (job.name === BILLING_RECONCILIATION_JOB_NAME) {
            await billingReconciliationService.sweep()
            return
          }
          if (job.name === COMMERCE_RETENTION_JOB_NAME) {
            await commerceRetentionService.pruneExpiredCommerceRecords()
            return
          }
          if (job.name === AFFILIATE_CATALOG_VALIDATION_JOB_NAME) {
            await affiliateCatalogValidationService.validateCatalog()
            return
          }
          logger.warn({ jobName: job.name }, 'Unknown billing-reconciliation job')
        },
        {
          ...defaultWorkerOptions(1),
        }
      )
    )

    // The five sweeps that used to be `@Cron` methods on the request app.
    //
    // Hand-wired, like every other processor in this file, and deliberately so:
    // a Nest application context is not an option here. This process runs under
    // `tsx` (`npm run start:workers`), whose esbuild transform does not emit the
    // `design:paramtypes` metadata Nest's DI reads, so a container built here
    // stalls forever resolving constructor parameters while the same code works
    // once `nest build` has run. A worker that only boots from `dist/` would be
    // a trap for the next person, so the composition is explicit instead.
    //
    // `WardrobeRetentionService` takes the narrow `RITUAL_CACHE_INVALIDATOR`
    // shape rather than the whole `RitualService`, which is what keeps this
    // list short: clearing a user's cached outfits is all the purge ever needed.
    const maintenanceRedis = new Redis(redisConfig.url, {
      ...redisOptionsFromConfig(redisConfig),
    })
    redisClients.push(maintenanceRedis)

    // Story 6.1: the community moderation pipeline. The publish path writes a
    // `CommunityModerationOutbox` row inside its transaction; the dispatcher is
    // what turns those rows into jobs, and the worker is what screens them.
    // Neither existed before, which is why every community post terminated at
    // `pending_review`. The composition is shared with `community.bootstrap.ts`
    // so the two process groups cannot drift.
    // Awaited, because a BullMQ worker consumes the moment it is constructed
    // and the screener behind it may still be loading and verifying a model.
    const runtimeFlags = new FeatureFlagsService(
      new FeatureFlagsRepository(prisma),
      posthogService,
      new CommunityFlagEvaluationService(prisma, posthogService, complimentaryAccess),
      complimentaryAccess
    )
    const community = await createCommunityWorkerRuntime({
      prisma,
      telemetryService,
      featureFlags: runtimeFlags,
      moderationSla: createModerationSlaSweep({
        prisma,
        flags: runtimeFlags,
        analytics: posthogService,
      }),
      moderationHistoryRetention: createModerationHistoryRetention({
        prisma,
        flags: runtimeFlags,
      }),
      // TEA-14: absent (off) unless ORPHAN_AUTH_USER_SWEEP_ENABLED names this worker.
      ...(orphanAuthUserSweepEnabled()
        ? {
            orphanAuthUsers: createOrphanAuthUserSweep({
              admin: new SupabaseAuthAdmin(),
              prisma,
              logger: logger.child({ feature: 'orphan-auth-users' }),
            }),
          }
        : {}),
    })
    closeables.push({
      close: () => community.close(),
      disconnect: () => community.close(),
    })

    // The hourly wardrobe job re-enqueues processing garments and photos whose job handoff never
    // happened (or that a legal hold deferred). The producers open their Redis connection
    // lazily, on the first re-enqueue.
    const garmentHandoff = new WardrobeProcessingQueue()
    const silhouetteHandoff = new SilhouettePhotoProcessingQueue()
    const paletteHandoff = new PaletteAnalysisProcessingQueue()
    closeables.push(
      {
        close: () => garmentHandoff.onModuleDestroy(),
        disconnect: () => garmentHandoff.onModuleDestroy(),
      },
      {
        close: () => silhouetteHandoff.onModuleDestroy(),
        disconnect: () => silhouetteHandoff.onModuleDestroy(),
      },
      {
        close: () => paletteHandoff.onModuleDestroy(),
        disconnect: () => paletteHandoff.onModuleDestroy(),
      }
    )

    const maintenanceProcessor = createMaintenanceProcessor({
      admin: new AdminService(),
      featureFlags: new FeatureFlagsService(
        new FeatureFlagsRepository(prisma),
        posthogService,
        new CommunityFlagEvaluationService(prisma, posthogService, complimentaryAccess),
        complimentaryAccess
      ),
      guardian: new GuardianService(
        posthogService,
        prisma,
        new GuardianConsentStateService(prisma),
        new UserSessionService()
      ),
      telemetry: telemetryService,
      // Behind the same Redis lock the hosted worker's loop takes, so a hosted worker and this
      // one pointed at the same Redis never run a wardrobe sweep at once.
      wardrobeRetention: lockedWardrobeRetention(
        new WardrobeRetentionService(
          prisma,
          new SupabaseWardrobeStorageAdapter(),
          {
            invalidateUserCache: (userId: string) =>
              invalidateRitualCacheForUser(maintenanceRedis, userId),
          },
          {
            garment: garmentHandoff,
            silhouette: silhouetteHandoff,
            palette: paletteHandoff,
          }
        ),
        maintenanceRedis,
        logger.child({ feature: 'wardrobe-maintenance' })
      ),
      // Story 8.3 review: a job left from before the gate turned off must not sweep either.
      community: gateCommunityMaintenanceSweeps(community.sweeps),
      orphanAuthUsers: { run: community.sweeps.sweepOrphanAuthUsers },
      logger: logger.child({ feature: 'maintenance' }),
    })

    await registerMaintenanceSchedulers(maintenanceQueue)
    await registerCommunityMaintenanceSchedulers(maintenanceQueue)
    await syncCommunityOrphanObjectSweepScheduler(maintenanceQueue)
    await registerModerationSlaScheduler(maintenanceQueue)
    await registerModerationHistoryScheduler(maintenanceQueue)
    if (orphanAuthUserSweepEnabled())
      await registerOrphanAuthUserSweepScheduler(maintenanceQueue)
    else await removeOrphanAuthUserSweepScheduler(maintenanceQueue)

    workers.push(
      // Serial on purpose. Every sweep is a batched DB scan and two of them
      // (retention purge, telemetry prune) share the hourly tick, so
      // concurrency here would just put two long table scans on the same
      // connection pool at the same minute for no throughput gain.
      createWorker('maintenance', maintenanceProcessor, {
        ...defaultWorkerOptions(1),
      })
    )

    // ADR-013 screening is CPU-bound and runs one supervised model per process,
    // so the runtime caps this consumer at one job at a time
    // (`COMMUNITY_MODERATION_CONCURRENCY`). Throughput comes from replicas.
    workers.push(community.worker)

    logger.info(
      {
        selector: community.readiness?.selector ?? null,
        engineVersion: community.readiness?.engineVersion ?? null,
        startupDurationMs: community.readiness?.startupDurationMs ?? null,
      },
      'Community moderation consumer started'
    )

    // Story 4.4: the moderation-review consumer moved to
    // wardrobe.bootstrap.ts, the model-capable process gated by
    // verify:tagging-model. BullMQ splits jobs nondeterministically across
    // every Worker instance subscribed to the same queue name regardless of
    // process, so this lightweight process group must not also subscribe --
    // leaving both running would silently "succeed" a fraction of
    // silhouette jobs without ever running moderation.

    logger.info({ queues: queueConfigs.map((q) => q.name) }, 'Workers started for queues')
  } catch (err) {
    logger.error(err, 'Failed to start workers')
    process.exit(1)
  }
}

export async function performShutdown(state: WorkerProcessState) {
  const { workers, queues, closeables, redisClients, posthogService } = state
  logger.info('Shutting down workers and queues...')
  let exitCode = 0
  try {
    if (posthogService) {
      try {
        posthogService.onApplicationShutdown()
      } catch (err) {
        logger.error(err, 'Error shutting down PostHogService')
      }
    }
    try {
      await shutdownWorkerResources({
        workers,
        queues: [...queues, ...closeables],
        redisClients,
        disconnectPrisma: disconnectPrismaClient,
      })
    } finally {
      // Buffered metrics still export when a worker, queue or Redis close rejects.
      await shutdownOpenTelemetry().catch((err: unknown) => {
        logger.error(err, 'Error shutting down OpenTelemetry')
      })
    }
  } catch (err) {
    logger.error(err, 'Error closing workers or queues')
    exitCode = 1
  } finally {
    process.exit(exitCode)
  }
}

// Flow ref S0.4/T5: handle SIGTERM/SIGINT and close resources cleanly.
// Guarded like `wardrobe.bootstrap.ts`, so a spec can import this module's
// composition without the import itself opening Redis connections, registering
// signal handlers, and calling `process.exit` inside the test runner.
if (require.main === module) {
  const state = createWorkerProcessState()
  let shutdownPromise: Promise<void> | undefined
  const shutdown = () => (shutdownPromise ??= performShutdown(state))
  process.on('SIGTERM', () => void shutdown())
  process.on('SIGINT', () => void shutdown())

  void startWorkers(state)
}
