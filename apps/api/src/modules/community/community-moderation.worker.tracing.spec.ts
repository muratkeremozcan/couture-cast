// Learning path Step 116: Community worker image re-baseline.
// Story 8.10 AC2: one CONSUMER span per community moderation job, with an attribute allowlist.
// The span is the community worker's trace evidence (review BH18). It must carry ids, attempts
// and an error type only: never the error message, the caption, title, alt text, the object
// path, the upload session or any user id, because the export leaves the process.
import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api'
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  type ReadableSpan,
} from '@opentelemetry/sdk-trace-base'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import type { PrismaClient } from '@prisma/client'
import type { Job } from 'bullmq'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TelemetryService } from '../telemetry/telemetry.service'
import type { CommunityModerationEngine } from './community-moderation.engine'
import type { CommunityStorage } from './community-storage.adapter'
import {
  COMMUNITY_COMMENT_JOB,
  COMMUNITY_MODERATION_JOB,
  COMMUNITY_MODERATION_QUEUE,
} from './community-moderation.queue'
import { createCommunityModerationWorker } from './community-moderation.worker'
import { NsfwScreeningError } from './tensorflow-nsfw-image-screener'

const harness = vi.hoisted(() => ({
  processor: null as ((job: Job) => Promise<void>) | null,
  postProcess: vi.fn(),
  postMarkFailed: vi.fn(),
  commentProcess: vi.fn(),
  commentMarkFailed: vi.fn(),
}))

vi.mock('../../workers/base.worker.js', () => ({
  createWorker: vi.fn((_queue: string, proc: (job: Job) => Promise<void>) => {
    harness.processor = proc
    return { on: vi.fn(), close: vi.fn() }
  }),
  defaultWorkerOptions: vi.fn(() => ({})),
}))

vi.mock('./community-moderation.processor.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  CommunityModerationProcessor: class {
    process = harness.postProcess
    markFailed = harness.postMarkFailed
  },
}))

vi.mock('./community-comments.processor.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  CommunityCommentsProcessor: class {
    process = harness.commentProcess
    markFailed = harness.commentMarkFailed
  },
}))

/** Strings a member wrote or a storage path; none may reach an exported span. */
const SENTINELS = [
  'SENTINEL-CAPTION-7f3a',
  'SENTINEL-TITLE-7f3a',
  'SENTINEL-ALT-7f3a',
  'community/SENTINEL-PATH-7f3a.jpg',
  'SENTINEL-USER-7f3a',
  'SENTINEL-UPLOAD-SESSION-7f3a',
]
const LEAKY_MESSAGE = `screening failed for caption ${SENTINELS.join(' ')}`

const POST_ATTRIBUTES = [
  'community.job.attempt',
  'community.job.max_attempts',
  'community.job.name',
  'community.post.id',
  'messaging.destination.name',
  'messaging.operation.name',
  'messaging.system',
]
const COMMENT_ATTRIBUTES = POST_ATTRIBUTES.map((key) =>
  key === 'community.post.id' ? 'community.comment.id' : key
).sort()

const exporter = new InMemorySpanExporter()
const provider = new NodeTracerProvider({
  spanProcessors: [new SimpleSpanProcessor(exporter)],
})

function postJob(attemptsMade = 0): Job {
  return {
    name: COMMUNITY_MODERATION_JOB,
    data: {
      postId: 'post-trace-1',
      uploadSessionId: 'SENTINEL-UPLOAD-SESSION-7f3a',
      generation: 2,
    },
    opts: { attempts: 3 },
    attemptsMade,
  } as unknown as Job
}

function commentJob(attemptsMade = 0): Job {
  return {
    name: COMMUNITY_COMMENT_JOB,
    data: { commentId: 'comment-trace-1', generation: 0 },
    opts: { attempts: 3 },
    attemptsMade,
  } as unknown as Job
}

function run(job: Job): Promise<void> {
  if (!harness.processor) throw new Error('the worker registered no processor')
  return harness.processor(job)
}

function onlySpan(): ReadableSpan {
  const spans = exporter.getFinishedSpans()
  expect(spans).toHaveLength(1)
  return spans[0] as ReadableSpan
}

/** Everything a span would export, as one string, so a leak anywhere in it is found. */
function exported(span: ReadableSpan): string {
  return JSON.stringify({
    name: span.name,
    attributes: span.attributes,
    status: span.status,
    events: span.events,
    links: span.links,
  })
}

