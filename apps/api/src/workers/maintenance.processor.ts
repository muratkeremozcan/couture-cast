import type { Logger } from 'pino'
import type { AdminService } from '../admin/admin.service'
import type { FeatureFlagsService } from '../modules/feature-flags/feature-flags.service'
import type { GuardianService } from '../modules/guardian/guardian.service'
import type { TelemetryService } from '../modules/telemetry/telemetry.service'
import type { WardrobeRetentionService } from '../modules/wardrobe/wardrobe-retention.service'
import {
  COMMUNITY_MODERATION_DISPATCH_JOB_NAME,
  COMMUNITY_STALE_REVIEW_JOB_NAME,
  COMMUNITY_UPLOAD_EXPIRY_JOB_NAME,
  COMMUNITY_ERASURE_JOB_NAME,
  COMMUNITY_BAN_EXPIRY_JOB_NAME,
  COMMUNITY_ORPHAN_OBJECT_JOB_NAME,
} from '../modules/community/community-maintenance.scheduler'
import {
  ADMIN_JOB_FAILURE_PRUNE_JOB_NAME,
  FEATURE_FLAGS_SYNC_JOB_NAME,
  GUARDIAN_EMANCIPATION_JOB_NAME,
  MODERATION_HISTORY_RETENTION_JOB_NAME,
  MODERATION_SLA_SWEEP_JOB_NAME,
  ORPHAN_AUTH_USER_SWEEP_JOB_NAME,
  TELEMETRY_EVENT_PRUNE_JOB_NAME,
  WARDROBE_DELETION_DRAIN_JOB_NAME,
  WARDROBE_RETENTION_PURGE_JOB_NAME,
} from './maintenance.scheduler'

/**
 * The dispatch half of the `@Cron` migration: one handler for the `maintenance`
 * queue that routes a job name to the service method that used to carry the
 * decorator.
 *
 * FAILURES PROPAGATE HERE. `AdminCron` and `GuardianCron` swallowed their
 * errors, and their own tests said why: "an unhandled rejection inside a @Cron
 * handler takes down the process". That reason belonged to the substrate, not to
 * the work. On BullMQ a thrown error is the correct outcome — it marks the job
 * failed, retries it under the queue's `attempts: 3` exponential backoff, and
 * leaves a `JobFailure` row an operator can actually see. Swallowing would keep
 * a sweep that has been failing for a month looking exactly like one that has
 * been succeeding, which is the class of silence this whole migration exists to
 * end.
 *
 * The `*_failed` log lines are kept anyway, at the same event names the cron
 * wrappers used, so existing log-based alerting keeps matching.
 *
 * Two sweeps still swallow internally — `purgeExpiredAndDeletedGarments` and
 * `pruneOldTelemetryEvents` catch inside the service. That is their own
 * pre-existing behaviour and is left untouched; the migration moves triggers,
 * not service internals.
 */

export type MaintenanceSweeps = {
  admin: Pick<AdminService, 'pruneFailedJobs'>
  featureFlags: Pick<FeatureFlagsService, 'syncFlags'>
  guardian: Pick<GuardianService, 'emancipateEligibleTeens'>
  telemetry: Pick<TelemetryService, 'pruneOldTelemetryEvents'>
  wardrobeRetention: Pick<
    WardrobeRetentionService,
    'purgeExpiredAndDeletedGarments' | 'drainDeletions'
  >
  /**
   * Story 6.1 community sweeps. Structural rather than a service reference, so
   * this module routes job names without depending on the community module's
   * class shapes.
   */
  community: {
    dispatchPending: () => Promise<unknown>
    sweepStalePendingReview: () => Promise<unknown>
    sweepExpiredUploads: () => Promise<unknown>
    sweepErasureRequests: () => Promise<unknown>
    sweepExpiredBanHolds: () => Promise<unknown>
    /** Story 8.3: daily bucket reconciliation. */
    sweepOrphanedObjects: () => Promise<unknown>
    sweepModerationSla: () => Promise<unknown>
    sweepModerationHistoryRetention: () => Promise<unknown>
  }
  /** Story 6.17 TEA-4. Absent means off, as the moderation sweeps' hooks are. */
  orphanAuthUsers?: { run: () => Promise<unknown> }
}

export type MaintenanceProcessorDeps = MaintenanceSweeps & {
  logger: Pick<Logger, 'info' | 'warn' | 'error'>
}

/** The 30-day dead-letter retention window `AdminCron` passed. */
export const JOB_FAILURE_RETENTION_DAYS = 30

type MaintenanceJob = { name: string }

/** A maintenance job's completed event, failed event and sweep. */
type Route = readonly [string, string, () => Promise<unknown>]

