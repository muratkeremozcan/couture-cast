// Story 8.3 AC4 step 2 owner: short-lived BullMQ clients that a request opens and closes in `apps/api/src/config/fail-fast-queue.ts`
import type { Queue, QueueOptions } from 'bullmq'
import { getRedisConfig, redisOptionsFromConfig } from './redis'

/** How long a fail-fast client waits for Redis to accept the connection. */
export const FAIL_FAST_CONNECT_TIMEOUT_MS = 2000

/**
 * The longest `closeQueueWhenSettled` waits for a connection to settle. Past the connect timeout,
 * so a refused or timed-out connection has already failed by then.
 */
export const FAIL_FAST_SETTLE_BOUND_MS = FAIL_FAST_CONNECT_TIMEOUT_MS + 1000

const noop = () => undefined

/**
 * Options for a BullMQ client a request opens and closes itself (the queue health read, the admin
 * retry). The shared queue connection keeps commands in an offline queue and retries forever
 * (`maxRetriesPerRequest: null`), so a request on it waits for as long as Redis is down. This one
 * has no offline queue, no reconnect and a 2-second connect timeout, so an unreachable Redis is an
 * error at once. `skipMetasUpdate` stops the constructor writing the queue's `meta` hash, which a
 * client that only reads or adds one job has no reason to touch.
 */
export function failFastQueueOptions(): QueueOptions {
  return {
    connection: {
      ...redisOptionsFromConfig(getRedisConfig()),
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: FAIL_FAST_CONNECT_TIMEOUT_MS,
      retryStrategy: () => null,
    },
    skipMetasUpdate: true,
  }
}

/**
 * Closes a short-lived client once its connection has settled, and never rejects.
 *
 * Closing a client still initializing makes BullMQ reject an internal init promise nobody handles,
 * which under Node's default `unhandled-rejections=throw` ends the process. The wait is bounded: a
 * Redis that accepts TCP and never replies leaves `waitUntilReady` pending forever, and an
 * unbounded wait would leave the socket open for good. Past `FAIL_FAST_SETTLE_BOUND_MS` the connect
 * timeout has already failed a refused or silent connection, so the close runs on a settled client.
 */
export function closeQueueWhenSettled(
  queue: Pick<Queue, 'waitUntilReady' | 'close'>,
  boundMs: number = FAIL_FAST_SETTLE_BOUND_MS
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const bound = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, boundMs)
    // A pending bound must not keep a process alive on its own. Node timers have `unref`; the
    // DOM typing some projects compile this file under does not, hence the structural check.
    const handle: unknown = timer
    if (typeof handle === 'object' && handle !== null && 'unref' in handle)
      (handle as { unref: () => void }).unref()
  })
  return Promise.race([
    Promise.resolve()
      .then(() => queue.waitUntilReady())
      .then(noop, noop),
    bound,
  ])
    .then(() => queue.close())
    .catch(noop)
    .finally(() => clearTimeout(timer))
}
