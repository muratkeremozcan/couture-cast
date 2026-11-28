import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  Inject,
  Query,
  UseGuards,
} from '@nestjs/common'
import {
  CLOSET_INSIGHTS_PATH,
  closetInsightsQuerySchema,
} from '@couture/api-client/contracts/http'
import { AuthContext, ConsentCheckedInTransaction } from '../auth/security.decorators.js'
import { RequestAuthGuard } from '../auth/security.guards.js'
import type { RequestAuthContext } from '../auth/security.types.js'
import { WardrobeClosetInsightsService } from './wardrobe-closet-insights.service.js'

@Controller(CLOSET_INSIGHTS_PATH)
@UseGuards(RequestAuthGuard)
export class WardrobeClosetInsightsController {
  constructor(
    @Inject(WardrobeClosetInsightsService)
    private readonly insights: WardrobeClosetInsightsService
  ) {}

  @Get()
  @ConsentCheckedInTransaction()
  getClosetInsights(
    @AuthContext() actor: RequestAuthContext,
    @Query() rawQuery: unknown,
    @Headers('accept-language') acceptLanguage?: string
  ) {
    const query = closetInsightsQuerySchema.safeParse(rawQuery)
    if (!query.success) throw new BadRequestException('Invalid device time zone')
    return this.insights.read(actor, query.data.timeZone, acceptLanguage)
  }
}
