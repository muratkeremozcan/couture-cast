// Story 8.3 Task 4 test owner: queue health reports per-queue BullMQ counts or a stated unavailable result
// Learning path Step 106: Community backend correctness (story 8.3, queue health counts).
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Queue } from 'bullmq'
import { queueHealthResponseSchema, type QueueHealthResponse } from '../contracts/http'
import { queueConfigs, type QueueName } from '../config/queues'
import {
  FAIL_FAST_CLOSE_BOUND_MS,
  FAIL_FAST_SETTLE_BOUND_MS,
} from '../config/fail-fast-queue'
import {
  QUEUE_HEALTH_CACHE_TTL_MS,
  QUEUE_HEALTH_DEADLINE_MS,
  QueueHealthService,
  type QueueHealthQueueFactory,
} from './queue-health.service'

const SECRET_URL = 'rediss://default:hunter2-secret@redis.internal.example:6380'
const names = queueConfigs.map((config) => config.name)

type FakeQueue = {
  name: QueueName
  getJobCounts: ReturnType<typeof vi.fn>
  on: ReturnType<typeof vi.fn>
  waitUntilReady: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
  disconnect: ReturnType<typeof vi.fn>
}

/** How a fake client's connection and graceful close behave. Both resolve by default. */
type Lifecycle = {
  waitUntilReady?: () => Promise<unknown>
  close?: () => Promise<void>
}

/** One fake client per opened queue, so each read and each close can be checked. */
function factory(
  read: (name: QueueName, index: number) => Promise<Record<string, number>>,
  lifecycle: Lifecycle = {}
) {
  const opened: FakeQueue[] = []
  const openQueue: QueueHealthQueueFactory = (name) => {
    const index = names.indexOf(name)
    const queue: FakeQueue = {
      name,
      getJobCounts: vi.fn(() => read(name, index)),
      on: vi.fn(),
      waitUntilReady: vi.fn(lifecycle.waitUntilReady ?? (() => Promise.resolve())),
      close: vi.fn(lifecycle.close ?? (() => Promise.resolve())),
      disconnect: vi.fn(() => Promise.resolve()),
    }
    opened.push(queue)
    return queue as unknown as Queue
  }
  return { openQueue, opened }
}

/** The per-queue counts of an `available` response; fails the case on any other result. */
function countsOf(body: QueueHealthResponse) {
  if (body.countsStatus !== 'available')
    throw new Error(`expected available counts, got ${body.countsStatus}`)
  return body.queueCounts
}

const countsFor = (index: number) => ({
  waiting: index + 1,
  active: 1,
  completed: 10 * index,
  failed: index % 2,
  delayed: 0,
  paused: index === 0 ? 2 : 0,
})

afterEach(() => {
  vi.useRealTimers()
})

