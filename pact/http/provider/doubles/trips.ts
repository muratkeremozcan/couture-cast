// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-91-packing-list
import { ConflictException, NotFoundException } from '@nestjs/common'
import type { TripsService } from '../../../../apps/api/src/modules/personalization/trips.service.js'
import {
  tripDetail,
  tripLocationId,
  tripPackingItem,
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
  readPacking: (_actor, tripId) => {
    if (tripId !== tripSummary.id) throw new NotFoundException()
    return Promise.resolve({ data: { items: [tripPackingItem] } })
  },
  updatePacking: (_actor, tripId, { kind, itemId, checked, revision }) => {
    if (tripId !== tripSummary.id) throw new NotFoundException()
    if (
      kind !== tripPackingItem.kind ||
      itemId !== tripPackingItem.itemId ||
      revision !== tripPackingItem.revision
    ) {
      throw new ConflictException()
    }
    return Promise.resolve({
      data: { items: [{ ...tripPackingItem, checked, revision: revision + 1 }] },
    })
  },
} satisfies Pick<
  TripsService,
  'list' | 'create' | 'read' | 'chooseLook' | 'readPacking' | 'updatePacking'
>
