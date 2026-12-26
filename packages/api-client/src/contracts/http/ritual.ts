// Story 2.1 Task 1 step 1 owner: define Zod request/response schemas for the ritual endpoint in `packages/api-client/src/contracts/http/ritual.ts`
import './zod-openapi'
import type { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi'
import { z } from 'zod'
import { nonEmptyStringSchema, type RegisteredCommonHttpSchemas } from './common'
import { supportedLocaleSchema } from './localization'
import { weatherCurrentSchema, weatherSnapshotSchema } from './weather'
import {
  capsuleOccasionEnum,
  garmentCategoryEnum,
  garmentImageAccessSchema,
} from './wardrobe'
import { shopThisLookSchema } from './commerce'

export const scenarioNameSchema = z.enum(['morning', 'midday', 'evening'])

export const scenarioOutfitSchema = z.object({
  id: nonEmptyStringSchema.describe('Unique identifier for the recommendation card.'),
  scenario: scenarioNameSchema.describe(
    'The daily scenario: morning, midday, or evening.'
  ),
  garmentIds: z
    .array(z.string())
    .describe('The custom or fallback garment identifiers suggested.'),
  // Garments carry no name, and an identifier is not a label: a client that
  // title-cased `garmentIds` showed raw UUIDs on the card. Same name and meaning
  // as the planner's `displayGarments`, which extends this schema with image
  // access. Optional because cached ritual payloads predate it; clients fall
  // back to a generic label, never to the identifier.
  displayGarments: z
    .array(
      z.object({
        id: nonEmptyStringSchema.describe('Matches an entry in garmentIds.'),
        category: garmentCategoryEnum
          .nullable()
          .describe('Garment category, or null when the garment is untagged.'),
        imageAccess: garmentImageAccessSchema
          .optional()
          .describe('Ephemeral photo access scoped to the requesting wardrobe owner.'),
      })
    )
    .optional()
    .describe(
      'Category for every real garment id in garmentIds. A starter-wardrobe placeholder id has no entry here.'
    ),
  // Story 2.3 Task 1 step 1 owner: update reasoningBadges property in the HTTP contracts schema
  reasoningBadges: z
    .array(
      z.object({
        key: nonEmptyStringSchema.describe('Unique key for the badge.'),
        label: nonEmptyStringSchema.describe('Localized default label for the badge.'),
        bullets: z
          .array(z.string())
          .min(1)
          .describe('Explanatory bullet points explaining why the badge triggered.'),
      })
    )
    .describe('Reasoning badges justifying the garments chosen.'),
  comfortNotes: z
    .string()
    .describe('Explanation string based on weather and comfort thresholds.'),
  recommendationActionsAvailable: z
    .boolean()
    .optional()
    .describe(
      'False when the requesting member receives a catalog projection of a private recommendation.'
    ),
  capsuleId: z
    .string()
    .nullable()
    .optional()
    .describe('Optional capsule ID if recommendation came from an outfit capsule.'),
  capsuleName: z
    .string()
    .nullable()
    .optional()
    .describe('Optional capsule name if recommendation came from an outfit capsule.'),
  autoFilledGarmentIds: z
    .array(z.string())
    .optional()
    .describe('Optional list of garment IDs auto-filled into a partial capsule.'),
  // Story 5.1. Nullable, NOT optional: the API always serializes this key, so a
  // client never has to distinguish "absent" from "null". An earlier draft used
  // `.nullable().optional()`, which recreates exactly the ambiguity this design
  // exists to remove.
  shopThisLook: shopThisLookSchema
    .nullable()
    .describe(
      'Always present. Null means the acting user is not eligible for an affiliate CTA on this card, for any reason: the feature flag is off, the user opted out, or no active in-window offer matched a slot. Never populated from a cached payload.'
    ),
})

export const ritualResponseSchema = z.object({
  data: z.object({
    weather: weatherSnapshotSchema,
    outfits: z
      .array(scenarioOutfitSchema)
      // `.min(3).max(3)` rather than `.length(3)`: the two are equivalent at
      // runtime, but zod-to-openapi emits `minItems`/`maxItems` only for the
      // former. `.length(3)` produced an array with no published size bound at
      // all, which is the same class of invisible constraint this file's
      // descriptions exist to prevent.
      .min(3)
      .max(3)
      .refine(
        (items) => {
          const scenarios = items.map((item) => item.scenario)
          return new Set(scenarios).size === 3
        },
        {
          message:
            'Outfits must cover three distinct scenarios (morning, midday, and evening).',
        }
      )
      .openapi({
        description: [
          'Collection invariant enforced at runtime and NOT expressible in this schema:',
          'the three outfits always cover three distinct scenarios (morning, midday,',
          'evening), one each. The server never emits a repeated scenario, so consumers',
          'may key on scenario without deduplicating, and fixtures must not repeat one.',
        ].join(' '),
      }),
    badges: z.array(z.string()),
  }),
})

export const ritualQueryParamsSchema = z
  .object({
    locationId: nonEmptyStringSchema
      .optional()
      .describe('Optional ID of a saved user location key or preferences reference.'),
    locale: supportedLocaleSchema
      .optional()
      .describe('Optional locale override for this localized ritual response.'),
    occasion: capsuleOccasionEnum
      .optional()
      .describe('Optional occasion filter for capsule recommendations.'),
  })
  .strict()

export type ScenarioName = z.infer<typeof scenarioNameSchema>
export type ScenarioOutfit = z.infer<typeof scenarioOutfitSchema>
export type RitualResponse = z.infer<typeof ritualResponseSchema>
export type RitualQueryParams = z.infer<typeof ritualQueryParamsSchema>

export const RITUAL_WEATHER_PATH = '/api/v1/ritual/weather'

export const ritualWeatherResponseSchema = z.strictObject({
  data: z.strictObject({ current: weatherCurrentSchema.strict().nullable() }),
})

export type RitualWeatherResponse = z.infer<typeof ritualWeatherResponseSchema>

export function registerRitualContracts(
  registry: OpenAPIRegistry,
  commonSchemas: RegisteredCommonHttpSchemas
) {
  registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  })

  registry.register('ScenarioName', scenarioNameSchema)
  registry.register('ScenarioOutfit', scenarioOutfitSchema)
  const registeredRitualResponseSchema = registry.register(
    'RitualResponse',
    ritualResponseSchema
  )
  const registeredRitualQueryParamsSchema = registry.register(
    'RitualQueryParams',
    ritualQueryParamsSchema
  )

  registry.registerPath({
    method: 'get',
    path: '/api/v1/ritual',
    tags: ['ritual'],
    summary: 'Get or generate outfit recommendations for daily scenarios',
    description:
      'Generates three distinct outfits (morning, midday, evening) based on timezone-aligned weather snapshots and personalized comfort/wardrobe constraints.',
    security: [{ bearerAuth: [] }],
    request: {
      query: registeredRitualQueryParamsSchema,
    },
    responses: {
      200: {
        description: 'Successfully fetched or generated daily outfits',
        content: {
          'application/json': {
            schema: registeredRitualResponseSchema,
          },
        },
      },
      400: {
        description: 'Invalid query parameters or setup error',
        content: {
          'application/json': {
            schema: commonSchemas.badRequestHttpErrorSchema,
          },
        },
      },
      401: {
        description: 'Missing or invalid authentication headers',
        content: {
          'application/json': {
            schema: commonSchemas.unauthorizedHttpErrorSchema,
          },
        },
      },
      403: {
        description: 'Forbidden - User/guardian permission issues',
        content: {
          'application/json': {
            schema: commonSchemas.forbiddenHttpErrorSchema,
          },
        },
      },
      500: {
        description: 'Internal server error occurred',
        content: {
          'application/json': {
            schema: commonSchemas.internalServerErrorHttpErrorSchema,
          },
        },
      },
    },
  })

  registry.registerPath({
    method: 'get',
    path: RITUAL_WEATHER_PATH,
    tags: ['ritual'],
    summary: 'Read current weather for the signed-in member',
    security: [{ bearerAuth: [] }],
    responses: {
      200: {
        description:
          'Current weather, or null when a saved place or forecast is unavailable',
        content: {
          'application/json': {
            schema: registry.register(
              'RitualWeatherResponse',
              ritualWeatherResponseSchema
            ),
          },
        },
      },
      401: {
        description: 'Missing or invalid bearer',
        content: {
          'application/json': { schema: commonSchemas.unauthorizedHttpErrorSchema },
        },
      },
      403: {
        description: 'This member cannot access the dashboard',
        content: {
          'application/json': { schema: commonSchemas.forbiddenHttpErrorSchema },
        },
      },
      503: {
        description: 'Account verification is temporarily unavailable',
        content: {
          'application/json': { schema: commonSchemas.serviceUnavailableHttpErrorSchema },
        },
      },
    },
  })
}
