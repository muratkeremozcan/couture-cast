import './zod-openapi'
import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'
import { nonEmptyStringSchema, type RegisteredCommonHttpSchemas } from './common'
import { wearLogTimeZoneSchema } from './wear-log'

export const CLOSET_INSIGHTS_PATH = '/api/v1/wardrobe/closet-insights'

export const closetInsightsQuerySchema = z.object({ timeZone: wearLogTimeZoneSchema })

const garmentSchema = z
  .object({ garmentId: nonEmptyStringSchema, label: nonEmptyStringSchema })
  .strict()

export const closetInsightsResponseSchema = z
  .object({
    data: z
      .object({
        activeGarmentCount: z.int().nonnegative(),
        wornGarmentCount: z.int().nonnegative(),
        usagePercent: z.int().min(0).max(100).nullable(),
        mostWorn: z.array(garmentSchema.extend({ wearCount: z.int().min(1).max(30) })),
        notWorn: z.array(garmentSchema),
      })
      .strict(),
  })
  .strict()

export type ClosetInsightsResponse = z.infer<typeof closetInsightsResponseSchema>

export function registerClosetInsightsContracts(
  registry: OpenAPIRegistry,
  common: RegisteredCommonHttpSchemas
) {
  const response = registry.register(
    'ClosetInsightsResponse',
    closetInsightsResponseSchema
  )
  const json = (schema: z.ZodType) => ({ 'application/json': { schema } })
  const headers = z.object({
    'Cache-Control': z.string().openapi({ example: 'private, no-store' }),
  })

  registry.registerPath({
    method: 'get',
    path: CLOSET_INSIGHTS_PATH,
    operationId: 'getClosetInsights',
    summary: 'Read the member’s 30-day closet usage',
    tags: ['wardrobe'],
    security: [{ bearerAuth: [] }],
    request: {
      query: closetInsightsQuerySchema,
      headers: z.object({ 'Accept-Language': z.string().optional() }),
    },
    responses: {
      200: {
        description: 'Closet usage and rankings.',
        headers,
        content: json(response),
      },
      400: {
        description: 'Missing or invalid IANA device time zone.',
        headers,
        content: json(common.badRequestHttpErrorSchema),
      },
      401: {
        description: 'Missing or invalid authentication.',
        headers,
        content: json(common.unauthorizedHttpErrorSchema),
      },
      403: {
        description: 'Guardian consent is required to access closet insights.',
        headers,
        content: json(common.forbiddenHttpErrorSchema),
      },
    },
  })
}
