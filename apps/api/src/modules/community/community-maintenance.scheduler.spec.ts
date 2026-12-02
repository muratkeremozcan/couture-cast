// Story 8.3 Task 3 test owner: the orphan object sweep runs only where its gate names the worker
// Learning path Step 106: Community backend correctness (story 8.3, orphan object sweep gate).
import { describe, expect, it, vi } from 'vitest'
import {
  COMMUNITY_ORPHAN_OBJECT_JOB_NAME,
  communityOrphanObjectSweepEnabled,
  gateCommunityMaintenanceSweeps,
  syncCommunityOrphanObjectSweepScheduler,
} from './community-maintenance.scheduler'

const ON = { COMMUNITY_ORPHAN_OBJECT_SWEEP_ENABLED: 'true' }

describe('communityOrphanObjectSweepEnabled', () => {
  // The sweep deletes storage objects no row in THIS database names. Wherever one bucket serves an
  // isolated database (local and preview test stacks), every other database's photos look orphaned.
  it.each([
    ['unset', {}, false],
    ['set to anything but true', { COMMUNITY_ORPHAN_OBJECT_SWEEP_ENABLED: '1' }, false],
    ['TRUE in another case', { COMMUNITY_ORPHAN_OBJECT_SWEEP_ENABLED: 'TRUE' }, false],
    ['true on a local test stack', { ...ON, TEST_ENV: 'local' }, false],
    ['true on a preview test stack', { ...ON, TEST_ENV: 'preview' }, false],
    ['true on a Vercel preview', { ...ON, VERCEL_ENV: 'preview' }, false],
    ['true on the production worker', { ...ON, VERCEL_ENV: 'production' }, true],
    ['true with no environment markers', ON, true],
  ])('is %s: %s', (_label, env, expected) => {
    expect(communityOrphanObjectSweepEnabled(env as NodeJS.ProcessEnv)).toBe(expected)
  })
})

describe('syncCommunityOrphanObjectSweepScheduler', () => {
  const queue = () => ({
    upsertJobScheduler: vi.fn().mockResolvedValue(undefined),
    removeJobScheduler: vi.fn().mockResolvedValue(true),
  })

  it('registers the daily scheduler where the gate is on', async () => {
    const maintenance = queue()
    await syncCommunityOrphanObjectSweepScheduler(maintenance, ON)
    expect(maintenance.upsertJobScheduler).toHaveBeenCalledWith(
      COMMUNITY_ORPHAN_OBJECT_JOB_NAME,
      { pattern: '45 3 * * *' },
      { name: COMMUNITY_ORPHAN_OBJECT_JOB_NAME, data: {} }
    )
    expect(maintenance.removeJobScheduler).not.toHaveBeenCalled()
  })

  it('removes a stale scheduler where the gate is off, so a gate turned off leaves nothing in Redis', async () => {
    const maintenance = queue()
    await syncCommunityOrphanObjectSweepScheduler(maintenance, {
      ...ON,
      TEST_ENV: 'local',
    })
    expect(maintenance.removeJobScheduler).toHaveBeenCalledWith(
      COMMUNITY_ORPHAN_OBJECT_JOB_NAME
    )
    expect(maintenance.upsertJobScheduler).not.toHaveBeenCalled()
  })
})

describe('gateCommunityMaintenanceSweeps', () => {
  const sweeps = () => ({
    sweepOrphanedObjects: vi.fn().mockResolvedValue({ deleted: 3 }),
    sweepExpiredUploads: vi.fn().mockResolvedValue({ objectsDeleted: 0 }),
  })

  it('passes the sweeps through untouched where the gate is on', async () => {
    const given = sweeps()
    const gated = gateCommunityMaintenanceSweeps(given, ON)
    await expect(gated.sweepOrphanedObjects()).resolves.toEqual({ deleted: 3 })
    expect(given.sweepOrphanedObjects).toHaveBeenCalledOnce()
  })

  it('turns a queued orphan job into a no-op where the gate is off, and leaves the other sweeps alone', async () => {
    const given = sweeps()
    const gated = gateCommunityMaintenanceSweeps(given, {})
    await expect(gated.sweepOrphanedObjects()).resolves.toEqual({ skipped: true })
    expect(given.sweepOrphanedObjects).not.toHaveBeenCalled()
    await gated.sweepExpiredUploads()
    expect(given.sweepExpiredUploads).toHaveBeenCalledOnce()
  })
})
