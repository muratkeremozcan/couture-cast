// Story 6.1 Task 4: BullMQ producer for community moderation screening (ADR-013).
// Enqueues posts to the "community-moderation" queue with deterministic job IDs.
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common'
import { Queue, type JobsOptions } from 'bullmq'
import { z } from 'zod'

import { queueConfigs, type QueueConfig } from '../../config/queues.js'

export const COMMUNITY_MODERATION_QUEUE = 'community-moderation'
export const COMMUNITY_COMMENT_JOB = 'community-comment-screening'
export const communityCommentJobSchema = z
  .object({
    commentId: z.string().min(1).max(128),
    generation: z.number().int().nonnegative(),
  })
  .strict()
type CommentJob = z.infer<typeof communityCommentJobSchema>

export const COMMUNITY_MODERATION_JOB = 'community-moderation-screening'
const JOB_RETENTION_SECONDS = 7 * 24 * 60 * 60

export const communityModerationJobSchema = z
  .object({
    postId: z.string().trim().min(1).max(128),
    uploadSessionId: z.string().trim().min(1).max(128),
    platform: z.enum(['web', 'mobile']).optional(),
    // Optional only for jobs queued before this field existed. Those ran before any row could be
    // re-armed, so `communityModerationJobGeneration` reads them as generation 0.
    generation: z.number().int().nonnegative().optional(),
  })
  .strict()

export type CommunityModerationJob = z.infer<typeof communityModerationJobSchema>

/** The outbox generation this job works for. Only that generation may settle the post. */
export const communityModerationJobGeneration = (job: CommunityModerationJob): number =>
  job.generation ?? 0

export interface CommunityModerationPublisher {
  enqueue(
    postId: string,
    uploadSessionId: string,
    platform?: 'web' | 'mobile',
    generation?: number
  ): Promise<void>
}

/**
 * Deterministic job ID composition (postId__uploadSessionId) to prevent duplicates.
 * Separator is "__", not ":", because BullMQ rejects colons in custom job IDs.
 *
 * OPERATIONAL TRAP, observed on a live worker rather than reasoned about.
 * BullMQ retains a COMPLETED job under `removeOnComplete: { age: 7 days }`, and
 * `queue.add` with a jobId that already exists returns the existing job instead
 * of creating one. So re-driving a post that has already been screened is a
 * SILENT no-op for seven days: the outbox row is stamped as dispatched, no job
 * runs, and the post stays wherever it was.
 *
 * That is the correct behaviour — it is what makes a duplicate dispatch safe —
 * but an operator who needs a genuine re-screen has to do one of two things:
 * bump the outbox `generation`, which changes the job id (how a ban's held post
 * returns to screening), remove the retained job from the queue first (`queue.getJob(id)` then
 * `job.remove()`), or give the post a new upload session, which changes the
 * object path and therefore the job id. Re-arming the outbox row alone is not
 * enough and looks like it worked. Either way the post must still be in
 * `pending_review`, because the processor skips every other status.
 *
 * `AdminService.retryFailedJob` goes through this id (Story 8.3, closing Story 6.2b review RF14):
 * it moves a `review_failed` post back to `pending_review`, bumps the outbox generation, and after
 * commit removes any retained job under the previous and the new id before adding the new one
 * through `enqueueCommunityPostScreening`.
 */
export function buildCommunityModerationJobId(
  postId: string,
  uploadSessionId: string,
  generation = 0
): string {
  const base = `${postId}__${uploadSessionId}`
  return generation > 0 ? `${base}__g${generation}` : base
}

/**
 * Job options for a community post screening job. The attempts and backoff restate the queue's
 * `defaultJobOptions`, so a job added through a bare `Queue` (the admin retry) behaves the same as
 * one the producer adds. Retention keeps a settled job for seven days: see the trap above.
 */
