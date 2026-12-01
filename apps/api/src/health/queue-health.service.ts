// Story 8.3 AC4 owner: real BullMQ job counts for `GET /api/v1/health/queues` in `apps/api/src/health/queue-health.service.ts`
import { Inject, Injectable, Optional } from '@nestjs/common'
import { Queue } from 'bullmq'
import {
  queueHealthResponseSchema,
  type QueueHealthResponse,
  type QueueJobCounts,
  type QueueMetrics,
} from '../contracts/http'
import { queueConfigs, type QueueName } from '../config/queues'
import {
  FAIL_FAST_CONNECT_TIMEOUT_MS,
  closeQueueWhenSettled,
  failFastQueueOptions,
} from '../config/fail-fast-queue'
import { createBaseLogger } from '../logger/pino.config.js'

/** Opens the short-lived queue client one health read uses. The service closes it. */
export type QueueHealthQueueFactory = (name: QueueName) => Queue

/** Injection token for a test's queue factory: a BullMQ prefix of its own, or a closed port. */
export const QUEUE_HEALTH_QUEUE_FACTORY = Symbol('QUEUE_HEALTH_QUEUE_FACTORY')

/** Injection token for `QueueHealthOptions`, so a test can ask for a fresh read every call. */
export const QUEUE_HEALTH_OPTIONS = Symbol('QUEUE_HEALTH_OPTIONS')

export interface QueueHealthOptions {
  /** How long a result is reused. `0` reads Redis on every call. */
  cacheTtlMs?: number
  /** The clock the cache reads, in milliseconds. */
  now?: () => number
}

/** The whole read, every queue together, answers within this or reports `unavailable`. */
export const QUEUE_HEALTH_DEADLINE_MS = FAIL_FAST_CONNECT_TIMEOUT_MS

/**
 * How long one result, available or unavailable, answers every caller. The route is public, and
 * each read opens a client per queue, so a burst of anonymous requests must not become a burst of
 * Redis connections.
 */
export const QUEUE_HEALTH_CACHE_TTL_MS = 10_000

const COUNT_TYPES = [
  'waiting',
  'active',
  'completed',
  'failed',
  'delayed',
  'paused',
] as const

/** A fail-fast client: no offline queue, no reconnect, and no write to the queue's meta hash. */
const defaultQueueFactory: QueueHealthQueueFactory = (name) =>
  new Queue(name, failFastQueueOptions())

const DEADLINE_EXCEEDED = Symbol('deadline')

/**
 * Reads `Queue.getJobCounts()` for every configured queue. The response never carries the Redis
 * host, URL or error text: a failure is `countsStatus: 'unavailable'`, and only the log records
 * what went wrong, as an error class name.
 */
@Injectable()
export class QueueHealthService {
  private readonly logger = createBaseLogger().child({ feature: 'queue-health' })
  private readonly openQueue: QueueHealthQueueFactory
  private readonly cacheTtlMs: number
  private readonly now: () => number
  private inFlight: Promise<QueueHealthResponse> | null = null
  private cached: { at: number; value: QueueHealthResponse } | null = null

  constructor(
    @Optional()
    @Inject(QUEUE_HEALTH_QUEUE_FACTORY)
    openQueue?: QueueHealthQueueFactory,
    @Optional()
    @Inject(QUEUE_HEALTH_OPTIONS)
    options?: QueueHealthOptions
  ) {
    this.openQueue = openQueue ?? defaultQueueFactory
    this.cacheTtlMs = options?.cacheTtlMs ?? QUEUE_HEALTH_CACHE_TTL_MS
    this.now = options?.now ?? Date.now
  }

  /**
   * Single-flight with a short cache: concurrent callers share one in-flight read, and a settled
   * result is reused for `QUEUE_HEALTH_CACHE_TTL_MS`.
   */
  snapshot(): Promise<QueueHealthResponse> {
    if (this.cached && this.now() - this.cached.at < this.cacheTtlMs) {
      return Promise.resolve(this.cached.value)
    }
    if (!this.inFlight) {
      this.inFlight = this.read()
        .then((value) => {
          this.cached = { at: this.now(), value }
          return value
        })
        .finally(() => {
          this.inFlight = null
        })
    }
    return this.inFlight
  }

  private async read(): Promise<QueueHealthResponse> {
    const names = queueConfigs.map((config) => config.name)
    const queueCounts = await this.readCounts(names)
    if (!queueCounts) {
      return queueHealthResponseSchema.parse({
        status: 'ok',
        queues: names,
        countsStatus: 'unavailable',
        metrics: {},
      })
    }
    const metrics: Required<QueueMetrics> = {
      waiting: 0,
      active: 0,
      completed: 0,
      failed: 0,
      delayed: 0,
      paused: 0,
    }
    for (const counts of Object.values(queueCounts))
      for (const type of COUNT_TYPES) metrics[type] += counts[type]
    return queueHealthResponseSchema.parse({
      status: 'ok',
      queues: names,
      countsStatus: 'available',
      queueCounts,
      metrics,
    })
  }

  /** Every queue's counts, or null when any queue failed or the deadline passed first. */
  private async readCounts(
    names: QueueName[]
  ): Promise<Record<string, QueueJobCounts> | null> {
    const queues: Queue[] = []
    let timer: ReturnType<typeof setTimeout> | undefined
    // One deadline for the reads and the closes together, so the route answers inside it.
    const deadline = new Promise<typeof DEADLINE_EXCEEDED>((resolve) => {
      timer = setTimeout(() => resolve(DEADLINE_EXCEEDED), QUEUE_HEALTH_DEADLINE_MS)
    })
    let expired = false
    try {
      for (const name of names) {
        const queue = this.openQueue(name)
        // An unhandled `error` event on an EventEmitter throws; the failed read reports it instead.
        queue.on('error', () => undefined)
        queues.push(queue)
      }
      // `allSettled` observes every queue's rejection, so a refused connection on one queue never
      // leaves the others' rejections unhandled.
      const reads = Promise.allSettled(
        queues.map(async (queue) => {
          const raw = await queue.getJobCounts(...COUNT_TYPES)
          const counts = Object.fromEntries(
            COUNT_TYPES.map((type) => [type, raw[type] ?? 0])
          ) as QueueJobCounts
          return [queue.name, counts] as const
        })
      )
      const outcome = await Promise.race([reads, deadline])
      if (outcome === DEADLINE_EXCEEDED) {
        expired = true
        this.logger.warn(
          { event: 'queue_health_counts_unavailable', reason: 'deadline_exceeded' },
          'Queue job counts did not arrive within the health deadline'
        )
        return null
      }
      const failure = outcome.find((result) => result.status === 'rejected')
      if (failure) {
        const reason: unknown = failure.reason
        this.logger.warn(
          {
            event: 'queue_health_counts_unavailable',
            reason: reason instanceof Error ? reason.name : 'unknown',
          },
          'Queue job counts could not be read'
        )
        return null
      }
      return Object.fromEntries(
        outcome.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
      )
    } catch (error: unknown) {
      this.logger.warn(
        {
          event: 'queue_health_counts_unavailable',
          reason: error instanceof Error ? error.name : 'unknown',
        },
        'Queue job counts could not be read'
      )
      return null
    } finally {
      // `closeQueueWhenSettled` waits, bounded, for each connection to settle before closing it.
      const closing = Promise.all(queues.map((queue) => closeQueueWhenSettled(queue)))
      // Awaited while the deadline lasts, so a request does not leave connections behind it. Past
      // the deadline, or with a connection that never came up, the closes finish on their own.
      if (!expired) await Promise.race([closing, deadline])
      clearTimeout(timer)
    }
  }
}