describe('QueueHealthService', () => {
  it('8.3-UNIT-030 reports every configured queue with its six counts and the sum as metrics', async () => {
    const { openQueue, opened } = factory((_name, index) =>
      Promise.resolve(countsFor(index))
    )

    const body = await new QueueHealthService(openQueue).snapshot()

    expect(queueHealthResponseSchema.parse(body)).toEqual(body)
    expect(body.status).toBe('ok')
    expect(body.countsStatus).toBe('available')
    expect(body.queues).toEqual(names)
    expect(Object.keys(countsOf(body)).sort()).toEqual([...names].sort())
    names.forEach((name, index) => expect(countsOf(body)[name]).toEqual(countsFor(index)))
    const sum = (type: keyof ReturnType<typeof countsFor>) =>
      names.reduce((total, _name, index) => total + countsFor(index)[type], 0)
    expect(body.metrics).toEqual({
      waiting: sum('waiting'),
      active: sum('active'),
      completed: sum('completed'),
      failed: sum('failed'),
      delayed: sum('delayed'),
      paused: sum('paused'),
    })
    // Every short-lived client is closed and asked for exactly the six contract counts.
    expect(opened).toHaveLength(names.length)
    for (const queue of opened) {
      expect(queue.getJobCounts).toHaveBeenCalledWith(
        'waiting',
        'active',
        'completed',
        'failed',
        'delayed',
        'paused'
      )
      expect(queue.close).toHaveBeenCalledTimes(1)
    }
  })

  it('8.3-UNIT-030 fills a count BullMQ omitted with zero, so a reported queue is always complete', async () => {
    const { openQueue } = factory(() => Promise.resolve({ waiting: 3 }))

    const body = await new QueueHealthService(openQueue).snapshot()

    expect(body.countsStatus).toBe('available')
    expect(countsOf(body)[names[0]!]).toEqual({
      waiting: 3,
      active: 0,
      completed: 0,
      failed: 0,
      delayed: 0,
      paused: 0,
    })
  })

  it('8.3-UNIT-031 reports unavailable with no Redis detail when one queue read rejects', async () => {
    const { openQueue, opened } = factory((_name, index) =>
      index === 2
        ? Promise.reject(new Error(`connect ECONNREFUSED ${SECRET_URL}`))
        : Promise.resolve(countsFor(index))
    )

    const body = await new QueueHealthService(openQueue).snapshot()

    expect(body).toEqual({
      status: 'ok',
      queues: names,
      countsStatus: 'unavailable',
      metrics: {},
    })
    const text = JSON.stringify(body)
    for (const leak of ['hunter2', 'redis.internal', 'ECONNREFUSED', '6380', 'rediss'])
      expect(text).not.toContain(leak)
    for (const queue of opened) expect(queue.close).toHaveBeenCalledTimes(1)
  })

  it('8.3-UNIT-031 reports unavailable at the deadline when Redis never answers', async () => {
    vi.useFakeTimers()
    const { openQueue, opened } = factory(() => new Promise(() => undefined))

    const pending = new QueueHealthService(openQueue).snapshot()
    await vi.advanceTimersByTimeAsync(QUEUE_HEALTH_DEADLINE_MS - 1)
    let settled = false
    void pending.then(() => (settled = true))
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)

    await expect(pending).resolves.toMatchObject({
      countsStatus: 'unavailable',
      metrics: {},
    })
    expect(await pending).not.toHaveProperty('queueCounts')
    for (const queue of opened) expect(queue.close).toHaveBeenCalledTimes(1)
    expect(QUEUE_HEALTH_DEADLINE_MS).toBeLessThanOrEqual(2000)
  })

  it('8.3-UNIT-031 reports unavailable when opening a client throws', async () => {
    const body = await new QueueHealthService(() => {
      throw new Error(`bad url ${SECRET_URL}`)
    }).snapshot()

    expect(body.countsStatus).toBe('unavailable')
    expect(JSON.stringify(body)).not.toContain('hunter2')
  })
})

// Story 8.3 review: every health hit opened one Redis client per queue. Concurrent hits share one
// read and a result is reused for a short window, so polling the route cannot multiply Redis load.
describe('QueueHealthService read sharing', () => {
  it('8.3-UNIT-035 serves concurrent calls from one read', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { openQueue, opened } = factory((_name, index) =>
      gate.then(() => countsFor(index))
    )
    const service = new QueueHealthService(openQueue)

    const first = service.snapshot()
    const second = service.snapshot()
    release()
    const [a, b] = await Promise.all([first, second])

    expect(a).toEqual(b)
    expect(opened).toHaveLength(names.length)
  })

  it('8.3-UNIT-036 reuses a result inside the cache window and reads again after it', async () => {
    let clock = 1_000_000
    const { openQueue, opened } = factory((_name, index) =>
      Promise.resolve(countsFor(index))
    )
    const service = new QueueHealthService(openQueue, { now: () => clock })

    await service.snapshot()
    clock += QUEUE_HEALTH_CACHE_TTL_MS - 1
    await service.snapshot()
    expect(opened).toHaveLength(names.length)

    clock += 1
    await service.snapshot()
    expect(opened).toHaveLength(names.length * 2)
    expect(QUEUE_HEALTH_CACHE_TTL_MS).toBeLessThanOrEqual(10_000)
  })

  it('8.3-UNIT-037 reads fresh on every call with cacheTtlMs 0', async () => {
    const { openQueue, opened } = factory((_name, index) =>
      Promise.resolve(countsFor(index))
    )
    const service = new QueueHealthService(openQueue, { cacheTtlMs: 0 })

    await service.snapshot()
    await service.snapshot()
    expect(opened).toHaveLength(names.length * 2)
  })

  it('8.3-UNIT-038 also reuses an unavailable result inside the window, so a Redis outage is not hammered', async () => {
    let clock = 0
    const { openQueue, opened } = factory(() => Promise.reject(new Error('ECONNREFUSED')))
    const service = new QueueHealthService(openQueue, { now: () => clock })

    await expect(service.snapshot()).resolves.toMatchObject({
      countsStatus: 'unavailable',
    })
    clock += 1_000
    await expect(service.snapshot()).resolves.toMatchObject({
      countsStatus: 'unavailable',
    })
    expect(opened).toHaveLength(names.length)
  })
})

