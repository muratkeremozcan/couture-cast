// Learning path Step 58: Hosted wardrobe workers and manual tagging.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#hosted-wardrobe-workers-and-manual-tagging
// Learning path Step 107: Affiliate catalog validation and the neutral outfit card.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-107-affiliate-catalog-validation-and-the-neutral-outfit-card
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Queue } from 'bullmq'
import { describe, expect, it, vi } from 'vitest'
import {
  WARDROBE_MAINTENANCE_ENV,
  WARDROBE_MAINTENANCE_TASKS,
  WardrobeMaintenanceLoop,
  acquireWardrobeMaintenanceLock,
  assertGeneralWorkerMayRunWardrobeMaintenance,
  lockedWardrobeRetention,
  removeWardrobeMaintenanceSchedulers,
  wardrobeMaintenanceEnabled,
  type MaintenanceLockRedis,
} from './wardrobe-maintenance'

/**
 * One Redis shared by every copy under test: `SET key value PX ttl NX`, keys expire by hand.
 * `eval` plays the ownership-checked release (delete only while the key holds the caller's
 * value); the script itself runs against real Redis in
 * integration/wardrobe-maintenance-lock.integration.spec.ts.
 */
function sharedRedis() {
  const keys = new Map<string, { value: string; ttlMs: number }>()
  const calls: [string, string, number][] = []
  const set = vi.fn(
    (key: string, value: string, _mode: 'PX', ttlMs: number, _flag: 'NX') => {
      calls.push([key, value, ttlMs])
      if (keys.has(key)) return Promise.resolve(null)
      keys.set(key, { value, ttlMs })
      return Promise.resolve('OK' as const)
    }
  )
  const evalScript = vi.fn(
    (_script: string, _numKeys: 1, key: string, holder: string): Promise<unknown> => {
      if (keys.get(key)?.value !== holder) return Promise.resolve(0)
      keys.delete(key)
      return Promise.resolve(1)
    }
  )
  const redis: MaintenanceLockRedis = { set, eval: evalScript }
  return {
    redis,
    set,
    eval: evalScript,
    /** Every release attempt as [key, holder], failed and foreign-holder ones included. */
    releases: () =>
      evalScript.mock.calls.map(([, , key, holder]): [string, string] => [key, holder]),
    keys,
    calls,
    expireAll: () => keys.clear(),
  }
}

function timers() {
  const pending: {
    callback: () => void
    ms: number
    cleared: boolean
    fired: boolean
  }[] = []
  return {
    pending,
    setTimer: (callback: () => void, ms: number) => {
      const entry = {
        callback: () => {
          entry.fired = true
          callback()
        },
        ms,
        cleared: false,
        fired: false,
      }
      pending.push(entry)
      return Object.assign(entry as unknown as NodeJS.Timeout, { unref: () => undefined })
    },
    clearTimer: (timer: NodeJS.Timeout) => {
      ;(timer as unknown as { cleared: boolean }).cleared = true
    },
    live: () => pending.filter((entry) => !entry.cleared),
    /** Timers that can still fire: neither cleared by the loop nor already fired. */
    armed: () => pending.filter((entry) => !entry.cleared && !entry.fired),
  }
}

const flush = async () => {
  for (let index = 0; index < 20; index += 1) await Promise.resolve()
}

function logger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}

function retention() {
  return {
    purgeExpiredAndDeletedGarments: vi.fn().mockResolvedValue(undefined),
    drainDeletions: vi.fn().mockResolvedValue(3),
  }
}

function catalog() {
  return {
    validateCatalog: vi.fn().mockResolvedValue({
      partnersChecked: 1,
      partnersUnavailable: 0,
      offersChecked: 4,
      offersUnavailable: 1,
    }),
  }
}

function loopFor(
  redis: MaintenanceLockRedis,
  sweeps = retention(),
  clock = timers(),
  log = logger(),
  holder = 'copy-a',
  catalogValidation = catalog(),
  accountDeletions = {
    run: vi.fn().mockResolvedValue({
      completed: 1,
      waiting: 0,
      held: 0,
      failed: 0,
      overdue: 0,
    }),
  }
) {
  const loop = new WardrobeMaintenanceLoop({
    retention: sweeps,
    catalogValidation,
    accountDeletions,
    redis,
    logger: log,
    holder,
    random: () => 0,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  })
  return { loop, sweeps, clock, log, catalogValidation, accountDeletions }
}

