/**
 * Story 6.1: the periodic community sweeps, hosted on the shared `maintenance`
 * queue alongside the five sweeps that migrated off NestJS `@Cron`.
 *
 * They live on that queue for the reason `maintenance.scheduler.ts` records: the
 * API ships as one Vercel serverless function, so a `@Cron` has no long-lived
 * process to hold its timer and never fires outside a developer's laptop. The
 * worker runtime is the only substrate in this repository where a schedule
 * provably fires.
 *
 * Job names are declared here, next to the module that owns the work, so
 * `maintenance.processor.ts` routes by name without owning community logic.
 */

export const COMMUNITY_MODERATION_DISPATCH_JOB_NAME = 'community-moderation-dispatch'
export const COMMUNITY_STALE_REVIEW_JOB_NAME = 'community-stale-review-sweep'
export const COMMUNITY_UPLOAD_EXPIRY_JOB_NAME = 'community-upload-expiry-sweep'
export const COMMUNITY_ERASURE_JOB_NAME = 'community-erasure-sweep'
export const COMMUNITY_BAN_EXPIRY_JOB_NAME = 'community-ban-expiry-sweep'
export const COMMUNITY_ORPHAN_OBJECT_JOB_NAME = 'community-orphan-object-sweep'

/**
 * Every minute. This is the latency between a post being submitted and its
 * screening job existing, so it is the floor on how long an author waits in
 * `pending_review` before anything happens at all.
 */
export const COMMUNITY_MODERATION_DISPATCH_CRON_PATTERN = '* * * * *'

/**
 * Every five minutes, matching the moderation queue's five-minute alert SLA. A
 * post that is still `pending_review` past the stall deadline has had its job
 * lost or hung, and the sweep is what turns that silence into a terminal state
 * plus an operator-visible record.
 */
export const COMMUNITY_STALE_REVIEW_CRON_PATTERN = '*/5 * * * *'

/** Hourly, matching the wardrobe retention purge cadence. */
export const COMMUNITY_UPLOAD_EXPIRY_CRON_PATTERN = '15 * * * *'

/**
 * Every fifteen minutes. Erasure has a 72-hour deadline, so the cadence is not
 * about speed; it is about how quickly a failed object delete gets re-driven, and
 * how many retries fit inside the deadline before the sweep starts calling the
 * request overdue.
 */
export const COMMUNITY_ERASURE_CRON_PATTERN = '*/15 * * * *'

/**
 * Every five minutes. A temporary ban ends by the clock with no request to hang off, and a
 * stranded member's content waits on this sweep to return to screening.
 */
export const COMMUNITY_BAN_EXPIRY_CRON_PATTERN = '*/5 * * * *'

/**
 * Story 8.3: daily at 03:45 UTC. The orphan sweep lists the whole `community/` prefix, and an
 * object only becomes deletable 72 hours after its last write, so a daily pass loses nothing.
 */
export const COMMUNITY_ORPHAN_OBJECT_CRON_PATTERN = '45 3 * * *'
/** The hosted community worker's daily interval for the same sweep; it also runs once at start. */
export const COMMUNITY_ORPHAN_OBJECT_SWEEP_INTERVAL_MS = 24 * 60 * 60 * 1000

export const COMMUNITY_MAINTENANCE_JOB_NAMES = [
  COMMUNITY_MODERATION_DISPATCH_JOB_NAME,
  COMMUNITY_STALE_REVIEW_JOB_NAME,
  COMMUNITY_UPLOAD_EXPIRY_JOB_NAME,
  COMMUNITY_ERASURE_JOB_NAME,
  COMMUNITY_BAN_EXPIRY_JOB_NAME,
  COMMUNITY_ORPHAN_OBJECT_JOB_NAME,
] as const

export type CommunityMaintenanceJobName = (typeof COMMUNITY_MAINTENANCE_JOB_NAMES)[number]

type CommunitySchedulerQueue = {
  upsertJobScheduler(
    schedulerId: string,
    repeat: { pattern: string },
    job: { name: string; data: Record<string, never> }
  ): Promise<unknown>
}

/**
 * Keyed on the scheduler id, so re-running this on every worker start updates
 * the existing schedulers rather than adding duplicates.
 */
