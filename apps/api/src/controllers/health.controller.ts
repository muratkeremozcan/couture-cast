// Step 10 step 2 owner: searchable owner anchor
import { Controller, Get, Inject } from '@nestjs/common'
import { QueueHealthService } from '../health/queue-health.service'

/**
 * Queue health for operators and the k6 baseline. Story 8.3 AC4 replaced the placeholder that
 * returned `metrics: {}`: the route now reports each queue's BullMQ job counts, or
 * `countsStatus: 'unavailable'` when Redis does not answer within the deadline. It still answers
 * 200 either way, because the API itself is up. `GET /api/health` is a separate route and unchanged.
 */
@Controller('api/v1/health')
export class HealthController {
  constructor(
    @Inject(QueueHealthService) private readonly queueHealth: QueueHealthService
  ) {}

  @Get('queues')
  queues() {
    return this.queueHealth.snapshot()
  }
}