describe('WARDROBE_MAINTENANCE_ENABLED', () => {
  it('is on only for the literal true', () => {
    expect(WARDROBE_MAINTENANCE_ENV).toBe('WARDROBE_MAINTENANCE_ENABLED')
    expect(wardrobeMaintenanceEnabled({ WARDROBE_MAINTENANCE_ENABLED: 'true' })).toBe(
      true
    )
    expect(wardrobeMaintenanceEnabled({ WARDROBE_MAINTENANCE_ENABLED: ' true ' })).toBe(
      true
    )
    for (const value of [undefined, '', 'false', '1', 'TRUE', 'yes']) {
      expect(wardrobeMaintenanceEnabled({ WARDROBE_MAINTENANCE_ENABLED: value })).toBe(
        false
      )
    }
  })

  it('refuses the general worker where the wardrobe worker owns wardrobe maintenance', () => {
    expect(() =>
      assertGeneralWorkerMayRunWardrobeMaintenance({
        WARDROBE_MAINTENANCE_ENABLED: 'true',
      })
    ).toThrow(/owner of the wardrobe retention purge and deletion drain/)
    expect(() => assertGeneralWorkerMayRunWardrobeMaintenance({})).not.toThrow()
    expect(() =>
      assertGeneralWorkerMayRunWardrobeMaintenance({
        WARDROBE_MAINTENANCE_ENABLED: 'false',
      })
    ).not.toThrow()
  })

  it('has the general bootstrap check it before it opens a queue', () => {
    const source = readFileSync(path.resolve(__dirname, 'bootstrap.ts'), 'utf8')
    const start = source.slice(source.indexOf('export async function startWorkers('))
    const guard = start.indexOf('assertGeneralWorkerMayRunWardrobeMaintenance()')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(start.indexOf('createQueues()'))
  })

  it('refuses one process and starts the other under distinct environments', () => {
    // The hosted service's environment and a general worker's, as two separate deployments.
    const hostedEnv = { WARDROBE_MAINTENANCE_ENABLED: 'true' }
    const generalEnv = {}
    expect(wardrobeMaintenanceEnabled(hostedEnv)).toBe(true)
    expect(wardrobeMaintenanceEnabled(generalEnv)).toBe(false)
    expect(() => assertGeneralWorkerMayRunWardrobeMaintenance(hostedEnv)).toThrow()
    expect(() => assertGeneralWorkerMayRunWardrobeMaintenance(generalEnv)).not.toThrow()
  })
})

describe('removeWardrobeMaintenanceSchedulers', () => {
  it('removes exactly the two wardrobe schedulers from the shared queue by id', async () => {
    const removeJobScheduler = vi.fn((_id: string) => Promise.resolve(true))
    await removeWardrobeMaintenanceSchedulers({ removeJobScheduler } as unknown as Queue)

    expect(removeJobScheduler.mock.calls.map((call) => call[0]).toSorted()).toEqual([
      'wardrobe-deletion-drain',
      'wardrobe-retention-purge',
    ])
  })
})

describe('acquireWardrobeMaintenanceLock', () => {
  it('sets wardrobe-maintenance:<task> with NX and the interval less a margin', async () => {
    const { redis, set, calls } = sharedRedis()

    expect(
      await acquireWardrobeMaintenanceLock(redis, 'wardrobe-retention-purge', 'a')
    ).toBe(true)
    expect(calls).toEqual([
      ['wardrobe-maintenance:wardrobe-retention-purge', 'a', 3_300_000],
    ])
    expect(set).toHaveBeenCalledWith(
      'wardrobe-maintenance:wardrobe-retention-purge',
      'a',
      'PX',
      3_300_000,
      'NX'
    )
    expect(
      await acquireWardrobeMaintenanceLock(redis, 'wardrobe-retention-purge', 'b')
    ).toBe(false)
  })

  it('locks each wardrobe task for less than its interval, by more than the jitter', () => {
    for (const task of [
      WARDROBE_MAINTENANCE_TASKS['wardrobe-retention-purge'],
      WARDROBE_MAINTENANCE_TASKS['wardrobe-deletion-drain'],
    ]) {
      expect(task.lockMs).toBeLessThan(task.intervalMs)
      expect(task.intervalMs - task.lockMs).toBeGreaterThan(task.jitterMs)
    }
    expect(WARDROBE_MAINTENANCE_TASKS['wardrobe-retention-purge'].intervalMs).toBe(
      3_600_000
    )
    expect(WARDROBE_MAINTENANCE_TASKS['wardrobe-deletion-drain'].intervalMs).toBe(900_000)
  })

  it('8.4-UNIT-050 holds the catalog validation lock for a week, so hourly ticks run it weekly', () => {
    const task = WARDROBE_MAINTENANCE_TASKS['affiliate-catalog-validation']
    const week = 7 * 24 * 60 * 60_000
    // A success keeps the lock, so the next run is the first hourly tick after
    // it expires: never sooner than a week minus one tick, never later than a
    // week plus the jitter.
    expect(task.intervalMs).toBe(60 * 60_000)
    expect(task.lockMs).toBe(week - task.intervalMs)
    expect(task.lockMs + task.intervalMs + task.jitterMs).toBeLessThanOrEqual(
      week + task.jitterMs
    )
    expect(task.releaseLockOnFailure).toBe(true)
    expect(
      WARDROBE_MAINTENANCE_TASKS['wardrobe-retention-purge'].releaseLockOnFailure
    ).toBe(false)
    expect(
      WARDROBE_MAINTENANCE_TASKS['wardrobe-deletion-drain'].releaseLockOnFailure
    ).toBe(false)
  })
})

