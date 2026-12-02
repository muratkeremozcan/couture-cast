// Story 8.10 job span owner: one privacy-safe span per community worker job in `apps/api/src/modules/community/community-job-span.ts`
import { SpanKind, SpanStatusCode, trace, type Attributes } from '@opentelemetry/api'
import { NsfwScreeningError } from './tensorflow-nsfw-image-screener.js'

/** The instrumentation scope of the community worker's own spans. */
export const COMMUNITY_JOB_TRACER_NAME = 'couturecast-community-worker'

/** The span every community moderation or comment job runs in. */
export const COMMUNITY_JOB_SPAN_NAME = 'community.moderation.job'

/**
 * Every attribute a job span may carry. Job metadata and opaque row ids only: never a caption,
 * title, alt text, storage object path, member id or error message, because a span leaves the
 * process for a third-party collector.
 */
export const COMMUNITY_JOB_SPAN_ATTRIBUTES = [
  'messaging.system',
  'messaging.destination.name',
  'messaging.operation.name',
  'community.job.name',
  'community.job.attempt',
  'community.job.max_attempts',
  'community.post.id',
  'community.comment.id',
  'error.type',
] as const

type JobSpanAttribute = (typeof COMMUNITY_JOB_SPAN_ATTRIBUTES)[number]

export interface CommunityJobSpanInput {
  queueName: string
  jobName: string
  attempt: number
  maxAttempts: number
  postId?: string
  commentId?: string
}

/**
 * The `error.type` a failed job's span records: the screener's stable reason code when it has
 * one, else the error's class name. The message is never recorded; it can carry a storage path.
 */
export function communityJobErrorType(error: unknown): string {
  if (error instanceof NsfwScreeningError) return error.reasonCode
  if (error instanceof Error) return error.constructor.name || 'Error'
  return 'unknown'
}

/**
 * Runs `work` inside a consumer span. With no tracer provider registered (export off, or any
 * process but the hosted worker with OTLP configured) the span is a no-op and costs nothing.
 */
export async function runInCommunityJobSpan<T>(
  input: CommunityJobSpanInput,
  work: () => Promise<T>
): Promise<T> {
  const attributes: Partial<Record<JobSpanAttribute, string | number>> = {
    'messaging.system': 'bullmq',
    'messaging.destination.name': input.queueName,
    'messaging.operation.name': 'process',
    'community.job.name': input.jobName,
    'community.job.attempt': input.attempt,
    'community.job.max_attempts': input.maxAttempts,
    ...(input.postId ? { 'community.post.id': input.postId } : {}),
    ...(input.commentId ? { 'community.comment.id': input.commentId } : {}),
  }
  return trace
    .getTracer(COMMUNITY_JOB_TRACER_NAME)
    .startActiveSpan(
      COMMUNITY_JOB_SPAN_NAME,
      { kind: SpanKind.CONSUMER, attributes: attributes as Attributes },
      async (span) => {
        try {
          const result = await work()
          span.setStatus({ code: SpanStatusCode.OK })
          return result
        } catch (error) {
          span.setAttribute('error.type', communityJobErrorType(error))
          span.setStatus({ code: SpanStatusCode.ERROR })
          throw error
        } finally {
          span.end()
        }
      }
    )
}
