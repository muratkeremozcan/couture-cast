import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common'
import {
  TRIPS_PATH,
  chooseTripLookInputSchema,
  createTripInputSchema,
  tripParamsSchema,
  tripListQuerySchema,
  updateTripPackingInputSchema,
} from '../../contracts/http.js'
import { AuthContext, ConsentCheckedInTransaction } from '../auth/security.decorators.js'
import { RequestAuthGuard } from '../auth/security.guards.js'
import type { RequestAuthContext } from '../auth/security.types.js'
import { PremiumEntitlementGuard } from '../commerce/premium-entitlement.guard.js'
import { TripsService } from './trips.service.js'

@Controller(TRIPS_PATH)
@UseGuards(RequestAuthGuard, PremiumEntitlementGuard)
export class TripsController {
  constructor(@Inject(TripsService) private readonly trips: TripsService) {}

  @Get()
  @ConsentCheckedInTransaction()
  listTrips(@AuthContext() actor: RequestAuthContext, @Query() rawQuery: unknown) {
    const query = tripListQuerySchema.safeParse(rawQuery)
    if (!query.success) throw new BadRequestException('Invalid trip cursor')
    return this.trips.list(actor, query.data.cursor)
  }

  @Post()
  @ConsentCheckedInTransaction()
  createTrip(@AuthContext() actor: RequestAuthContext, @Body() rawBody: unknown) {
    const input = createTripInputSchema.safeParse(rawBody)
    if (!input.success) throw new BadRequestException('Invalid trip destination or dates')
    return this.trips.create(actor, input.data)
  }

  @Get(':tripId')
  @ConsentCheckedInTransaction()
  getTrip(@AuthContext() actor: RequestAuthContext, @Param() rawParams: unknown) {
    const params = tripParamsSchema.safeParse(rawParams)
    if (!params.success) throw new BadRequestException('Invalid trip')
    return this.trips.read(actor, params.data.tripId)
  }

  @Put(':tripId/days')
  @ConsentCheckedInTransaction()
  chooseTripLook(
    @AuthContext() actor: RequestAuthContext,
    @Param() rawParams: unknown,
    @Body() rawBody: unknown
  ) {
    const params = tripParamsSchema.safeParse(rawParams)
    const input = chooseTripLookInputSchema.safeParse(rawBody)
    if (!params.success || !input.success)
      throw new BadRequestException('Invalid trip day or look')
    return this.trips.chooseLook(
      actor,
      params.data.tripId,
      input.data.date,
      input.data.savedLookId
    )
  }

  @Get(':tripId/packing')
  @ConsentCheckedInTransaction()
  getTripPacking(@AuthContext() actor: RequestAuthContext, @Param() rawParams: unknown) {
    const params = tripParamsSchema.safeParse(rawParams)
    if (!params.success) throw new BadRequestException('Invalid trip')
    return this.trips.readPacking(actor, params.data.tripId)
  }

  @Put(':tripId/packing')
  @ConsentCheckedInTransaction()
  updateTripPacking(
    @AuthContext() actor: RequestAuthContext,
    @Param() rawParams: unknown,
    @Body() rawBody: unknown
  ) {
    const params = tripParamsSchema.safeParse(rawParams)
    const input = updateTripPackingInputSchema.safeParse(rawBody)
    if (!params.success || !input.success)
      throw new BadRequestException('Invalid packing item update')
    return this.trips.updatePacking(actor, params.data.tripId, input.data)
  }
}