describe('WardrobeMaintenanceLoop', () => {
  it('schedules the purge hourly and the drain every 15 minutes, first shortly after start', () => {
    const { loop, clock } = loopFor(sharedRedis().redis)
    loop.start()

    expect(clock.live().map((timer) => timer.ms)).toEqual([
      60_000, 30_000, 180_000, 120_000,
    ])
  })

  it('does not schedule twice when started twice', () => {
    const { loop, clock } = loopFor(sharedRedis().redis)
    loop.start()
    loop.start()
    expect(clock.live()).toHaveLength(4)
  })

  it('runs a tick under the lock, logs its completion event and schedules the next', async () => {
    const shared = sharedRedis()
    const { loop, clock, sweeps, log } = loopFor(shared.redis)
    loop.start()

    clock.live()[1]?.callback()
    await flush()

    expect(sweeps.drainDeletions).toHaveBeenCalledOnce()
    expect(sweeps.purgeExpiredAndDeletedGarments).not.toHaveBeenCalled()
    expect(shared.calls).toEqual([
      [
        'wardrobe-maintenance:wardrobe-deletion-drain',
        'copy-a',
        WARDROBE_MAINTENANCE_TASKS['wardrobe-deletion-drain'].lockMs,
      ],
    ])
    expect(log.info).toHaveBeenCalledWith(
      { job: 'wardrobe-deletion-drain', result: 3 },
      'wardrobe_deletion_drain_completed'
    )
    expect(clock.live().map((timer) => timer.ms)).toContain(900_000)
  })

  it('runs the retention purge, which carries the handoff re-enqueue, on its own event', async () => {
    const { loop, clock, sweeps, log } = loopFor(sharedRedis().redis)
    loop.start()

    clock.live()[0]?.callback()
    await flush()

    expect(sweeps.purgeExpiredAndDeletedGarments).toHaveBeenCalledOnce()
    expect(sweeps.drainDeletions).not.toHaveBeenCalled()
    expect(log.info).toHaveBeenCalledWith(
      { job: 'wardrobe-retention-purge', result: undefined },
      'wardrobe_retention_purge_completed'
    )
    expect(clock.live().map((timer) => timer.ms)).toContain(3_600_000)
  })

  it('skips the tick when another copy holds the lock, and tries again next interval', async () => {
    const shared = sharedRedis()
    const first = loopFor(shared.redis, retention(), timers(), logger(), 'copy-a')
    const second = loopFor(shared.redis, retention(), timers(), logger(), 'copy-b')
    first.loop.start()
    second.loop.start()

    first.clock.live()[1]?.callback()
    await flush()
    second.clock.live()[1]?.callback()
    await flush()

    expect(first.sweeps.drainDeletions).toHaveBeenCalledOnce()
    expect(second.sweeps.drainDeletions).not.toHaveBeenCalled()
    expect(second.log.info).toHaveBeenCalledWith(
      { task: 'wardrobe-deletion-drain' },
      'wardrobe_maintenance_skipped_lock_held'
    )
    expect(second.clock.live().map((timer) => timer.ms)).toContain(900_000)

    // The lock expiring lets the second copy take the next tick.
    shared.expireAll()
    second.clock.live().at(-1)?.callback()
    await flush()
    expect(second.sweeps.drainDeletions).toHaveBeenCalledOnce()
  })

  it('keeps looping after a failed purge, logs its event, and still runs the drain', async () => {
    const sweeps = retention()
    const failure = new Error('database unavailable')
    sweeps.purgeExpiredAndDeletedGarments.mockRejectedValueOnce(failure)
    const { loop, clock, log } = loopFor(sharedRedis().redis, sweeps)
    loop.start()

    clock.live()[0]?.callback()
    clock.live()[1]?.callback()
    await flush()

    expect(log.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: failure, job: 'wardrobe-retention-purge' }),
      'wardrobe_retention_purge_failed'
    )
    expect(sweeps.drainDeletions).toHaveBeenCalledOnce()
    expect(clock.live().map((timer) => timer.ms)).toEqual(
      expect.arrayContaining([3_600_000, 900_000])
    )
  })

  it('logs a failed drain under its own event and keeps the loop', async () => {
    const sweeps = retention()
    const failure = new Error('storage unavailable')
    sweeps.drainDeletions.mockRejectedValueOnce(failure)
    const { loop, clock, log } = loopFor(sharedRedis().redis, sweeps)
    loop.start()

    clock.live()[1]?.callback()
    await flush()

    expect(log.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: failure, job: 'wardrobe-deletion-drain' }),
      'wardrobe_deletion_drain_failed'
    )
    expect(clock.live().map((timer) => timer.ms)).toContain(900_000)
  })

  it('skips a tick it cannot lock, rather than running it unguarded', async () => {
    const lockFailure = new Error('redis down')
    const redis: MaintenanceLockRedis = {
      set: vi.fn().mockRejectedValue(lockFailure),
      eval: vi.fn().mockResolvedValue(0),
    }
    const { loop, clock, sweeps, log } = loopFor(redis)
    loop.start()

    clock.live()[1]?.callback()
    await flush()

    expect(sweeps.drainDeletions).not.toHaveBeenCalled()
    expect(log.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: lockFailure, task: 'wardrobe-deletion-drain' }),
      'wardrobe_maintenance_lock_failed'
    )
    expect(clock.live().map((timer) => timer.ms)).toContain(900_000)
  })

  it('never runs two ticks at once', async () => {
    const sweeps = retention()
    let releasePurge: () => void = () => undefined
    sweeps.purgeExpiredAndDeletedGarments.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        releasePurge = resolve
      })
    )
    const { loop, clock } = loopFor(sharedRedis().redis, sweeps)
    loop.start()

    clock.live()[0]?.callback()
    clock.live()[1]?.callback()
    await flush()
    expect(sweeps.purgeExpiredAndDeletedGarments).toHaveBeenCalledOnce()
    expect(sweeps.drainDeletions).not.toHaveBeenCalled()

    releasePurge()
    await flush()
    expect(sweeps.drainDeletions).toHaveBeenCalledOnce()
  })

  it('stops scheduling, clears its timers and waits for the tick in flight', async () => {
    const sweeps = retention()
    let releaseDrain: () => void = () => undefined
    sweeps.drainDeletions.mockReturnValueOnce(
      new Promise<number>((resolve) => {
        releaseDrain = () => resolve(0)
      })
    )
    const { loop, clock } = loopFor(sharedRedis().redis, sweeps)
    loop.start()
    clock.live()[1]?.callback()
    await flush()

    let stopped = false
    const stopping = loop.stop().then(() => {
      stopped = true
    })
    await flush()
    expect(stopped).toBe(false)

    releaseDrain()
    await stopping
    expect(stopped).toBe(true)
    expect(clock.armed()).toHaveLength(0)
  })

  it('keeps no BullMQ queue or scheduler: it only reads and writes its own Redis lock keys', () => {
    const source = readFileSync(
      path.resolve(__dirname, 'wardrobe-maintenance.ts'),
      'utf8'
    )
    expect(source).not.toMatch(/upsertJobScheduler|new Worker\(|createWorker|new Queue\(/)
  })
})

