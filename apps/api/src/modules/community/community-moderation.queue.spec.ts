// Learning path Step 38: Community feed by climate band.
// Story 6.1: Community moderation queue unit tests.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { QueueConfig } from '../../config/queues'
import {
  buildCommunityModerationJobId,
  COMMUNITY_MODERATION_JOB,
  COMMUNITY_MODERATION_JOB_OPTIONS,
  COMMUNITY_MODERATION_QUEUE,
  communityModerationJobSchema,
  CommunityModerationQueue,
  enqueueCommunityPostScreening,
} from './community-moderation.queue'

const harness = vi.hoisted(() => ({
  queueAdd: vi.fn().mockResolvedValue(undefined),
  queueClose: vi.fn().mockResolvedValue(undefined),
  queueConstructor: vi.fn(),
  queueConfigs: [] as QueueConfig[],
}))

vi.mock('bullmq', () => ({
  Queue: class {
    add = harness.queueAdd
    close = harness.queueClose
    constructor(...args: unknown[]) {
      harness.queueConstructor(...args)
    }
  },
}))

vi.mock('../../config/queues', () => ({
  get queueConfigs() {
    return harness.queueConfigs
  },
}))

const { queueAdd, queueClose, queueConstructor, queueConfigs } = harness

describe('buildCommunityModerationJobId', () => {
  it('composes deterministic job id from postId and uploadSessionId', () => {
    const id1 = buildCommunityModerationJobId('post-abc', 'session-xyz')
    const id2 = buildCommunityModerationJobId('post-abc', 'session-xyz')
    expect(id1).toBe('post-abc__session-xyz')
    expect(id1).toBe(id2)
  })

  it('keeps the old id at generation 0 and a new one after a ban returns the post to screening', () => {
    expect(buildCommunityModerationJobId('post-abc', 'session-xyz', 0)).toBe(
      'post-abc__session-xyz'
    )
    expect(buildCommunityModerationJobId('post-abc', 'session-xyz', 2)).toBe(
      'post-abc__session-xyz__g2'
    )
  })

  it('distinguishes different sessions for the same post to allow re-screening', () => {
    const id1 = buildCommunityModerationJobId('post-abc', 'session-1')
    const id2 = buildCommunityModerationJobId('post-abc', 'session-2')
    expect(id1).not.toBe(id2)
  })

  it('avoids colons because BullMQ reserves colons for Redis keys', () => {
    const id = buildCommunityModerationJobId('post-1', 'session-1')
    expect(id).not.toContain(':')
  })
})

describe('communityModerationJobSchema', () => {
  it('validates correct job payload', () => {
    const parsed = communityModerationJobSchema.parse({
      postId: 'post-123',
      uploadSessionId: 'session-456',
    })
    expect(parsed).toEqual({
      postId: 'post-123',
      uploadSessionId: 'session-456',
    })
  })

  it('accepts optional platform', () => {
    const parsed = communityModerationJobSchema.parse({
      postId: 'post-123',
      uploadSessionId: 'session-456',
      platform: 'mobile',
    })
    expect(parsed.platform).toBe('mobile')
  })

  it('rejects empty postId or uploadSessionId', () => {
    expect(() =>
      communityModerationJobSchema.parse({
        postId: '',
        uploadSessionId: 'session-456',
      })
    ).toThrow()
    expect(() =>
      communityModerationJobSchema.parse({
        postId: 'post-123',
        uploadSessionId: '',
      })
    ).toThrow()
  })

  it('rejects unknown properties strictly', () => {
    expect(() =>
      communityModerationJobSchema.parse({
        postId: 'post-123',
        uploadSessionId: 'session-456',
        unrecognized: true,
      })
    ).toThrow()
  })
})

