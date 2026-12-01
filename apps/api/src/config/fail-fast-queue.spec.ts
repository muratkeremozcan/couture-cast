// Story 8.3 Task 4 test owner: short-lived queue clients close once settled, bounded, and never reject
// Learning path Step 106: Community backend correctness (story 8.3, fail-fast queue clients).
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  closeQueueWhenSettled,
  FAIL_FAST_CONNECT_TIMEOUT_MS,
  FAIL_FAST_SETTLE_BOUND_MS,
  failFastQueueOptions,
} from './fail-fast-queue'

type SettledClient = Parameters<typeof closeQueueWhenSettled>[0]

/** A client double; `waitUntilReady` resolves to a Redis client in BullMQ, which nothing here reads. */
function client(ready: () => Promise<unknown>) {
  const waitUntilReady = vi.fn(ready)
  const close = vi.fn(() => Promise.resolve())
  return {
    waitUntilReady,
    close,
    queue: { waitUntilReady, close } as unknown as SettledClient,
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
