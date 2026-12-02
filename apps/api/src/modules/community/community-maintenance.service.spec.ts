// Learning path Step 38: Community feed by climate band.
// Learning path Step 106: Community backend correctness (story 8.3, orphan sweep listing guards).
import { describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import {
  COMMUNITY_ERASURE_LATE_WRITE_WINDOW_MS,
  COMMUNITY_ORPHAN_OBJECT_GRACE_MS,
  COMMUNITY_ORPHAN_OBJECT_MAX_LIST_PAGES,
  CommunityMaintenanceService,
  ERASURE_DEADLINE_HOURS,
  STALE_PENDING_REVIEW_MINUTES,
} from './community-maintenance.service'
import { InMemoryCommunityStorage } from './community-storage.fake'
import type { CommunityObjectListing } from './community-storage.adapter'

describe('CommunityMaintenanceService', () => {
  const now = new Date('2026-09-05T12:00:00.000Z')

  const createService = () => {
    const findMany = vi
      .fn<() => Promise<Record<string, unknown>[]>>()
      .mockResolvedValue([])
    const count = vi.fn().mockResolvedValue(0)
    const update = vi.fn().mockResolvedValue({})
    const updateMany = vi.fn().mockResolvedValue({ count: 1 })
    const deleteMany = vi.fn()
    const jobFailureCreate = vi.fn().mockResolvedValue({ id: 'jf-1' })
    const sponsorshipDeleteMany = vi.fn().mockResolvedValue({ count: 0 })
    const firstRows = async (): Promise<Record<string, unknown>[]> => {
      const result = findMany.mock.results[0]
      return result?.type === 'return' ? await result.value : []
    }
    findMany.mockImplementation(firstRows)
    const findFirst = vi.fn(async () => (await firstRows())[0])
    const transaction = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      // The erasure queue's select, read from the rows a test hands `findMany`.
      $queryRaw: vi.fn(() => findMany()),
      lookbookPost: { findMany, findFirst, update, updateMany, deleteMany, count },
      communityPostSponsorship: { deleteMany: sponsorshipDeleteMany },
      jobFailure: { create: jobFailureCreate },
      // Story 6.13: no account erasure is open here. The integration suite covers those.
      moderationErasureRequest: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(0),
      },
    }
    const prisma = {
      ...transaction,
      $transaction: vi.fn((work: (tx: typeof transaction) => Promise<unknown>) =>
        work(transaction)
      ),
    } as unknown as PrismaClient

    const storage = new InMemoryCommunityStorage()
    return {
      prisma,
      service: new CommunityMaintenanceService(prisma, storage),
      count,
      storage,
      findMany,
      update,
      updateMany,
      deleteMany,
      jobFailureCreate,
      sponsorshipDeleteMany,
    }
  }

  describe('sweepStalePendingReview', () => {
    it('claims posts stuck past the stall deadline', async () => {
      const { service, findMany } = createService()
      findMany.mockResolvedValueOnce([])

      await service.sweepStalePendingReview(now)

      const expectedDeadline = new Date(
        now.getTime() - STALE_PENDING_REVIEW_MINUTES * 60 * 1000
      )
      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: 'pending_review', updated_at: { lt: expectedDeadline } },
        })
      )
    })

    it('moves a stalled post to review_failed and records an operator alert', async () => {
      // A hung job never fails, so the worker catch never runs and the post
      // would otherwise sit in pending_review forever with no author recovery
      // state and no operator signal.
      const { service, findMany, updateMany, jobFailureCreate } = createService()
      findMany.mockResolvedValueOnce([
        {
          id: 'post-stalled',
          image_object_path: 'community/post-stalled/s.jpg',
          updated_at: new Date('2026-09-05T11:00:00.000Z'),
        },
      ])
      updateMany.mockResolvedValueOnce({ count: 1 })

      const result = await service.sweepStalePendingReview(now)

      expect(result).toEqual({ stalled: 1 })
      expect(updateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-stalled',
          status: 'pending_review',
          updated_at: new Date('2026-09-05T11:00:00.000Z'),
        },
        data: { status: 'review_failed', moderation_reason: 'moderation_stalled' },
      })
      // The alert lands in the repository's existing dead-letter surface, so
      // `AdminService.listFailedJobs` shows it and `retryFailedJob` re-drives
      // the exact screening job.
      expect(jobFailureCreate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          queue_name: 'community-moderation',
          job_id: 'stalled__post-stalled',
          job_data: { postId: 'post-stalled', uploadSessionId: 'post-stalled' },
        }) as unknown,
      })
    })

    it('does not alert for a post another worker already moved on', async () => {
      const { service, findMany, updateMany, jobFailureCreate } = createService()
      findMany.mockResolvedValueOnce([
        {
          id: 'post-raced',
          image_object_path: null,
          updated_at: new Date('2026-09-05T11:00:00.000Z'),
        },
      ])
      updateMany.mockResolvedValueOnce({ count: 0 })

      const result = await service.sweepStalePendingReview(now)

      expect(result).toEqual({ stalled: 0 })
      expect(jobFailureCreate).not.toHaveBeenCalled()
    })

    it('survives a failure to write the alert row', async () => {
      const { service, findMany, updateMany, jobFailureCreate } = createService()
      findMany.mockResolvedValueOnce([
        {
          id: 'post-stalled',
          image_object_path: null,
          updated_at: new Date('2026-09-05T11:00:00.000Z'),
        },
      ])
      updateMany.mockResolvedValueOnce({ count: 1 })
      jobFailureCreate.mockRejectedValueOnce(new Error('db down'))

      await expect(service.sweepStalePendingReview(now)).resolves.toEqual({ stalled: 1 })
    })
  })

  describe('sweepErasureRequests', () => {
    const erasureRow = (overrides: Record<string, unknown> = {}) => ({
      id: 'post-erase',
      status: 'published',
      image_object_path: 'community/post-erase/s.jpg',
      anonymized_at: null,
      // Past the late-write window, so a pass finishes the row. The window has its own cases.
      erasure_requested_at: new Date(
        now.getTime() - COMMUNITY_ERASURE_LATE_WRITE_WINDOW_MS - 1
      ),
      ...overrides,
    })

    it('does nothing when no erasure work is due', async () => {
      const { service, findMany } = createService()
      findMany.mockResolvedValue([])

      await expect(service.sweepErasureRequests(now)).resolves.toEqual({
        hidden: 0,
        anonymized: 0,
        objectsPurged: 0,
        overdue: 0,
        requestsCompleted: 0,
        requestsOverdue: 0,
      })
    })

    it('hides the post before deleting its object', async () => {
      // A signed URL already handed out keeps working until it expires, so the
      // row has to stop being served first.
      const { service, storage, findMany, update, updateMany } = createService()
      storage.put('community/post-erase/s.jpg', Buffer.from('bytes'))
      findMany.mockResolvedValueOnce([erasureRow()])
      updateMany.mockResolvedValueOnce({ count: 1 })

      const result = await service.sweepErasureRequests(now)

      expect(update).toHaveBeenCalledWith({
        where: { id: 'post-erase' },
        data: expect.objectContaining({ status: 'withdrawn' }) as unknown,
      })
      expect(update.mock.invocationCallOrder[0]!).toBeLessThan(
        updateMany.mock.invocationCallOrder[0]!
      )
      expect(storage.removed).toEqual(['community/post-erase/s.jpg'])
      expect(result).toEqual({
        hidden: 1,
        anonymized: 1,
        objectsPurged: 1,
        overdue: 0,
        requestsCompleted: 0,
        requestsOverdue: 0,
      })
    })

    it('anonymizes the retained content fields and stamps each step separately', async () => {
      const { service, findMany, update, updateMany, sponsorshipDeleteMany } =
        createService()
      findMany.mockResolvedValueOnce([erasureRow()])
      updateMany.mockResolvedValueOnce({ count: 1 })

      await service.sweepErasureRequests(now)

      // Story 6.7b: erasure removes the post's sponsorship links in the same
      // transaction, before the row is anonymized.
      expect(sponsorshipDeleteMany).toHaveBeenCalledWith({
        where: { post_id: 'post-erase' },
      })
      expect(sponsorshipDeleteMany.mock.invocationCallOrder[0]!).toBeLessThan(
        update.mock.invocationCallOrder[0]!
      )

      expect(update).toHaveBeenCalledWith({
        where: { id: 'post-erase' },
        data: {
          status: 'withdrawn',
          title: null,
          original_text_fingerprint: null,
          caption: null,
          alt_text: null,
          locale: null,
          location_key: null,
          area_country: null,
          area_region: null,
          area_city: null,
          image_checksum: null,
          image_pending_checksum: null,
          image_pending_byte_size: null,
          anonymized_at: now,
        },
      })
      // Separate timestamps so a sweep interrupted halfway re-drives only the
      // step that did not finish.
      expect(updateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-erase',
          image_object_path: 'community/post-erase/s.jpg',
          erasure_requested_at: { not: null },
          objects_purged_at: null,
        },
        data: { image_object_path: null, objects_purged_at: now },
      })
    })

    it('skips re-anonymizing a row that was already anonymized', async () => {
      const { service, findMany, update, updateMany } = createService()
      findMany.mockResolvedValueOnce([
        erasureRow({
          status: 'withdrawn',
          anonymized_at: new Date('2026-09-05T11:30:00.000Z'),
        }),
      ])
      updateMany.mockResolvedValueOnce({ count: 1 })

      const result = await service.sweepErasureRequests(now)

      expect(result.anonymized).toBe(0)
      expect(result.hidden).toBe(0)
      expect(update).toHaveBeenCalledTimes(1)
    })

    it('leaves objects_purged_at unset when the delete fails, and flags an overdue request', async () => {
      const { prisma, findMany, update, updateMany, count } = createService()
      count.mockResolvedValueOnce(1)
      findMany.mockResolvedValueOnce([
        erasureRow({
          status: 'withdrawn',
          anonymized_at: new Date('2026-09-01T00:00:00.000Z'),
          erasure_requested_at: new Date(
            now.getTime() - (ERASURE_DEADLINE_HOURS + 1) * 60 * 60 * 1000
          ),
        }),
      ])
      updateMany.mockResolvedValueOnce({ count: 0 })

      const failingStorage = new InMemoryCommunityStorage()
      vi.spyOn(failingStorage, 'remove').mockRejectedValueOnce(new Error('denied'))
      const service = new CommunityMaintenanceService(prisma, failingStorage)

      const result = await service.sweepErasureRequests(now)

      // Stamping the purge here would record a deletion that never happened.
      expect(result).toEqual({
        hidden: 0,
        anonymized: 0,
        objectsPurged: 0,
        overdue: 1,
        requestsCompleted: 0,
        requestsOverdue: 0,
      })
      expect(update).toHaveBeenCalledWith({
        where: { id: 'post-erase' },
        data: { status: 'withdrawn' },
      })
    })

    it('purges a row whose object was already removed', async () => {
      const { service, findMany, updateMany } = createService()
      findMany.mockResolvedValueOnce([
        erasureRow({ status: 'withdrawn', image_object_path: null }),
      ])
      updateMany.mockResolvedValueOnce({ count: 1 })

      const result = await service.sweepErasureRequests(now)

      expect(result.objectsPurged).toBe(1)
      expect(updateMany).toHaveBeenCalledWith({
        where: {
          id: 'post-erase',
          image_object_path: null,
          erasure_requested_at: { not: null },
          objects_purged_at: null,
        },
        data: { image_object_path: null, objects_purged_at: now },
      })
    })
  })

  describe('sweepExpiredUploads', () => {
    it('does nothing when no allocation has expired', async () => {
      const { service, findMany, deleteMany } = createService()
      findMany.mockResolvedValueOnce([])

      const result = await service.sweepExpiredUploads(now)

      expect(result).toEqual({ objectsDeleted: 0, draftsDeleted: 0 })
      expect(deleteMany).not.toHaveBeenCalled()
    })

    it('deletes the abandoned object and its draft row', async () => {
      const { service, storage, findMany, deleteMany } = createService()
      storage.put('community/post-abandoned/s.jpg', Buffer.from('bytes'))
      findMany.mockResolvedValueOnce([
        { id: 'post-abandoned', image_object_path: 'community/post-abandoned/s.jpg' },
      ])
      deleteMany.mockResolvedValueOnce({ count: 1 })

      const result = await service.sweepExpiredUploads(now)

      expect(storage.removed).toEqual(['community/post-abandoned/s.jpg'])
      expect(result).toEqual({ objectsDeleted: 1, draftsDeleted: 1 })
      // Guarded on `status: draft` so a post that was published between the
      // query and the delete is not removed.
      expect(deleteMany).toHaveBeenCalledWith({
        where: {
          id: { in: ['post-abandoned'] },
          status: 'draft',
          upload_expires_at: {
            lt: new Date(now.getTime() - COMMUNITY_ERASURE_LATE_WRITE_WINDOW_MS),
          },
          erasure_requested_at: { not: null },
        },
      })
    })

    it('keeps the rows when the object delete fails, so the next sweep retries', async () => {
      const { prisma, findMany, deleteMany } = createService()
      findMany.mockResolvedValueOnce([
        { id: 'post-abandoned', image_object_path: 'community/post-abandoned/s.jpg' },
      ])
      const failingStorage = new InMemoryCommunityStorage()
      vi.spyOn(failingStorage, 'remove').mockRejectedValueOnce(new Error('denied'))
      const failingService = new CommunityMaintenanceService(prisma, failingStorage)

      const result = await failingService.sweepExpiredUploads(now)

      expect(result).toEqual({ objectsDeleted: 0, draftsDeleted: 0 })
      // Dropping the rows anyway would orphan the objects permanently.
      expect(deleteMany).not.toHaveBeenCalled()
    })

    it('deletes rows that carry no object path without calling storage', async () => {
      const { service, storage, findMany, deleteMany } = createService()
      findMany.mockResolvedValueOnce([{ id: 'post-no-object', image_object_path: null }])
      deleteMany.mockResolvedValueOnce({ count: 1 })

      const result = await service.sweepExpiredUploads(now)

      expect(storage.removed).toEqual([])
      expect(result).toEqual({ objectsDeleted: 0, draftsDeleted: 1 })
    })
  })
})

