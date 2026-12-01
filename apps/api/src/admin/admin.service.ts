// Step 5 support owner: searchable owner anchor
// Story 8.3 AC1 owner: re-screen a `review_failed` community post from its dead-letter row in `apps/api/src/admin/admin.service.ts`
import { Injectable } from '@nestjs/common'
import type { JobFailure } from '@prisma/client'
import { parseCommunityObjectPath } from '@couture/utils'
import { createPrismaClient, interactiveTransaction } from '../prisma/prisma-client.js'
import { Queue } from 'bullmq'
import {
  closeQueueWhenSettled,
  failFastQueueOptions,
  withinFailFastDeadline,
} from '../config/fail-fast-queue'
import { defaultJobOptions } from '../workers/base.worker'
import {
  COMMUNITY_MODERATION_QUEUE,
  buildCommunityModerationJobId,
  communityModerationJobSchema,
  enqueueCommunityPostScreening,
} from '../modules/community/community-moderation.queue.js'

/** Story 0.4 support file: admin dead-letter operations.
 * Admin dead-letter operations:
 * - Why DLQ exists: operators need a safe place to inspect and replay failed async jobs.
 * - Here, the DLQ is persisted in `jobFailure` rows written by worker failure hooks.
 * - Alternatives: inspect only BullMQ failed sets, or reconstruct failures from logs/events.
 *
 * Flow refs:
 * - S0.4/T3: operators inspect, prune, and replay the durable DLQ records created by worker failures.
 */
const prisma = createPrismaClient()

/**
 * The retry was refused and nothing changed: the `JobFailure` row is kept. The controller answers
 * 409, because the request names a real failure whose subject is not in a state a retry can act on.
 */
export class FailedJobRetryRefusedError extends Error {
  constructor(readonly reason: 'not_a_post_job' | 'post_not_retryable') {
    super(
      reason === 'not_a_post_job'
        ? 'only a community post screening failure can be retried on this queue'
        : 'the post is not in review_failed, so a retry has nothing to re-screen'
    )
    this.name = 'FailedJobRetryRefusedError'
  }
}

type ArmedRetry = {
  previousGeneration: number
  generation: number
  imageObjectPath: string | null
  /** The database clock when the arm transaction began: the dead-letter cleanup cutoff. */
  armedAt: Date
}

@Injectable()
export class AdminService {
  // Flow ref S0.4/T3: list recent failures so operators can inspect the DLQ.
  async listFailedJobs(queue?: string) {
    const where = queue ? { queue_name: queue } : {}
    return prisma.jobFailure.findMany({
      where,
      orderBy: { failed_at: 'desc' },
      take: 100,
    })
  }

  // Flow ref S0.4/T3: prune old failures to keep DLQ storage bounded.
  async pruneFailedJobs(olderThanDays = 30) {
    const cutoff = new Date()
    cutoff.setDate(cutoff.getDate() - olderThanDays)
    const result = await prisma.jobFailure.deleteMany({
      where: {
        failed_at: {
          lt: cutoff,
        },
      },
    })
    return { deleted: result.count }
  }

  /**
   * The queue client every retry uses. Tests override it to put the queue under their own BullMQ
   * prefix, so parallel integration files sharing one Redis never take each other's jobs.
   *
   * Fail-fast (Story 8.3 review): on the shared connection a Redis outage left `getJob` waiting
   * forever in the offline queue. With these options the retry rejects within seconds instead.
   */
  protected openQueue(name: string): Queue {
    return new Queue(name, failFastQueueOptions())
  }

  /** Opens a retry's client with its `error` event observed; a failed command reports instead. */
  private openRetryQueue(name: string): Queue {
    const queue = this.openQueue(name)
    queue.on('error', () => undefined)
    return queue
  }

  /**
   * Re-drives a dead-lettered job.
   *
   * A community moderation failure re-screens its post (`retryCommunityPost`). Every other queue
   * adds a new job named `retry` carrying the dead-lettered job's data under an id BullMQ
   * generates, then deletes the `JobFailure` row.
   */
  async retryFailedJob(id: string) {
    const failure = await prisma.jobFailure.findUnique({ where: { id } })
    if (!failure) {
      throw new Error('failed job not found')
    }
    if (failure.queue_name === COMMUNITY_MODERATION_QUEUE) {
      return this.retryCommunityPost(failure)
    }

    const queue = this.openRetryQueue(failure.queue_name)
    try {
      // Flow ref S0.4/T3: replay with the same baseline retry behavior used for
      // normal background jobs.
      await withinFailFastDeadline(() =>
        queue.add('retry', failure.job_data as unknown as object, defaultJobOptions)
      )
    } finally {
      await closeQueueWhenSettled(queue)
    }

    // Flow ref S0.4/T3: remove the DLQ row only after successful requeue.
    await prisma.jobFailure.delete({ where: { id } })

    return { retried: true, queue: failure.queue_name, jobId: failure.job_id }
  }