export function createMaintenanceProcessor(deps: MaintenanceProcessorDeps) {
  const { logger } = deps

  async function run(
    jobName: string,
    completedEvent: string,
    failedEvent: string,
    sweep: () => Promise<unknown>
  ): Promise<void> {
    try {
      const result = await sweep()
      logger.info({ job: jobName, result }, completedEvent)
    } catch (error) {
      logger.error({ err: error, job: jobName }, failedEvent)
      throw error
    }
  }

  // One row per job name: the completed and failed log events and the sweep. A table keeps
  // the routing flat as sweeps are added. Built per job, so creating the processor reads no
  // job name and no dependency, exactly as the switch it replaced.
  const routes = (): Record<string, Route> => ({
    [FEATURE_FLAGS_SYNC_JOB_NAME]: [
      'feature_flags_sync_completed',
      'feature_flags_sync_failed',
      () => deps.featureFlags.syncFlags(),
    ],
    [ADMIN_JOB_FAILURE_PRUNE_JOB_NAME]: [
      'pruned_job_failures',
      'prune_job_failures_failed',
      () => deps.admin.pruneFailedJobs(JOB_FAILURE_RETENTION_DAYS),
    ],
    [GUARDIAN_EMANCIPATION_JOB_NAME]: [
      'guardian_consent_emancipation_completed',
      'guardian_consent_emancipation_failed',
      () => deps.guardian.emancipateEligibleTeens(),
    ],
    [WARDROBE_RETENTION_PURGE_JOB_NAME]: [
      'wardrobe_retention_purge_completed',
      'wardrobe_retention_purge_failed',
      () => deps.wardrobeRetention.purgeExpiredAndDeletedGarments(),
    ],
    [WARDROBE_DELETION_DRAIN_JOB_NAME]: [
      'wardrobe_deletion_drain_completed',
      'wardrobe_deletion_drain_failed',
      () => deps.wardrobeRetention.drainDeletions(),
    ],
    [TELEMETRY_EVENT_PRUNE_JOB_NAME]: [
      'telemetry_event_prune_completed',
      'telemetry_event_prune_failed',
      () => deps.telemetry.pruneOldTelemetryEvents(),
    ],
    [COMMUNITY_MODERATION_DISPATCH_JOB_NAME]: [
      'community_moderation_dispatch_completed',
      'community_moderation_dispatch_failed',
      () => deps.community.dispatchPending(),
    ],
    [COMMUNITY_STALE_REVIEW_JOB_NAME]: [
      'community_stale_review_sweep_completed',
      'community_stale_review_sweep_failed',
      () => deps.community.sweepStalePendingReview(),
    ],
    [COMMUNITY_UPLOAD_EXPIRY_JOB_NAME]: [
      'community_upload_expiry_sweep_completed',
      'community_upload_expiry_sweep_failed',
      () => deps.community.sweepExpiredUploads(),
    ],
    [COMMUNITY_ERASURE_JOB_NAME]: [
      'community_erasure_sweep_completed',
      'community_erasure_sweep_failed',
      () => deps.community.sweepErasureRequests(),
    ],
    [COMMUNITY_BAN_EXPIRY_JOB_NAME]: [
      'community_ban_expiry_sweep_completed',
      'community_ban_expiry_sweep_failed',
      () => deps.community.sweepExpiredBanHolds(),
    ],
    [COMMUNITY_ORPHAN_OBJECT_JOB_NAME]: [
      'community_orphan_object_sweep_completed',
      'community_orphan_object_sweep_failed',
      () => deps.community.sweepOrphanedObjects(),
    ],
    [MODERATION_SLA_SWEEP_JOB_NAME]: [
      'moderation_sla_sweep_completed',
      'moderation_sla_sweep_failed',
      () => deps.community.sweepModerationSla(),
    ],
    [MODERATION_HISTORY_RETENTION_JOB_NAME]: [
      'moderation_history_retention_completed',
      'moderation_history_retention_failed',
      () => deps.community.sweepModerationHistoryRetention(),
    ],
    [ORPHAN_AUTH_USER_SWEEP_JOB_NAME]: [
      'orphan_auth_user_sweep_job_completed',
      'orphan_auth_user_sweep_job_failed',
      () => deps.orphanAuthUsers?.run() ?? Promise.resolve({ skipped: true }),
    ],
  })

  return async function processMaintenanceJob(job: MaintenanceJob): Promise<void> {
    const table = routes()
    const route = Object.hasOwn(table, job.name) ? table[job.name] : undefined
    if (!route) {
      // Not thrown: an unknown name is almost always a scheduler left behind
      // by an older deploy, and failing it would retry it three times an hour
      // forever. Loud in the log, harmless in the queue.
      logger.warn({ job: job.name }, 'unknown_maintenance_job')
      return
    }
    const [completedEvent, failedEvent, sweep] = route
    return run(job.name, completedEvent, failedEvent, sweep)
  }
}