// Story 8.3 review: a listing that never ends must abort the run before any delete, never walk
// forever. The integration spec (8.3-INT-028/029) proves the same against real PostgreSQL.
describe('CommunityMaintenanceService.sweepOrphanedObjects listing guards', () => {
  const now = new Date('2026-12-01T12:00:00.000Z')
  const old = new Date(now.getTime() - COMMUNITY_ORPHAN_OBJECT_GRACE_MS - 60_000)

  function sweepOver(listObjects: (cursor?: string) => Promise<CommunityObjectListing>) {
    const storage = new InMemoryCommunityStorage()
    const remove = vi.spyOn(storage, 'remove')
    const list = vi
      .spyOn(storage, 'listObjects')
      .mockImplementation(({ cursor }) => listObjects(cursor))
    const queryRaw = vi.fn().mockResolvedValue([])
    const prisma = { $queryRaw: queryRaw } as unknown as PrismaClient
    return {
      service: new CommunityMaintenanceService(prisma, storage),
      remove,
      list,
      queryRaw,
    }
  }

  const page = (index: number, nextCursor: string | null): CommunityObjectListing => ({
    objects: [{ path: `community/p${index}/s.jpg`, createdAt: old, updatedAt: old }],
    nextCursor,
  })

  it('aborts with nothing read or deleted when a page hands back the cursor it was given', async () => {
    const { service, remove, list, queryRaw } = sweepOver((cursor) =>
      Promise.resolve(page(1, cursor ?? 'first'))
    )

    await expect(service.sweepOrphanedObjects(now)).rejects.toThrow(/cursor/)
    expect(list).toHaveBeenCalledTimes(2)
    expect(queryRaw).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it('aborts at the page cap with nothing deleted', async () => {
    let calls = 0
    const { service, remove, list } = sweepOver(() => {
      calls += 1
      return Promise.resolve(page(calls, `page-${calls}`))
    })

    await expect(service.sweepOrphanedObjects(now)).rejects.toThrow(/pages/)
    expect(list).toHaveBeenCalledTimes(COMMUNITY_ORPHAN_OBJECT_MAX_LIST_PAGES)
    expect(remove).not.toHaveBeenCalled()
  })

  it('still sweeps a listing of exactly the cap', async () => {
    let calls = 0
    const { service, remove } = sweepOver(() => {
      calls += 1
      return Promise.resolve(
        page(
          calls,
          calls < COMMUNITY_ORPHAN_OBJECT_MAX_LIST_PAGES ? `page-${calls}` : null
        )
      )
    })

    const result = await service.sweepOrphanedObjects(now)
    expect(result.scanned).toBe(COMMUNITY_ORPHAN_OBJECT_MAX_LIST_PAGES)
    expect(remove).toHaveBeenCalled()
  })
})