  /**
   * Story 8.3 (Story 6.2b review RF14): a community post that reached the dead-letter table is
   * `review_failed`, and the processor screens only `pending_review`, so replaying the job alone
   * re-screened nothing. This moves the post back and re-arms its outbox in one transaction, then
   * enqueues under the deterministic id after commit.
   *
   * The enqueue stays outside the transaction: BullMQ cannot join it, and `interactiveTransaction`
   * may replay its callback. The re-armed outbox row is what makes it durable. If the add fails,
   * or does not finish within `FAIL_FAST_OPERATION_DEADLINE_MS`, the call fails, the post stays
   * `pending_review` with an undispatched outbox row, the `JobFailure` rows stay, and the outbox
   * dispatcher enqueues the job on its next pass.
   *
   * Comment jobs share this queue and are refused: a comment failure has no retry path here.
   */
  private async retryCommunityPost(failure: JobFailure) {
    const job = communityModerationJobSchema.safeParse(failure.job_data)
    if (!job.success) throw new FailedJobRetryRefusedError('not_a_post_job')
    const { postId } = job.data

    const armed = await this.armCommunityPostRetry(postId)
    if (!armed) throw new FailedJobRetryRefusedError('post_not_retryable')

    // The upload session is the random middle segment of the object path, as the outbox
    // dispatcher derives it, falling back to the post id. The dead-lettered job data is not used:
    // a stall alert records the post id there.
    const uploadSessionId =
      (armed.imageObjectPath
        ? parseCommunityObjectPath(armed.imageObjectPath)?.uploadSessionId
        : null) ?? postId
    const previousJobId = buildCommunityModerationJobId(
      postId,
      uploadSessionId,
      armed.previousGeneration
    )
    const nextJobId = buildCommunityModerationJobId(
      postId,
      uploadSessionId,
      armed.generation
    )

    const queue = this.openRetryQueue(COMMUNITY_MODERATION_QUEUE)
    try {
      await withinFailFastDeadline(() =>
        enqueueCommunityPostScreening(
          queue,
          { postId, uploadSessionId, generation: armed.generation },
          { replaceRetainedIds: [previousJobId, nextJobId] }
        )
      )
    } finally {
      await closeQueueWhenSettled(queue)
    }

    // Only the generation just enqueued: a later re-arm needs its own job.
    await prisma.communityModerationOutbox.updateMany({
      where: { post_id: postId, generation: armed.generation, dispatched_at: null },
      data: { dispatched_at: new Date(), attempts: { increment: 1 }, last_error: null },
    })
    // Every dead-letter row for this post recorded before the retry began: the worker's failure,
    // a stall alert, an older failure.
    await prisma.jobFailure.deleteMany({
      where: {
        queue_name: COMMUNITY_MODERATION_QUEUE,
        failed_at: { lte: armed.armedAt },
        OR: [{ id: failure.id }, { job_data: { path: ['postId'], equals: postId } }],
      },
    })

    return { retried: true, queue: failure.queue_name, jobId: nextJobId }
  }

  /**
   * Moves a `review_failed` post back to `pending_review` and bumps its outbox generation, under
   * the member lock and a row lock in the order `markFailed` takes them. Returns null, changing
   * nothing, for a missing post or one in any other state, erased or anonymized.
   */
  private async armCommunityPostRetry(postId: string): Promise<ArmedRetry | null> {
    const source = await prisma.lookbookPost.findUnique({
      where: { id: postId },
      select: { user_id: true },
    })
    if (!source) return null
    return interactiveTransaction(prisma, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('community_member:' || ${source.user_id}))`
      await tx.$queryRaw`SELECT id FROM "LookbookPost" WHERE id = ${postId} FOR UPDATE`
      // `JobFailure.failed_at` takes the database clock (`DEFAULT CURRENT_TIMESTAMP`), so the
      // cutoff for the dead-letter cleanup does too: the API clock can run ahead of it.
      const [clock] = await tx.$queryRaw<
        { armedAt: Date }[]
      >`SELECT now()::timestamp(3) AS "armedAt"`
      if (!clock) throw new Error('the database clock read returned no row')
      const { armedAt } = clock
      const moved = await tx.lookbookPost.updateMany({
        where: {
          id: postId,
          user_id: source.user_id,
          status: 'review_failed',
          erasure_requested_at: null,
          anonymized_at: null,
        },
        // `updated_at` is fresh, or the stale review sweep would fail the post again at once.
        data: {
          status: 'pending_review',
          moderation_reason: null,
          updated_at: new Date(),
        },
      })
      if (moved.count !== 1) return null
      const post = await tx.lookbookPost.findUniqueOrThrow({
        where: { id: postId },
        select: { image_object_path: true },
      })
      const previous = await tx.communityModerationOutbox.findUnique({
        where: { post_id: postId },
        select: { generation: true },
      })
      const outbox = await tx.communityModerationOutbox.upsert({
        where: { post_id: postId },
        create: { post_id: postId, generation: 1 },
        update: {
          generation: { increment: 1 },
          dispatched_at: null,
          attempts: 0,
          last_error: null,
        },
        select: { generation: true },
      })
      return {
        previousGeneration: previous?.generation ?? 0,
        generation: outbox.generation,
        imageObjectPath: post.image_object_path,
        armedAt,
      }
    })
  }
}