describe('8.17 account deletions on the hosted wardrobe loop', () => {
  const armed = (clock: ReturnType<typeof timers>, ms: number) =>
    clock.armed().find((timer) => timer.ms === ms)

  it('[8.17-UNIT-40] runs every 15 minutes under its own lock and logs the counts', async () => {
    const shared = sharedRedis()
    const { loop, clock, log, accountDeletions } = loopFor(shared.redis)
    loop.start()
    armed(clock, 120_000)?.callback()
    await flush()

    expect(accountDeletions.run).toHaveBeenCalledOnce()
    expect(log.info).toHaveBeenCalledWith(
      {
        job: 'account-deletion',
        result: { completed: 1, waiting: 0, held: 0, failed: 0, overdue: 0 },
      },
      'account_deletion_run_completed'
    )
    expect(WARDROBE_MAINTENANCE_TASKS['account-deletion'].intervalMs).toBe(900_000)
    expect(armed(clock, 900_000)).toBeDefined()
  })

  it('[8.17-UNIT-41] a failed run frees the lock and leaves the other tasks running', async () => {
    const shared = sharedRedis()
    const deletions = { run: vi.fn().mockRejectedValue(new Error('database is down')) }
    const { loop, clock, log, sweeps } = loopFor(
      shared.redis,
      retention(),
      timers(),
      logger(),
      'copy-a',
      catalog(),
      deletions
    )
    loop.start()
    armed(clock, 120_000)?.callback()
    await flush()
    expect(log.error).toHaveBeenCalledWith(
      { err: expect.any(Error) as Error, job: 'account-deletion' },
      'account_deletion_run_failed'
    )
    expect(shared.keys.has('wardrobe-maintenance:account-deletion')).toBe(false)

    armed(clock, 30_000)?.callback()
    await flush()
    expect(sweeps.drainDeletions).toHaveBeenCalledOnce()
  })
})

