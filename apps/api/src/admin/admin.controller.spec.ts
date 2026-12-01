// Learning path Step 5: Queueing and worker reliability.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-5-queueing-and-worker-reliability
import { HttpException, HttpStatus } from '@nestjs/common'
import { describe, expect, it, vi } from 'vitest'
import { AdminController } from './admin.controller'
import { FailedJobRetryRefusedError, type AdminService } from './admin.service'
import { FailFastDeadlineError } from '../config/fail-fast-queue'

const createController = () => {
  const listFailedJobs = vi.fn()
  const retryFailedJob = vi.fn()
  const adminService = { listFailedJobs, retryFailedJob } as unknown as AdminService

  return {
    listFailedJobs,
    retryFailedJob,
    controller: new AdminController(adminService),
  }
}

describe('AdminController', () => {
  const failureRow = {
    id: 'failure-1',
    queue_name: 'weather-refresh',
    job_id: 'job-42',
  }

  describe('getFailedJobs', () => {
    it('returns the dead-letter page for every queue when no filter is given', async () => {
      const { controller, listFailedJobs } = createController()
      listFailedJobs.mockResolvedValue([failureRow])

      await expect(controller.getFailedJobs()).resolves.toEqual([failureRow])
      expect(listFailedJobs).toHaveBeenCalledWith(undefined)
    })

    it('passes the queue filter straight through to the service', async () => {
      const { controller, listFailedJobs } = createController()
      listFailedJobs.mockResolvedValue([])

      await controller.getFailedJobs('weather-refresh')

      expect(listFailedJobs).toHaveBeenCalledWith('weather-refresh')
    })
  })

  describe('retryFailedJob', () => {
    it('replays the requested dead-letter record', async () => {
      const { controller, retryFailedJob } = createController()
      retryFailedJob.mockResolvedValue({
        retried: true,
        queue: 'weather-refresh',
        jobId: 'job-42',
      })

      await expect(controller.retryFailedJob('failure-1')).resolves.toEqual({
        retried: true,
        queue: 'weather-refresh',
        jobId: 'job-42',
      })
      expect(retryFailedJob).toHaveBeenCalledWith('failure-1')
    })

    it.each([undefined, ''])(
      'rejects a replay request with a %s id before touching the queue',
      async (id) => {
        // A missing id would otherwise reach the service and surface as a 500.
        const { controller, retryFailedJob } = createController()

        const thrown = await controller
          .retryFailedJob(id)
          .catch((error: unknown) => error)

        expect(thrown).toBeInstanceOf(HttpException)
        expect((thrown as HttpException).getStatus()).toBe(HttpStatus.BAD_REQUEST)
        expect(retryFailedJob).not.toHaveBeenCalled()
      }
    )

    it.each(['post_not_retryable', 'not_a_post_job'] as const)(
      'answers 409 with the reason when the service refuses a retry (%s)',
      async (reason) => {
        // Story 8.3 AC1: a community failure whose post is not review_failed, or a comment job,
        // names a real failure the retry cannot act on, so it is a conflict and not a 500.
        const { controller, retryFailedJob } = createController()
        retryFailedJob.mockRejectedValue(new FailedJobRetryRefusedError(reason))

        const thrown = await controller
          .retryFailedJob('failure-1')
          .catch((error: unknown) => error)

        expect(thrown).toBeInstanceOf(HttpException)
        expect((thrown as HttpException).getStatus()).toBe(HttpStatus.CONFLICT)
        expect((thrown as HttpException).getResponse()).toMatchObject({ reason })
      }
    )

    it('8.3-UNIT-047 answers 503 queue_unavailable when Redis misses the fail-fast deadline', async () => {
      // Story 8.3 review: a Redis that accepts and never answers is an outage the caller can
      // retry later, not a server bug; the dead-letter row stays for that later retry.
      const { controller, retryFailedJob } = createController()
      retryFailedJob.mockRejectedValue(new FailFastDeadlineError(2000))

      const thrown = await controller
        .retryFailedJob('failure-1')
        .catch((error: unknown) => error)

      expect(thrown).toBeInstanceOf(HttpException)
      expect((thrown as HttpException).getStatus()).toBe(HttpStatus.SERVICE_UNAVAILABLE)
      expect((thrown as HttpException).getResponse()).toEqual({
        statusCode: 503,
        error: 'Service Unavailable',
        reason: 'queue_unavailable',
        message: 'Redis did not answer within 2000 ms',
      })
    })

    it('passes any other service error through unchanged', async () => {
      const { controller, retryFailedJob } = createController()
      const failure = new Error('failed job not found')
      retryFailedJob.mockRejectedValue(failure)

      await expect(controller.retryFailedJob('missing')).rejects.toBe(failure)
    })
  })
})