// Story 8.3 review: cleanup never holds the response past the deadline. A ready client closes
// with QUIT, which waits for a reply that a hung Redis never sends.
describe('QueueHealthService cleanup and the response deadline', () => {
  it('8.3-UNIT-039 answers once the close bound forces a disconnect when close() stays pending after a ready read', async () => {
    vi.useFakeTimers()
    const { openQueue, opened } = factory(
      (_name, index) => Promise.resolve(countsFor(index)),
      { close: () => new Promise<void>(() => undefined) }
    )

    let settled = false
    const pending = new QueueHealthService(openQueue).snapshot()
    void pending.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(FAIL_FAST_CLOSE_BOUND_MS - 1)
    expect(settled).toBe(false)
    for (const queue of opened) expect(queue.disconnect).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    const body = await pending
    expect(settled).toBe(true)
    expect(body.countsStatus).toBe('available')
    names.forEach((name, index) => expect(countsOf(body)[name]).toEqual(countsFor(index)))
    for (const queue of opened) {
      expect(queue.waitUntilReady).toHaveBeenCalledTimes(1)
      expect(queue.close).toHaveBeenCalledTimes(1)
      expect(queue.disconnect).toHaveBeenCalledTimes(1)
    }
    expect(FAIL_FAST_CLOSE_BOUND_MS).toBeLessThan(QUEUE_HEALTH_DEADLINE_MS)
  })

  it('8.3-UNIT-040 answers at the deadline with the counts it read when the cleanup outlasts it', async () => {
    vi.useFakeTimers()
    // Readiness never settles and close() never resolves: the cleanup alone would run to its
    // settle bound plus its close bound, both past the response deadline.
    const { openQueue, opened } = factory(
      (_name, index) => Promise.resolve(countsFor(index)),
      {
        waitUntilReady: () => new Promise(() => undefined),
        close: () => new Promise<void>(() => undefined),
      }
    )

    let settled = false
    const pending = new QueueHealthService(openQueue).snapshot()
    void pending.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(QUEUE_HEALTH_DEADLINE_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)

    const body = await pending
    expect(settled).toBe(true)
    expect(body.countsStatus).toBe('available')
    expect(Object.keys(countsOf(body)).sort()).toEqual([...names].sort())
    // The cleanup is still running behind the response, and still ends in a forced disconnect.
    for (const queue of opened) expect(queue.close).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(
      FAIL_FAST_SETTLE_BOUND_MS + FAIL_FAST_CLOSE_BOUND_MS
    )
    for (const queue of opened) {
      expect(queue.close).toHaveBeenCalledTimes(1)
      expect(queue.disconnect).toHaveBeenCalledTimes(1)
    }
    expect(FAIL_FAST_SETTLE_BOUND_MS).toBeGreaterThan(QUEUE_HEALTH_DEADLINE_MS)
  })
})
