// Learning path Step 107: Affiliate catalog validation and the neutral outfit card.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-107-affiliate-catalog-validation-and-the-neutral-outfit-card
//
// Story 8.4: the weekly catalog validation releases its week-long lock after a failed run. The
// release is a Lua compare-and-delete, so it is proven here against real Redis: the unit spec
// (src/workers/wardrobe-maintenance.spec.ts) only plays its semantics in a mock.
import Redis from 'ioredis'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { getRedisConfig, redisOptionsFromConfig } from '../src/config/redis.js'
import { withinFailFastDeadline } from '../src/config/fail-fast-queue.js'
import { createSchemaGate } from './helpers/schema-gate.js'
import {
  WARDROBE_MAINTENANCE_LOCK_PREFIX,
  WARDROBE_MAINTENANCE_TASKS,
  acquireWardrobeMaintenanceLock,
  releaseWardrobeMaintenanceLock,
} from '../src/workers/wardrobe-maintenance.js'

const TASK = 'affiliate-catalog-validation'
const LOCK_KEY = `${WARDROBE_MAINTENANCE_LOCK_PREFIX}:${TASK}`
// A logical database no other suite selects, so a lock key a hosted-shaped
// process might share on this Redis is never touched.
const ISOLATED_DB = 13

let redis: Redis
// Redis goes through the shared gate: a failed probe fails the suite unless the run sets
// INTEGRATION_SCHEMA_OPTIONAL=true, the one integration opt-out (CC-8.7). The probe is bounded
// so a Redis that accepts TCP and never replies fails it instead of hanging the hook.
const redisGate = createSchemaGate('wardrobe-maintenance-lock.integration')
const REDIS_PROBE_DEADLINE_MS = 5_000

beforeAll(async () => {
  redis = new Redis({
    ...redisOptionsFromConfig(getRedisConfig()),
    db: ISOLATED_DB,
    maxRetriesPerRequest: 1,
    lazyConnect: true,
  })
  redis.on('error', () => undefined)
  const { host = '127.0.0.1', port = 6379 } = redis.options
  await redisGate.probeWith(`Redis at ${host}:${port}`, () =>
    withinFailFastDeadline(async () => {
      await redis.connect()
      await redis.ping()
    }, REDIS_PROBE_DEADLINE_MS)
  )
})

afterEach(async () => {
  if (redisGate.ready) await redis.del(LOCK_KEY)
})

afterAll(() => {
  redis.disconnect()
})

describe('8.4 wardrobe maintenance lock release against Redis', () => {
  it('8.4-INT-060 releases the lock this copy holds, so the next tick can take it', async (context) => {
    if (!redisGate.check(context)) return
    expect(await acquireWardrobeMaintenanceLock(redis, TASK, 'copy-a')).toBe(true)
    const ttl = await redis.pttl(LOCK_KEY)
    expect(ttl).toBeGreaterThan(WARDROBE_MAINTENANCE_TASKS[TASK].lockMs - 60_000)

    await releaseWardrobeMaintenanceLock(redis, TASK, 'copy-a')

    expect(await redis.exists(LOCK_KEY)).toBe(0)
    expect(await acquireWardrobeMaintenanceLock(redis, TASK, 'copy-b')).toBe(true)
    expect(await redis.get(LOCK_KEY)).toBe('copy-b')
  })

  it('8.4-INT-061 leaves a lock another copy took after this copy lost it', async (context) => {
    if (!redisGate.check(context)) return
    // copy-a's lock expired mid-run and copy-b took the key.
    await redis.set(LOCK_KEY, 'copy-b', 'PX', 60_000)

    await releaseWardrobeMaintenanceLock(redis, TASK, 'copy-a')

    expect(await redis.get(LOCK_KEY)).toBe('copy-b')
    expect(await redis.pttl(LOCK_KEY)).toBeGreaterThan(0)
    expect(await acquireWardrobeMaintenanceLock(redis, TASK, 'copy-a')).toBe(false)
  })

  it('8.4-INT-062 resolves on a missing key, so a retried release after a lost reply is safe', async (context) => {
    if (!redisGate.check(context)) return
    await expect(
      releaseWardrobeMaintenanceLock(redis, TASK, 'copy-a')
    ).resolves.toBeUndefined()
    expect(await redis.exists(LOCK_KEY)).toBe(0)
  })

  // schema-gate: no database: drives an unreachable port, never the configured Redis.
  it('8.4-INT-063 rejects when Redis is unreachable, so the loop remembers the release', async () => {
    const unreachable = new Redis({
      host: '127.0.0.1',
      port: 1,
      maxRetriesPerRequest: 0,
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: () => null,
    })
    unreachable.on('error', () => undefined)
    try {
      await expect(
        releaseWardrobeMaintenanceLock(unreachable, TASK, 'copy-a')
      ).rejects.toThrow()
    } finally {
      unreachable.disconnect()
    }
  })
})
