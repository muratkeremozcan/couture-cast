// Learning path Step 5: Queueing and worker reliability.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-5-queueing-and-worker-reliability
// Learning path Step 106: Community backend correctness (story 8.3, fail-fast admin retry client).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AdminService } from './admin.service.js'
import { defaultJobOptions } from '../workers/base.worker.js'

const mocks = vi.hoisted(() => ({
  jobFailure: {
    findMany: vi.fn(),
    deleteMany: vi.fn(),
    findUnique: vi.fn(),
    delete: vi.fn(),
  },
  queue: {
    add: vi.fn(),
    close: vi.fn(),
    on: vi.fn(),
    waitUntilReady: vi.fn(),
  },
  queueConstructorArgs: [] as [
    string,
    { connection: unknown; skipMetasUpdate?: boolean },
  ][],
}))

vi.mock('@prisma/client', () => ({
  PrismaClient: class {
    jobFailure = mocks.jobFailure
    $extends() {
      return this
    }
  },
}))

vi.mock('bullmq', () => ({
  Queue: class {
    add = mocks.queue.add
    close = mocks.queue.close
    on = mocks.queue.on
    waitUntilReady = mocks.queue.waitUntilReady

    constructor(
      name: string,
      options: { connection: unknown; skipMetasUpdate?: boolean }
    ) {
      mocks.queueConstructorArgs.push([name, options])
    }
  },
  Worker: class {},
}))

// vi.mock is hoisted above these imports, so the mocked Prisma and BullMQ
// modules are already in place when the service module is evaluated.

describe('AdminService', () => {
  let service: InstanceType<typeof AdminService>

  const failureRow = {
    id: 'failure-1',
    queue_name: 'weather-refresh',
    job_id: 'job-42',
    job_data: { locationKey: 'chicago-il' },
    error_message: 'provider timeout',
    attempts: 3,
    failed_at: new Date('2026-07-16T12:00:00.000Z'),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.queueConstructorArgs.length = 0
    mocks.jobFailure.findMany.mockResolvedValue([])
    mocks.jobFailure.deleteMany.mockResolvedValue({ count: 0 })
    mocks.jobFailure.findUnique.mockResolvedValue(failureRow)
    mocks.jobFailure.delete.mockResolvedValue(failureRow)
    mocks.queue.add.mockResolvedValue({ id: 'job-99' })
    mocks.queue.close.mockResolvedValue(undefined)
    mocks.queue.waitUntilReady.mockResolvedValue(undefined)
    service = new AdminService()
  })

  describe('listFailedJobs', () => {
    it('returns the newest failures first and caps the page at 100 rows', async () => {
      mocks.jobFailure.findMany.mockResolvedValue([failureRow])

      await expect(service.listFailedJobs()).resolves.toEqual([failureRow])
      expect(mocks.jobFailure.findMany).toHaveBeenCalledWith({
        where: {},
        orderBy: { failed_at: 'desc' },
        take: 100,
      })
    })

    it('filters by queue name when one is supplied', async () => {
      await service.listFailedJobs('weather-refresh')

      expect(mocks.jobFailure.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { queue_name: 'weather-refresh' } })
      )
    })
  })

  describe('pruneFailedJobs', () => {
    it('deletes failures older than the default 30 day window', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-07-16T12:00:00.000Z'))
      try {
        mocks.jobFailure.deleteMany.mockResolvedValue({ count: 7 })

        await expect(service.pruneFailedJobs()).resolves.toEqual({ deleted: 7 })

        const args = mocks.jobFailure.deleteMany.mock.calls[0]?.[0] as {
          where: { failed_at: { lt: Date } }
        }
        expect(args.where.failed_at.lt.toISOString()).toBe('2026-06-16T12:00:00.000Z')
      } finally {
        vi.useRealTimers()
      }
    })

    it('honors a custom retention window', async () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-07-16T12:00:00.000Z'))
      try {
        await service.pruneFailedJobs(1)

        const args = mocks.jobFailure.deleteMany.mock.calls[0]?.[0] as {
          where: { failed_at: { lt: Date } }
        }
        expect(args.where.failed_at.lt.toISOString()).toBe('2026-07-15T12:00:00.000Z')
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('retryFailedJob', () => {
    it('requeues the original payload onto the original queue and clears the DLQ row', async () => {
      await expect(service.retryFailedJob('failure-1')).resolves.toEqual({
        retried: true,
        queue: 'weather-refresh',
        jobId: 'job-42',
      })

      expect(mocks.queueConstructorArgs[0]?.[0]).toBe('weather-refresh')
      expect(mocks.queue.add).toHaveBeenCalledWith(
        'retry',
        { locationKey: 'chicago-il' },
        defaultJobOptions
      )
      expect(mocks.queue.close).toHaveBeenCalledTimes(1)
      expect(mocks.jobFailure.delete).toHaveBeenCalledWith({ where: { id: 'failure-1' } })
    })

    it('connects the replay queue to the configured Redis with a fail-fast client', async () => {
      process.env.REDIS_URL = 'redis://queue.example.com:6399'
      try {
        await service.retryFailedJob('failure-1')

        const options = mocks.queueConstructorArgs[0]?.[1]
        // Story 8.3 review: an admin request must not wait on a Redis that is down, so the
        // client has no offline queue, no reconnect and a bounded connect.
        expect(options?.connection).toMatchObject({
          host: 'queue.example.com',
          port: 6399,
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
          connectTimeout: 2000,
        })
        const { retryStrategy } = options?.connection as { retryStrategy: () => unknown }
        expect(retryStrategy()).toBeNull()
        expect(options?.skipMetasUpdate).toBe(true)
        expect(mocks.queue.on).toHaveBeenCalledWith('error', expect.any(Function))
      } finally {
        delete process.env.REDIS_URL
      }
    })

    it('still reports the replay when closing the client fails', async () => {
      // The job is queued and the row is gone; a close error is about a client already done.
      mocks.queue.close.mockRejectedValue(new Error('close failed'))

      await expect(service.retryFailedJob('failure-1')).resolves.toMatchObject({
        retried: true,
      })
      expect(mocks.jobFailure.delete).toHaveBeenCalledWith({ where: { id: 'failure-1' } })
    })

    it('rejects when the dead-letter record does not exist', async () => {
      mocks.jobFailure.findUnique.mockResolvedValue(null)

      await expect(service.retryFailedJob('missing')).rejects.toThrow(
        'failed job not found'
      )
      expect(mocks.queue.add).not.toHaveBeenCalled()
      expect(mocks.jobFailure.delete).not.toHaveBeenCalled()
    })

    it('keeps the DLQ row when the requeue fails', async () => {
      // Losing the record on a failed enqueue would silently drop the job;
      // the operator must be able to retry again.
      mocks.queue.add.mockRejectedValue(new Error('redis unavailable'))

      await expect(service.retryFailedJob('failure-1')).rejects.toThrow(
        'redis unavailable'
      )
      expect(mocks.jobFailure.delete).not.toHaveBeenCalled()
    })
  })
})