export const COMMUNITY_MODERATION_JOB_OPTIONS = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 1000 },
  removeOnComplete: { age: JOB_RETENTION_SECONDS },
  removeOnFail: { age: JOB_RETENTION_SECONDS },
} as const satisfies JobsOptions

type CommunityModerationQueueClient = Pick<
  Queue<CommunityModerationJob | CommentJob>,
  'add' | 'getJob'
>

/**
 * The one way a post screening job reaches the queue: the producer and the admin retry both call
 * it, so the job name, id and options cannot drift apart.
 *
 * `replaceRetainedIds` names job ids whose retained COMPLETED or FAILED job must go first, because
 * `queue.add` returns a retained job under the same id instead of adding one. A waiting, delayed or
 * active job is left alone: it is work still to run, and the add then no-ops onto it. Ordinary
 * dispatch passes nothing, which keeps a duplicate dispatch a no-op. Returns the job id it added.
 */
export async function enqueueCommunityPostScreening(
  queue: CommunityModerationQueueClient,
  data: CommunityModerationJob,
  options: { replaceRetainedIds?: readonly string[] } = {}
): Promise<string> {
  const parsed = communityModerationJobSchema.parse(data)
  const jobId = buildCommunityModerationJobId(
    parsed.postId,
    parsed.uploadSessionId,
    communityModerationJobGeneration(parsed)
  )
  for (const retainedId of new Set(options.replaceRetainedIds ?? [])) {
    const retained = await queue.getJob(retainedId)
    if (!retained) continue
    const state = await retained.getState()
    if (state === 'completed' || state === 'failed') await retained.remove()
  }
  await queue.add(COMMUNITY_MODERATION_JOB, parsed, {
    ...COMMUNITY_MODERATION_JOB_OPTIONS,
    jobId,
  })
  return jobId
}

/**
 * Lazy-initialized BullMQ queue, matching WardrobeProcessingQueue pattern:
 * the Queue client is instantiated on first use to avoid eager Redis connections
 * during serverless cold-start.
 */
@Injectable()
export class CommunityModerationQueue
  implements CommunityModerationPublisher, OnModuleDestroy
{
  private readonly logger = new Logger(CommunityModerationQueue.name)
  private readonly config: QueueConfig
  private queue: Queue<CommunityModerationJob | CommentJob> | null = null

  constructor() {
    const found = queueConfigs.find((c) => c.name === COMMUNITY_MODERATION_QUEUE)
    if (!found) {
      throw new Error('community-moderation queue configuration is missing')
    }
    this.config = found
  }

  private getQueue(): Queue<CommunityModerationJob | CommentJob> {
    if (!this.queue) {
      this.queue = new Queue<CommunityModerationJob | CommentJob>(
        this.config.name,
        this.config.options
      )
    }
    return this.queue
  }

  async enqueue(
    postId: string,
    uploadSessionId: string,
    platform?: 'web' | 'mobile',
    generation = 0
  ): Promise<void> {
    await enqueueCommunityPostScreening(this.getQueue(), {
      postId,
      uploadSessionId,
      platform,
      generation,
    })
  }

  async enqueueComment(commentId: string, generation: number): Promise<void> {
    const data = communityCommentJobSchema.parse({ commentId, generation })
    const queue = this.getQueue()
    const jobId = `comment__${commentId}__${generation}`
    const retained = await queue.getJob(jobId)
    if (retained) {
      const state = await retained.getState()
      if (state === 'completed' || state === 'failed') await retained.remove()
    }
    await queue.add(COMMUNITY_COMMENT_JOB, data, {
      jobId,
      removeOnComplete: { age: JOB_RETENTION_SECONDS },
      removeOnFail: { age: JOB_RETENTION_SECONDS },
    })
  }

  async onModuleDestroy(): Promise<void> {
    if (this.queue) {
      await this.queue.close()
      this.queue = null
    }
    this.logger.debug('CommunityModerationQueue closed')
  }
}
