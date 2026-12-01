import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Inject,
  Query,
  UseGuards,
} from '@nestjs/common'
import { AdminService, FailedJobRetryRefusedError } from './admin.service'
import { FailFastDeadlineError } from '../config/fail-fast-queue'
import { Roles } from '../modules/auth/security.decorators'
import { RequestAuthGuard, RolesGuard } from '../modules/auth/security.guards'

/** Story 0.4 support file: minimal operator surface for DLQ workflows.
 * Flow refs:
 * - S0.4/T3: expose read + replay endpoints for the durable dead-letter workflow.
 */
// The dead-letter queue holds job payloads and the retry replays them: admins only (teen-path
// review finding B-8, 2026-11-15; the routes had no guard).
@Controller('api/v1/admin')
@UseGuards(RequestAuthGuard, RolesGuard)
@Roles('admin')
export class AdminController {
  constructor(@Inject(AdminService) private readonly adminService: AdminService) {}

  // Flow ref S0.4/T3: read recent failed jobs for operator triage.
  @Get('failed-jobs')
  async getFailedJobs(@Query('queue') queue?: string) {
    return this.adminService.listFailedJobs(queue)
  }

  // Flow ref S0.4/T3: request replay by failure id. A refused retry (Story 8.3: a community
  // failure whose post is not `review_failed`, or a comment job) is a 409 and keeps the row. A
  // Redis that does not answer within the fail-fast deadline is a 503 and keeps the row too.
  @Get('failed-jobs/retry')
  async retryFailedJob(@Query('id') id?: string) {
    if (!id) {
      throw new HttpException('id is required', HttpStatus.BAD_REQUEST)
    }
    try {
      return await this.adminService.retryFailedJob(id)
    } catch (error) {
      if (error instanceof FailedJobRetryRefusedError) {
        throw new HttpException(
          {
            statusCode: HttpStatus.CONFLICT,
            error: 'Conflict',
            reason: error.reason,
            message: error.message,
          },
          HttpStatus.CONFLICT
        )
      }
      // Redis did not answer within the fail-fast deadline. The dead-letter row stays, and a
      // community post stays re-armed for the outbox dispatcher.
      if (error instanceof FailFastDeadlineError) {
        throw new HttpException(
          {
            statusCode: HttpStatus.SERVICE_UNAVAILABLE,
            error: 'Service Unavailable',
            reason: 'queue_unavailable',
            message: error.message,
          },
          HttpStatus.SERVICE_UNAVAILABLE
        )
      }
      throw error
    }
  }
}
