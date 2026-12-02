import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'
import { isoTimestampSchema, nonEmptyStringSchema, okStatusSchema } from './common'

// Story 0.9 Task 2 step 2 owner:
// model the first health endpoints here so the pattern is proven on a small real API slice.
//
// Why this step matters:
// health endpoints are simple enough to teach the contract flow clearly, but still real enough
// to prove that shared Zod schemas can drive both runtime validation and OpenAPI path registration.
export const apiHealthResponseSchema = z.object({
  status: okStatusSchema,
  service: z.literal('couturecast-api'),
  environment: nonEmptyStringSchema,
  gitSha: nonEmptyStringSchema,
  gitBranch: nonEmptyStringSchema,
  deployUrl: z.string().url().optional(),
  timestamp: isoTimestampSchema,
})

export type ApiHealthResponse = z.infer<typeof apiHealthResponseSchema>

export const queueMetricsSchema = z.object({
  waiting: z.number().int().nonnegative().optional(),
  active: z.number().int().nonnegative().optional(),
  completed: z.number().int().nonnegative().optional(),
  failed: z.number().int().nonnegative().optional(),
  delayed: z.number().int().nonnegative().optional(),
  paused: z.number().int().nonnegative().optional(),
})

export type QueueMetrics = z.infer<typeof queueMetricsSchema>

// Story 8.3 AC4: one queue's BullMQ job counts, from `Queue.getJobCounts()`. All six are required,
// so a queue that is reported is reported in full.
export const queueJobCountsSchema = z.object({
  waiting: z.number().int().nonnegative(),
  active: z.number().int().nonnegative(),
  completed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  delayed: z.number().int().nonnegative(),
  paused: z.number().int().nonnegative(),
})

export type QueueJobCounts = z.infer<typeof queueJobCountsSchema>

/**
 * Whether the counts were read. `unavailable` means Redis did not answer every queue within the
 * deadline; the route still answers 200 because the API itself is up.
 */
export const queueCountsStatusSchema = z.enum(['available', 'unavailable'])

export type QueueCountsStatus = z.infer<typeof queueCountsStatusSchema>

// Story 8.3 AC4: the two shapes the route answers, split on `countsStatus` so neither can carry
// the other's fields.
export const queueHealthAvailableResponseSchema = z.object({
  status: okStatusSchema,
  queues: z.array(nonEmptyStringSchema),
  countsStatus: z.literal('available'),
  /** Per queue name. */
  queueCounts: z.record(nonEmptyStringSchema, queueJobCountsSchema),
  /** The sum across every queue. */
  metrics: queueMetricsSchema,
})

export const queueHealthUnavailableResponseSchema = z
  .object({
    status: okStatusSchema,
    queues: z.array(nonEmptyStringSchema),
    countsStatus: z.literal('unavailable'),
    /** Always `{}`: no count was read. */
    metrics: z.object({}).strict(),
  })
  .strict()

export const queueHealthResponseSchema = z.discriminatedUnion('countsStatus', [
  queueHealthAvailableResponseSchema,
  queueHealthUnavailableResponseSchema,
])

export type QueueHealthResponse = z.infer<typeof queueHealthResponseSchema>

export function registerHealthContracts(registry: OpenAPIRegistry) {
  registry.register('ApiHealthResponse', apiHealthResponseSchema)
  registry.register('QueueMetrics', queueMetricsSchema)
  registry.register('QueueJobCounts', queueJobCountsSchema)
  registry.register('QueueCountsStatus', queueCountsStatusSchema)
  registry.register('QueueHealthAvailableResponse', queueHealthAvailableResponseSchema)
  registry.register(
    'QueueHealthUnavailableResponse',
    queueHealthUnavailableResponseSchema
  )
  registry.register('QueueHealthResponse', queueHealthResponseSchema)

  registry.registerPath({
    method: 'get',
    path: '/api/health',
    tags: ['health'],
    summary: 'API health metadata for smoke tests and preview waiters',
    responses: {
      200: {
        description: 'API deployment metadata returned successfully',
        content: {
          'application/json': {
            schema: apiHealthResponseSchema,
          },
        },
      },
    },
  })

  registry.registerPath({
    method: 'get',
    path: '/api/v1/health/queues',
    tags: ['health'],
    summary: 'Queue health snapshot with per-queue BullMQ job counts',
    responses: {
      200: {
        description:
          'Configured queue names, and per-queue job counts when Redis answers within the deadline',
        content: {
          'application/json': {
            schema: queueHealthResponseSchema,
          },
        },
      },
    },
  })
}