describe('CommunityModerationQueue', () => {
  beforeEach(() => {
    queueAdd.mockClear()
    queueClose.mockClear()
    queueConstructor.mockClear()
    queueConfigs.splice(0, queueConfigs.length, {
      name: COMMUNITY_MODERATION_QUEUE,
      options: { connection: { host: 'redis.test' } },
    })
  })

  it('throws during construction if community-moderation config is missing', () => {
    queueConfigs.splice(0, queueConfigs.length)
    expect(() => new CommunityModerationQueue()).toThrow(
      'community-moderation queue configuration is missing'
    )
  })

  it('does not construct BullMQ client until first enqueue (lazy connection)', () => {
    new CommunityModerationQueue()
    expect(queueConstructor).not.toHaveBeenCalled()
  })

  it('enqueues job with deterministic ID and retention options', async () => {
    const queue = new CommunityModerationQueue()

    await queue.enqueue('post-1', 'session-1', 'web')

    expect(queueConstructor).toHaveBeenCalledWith(COMMUNITY_MODERATION_QUEUE, {
      connection: { host: 'redis.test' },
    })
    expect(queueAdd).toHaveBeenCalledWith(
      COMMUNITY_MODERATION_JOB,
      {
        postId: 'post-1',
        uploadSessionId: 'session-1',
        platform: 'web',
        generation: 0,
      },
      {
        jobId: 'post-1__session-1',
        // Story 8.3: the producer and the admin retry share one option set, so the attempts and
        // backoff the queue defaults gave are now stated on the job itself.
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: { age: 7 * 24 * 60 * 60 },
        removeOnFail: { age: 7 * 24 * 60 * 60 },
      }
    )
  })

  it('adds a job BullMQ will not swallow for a post the ban returned to screening', async () => {
    const queue = new CommunityModerationQueue()
    await queue.enqueue('post-1', 'session-1', undefined, 1)
    expect(queueAdd).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.anything(),
      expect.objectContaining({ jobId: 'post-1__session-1__g1' })
    )
    // The processor needs the generation too, because only the job id carried it before.
    expect(queueAdd.mock.lastCall?.[1]).toMatchObject({ generation: 1 })
  })

  it('reuses same BullMQ Queue client across multiple enqueues', async () => {
    const queue = new CommunityModerationQueue()

    await queue.enqueue('post-1', 'session-1')
    await queue.enqueue('post-2', 'session-2')

    expect(queueConstructor).toHaveBeenCalledTimes(1)
    expect(queueAdd).toHaveBeenCalledTimes(2)
  })

  it('closes BullMQ client on onModuleDestroy', async () => {
    const queue = new CommunityModerationQueue()
    await queue.enqueue('post-1', 'session-1')
    await queue.onModuleDestroy()

    expect(queueClose).toHaveBeenCalledTimes(1)
  })
})

// Story 8.3 AC1: the one enqueue path the producer and the admin retry share.
describe('enqueueCommunityPostScreening', () => {
  function queueHolding(states: Record<string, string>) {
    const removed: string[] = []
    const added: { name: string; data: unknown; options: unknown }[] = []
    const queue = {
      getJob: vi.fn((id: string) =>
        Promise.resolve(
          states[id]
            ? {
                id,
                getState: () => Promise.resolve(states[id]),
                remove: () => {
                  removed.push(id)
                  return Promise.resolve()
                },
              }
            : undefined
        )
      ),
      add: vi.fn((name: string, data: unknown, options: unknown) => {
        added.push({ name, data, options })
        return Promise.resolve({})
      }),
    }
    return { queue, removed, added }
  }

  it('removes a retained completed or failed job under a named id before adding the new one', async () => {
    const { queue, removed, added } = queueHolding({
      'post-1__session-1': 'failed',
      'post-1__session-1__g1': 'completed',
    })

    const jobId = await enqueueCommunityPostScreening(
      queue as never,
      { postId: 'post-1', uploadSessionId: 'session-1', generation: 1 },
      { replaceRetainedIds: ['post-1__session-1', 'post-1__session-1__g1'] }
    )

    expect(jobId).toBe('post-1__session-1__g1')
    expect(removed).toEqual(['post-1__session-1', 'post-1__session-1__g1'])
    expect(added).toEqual([
      {
        name: COMMUNITY_MODERATION_JOB,
        data: { postId: 'post-1', uploadSessionId: 'session-1', generation: 1 },
        options: { ...COMMUNITY_MODERATION_JOB_OPTIONS, jobId: 'post-1__session-1__g1' },
      },
    ])
  })

  it.each(['waiting', 'delayed', 'active', 'prioritized'])(
    'leaves a %s job alone, so work still to run is never dropped',
    async (state) => {
      const { queue, removed, added } = queueHolding({ 'post-1__session-1': state })

      await enqueueCommunityPostScreening(
        queue as never,
        { postId: 'post-1', uploadSessionId: 'session-1', generation: 0 },
        { replaceRetainedIds: ['post-1__session-1'] }
      )

      expect(removed).toEqual([])
      expect(added).toHaveLength(1)
    }
  )

  it('removes nothing on an ordinary dispatch, which keeps a duplicate dispatch a no-op', async () => {
    const { queue, removed } = queueHolding({ 'post-1__session-1': 'completed' })

    await enqueueCommunityPostScreening(queue as never, {
      postId: 'post-1',
      uploadSessionId: 'session-1',
    })

    expect(queue.getJob).not.toHaveBeenCalled()
    expect(removed).toEqual([])
  })
})
