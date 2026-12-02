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

/**
 * The longest a fail-fast caller waits for one Redis operation (`getJob`, `add`). The connect
 * timeout alone does not bound it: ioredis clears that timer once TCP connects, and BullMQ waits
 * for the client to be ready before it sends anything, so a Redis that accepts TCP and never
 * replies leaves the operation pending forever, `commandTimeout` or not.
 */
export const FAIL_FAST_OPERATION_DEADLINE_MS = FAIL_FAST_CONNECT_TIMEOUT_MS

/**
 * The longest `closeQueueWhenSettled` waits for a graceful `close()`. A ready client closes with
 * `QUIT`, which waits for a reply; past this bound the connection is torn down instead.
 */
export const FAIL_FAST_CLOSE_BOUND_MS = 1000

/** A fail-fast Redis operation did not finish within its deadline. */
export class FailFastDeadlineError extends Error {
  override readonly name = 'FailFastDeadlineError'

  constructor(readonly deadlineMs: number) {
    super(`Redis did not answer within ${deadlineMs} ms`)
  }
}

const noop = () => undefined

/** A timer that resolves after `ms` and never keeps the process alive on its own. */
function unrefTimer(ms: number): {
  elapsed: Promise<void>
  clear: () => void
} {
  let timer: ReturnType<typeof setTimeout> | undefined
  const elapsed = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms)
    // Node timers have `unref`; the DOM typing some projects compile this file under does not,
    // hence the structural check.
    const handle: unknown = timer
    if (typeof handle === 'object' && handle !== null && 'unref' in handle)
      (handle as { unref: () => void }).unref()
  })
  return { elapsed, clear: () => clearTimeout(timer) }
}

/**
 * Runs one Redis operation of a fail-fast client and rejects with `FailFastDeadlineError` when it
 * has not settled within `deadlineMs`. The operation is not cancelled here: the caller closes the
 * client with `closeQueueWhenSettled`, which tears the connection down, so a late reply has no
 * socket to arrive on.
 */
export async function withinFailFastDeadline<T>(
  work: () => Promise<T>,
  deadlineMs: number = FAIL_FAST_OPERATION_DEADLINE_MS
): Promise<T> {
  const timer = unrefTimer(deadlineMs)
  const expired = Symbol('expired')
  try {
    const outcome = await Promise.race([
      Promise.resolve().then(work),
      timer.elapsed.then(() => expired),
    ])
    if (outcome === expired) throw new FailFastDeadlineError(deadlineMs)
    return outcome as T
  } finally {
    timer.clear()
  }
}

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
 * Closes a short-lived client once its connection has settled, and never rejects. Both waits are
 * bounded, so the caller always gets past it.
 *
 * Closing a client still initializing makes BullMQ reject an internal init promise nobody handles,
 * which under Node's default `unhandled-rejections=throw` ends the process. So the close first
 * waits for the connection to settle, at most `boundMs`: a Redis that accepts TCP and never replies
 * leaves `waitUntilReady` pending forever. Past `FAIL_FAST_SETTLE_BOUND_MS` the connect timeout has
 * already failed a refused connection, and BullMQ disconnects a client it never saw ready.
 *
 * A ready client closes with `QUIT`, which waits for a reply. When that has not finished within
 * `closeBoundMs`, `disconnect()` tears the socket down; the pending `close()` then settles on its
 * own, and its rejection is observed here.
 */
export function closeQueueWhenSettled(
  queue: Pick<Queue, 'waitUntilReady' | 'close' | 'disconnect'>,
  boundMs: number = FAIL_FAST_SETTLE_BOUND_MS,
  closeBoundMs: number = FAIL_FAST_CLOSE_BOUND_MS
): Promise<void> {
  const settle = unrefTimer(boundMs)
  // Started once the close begins, so the close gets its whole bound after a slow settle.
  let closing: ReturnType<typeof unrefTimer> | undefined
  const closed = Symbol('closed')
  return Promise.race([
    Promise.resolve()
      .then(() => queue.waitUntilReady())
      .then(noop, noop),
    settle.elapsed,
  ])
    .then(() => {
      settle.clear()
      closing = unrefTimer(closeBoundMs)
      return Promise.race([
        Promise.resolve()
          .then(() => queue.close())
          .then(
            () => closed,
            () => closed
          ),
        closing.elapsed,
      ])
    })
    .then((outcome) => {
      if (outcome === closed) return
      // Not awaited: `disconnect` waits for the socket's `end`, which a torn-down socket emits.
      Promise.resolve()
        .then(() => queue.disconnect())
        .catch(noop)
    })
    .catch(noop)
    .finally(() => {
      settle.clear()
      closing?.clear()
    })
}
