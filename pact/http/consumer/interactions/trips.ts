// Learning path Step 90: Trips.
// See _bmad-output/project-knowledge/learning-path-step-by-step.md#step-90-trips
import type { PactV4 } from '@pact-foundation/pact'
import { createProviderState, setJsonContent } from '@seontechnologies/pactjs-utils'
import {
  TRIPS_PATH,
  tripListResponseSchema,
  tripResponseSchema,
} from '@couture/api-client/contracts/http'
import { expect } from 'vitest'
import {
  tripDetail,
  tripLocationId,
  tripSavedLookId,
  tripSummary,
} from '../../trip-fixture'
import { pactEventAuth, pactEventHeaders, type CreateClient } from './shared'

export const tripInteractions = ['list', 'create', 'read', 'choose'] as const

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
