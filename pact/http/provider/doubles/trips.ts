import { NotFoundException } from '@nestjs/common'
import type { TripsService } from '../../../../apps/api/src/modules/personalization/trips.service.js'
import {
  tripDetail,
  tripLocationId,
  tripSavedLookId,
  tripSummary,
} from '../../trip-fixture'

export const tripsDouble = {
  list: () => Promise.resolve({ data: [tripSummary] }),
  create: (_actor, input) => {
    if (input.locationId !== tripLocationId) throw new NotFoundException()
    return Promise.resolve({
      data: { ...tripDetail(), startDate: input.startDate, endDate: input.endDate },
    })
  },
  read: (_actor, tripId) => {
    if (tripId !== tripSummary.id) throw new NotFoundException()
    return Promise.resolve({
      data: tripDetail({ date: tripSummary.startDate, lookId: tripSavedLookId }),
    })
  },
  chooseLook: (_actor, tripId, date, lookId) => {
    if (tripId !== tripSummary.id) throw new NotFoundException()
    return Promise.resolve({ data: tripDetail({ date, lookId }) })
  },
} satisfies Pick<TripsService, 'list' | 'create' | 'read' | 'chooseLook'>
