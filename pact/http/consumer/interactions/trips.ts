// Learning path Step 90: Trips.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-90-trips
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-91-packing-list
import type { PactV4 } from '@pact-foundation/pact'
import { createProviderState, setJsonContent } from '@seontechnologies/pactjs-utils'
import {
  TRIPS_PATH,
  tripListResponseSchema,
  tripPackingResponseSchema,
  tripResponseSchema,
  type UpdateTripPackingInput,
} from '@couture/api-client/contracts/http'
import { expect } from 'vitest'
import {
  tripDetail,
  tripLocationId,
  tripPackingItem,
  tripSavedLookId,
  tripSummary,
} from '../../trip-fixture'
import { pactEventAuth, pactEventHeaders, type CreateClient } from './shared'

export const tripInteractions = [
  'list',
  'create',
  'read',
  'choose',
  'read packing',
  'update packing',
] as const

type TripInteraction = (typeof tripInteractions)[number]

export async function verifyTripInteraction(
  pact: PactV4,
  createClient: CreateClient,
  operation: TripInteraction
) {
  const { id: tripId, startDate, endDate } = tripSummary
  const selection = { date: startDate, lookId: tripSavedLookId }
  const createBody = { locationId: tripLocationId, startDate, endDate }
  const chooseBody = { date: startDate, savedLookId: tripSavedLookId }
  const detailPath = `${TRIPS_PATH}/${tripId}`
  const updatePackingInput: UpdateTripPackingInput = {
    kind: tripPackingItem.kind,
    itemId: tripPackingItem.itemId,
    checked: true,
    revision: tripPackingItem.revision,
  }
  const cases = {
    list: {
      method: 'GET',
      path: TRIPS_PATH,
      status: 200,
      body: undefined,
      response: { data: [tripSummary] },
      schema: tripListResponseSchema,
      send: (client: ReturnType<CreateClient>) => client.apiV1CommercePremiumTripsGet(),
    },
    create: {
      method: 'POST',
      path: TRIPS_PATH,
      status: 201,
      body: createBody,
      response: { data: tripDetail() },
      schema: tripResponseSchema,
      send: (client: ReturnType<CreateClient>) =>
        client.apiV1CommercePremiumTripsPost({ createTripInput: createBody }),
    },
    read: {
      method: 'GET',
      path: detailPath,
      status: 200,
      body: undefined,
      response: { data: tripDetail(selection) },
      schema: tripResponseSchema,
      send: (client: ReturnType<CreateClient>) =>
        client.apiV1CommercePremiumTripsTripIdGet({ tripId }),
    },
    choose: {
      method: 'PUT',
      path: `${detailPath}/days`,
      status: 200,
      body: chooseBody,
      response: { data: tripDetail(selection) },
      schema: tripResponseSchema,
      send: (client: ReturnType<CreateClient>) =>
        client.apiV1CommercePremiumTripsTripIdDaysPut({
          tripId,
          chooseTripLookInput: chooseBody,
        }),
    },
    // Provider endpoint: trips.controller.ts -> GET /api/v1/commerce/premium/trips/:tripId/packing
    'read packing': {
      method: 'GET',
      path: `${detailPath}/packing`,
      status: 200,
      body: undefined,
      response: { data: { items: [tripPackingItem] } },
      schema: tripPackingResponseSchema,
      send: (client: ReturnType<CreateClient>) =>
        client.apiV1CommercePremiumTripsTripIdPackingGet({ tripId }),
    },
    // Provider endpoint: trips.controller.ts -> PUT /api/v1/commerce/premium/trips/:tripId/packing
    'update packing': {
      method: 'PUT',
      path: `${detailPath}/packing`,
      status: 200,
      body: updatePackingInput,
      response: { data: { items: [{ ...tripPackingItem, checked: true, revision: 1 }] } },
      schema: tripPackingResponseSchema,
      send: (client: ReturnType<CreateClient>) =>
        client.apiV1CommercePremiumTripsTripIdPackingPut({
          tripId,
          updateTripPackingInput: updatePackingInput,
        }),
    },
  } as const
  const scenario = cases[operation]
  await pact
    .addInteraction()
    .given(
      ...createProviderState({
        name: 'A ready seven-day planner exists for user',
        params: { userId: pactEventAuth.userId },
      })
    )
    .uponReceiving(`a private trip ${operation} request from an entitled member`)
    .withRequest(
      scenario.method,
      scenario.path,
      setJsonContent({
        headers: pactEventHeaders,
        ...(scenario.body && { body: scenario.body }),
      })
    )
    .willRespondWith(
      scenario.status,
      setJsonContent({
        headers: { 'Cache-Control': 'private, no-store' },
        body: scenario.response,
      })
    )
    .executeTest(async (server) => {
      expect(scenario.schema.parse(await scenario.send(createClient(server)))).toEqual(
        scenario.response
      )
    })
}