describe('8.4 affiliate catalog validation on the hosted wardrobe loop', () => {
  const TASK = 'affiliate-catalog-validation'
  const LOCK_KEY = `wardrobe-maintenance:${TASK}`
  const catalogTimer = (clock: ReturnType<typeof timers>) =>
    clock.armed().find((timer) => timer.ms === 180_000 || timer.ms === 3_600_000)

  it('8.4-UNIT-051 runs validateCatalog under a week-long lock, logs completion with the summary, and keeps the lock', async () => {
    const shared = sharedRedis()
    const { loop, clock, log, catalogValidation, sweeps } = loopFor(shared.redis)
    loop.start()

    catalogTimer(clock)?.callback()
    await flush()

    expect(catalogValidation.validateCatalog).toHaveBeenCalledOnce()
    expect(sweeps.purgeExpiredAndDeletedGarments).not.toHaveBeenCalled()
    expect(shared.calls).toEqual([
      [LOCK_KEY, 'copy-a', WARDROBE_MAINTENANCE_TASKS[TASK].lockMs],
    ])
    expect(log.info).toHaveBeenCalledWith(
      {
        job: TASK,
        result: {
          partnersChecked: 1,
          partnersUnavailable: 0,
          offersChecked: 4,
          offersUnavailable: 1,
        },
      },
      'affiliate_catalog_validation_completed'
    )
    expect(shared.releases()).toEqual([])
    expect(shared.keys.has(LOCK_KEY)).toBe(true)
  })

  it('8.4-UNIT-052 runs once a week across hourly ticks and copies: later ticks inside the lock skip', async () => {
    const shared = sharedRedis()
    const first = loopFor(shared.redis, retention(), timers(), logger(), 'copy-a')
    const second = loopFor(shared.redis, retention(), timers(), logger(), 'copy-b')
    first.loop.start()
    second.loop.start()

    catalogTimer(first.clock)?.callback()
    await flush()
    for (let tick = 0; tick < 3; tick += 1) {
      catalogTimer(first.clock)?.callback()
      catalogTimer(second.clock)?.callback()
      await flush()
    }

    expect(first.catalogValidation.validateCatalog).toHaveBeenCalledOnce()
    expect(second.catalogValidation.validateCatalog).not.toHaveBeenCalled()
    expect(second.log.info).toHaveBeenCalledWith(
      { task: TASK },
      'wardrobe_maintenance_skipped_lock_held'
    )

    // The week's lock expiring lets the next hourly tick run again.
    shared.expireAll()
    catalogTimer(second.clock)?.callback()
    await flush()
    expect(second.catalogValidation.validateCatalog).toHaveBeenCalledOnce()
  })

  it('8.4-UNIT-053 on failure logs its event, releases the lock, and the next hourly tick retries', async () => {
    const shared = sharedRedis()
    const validation = catalog()
    const failure = new Error('database unavailable')
    validation.validateCatalog.mockRejectedValueOnce(failure)
    const { loop, clock, log } = loopFor(
      shared.redis,
      retention(),
      timers(),
      logger(),
      'copy-a',
      validation
    )
    loop.start()

    catalogTimer(clock)?.callback()
    await flush()

    expect(log.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: failure, job: TASK }),
      'affiliate_catalog_validation_failed'
    )
    expect(shared.releases()).toEqual([[LOCK_KEY, 'copy-a']])
    expect(shared.keys.has(LOCK_KEY)).toBe(false)
    expect(clock.armed().map((timer) => timer.ms)).toContain(3_600_000)

    catalogTimer(clock)?.callback()
    await flush()
    expect(validation.validateCatalog).toHaveBeenCalledTimes(2)
    expect(log.info).toHaveBeenCalledWith(
      expect.objectContaining({ job: TASK }),
      'affiliate_catalog_validation_completed'
    )
  })

  it('8.4-UNIT-054 logs a failed lock release, retries it on the next tick before acquiring, then runs', async () => {
    const shared = sharedRedis()
    const releaseFailure = new Error('redis gone')
    shared.eval.mockRejectedValueOnce(releaseFailure)
    const validation = catalog()
    validation.validateCatalog.mockRejectedValueOnce(new Error('database unavailable'))
    const { loop, clock, log } = loopFor(
      shared.redis,
      retention(),
      timers(),
      logger(),
      'copy-a',
      validation
    )
    loop.start()

    catalogTimer(clock)?.callback()
    await flush()

    expect(log.error).toHaveBeenCalledWith(
      { err: releaseFailure, task: TASK },
      'wardrobe_maintenance_lock_release_failed'
    )
    // The week-long lock is still this copy's: acquiring first would skip all week.
    expect(shared.keys.get(LOCK_KEY)?.value).toBe('copy-a')
    expect(clock.armed().map((timer) => timer.ms)).toContain(3_600_000)

    shared.set.mockClear()
    catalogTimer(clock)?.callback()
    await flush()

    expect(shared.releases()).toEqual([
      [LOCK_KEY, 'copy-a'],
      [LOCK_KEY, 'copy-a'],
    ])
    expect(shared.eval.mock.invocationCallOrder[1]).toBeLessThan(
      shared.set.mock.invocationCallOrder[0] ?? 0
    )
    expect(validation.validateCatalog).toHaveBeenCalledTimes(2)
    expect(log.info).toHaveBeenCalledWith(
      expect.objectContaining({ job: TASK }),
      'affiliate_catalog_validation_completed'
    )
    expect(log.info).not.toHaveBeenCalledWith(
      { task: TASK },
      'wardrobe_maintenance_skipped_lock_held'
    )
  })

  it('8.4-UNIT-056 skips the tick while the remembered release keeps failing, and runs once it succeeds', async () => {
    const shared = sharedRedis()
    const releaseFailure = new Error('redis gone')
    shared.eval
      .mockRejectedValueOnce(releaseFailure)
      .mockRejectedValueOnce(releaseFailure)
    const validation = catalog()
    validation.validateCatalog.mockRejectedValueOnce(new Error('database unavailable'))
    const { loop, clock, log } = loopFor(
      shared.redis,
      retention(),
      timers(),
      logger(),
      'copy-a',
      validation
    )
    loop.start()

    catalogTimer(clock)?.callback()
    await flush()
    shared.set.mockClear()

    // Second tick: the retried release fails again, so the tick neither acquires nor runs.
    catalogTimer(clock)?.callback()
    await flush()
    expect(shared.set).not.toHaveBeenCalled()
    expect(validation.validateCatalog).toHaveBeenCalledOnce()
    expect(
      log.error.mock.calls.filter(
        ([, event]) => event === 'wardrobe_maintenance_lock_release_failed'
      )
    ).toHaveLength(2)
    expect(clock.armed().map((timer) => timer.ms)).toContain(3_600_000)

    // Third tick: the release lands, the copy acquires normally and runs.
    catalogTimer(clock)?.callback()
    await flush()
    expect(shared.set).toHaveBeenCalledOnce()
    expect(validation.validateCatalog).toHaveBeenCalledTimes(2)
    expect(shared.keys.get(LOCK_KEY)?.value).toBe('copy-a')

    // Fourth tick: nothing is pending any more, so the held lock skips without a release.
    catalogTimer(clock)?.callback()
    await flush()
    expect(shared.releases()).toHaveLength(3)
    expect(validation.validateCatalog).toHaveBeenCalledTimes(2)
    expect(log.info).toHaveBeenCalledWith(
      { task: TASK },
      'wardrobe_maintenance_skipped_lock_held'
    )
  })

  it('8.4-UNIT-057 a late failure release leaves the lock another copy took after expiry', async () => {
    const shared = sharedRedis()
    let failRun: (error: Error) => void = () => undefined
    const slow = catalog()
    slow.validateCatalog.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        failRun = reject
      })
    )
    const first = loopFor(shared.redis, retention(), timers(), logger(), 'copy-a', slow)
    const second = loopFor(shared.redis, retention(), timers(), logger(), 'copy-b')
    first.loop.start()
    second.loop.start()

    catalogTimer(first.clock)?.callback()
    await flush()
    expect(shared.keys.get(LOCK_KEY)?.value).toBe('copy-a')

    // copy-a's run outlives its lock; copy-b takes the expired lock and runs.
    shared.expireAll()
    catalogTimer(second.clock)?.callback()
    await flush()
    expect(second.catalogValidation.validateCatalog).toHaveBeenCalledOnce()

    failRun(new Error('database unavailable'))
    await flush()

    expect(shared.releases()).toEqual([[LOCK_KEY, 'copy-a']])
    expect(shared.keys.get(LOCK_KEY)?.value).toBe('copy-b')
  })

  it('8.4-UNIT-058 a pending catalog release never holds back the wardrobe tasks', async () => {
    const shared = sharedRedis()
    shared.eval.mockRejectedValue(new Error('redis gone'))
    const validation = catalog()
    validation.validateCatalog.mockRejectedValueOnce(new Error('database unavailable'))
    const { loop, clock, sweeps } = loopFor(
      shared.redis,
      retention(),
      timers(),
      logger(),
      'copy-a',
      validation
    )
    loop.start()

    catalogTimer(clock)?.callback()
    await flush()
    clock
      .armed()
      .find((timer) => timer.ms === 30_000)
      ?.callback()
    await flush()

    expect(sweeps.drainDeletions).toHaveBeenCalledOnce()
  })

  it('8.4-UNIT-055 a failed wardrobe sweep keeps its lock (only the catalog task releases)', async () => {
    const shared = sharedRedis()
    const sweeps = retention()
    sweeps.drainDeletions.mockRejectedValueOnce(new Error('storage unavailable'))
    const { loop, clock } = loopFor(shared.redis, sweeps)
    loop.start()

    clock
      .armed()
      .find((timer) => timer.ms === 30_000)
      ?.callback()
    await flush()

    expect(shared.releases()).toEqual([])
    expect(shared.keys.has('wardrobe-maintenance:wardrobe-deletion-drain')).toBe(true)
  })
})

