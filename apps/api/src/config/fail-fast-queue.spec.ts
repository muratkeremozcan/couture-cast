// Story 8.3 Task 4 test owner: short-lived queue clients close once settled, bounded, and never reject
// Learning path Step 106: Community backend correctness (story 8.3, fail-fast queue clients).
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  closeQueueWhenSettled,
  FAIL_FAST_CLOSE_BOUND_MS,
  FAIL_FAST_CONNECT_TIMEOUT_MS,
  FAIL_FAST_OPERATION_DEADLINE_MS,
  FAIL_FAST_SETTLE_BOUND_MS,
  FailFastDeadlineError,
  failFastQueueOptions,
  withinFailFastDeadline,
} from './fail-fast-queue'

type SettledClient = Parameters<typeof closeQueueWhenSettled>[0]

/** A client double; `waitUntilReady` resolves to a Redis client in BullMQ, which nothing here reads. */
function client(
  ready: () => Promise<unknown>,
  closeWith: () => Promise<void> = () => Promise.resolve()
) {
  const waitUntilReady = vi.fn(ready)
  const close = vi.fn(closeWith)
  const disconnect = vi.fn(() => Promise.resolve())
  return {
    waitUntilReady,
    close,
    disconnect,
    queue: { waitUntilReady, close, disconnect } as unknown as SettledClient,
  }
}

afterEach(() => {
  vi.useRealTimers()
  delete process.env.REDIS_URL
})

describe('failFastQueueOptions', () => {
  it('builds a client that cannot wait on a Redis that is down', () => {
    process.env.REDIS_URL = 'redis://queue.example.com:6399'
    const options = failFastQueueOptions()
    expect(options.connection).toMatchObject({
      host: 'queue.example.com',
      port: 6399,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: FAIL_FAST_CONNECT_TIMEOUT_MS,
    })
    const { retryStrategy } = options.connection as { retryStrategy: () => unknown }
    expect(retryStrategy()).toBeNull()
    expect(options.skipMetasUpdate).toBe(true)
    // The settle bound has to outlast the connect timeout, or a refused connection could still be
    // initializing when the close runs.
    expect(FAIL_FAST_SETTLE_BOUND_MS).toBeGreaterThan(FAIL_FAST_CONNECT_TIMEOUT_MS)
  })
})

describe('closeQueueWhenSettled', () => {
  it('closes only after the connection settles', async () => {
    let settle!: () => void
    const queue = client(() => new Promise<void>((resolve) => (settle = resolve)))

    const closing = closeQueueWhenSettled(queue.queue)
    await Promise.resolve()
    expect(queue.close).not.toHaveBeenCalled()

    settle()
    await closing
    expect(queue.close).toHaveBeenCalledTimes(1)
  })

  it('closes after a failed connection too', async () => {
    const queue = client(() => Promise.reject(new Error('ECONNREFUSED')))

    await expect(closeQueueWhenSettled(queue.queue)).resolves.toBeUndefined()
    expect(queue.close).toHaveBeenCalledTimes(1)
  })

  it('closes at the bound when the connection never settles, so no socket outlives it', async () => {
    vi.useFakeTimers()
    const queue = client(() => new Promise(() => undefined))

    const closing = closeQueueWhenSettled(queue.queue, 500)
    await vi.advanceTimersByTimeAsync(499)
    expect(queue.close).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await closing
    expect(queue.close).toHaveBeenCalledTimes(1)
  })

  it('never rejects, whatever the close does', async () => {
    const queue = client(() => Promise.resolve())
    queue.close.mockRejectedValueOnce(new Error('close failed'))

    await expect(closeQueueWhenSettled(queue.queue)).resolves.toBeUndefined()
  })
})

