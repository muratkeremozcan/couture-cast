import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'
import { nonEmptyStringSchema, type RegisteredCommonHttpSchemas } from './common'
import { weatherConditionSchema } from './weather'

export const TRIPS_PATH = '/api/v1/commerce/premium/trips'
export const MAX_TRIP_DAYS = 14
export const TRIP_PAGE_SIZE = 25
export const tripDateSchema = z.iso
  .date()
  .refine((date) => !date.startsWith('0000-'))
  .openapi({
    description:
      'Destination-local calendar date in YYYY-MM-DD format, with year 0001 through 9999.',
  })
const identifier = z.string().min(1).max(128)
export const tripListQuerySchema = z
  .object({
    cursor: identifier
      .optional()
      .openapi({ description: 'Use nextCursor from the previous page.' }),
  })
  .strict()
export const tripParamsSchema = z.object({ tripId: identifier })

// UTC midnight is a calendar arithmetic representation, not the start time of the trip day.
export function tripDateTimestamp(date: string): number {
  return Date.parse(`${date}T00:00:00Z`)
}

export const createTripInputSchema = z
  .object({ locationId: identifier, startDate: tripDateSchema, endDate: tripDateSchema })
  .strict()
  .refine(
    ({ startDate, endDate }) => {
      const days =
        (tripDateTimestamp(endDate) - tripDateTimestamp(startDate)) / 86_400_000 + 1
      return days >= 1 && days <= MAX_TRIP_DAYS
    },
    { message: 'Trips must cover 1 to 14 dates.', path: ['endDate'] }
  )
  .openapi({
    description:
      'The start and end form an inclusive span of 1 to 14 destination-local dates. The end is on or after the start.',
  })

export const chooseTripLookInputSchema = z
  .object({ date: tripDateSchema, savedLookId: identifier })
  .strict()

const tripSummarySchema = z
  .object({
    id: identifier,
    destination: z.object({
      label: nonEmptyStringSchema,
      timeZone: nonEmptyStringSchema,
    }),
    startDate: tripDateSchema,
    endDate: tripDateSchema,
  })
  .openapi('TripSummary')

const tripForecastSchema = z.object({
  condition: weatherConditionSchema,
  highC: z.number().finite(),
  lowC: z.number().finite(),
})

const tripDaySchema = z
  .object({
    date: tripDateSchema,
    forecast: tripForecastSchema.nullable(),
    savedLookId: identifier.nullable(),
    savedLook: z
      .object({ title: z.string().nullable(), lookId: nonEmptyStringSchema })
      .optional(),
  })
  .openapi('TripDay')

const tripSchema = tripSummarySchema
  .extend({ days: z.array(tripDaySchema).min(1).max(MAX_TRIP_DAYS) })
  .openapi('Trip')

export const tripResponseSchema = z.object({ data: tripSchema })
export const tripListResponseSchema = z.object({
  data: z.array(tripSummarySchema).max(TRIP_PAGE_SIZE),
  nextCursor: identifier.optional(),
})
export type CreateTripInput = z.infer<typeof createTripInputSchema>
export type TripSummary = z.infer<typeof tripSummarySchema>
export type TripForecast = z.infer<typeof tripForecastSchema>
export type TripDay = z.infer<typeof tripDaySchema>
export type TripDetail = z.infer<typeof tripSchema>
export type TripResponse = z.infer<typeof tripResponseSchema>
export type TripListResponse = z.infer<typeof tripListResponseSchema>

export function registerTripContracts(
  registry: OpenAPIRegistry,
  common: RegisteredCommonHttpSchemas
) {
  const create = registry.register('CreateTripInput', createTripInputSchema)
  const choose = registry.register('ChooseTripLookInput', chooseTripLookInputSchema)
  const list = registry.register('TripListResponse', tripListResponseSchema)
  const detail = registry.register('TripResponse', tripResponseSchema)
  const response = (description: string, schema: z.ZodType) => ({
    description,
    content: { 'application/json': { schema } },
  })
  const shared = {
    tags: ['trips'],
    security: [{ bearerAuth: [] }],
  }
  const errors = {
    401: response('Authentication required', common.unauthorizedHttpErrorSchema),
    403: response(
      'Planner access or guardian consent required',
      common.forbiddenHttpErrorSchema
    ),
    500: response('Internal server error', common.internalServerErrorHttpErrorSchema),
    503: response('Planner disabled', common.serviceUnavailableHttpErrorSchema),
  }
  const invalid = response('Invalid trip input', common.badRequestHttpErrorSchema)
  const notFound = response(
    'Trip, location or look not found',
    common.notFoundHttpErrorSchema
  )

  registry.registerPath({
    ...shared,
    method: 'get',
    path: TRIPS_PATH,
    summary: 'List the member’s private trips',
    request: { query: tripListQuerySchema },
    responses: {
      200: response('Trip summaries in pages of up to 25', list),
      400: invalid,
      ...errors,
    },
  })
  registry.registerPath({
    ...shared,
    method: 'post',
    path: TRIPS_PATH,
    summary: 'Create a trip for one to fourteen dates at an owned saved location',
    request: {
      body: { required: true, content: { 'application/json': { schema: create } } },
    },
    responses: {
      201: response('Trip detail', detail),
      400: invalid,
      404: notFound,
      ...errors,
    },
  })
  registry.registerPath({
    ...shared,
    method: 'get',
    path: `${TRIPS_PATH}/{tripId}`,
    summary: 'Get the member’s trip with per-date forecasts and look selections',
    request: { params: tripParamsSchema },
    responses: {
      200: response('Trip detail', detail),
      400: invalid,
      404: notFound,
      ...errors,
    },
  })
  registry.registerPath({
    ...shared,
    method: 'put',
    path: `${TRIPS_PATH}/{tripId}/days`,
    summary: 'Choose or replace an owned saved look for one trip date',
    request: {
      params: tripParamsSchema,
      body: { required: true, content: { 'application/json': { schema: choose } } },
    },
    responses: {
      200: response('Updated trip detail', detail),
      400: invalid,
      404: notFound,
      ...errors,
    },
  })
}
