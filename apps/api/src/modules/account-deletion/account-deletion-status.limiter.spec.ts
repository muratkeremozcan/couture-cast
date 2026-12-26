// Learning path Step 129: Delete my account.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-129-delete-my-account
import { describe, expect, it, vi } from 'vitest'
import {
  AccountDeletionStatusLimiter,
  STATUS_READS_PER_MINUTE,
} from './account-deletion-status.limiter.js'

function countingRedis() {
  const counts = new Map<string, number>()
  return {
    counts,
    eval: vi.fn((_script: string, _keys: 1, key: string, _window: number) => {
      counts.set(key, (counts.get(key) ?? 0) + 1)
      return Promise.resolve(counts.get(key))
    }),
  }
}

describe('AccountDeletionStatusLimiter (Story 8.17, C1)', () => {
  it('[8.17-UNIT-30] refuses the read past the limit, for that address only', async () => {
    const redis = countingRedis()
    const limiter = new AccountDeletionStatusLimiter(redis)
    for (let read = 0; read < STATUS_READS_PER_MINUTE; read += 1)
      await limiter.countRead('203.0.113.1')
    await expect(limiter.countRead('203.0.113.1')).rejects.toMatchObject({ status: 429 })
    await expect(limiter.countRead('203.0.113.2')).resolves.toBeUndefined()
  })

  it('[8.17-UNIT-31] stores no address, and expires the count after a minute', async () => {
    const redis = countingRedis()
    await new AccountDeletionStatusLimiter(redis).countRead('203.0.113.1')
    expect([...redis.counts.keys()].join()).not.toContain('203.0.113.1')
    expect(redis.eval.mock.calls[0]?.[3]).toBe(60)
  })

  it('[8.17-UNIT-32] lets the read through when Redis is down', async () => {
    const limiter = new AccountDeletionStatusLimiter({
      eval: () => Promise.reject(new Error('down')),
    })
    await expect(limiter.countRead(undefined)).resolves.toBeUndefined()
  })
})