describe('community moderation job span (Story 8.10 AC2)', () => {
  beforeAll(() => {
    trace.setGlobalTracerProvider(provider)
  })

  afterAll(async () => {
    await provider.shutdown()
    trace.disable()
  })

  beforeEach(() => {
    exporter.reset()
    harness.postProcess.mockReset().mockResolvedValue(undefined)
    harness.postMarkFailed.mockReset().mockResolvedValue(undefined)
    harness.commentProcess.mockReset().mockResolvedValue(undefined)
    harness.commentMarkFailed.mockReset().mockResolvedValue(undefined)
    createCommunityModerationWorker({
      prisma: {} as PrismaClient,
      storage: {} as CommunityStorage,
      engine: {} as CommunityModerationEngine,
      telemetryService: {} as TelemetryService,
    })
  })

  it('records one CONSUMER span per post job with exactly the allowed attributes', async () => {
    await run(postJob(1))

    const span = onlySpan()
    expect(span.name).toBe('community.moderation.job')
    expect(span.kind).toBe(SpanKind.CONSUMER)
    expect(Object.keys(span.attributes).sort()).toEqual([...POST_ATTRIBUTES].sort())
    expect(span.attributes).toEqual({
      'messaging.system': 'bullmq',
      'messaging.destination.name': COMMUNITY_MODERATION_QUEUE,
      'messaging.operation.name': 'process',
      'community.job.name': COMMUNITY_MODERATION_JOB,
      'community.job.attempt': 2,
      'community.job.max_attempts': 3,
      'community.post.id': 'post-trace-1',
    })
    expect(span.status.code).not.toBe(SpanStatusCode.ERROR)
    expect(exported(span)).not.toContain('SENTINEL-UPLOAD-SESSION')
  })

  it('records the comment job under the same span name with the comment id', async () => {
    await run(commentJob())

    const span = onlySpan()
    expect(span.name).toBe('community.moderation.job')
    expect(span.kind).toBe(SpanKind.CONSUMER)
    expect(Object.keys(span.attributes).sort()).toEqual(COMMENT_ATTRIBUTES)
    expect(span.attributes['community.comment.id']).toBe('comment-trace-1')
    expect(span.attributes['community.job.name']).toBe(COMMUNITY_COMMENT_JOB)
  })

  it('marks a failed post job with the screening reason code and none of the message', async () => {
    harness.postProcess.mockRejectedValue(
      new NsfwScreeningError(LEAKY_MESSAGE, 'nsfw_inference_timeout')
    )

    await expect(run(postJob())).rejects.toThrow(NsfwScreeningError)

    const span = onlySpan()
    expect(span.status.code).toBe(SpanStatusCode.ERROR)
    expect(span.attributes['error.type']).toBe('nsfw_inference_timeout')
    // recordException would export the message and stack.
    expect(span.events).toEqual([])
    const text = exported(span)
    for (const sentinel of SENTINELS) expect(text).not.toContain(sentinel)
    expect(text).not.toContain('screening failed for caption')
  })

  it('names any other failure by its class, still without the message', async () => {
    class StorageDownloadError extends Error {}
    harness.postProcess.mockRejectedValue(new StorageDownloadError(LEAKY_MESSAGE))

    await expect(run(postJob(2))).rejects.toThrow(StorageDownloadError)

    const span = onlySpan()
    expect(span.status.code).toBe(SpanStatusCode.ERROR)
    expect(span.attributes['error.type']).toBe('StorageDownloadError')
    expect(span.events).toEqual([])
    const text = exported(span)
    for (const sentinel of SENTINELS) expect(text).not.toContain(sentinel)
    // The final attempt still settles the post; tracing does not swallow the failure path.
    expect(harness.postMarkFailed).toHaveBeenCalledTimes(1)
  })

  it('marks a failed comment job as an error without the message', async () => {
    harness.commentProcess.mockRejectedValue(new TypeError(LEAKY_MESSAGE))

    await expect(run(commentJob())).rejects.toThrow(TypeError)

    const span = onlySpan()
    expect(span.status.code).toBe(SpanStatusCode.ERROR)
    expect(span.attributes['error.type']).toBe('TypeError')
    expect(span.events).toEqual([])
    for (const sentinel of SENTINELS) expect(exported(span)).not.toContain(sentinel)
  })
})