describe('lockedWardrobeRetention (the general worker, in development)', () => {
  it('runs a sweep only when it takes the lock a hosted loop would take', async () => {
    const shared = sharedRedis()
    const sweeps = retention()
    const locked = lockedWardrobeRetention(sweeps, shared.redis, logger(), 'general')

    await locked.purgeExpiredAndDeletedGarments()
    expect(sweeps.purgeExpiredAndDeletedGarments).toHaveBeenCalledOnce()

    // A hosted worker's loop now finds the same lock held and skips.
    const hosted = loopFor(shared.redis, retention(), timers(), logger(), 'hosted')
    hosted.loop.start()
    hosted.clock.live()[0]?.callback()
    await flush()
    expect(hosted.sweeps.purgeExpiredAndDeletedGarments).not.toHaveBeenCalled()
  })

  it('skips the job, answering nothing done, while another copy holds the lock', async () => {
    const shared = sharedRedis()
    await acquireWardrobeMaintenanceLock(
      shared.redis,
      'wardrobe-deletion-drain',
      'hosted'
    )
    const sweeps = retention()
    const log = logger()
    const locked = lockedWardrobeRetention(sweeps, shared.redis, log, 'general')

    await expect(locked.drainDeletions()).resolves.toBe(0)
    expect(sweeps.drainDeletions).not.toHaveBeenCalled()
    expect(log.info).toHaveBeenCalledWith(
      { task: 'wardrobe-deletion-drain' },
      'wardrobe_maintenance_skipped_lock_held'
    )
  })
})