// Story 8.3 review: a ready client closes with QUIT, which waits for a reply a hung Redis never
// sends. The graceful close gets its own bound, then the socket is torn down.
describe('closeQueueWhenSettled close bound', () => {
  it('8.3-UNIT-045 disconnects a client whose close() is still pending at the close bound', async () => {
    vi.useFakeTimers()
    const queue = client(
      () => Promise.resolve(),
      () => new Promise<void>(() => undefined)
    )

    let done = false
    const closing = closeQueueWhenSettled(queue.queue).then(() => (done = true))
    await vi.advanceTimersByTimeAsync(FAIL_FAST_CLOSE_BOUND_MS - 1)
    expect(queue.close).toHaveBeenCalledTimes(1)
    expect(queue.disconnect).not.toHaveBeenCalled()
    expect(done).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    await closing
    expect(queue.disconnect).toHaveBeenCalledTimes(1)
    expect(FAIL_FAST_CLOSE_BOUND_MS).toBe(1000)
  })

  it('8.3-UNIT-045 starts the close bound after the settle, so a slow settle does not eat it', async () => {
    vi.useFakeTimers()
    let settle!: () => void
    const queue = client(
      () => new Promise<void>((resolve) => (settle = resolve)),
      () => new Promise<void>(() => undefined)
    )

    const closing = closeQueueWhenSettled(queue.queue, 5_000, 1_000)
    await vi.advanceTimersByTimeAsync(800)
    settle()
    await vi.advanceTimersByTimeAsync(999)
    expect(queue.disconnect).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await closing
    expect(queue.disconnect).toHaveBeenCalledTimes(1)
  })

  it('8.3-UNIT-045 leaves a client that closed in time connected to nothing else', async () => {
    const queue = client(() => Promise.resolve())

    await closeQueueWhenSettled(queue.queue)
    expect(queue.close).toHaveBeenCalledTimes(1)
    expect(queue.disconnect).not.toHaveBeenCalled()
  })

  it('8.3-UNIT-045 observes a late close() rejection and a failing disconnect, so neither goes unhandled', async () => {
    vi.useFakeTimers()
    const unhandled: unknown[] = []
    const collect = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', collect)
    try {
      let failClose!: (error: Error) => void
      const queue = client(
        () => Promise.resolve(),
        () => new Promise<void>((_resolve, reject) => (failClose = reject))
      )
      queue.disconnect.mockRejectedValueOnce(new Error('socket already gone'))

      const closing = closeQueueWhenSettled(queue.queue, 100, 100)
      await vi.advanceTimersByTimeAsync(100)
      await expect(closing).resolves.toBeUndefined()
      failClose(new Error('Connection is closed.'))
      vi.useRealTimers()
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(queue.disconnect).toHaveBeenCalledTimes(1)
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', collect)
    }
  })
})

// Story 8.3 review: a Redis that accepts TCP and never replies leaves `getJob` and `add` pending
// forever, so each fail-fast operation runs inside its own deadline.
describe('withinFailFastDeadline', () => {
  it('8.3-UNIT-046 returns what the operation returns and leaves no timer behind', async () => {
    vi.useFakeTimers()
    await expect(withinFailFastDeadline(() => Promise.resolve('added'))).resolves.toBe(
      'added'
    )
    expect(vi.getTimerCount()).toBe(0)
  })

  it('8.3-UNIT-046 rejects with FailFastDeadlineError at the deadline, not before', async () => {
    vi.useFakeTimers()
    let settled = false
    const pending = withinFailFastDeadline(() => new Promise(() => undefined))
    const outcome = pending.then(
      () => 'resolved',
      (error: unknown) => error
    )
    void outcome.then(() => (settled = true))

    await vi.advanceTimersByTimeAsync(FAIL_FAST_OPERATION_DEADLINE_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)

    const error = await outcome
    expect(error).toBeInstanceOf(FailFastDeadlineError)
    expect(error).toMatchObject({
      name: 'FailFastDeadlineError',
      deadlineMs: FAIL_FAST_OPERATION_DEADLINE_MS,
    })
    expect(FAIL_FAST_OPERATION_DEADLINE_MS).toBe(2000)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('8.3-UNIT-046 honours a deadline passed by the caller', async () => {
    vi.useFakeTimers()
    const outcome = withinFailFastDeadline(() => new Promise(() => undefined), 50).catch(
      (error: unknown) => error
    )
    await vi.advanceTimersByTimeAsync(50)
    expect(await outcome).toMatchObject({ deadlineMs: 50 })
  })

  it('8.3-UNIT-046 passes the operation error through unchanged, thrown or rejected', async () => {
    const refused = new Error('ECONNREFUSED')
    await expect(withinFailFastDeadline(() => Promise.reject(refused))).rejects.toBe(
      refused
    )
    await expect(
      withinFailFastDeadline(() => {
        throw refused
      })
    ).rejects.toBe(refused)
  })
})