export async function registerCommunityMaintenanceSchedulers(
  queue: CommunitySchedulerQueue
): Promise<void> {
  await Promise.all([
    queue.upsertJobScheduler(
      COMMUNITY_MODERATION_DISPATCH_JOB_NAME,
      { pattern: COMMUNITY_MODERATION_DISPATCH_CRON_PATTERN },
      { name: COMMUNITY_MODERATION_DISPATCH_JOB_NAME, data: {} }
    ),
    queue.upsertJobScheduler(
      COMMUNITY_STALE_REVIEW_JOB_NAME,
      { pattern: COMMUNITY_STALE_REVIEW_CRON_PATTERN },
      { name: COMMUNITY_STALE_REVIEW_JOB_NAME, data: {} }
    ),
    queue.upsertJobScheduler(
      COMMUNITY_UPLOAD_EXPIRY_JOB_NAME,
      { pattern: COMMUNITY_UPLOAD_EXPIRY_CRON_PATTERN },
      { name: COMMUNITY_UPLOAD_EXPIRY_JOB_NAME, data: {} }
    ),
    queue.upsertJobScheduler(
      COMMUNITY_ERASURE_JOB_NAME,
      { pattern: COMMUNITY_ERASURE_CRON_PATTERN },
      { name: COMMUNITY_ERASURE_JOB_NAME, data: {} }
    ),
    queue.upsertJobScheduler(
      COMMUNITY_BAN_EXPIRY_JOB_NAME,
      { pattern: COMMUNITY_BAN_EXPIRY_CRON_PATTERN },
      { name: COMMUNITY_BAN_EXPIRY_JOB_NAME, data: {} }
    ),
  ])
}

/**
 * Story 8.3 review: the orphan object sweep deletes storage objects no row in THIS database names,
 * so it runs only where it is asked for by name (`COMMUNITY_ORPHAN_OBJECT_SWEEP_ENABLED=true`, set
 * on the hosted production worker) and never in a local or preview test environment. There the
 * workers pair one storage bucket with an isolated database (`scripts/start-api-e2e-with-workers.mjs`,
 * laptop stacks), and every other database's photos would look orphaned. Mirrors
 * `orphanAuthUserSweepEnabled`.
 */
export function communityOrphanObjectSweepEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (env.COMMUNITY_ORPHAN_OBJECT_SWEEP_ENABLED !== 'true') return false
  if (env.TEST_ENV === 'local' || env.TEST_ENV === 'preview') return false
  return env.VERCEL_ENV !== 'preview'
}

/** The daily orphan sweep's scheduler, registered only where the gate is on. */
export async function registerCommunityOrphanObjectSweepScheduler(
  queue: CommunitySchedulerQueue
): Promise<void> {
  await queue.upsertJobScheduler(
    COMMUNITY_ORPHAN_OBJECT_JOB_NAME,
    { pattern: COMMUNITY_ORPHAN_OBJECT_CRON_PATTERN },
    { name: COMMUNITY_ORPHAN_OBJECT_JOB_NAME, data: {} }
  )
}

/**
 * A gate turned off after a deploy must not leave the daily scheduler in Redis, so a worker that
 * boots with the gate off removes it. Removing an absent scheduler is a no-op.
 */
export async function removeCommunityOrphanObjectSweepScheduler(queue: {
  removeJobScheduler(schedulerId: string): Promise<unknown>
}): Promise<void> {
  await queue.removeJobScheduler(COMMUNITY_ORPHAN_OBJECT_JOB_NAME)
}

/**
 * Registers the orphan sweep's scheduler where the gate is on and removes a stale one where it is
 * off, so one call at worker boot keeps Redis in line with the gate.
 */
export async function syncCommunityOrphanObjectSweepScheduler(
  queue: CommunitySchedulerQueue & {
    removeJobScheduler(schedulerId: string): Promise<unknown>
  },
  env: NodeJS.ProcessEnv = process.env
): Promise<void> {
  if (communityOrphanObjectSweepEnabled(env))
    await registerCommunityOrphanObjectSweepScheduler(queue)
  else await removeCommunityOrphanObjectSweepScheduler(queue)
}

/**
 * The community sweeps the `maintenance` queue may run. With the gate off the orphan sweep is a
 * no-op, so a job queued before the gate turned off deletes nothing either.
 */
export function gateCommunityMaintenanceSweeps<
  T extends { sweepOrphanedObjects: () => Promise<unknown> },
>(sweeps: T, env: NodeJS.ProcessEnv = process.env): T {
  if (communityOrphanObjectSweepEnabled(env)) return sweeps
  return { ...sweeps, sweepOrphanedObjects: () => Promise.resolve({ skipped: true }) }
}
